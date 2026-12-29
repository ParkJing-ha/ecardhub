from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import connections
from django.test import override_settings, skipUnlessDBFeature
from django.utils import timezone
from rest_framework.test import APIClient, APITransactionTestCase

from .models import Event, Guest, Invitation, InvitationDelivery, NotificationLog


@skipUnlessDBFeature("has_select_for_update")
@override_settings(
    NEXTSMS_ACCESS_TOKEN="test-token", NEXTSMS_USERNAME="", NEXTSMS_PASSWORD="",
    NEXTSMS_SENDER_ID="APEXKADI", NEXTSMS_TEST_MODE=False,
    NEXTSMS_BASE_URL="https://messaging-service.co.tz", NEXTSMS_WHATSAPP_ACCOUNT="Test Account",
    NEXTSMS_WEBHOOK_VERIFY_TOKEN="test-callback-secret", WHATSAPP_TEMPLATE_NAME="approved-card",
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend", PRODUCTION=False,
    DEFAULT_FROM_EMAIL="ApexKadi <no-reply@apexkadi.co.tz>",
)
class ConcurrentDeliveryTests(APITransactionTestCase):
    def setUp(self):
        self.owner = get_user_model().objects.create_user(
            email="concurrent-delivery@example.com", full_name="Host", phone_number="255700003801", password="test-password",
        )
        event = Event.objects.create(
            owner=self.owner, title="Harusi", event_type="wedding", venue="Hall",
            event_date=timezone.localdate() + timedelta(days=10), status="active", rsvp_reply_phone="0712345678",
        )
        guest = Guest.objects.create(event=event, full_name="Asha", phone="0712345678", email="guest@example.com")
        self.invitation = Invitation.objects.create(
            event=event, guest=guest, guest_name="Asha", guest_phone=guest.phone,
            invitation_code="0001", qr_data="CONCURRENT-QR", template_id="1", channel="whatsapp", package="standard",
        )
        self.url = f"/api/events/{event.pk}/invitations/dispatch/"

    def parallel(self, modes):
        barrier = Barrier(len(modes))

        def post(mode):
            connections.close_all()
            try:
                client = APIClient()
                client.force_authenticate(self.owner)
                barrier.wait(timeout=10)
                response = client.post(self.url, {
                    "invitation_ids": [self.invitation.pk], "channel": mode,
                }, format="json")
                return response.status_code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=len(modes)) as pool:
            return list(pool.map(post, modes))

    @patch("events_app.sms.send_sms", return_value="sms-1")
    def test_two_sms_requests_only_contact_provider_once(self, send):
        self.assertEqual(self.parallel(["sms", "sms"]), [200, 200])
        send.assert_called_once()
        self.assertEqual(NotificationLog.objects.count(), 1)
        self.assertEqual(InvitationDelivery.objects.get(channel="sms").status, "sent")

    @patch("events_app.invitation_email.send_invitation_email", return_value="email-1")
    @patch("events_app.whatsapp.send_invitation_template", return_value="whatsapp-1")
    @patch("events_app.sms.send_sms", return_value="sms-1")
    def test_overlapping_all_requests_send_once_per_transport(self, sms, whatsapp, email):
        self.assertEqual(self.parallel(["all", "all"]), [200, 200])
        for sender in (sms, whatsapp, email):
            sender.assert_called_once()
        self.assertEqual(NotificationLog.objects.count(), 3)
        self.assertEqual(dict(InvitationDelivery.objects.exclude(status="draft").values_list("channel", "status")), {
            "sms": "sent", "whatsapp": "sent", "email": "sent",
        })
