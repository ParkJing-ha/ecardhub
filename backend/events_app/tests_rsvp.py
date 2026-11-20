import hashlib
import hmac
import json
from datetime import date, timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from .models import Event, Guest, Invitation, RSVPChangeLog, Usher
from .whatsapp import send_invitation_template


@override_settings(
    WHATSAPP_APP_SECRET="webhook-test-secret",
    WHATSAPP_WEBHOOK_VERIFY_TOKEN="verify-test-token",
)
class RSVPFlowTests(APITestCase):
    def setUp(self):
        users = get_user_model()
        self.owner = users.objects.create_user(
            email="rsvp-owner@example.com", full_name="RSVP Owner",
            phone_number="255700003001", password="test-password",
        )
        self.other = users.objects.create_user(
            email="rsvp-other@example.com", full_name="Other Owner",
            phone_number="255700003002", password="test-password",
        )
        self.event = Event.objects.create(
            owner=self.owner, title="RSVP wedding", event_type=Event.EventType.WEDDING,
            event_date=date(2027, 1, 1), rsvp_deadline=date(2026, 12, 20), venue="Hall",
            status=Event.Status.ACTIVE,
        )
        self.guest = Guest.objects.create(event=self.event, full_name="Asha", phone="255700003003")
        self.invitation = Invitation.objects.create(
            event=self.event, guest=self.guest, guest_name=self.guest.full_name,
            guest_phone=self.guest.phone, invitation_code="0001", qr_data="RSVP-1",
            template_id="approved", channel="whatsapp", package="standard",
        )
        self.webhook_url = "/api/whatsapp/webhook/"
        self.manual_url = f"/api/events/{self.event.pk}/guests/{self.guest.pk}/rsvp/"

    def webhook(self, payload, *, valid_signature=True):
        body = json.dumps(payload).encode()
        digest = hmac.new(b"webhook-test-secret", body, hashlib.sha256).hexdigest()
        signature = f"sha256={digest}" if valid_signature else "sha256=invalid"
        return self.client.generic(
            "POST", self.webhook_url, body, content_type="application/json",
            HTTP_X_HUB_SIGNATURE_256=signature,
        )

    def reply(self, payload, message_id):
        return {"entry": [{"changes": [{"value": {"messages": [{
            "id": message_id, "from": "255700003003", "type": "button",
            "button": {"payload": payload},
        }]}}]}]}

    def test_meta_get_verification(self):
        ok = self.client.get(self.webhook_url, {
            "hub.mode": "subscribe", "hub.verify_token": "verify-test-token", "hub.challenge": "abc123",
        })
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.content.decode(), "abc123")
        self.assertEqual(self.client.get(self.webhook_url, {"hub.mode": "subscribe", "hub.verify_token": "wrong"}).status_code, 403)

    @override_settings(
        WHATSAPP_ACCESS_TOKEN="test-access-token", WHATSAPP_PHONE_NUMBER_ID="test-number-id",
        WHATSAPP_API_VERSION="v22.0", WHATSAPP_TEMPLATE_NAME="invite_template",
        WHATSAPP_TEMPLATE_LANGUAGE="sw",
    )
    @patch("events_app.whatsapp.urlopen")
    def test_template_send_has_exact_yes_and_no_quick_replies(self, urlopen):
        response = urlopen.return_value.__enter__.return_value
        response.read.return_value = json.dumps({"messages": [{"id": "wamid.test"}]}).encode()
        self.assertEqual(send_invitation_template(self.invitation), "wamid.test")
        request = urlopen.call_args.args[0]
        payload = json.loads(request.data)
        components = payload["template"]["components"]
        buttons = [component for component in components if component["type"] == "button"]
        self.assertEqual(len(buttons), 2)
        self.assertEqual([button["parameters"][0]["payload"] for button in buttons], [
            f"RSVP_YES|{self.invitation.pk}", f"RSVP_NO|{self.invitation.pk}",
        ])

    def test_signed_yes_and_no_replies_update_status_and_keep_last_answer(self):
        yes = self.webhook(self.reply(f"RSVP_YES|{self.invitation.pk}", "meta-yes"))
        self.assertEqual(yes.status_code, 200)
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.ACCEPTED)
        self.assertEqual(self.guest.rsvp_source, Guest.RSVPSource.WHATSAPP)
        no = self.webhook(self.reply(f"RSVP_NO|{self.invitation.pk}", "meta-no"))
        self.assertEqual(no.status_code, 200)
        self.guest.refresh_from_db()
        self.invitation.refresh_from_db()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.DECLINED)
        self.assertEqual(self.invitation.rsvp_status, Guest.RSVPStatus.DECLINED)
        self.assertEqual(RSVPChangeLog.objects.filter(guest=self.guest).count(), 2)

    def test_invalid_or_missing_signature_does_not_change_status(self):
        payload = self.reply(f"RSVP_YES|{self.invitation.pk}", "meta-invalid")
        self.assertEqual(self.webhook(payload, valid_signature=False).status_code, 403)
        self.assertEqual(self.client.generic("POST", self.webhook_url, json.dumps(payload), content_type="application/json").status_code, 403)
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.PENDING)
        self.assertFalse(RSVPChangeLog.objects.exists())

    def test_duplicate_meta_delivery_and_same_status_do_not_duplicate_logs(self):
        payload = self.reply(f"RSVP_YES|{self.invitation.pk}", "meta-duplicate")
        self.webhook(payload)
        self.webhook(payload)
        self.webhook(self.reply(f"RSVP_YES|{self.invitation.pk}", "meta-same-answer"))
        self.assertEqual(RSVPChangeLog.objects.filter(guest=self.guest).count(), 1)

    def test_unknown_payload_and_unknown_invitation_are_ignored(self):
        self.assertEqual(self.webhook(self.reply(f"RSVP_MAYBE|{self.invitation.pk}", "meta-maybe")).status_code, 200)
        self.assertEqual(self.webhook(self.reply("RSVP_YES|999999", "meta-unknown")).status_code, 200)
        self.assertEqual(RSVPChangeLog.objects.count(), 0)
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.PENDING)

    def test_closed_event_or_deadline_ignores_reply(self):
        self.event.rsvp_deadline = timezone.localdate() - timedelta(days=1)
        self.event.save(update_fields=["rsvp_deadline"])
        result = self.webhook(self.reply(f"RSVP_YES|{self.invitation.pk}", "meta-late"))
        self.assertEqual(result.status_code, 200)
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.PENDING)
        self.assertFalse(RSVPChangeLog.objects.exists())

    def test_manual_endpoint_owner_and_validation(self):
        self.client.force_authenticate(user=self.owner)
        changed = self.client.patch(self.manual_url, {"rsvp_status": "accepted"}, format="json")
        self.assertEqual(changed.status_code, 200)
        self.assertEqual(changed.data["rsvp_source"], "manual")
        self.assertTrue(changed.data["rsvp_updated_at"])
        self.assertEqual(RSVPChangeLog.objects.filter(source="manual", actor=self.owner).count(), 1)
        self.assertEqual(self.client.patch(self.manual_url, {"rsvp_status": "maybe"}, format="json").status_code, 400)

    def test_other_owner_and_usher_cannot_manually_change_rsvp(self):
        self.client.force_authenticate(user=self.other)
        self.assertEqual(self.client.patch(self.manual_url, {"rsvp_status": "declined"}, format="json").status_code, 404)
        usher = get_user_model().objects.create_user(
            email="rsvp-usher@example.com", full_name="Usher", phone_number="255700003004", password="test-password",
        )
        usher.role = "usher"
        usher.save(update_fields=["role"])
        Usher.objects.create(event=self.event, host=self.owner, user=usher, usher_name="Usher", usher_email=usher.email)
        self.client.force_authenticate(user=usher)
        self.assertEqual(self.client.patch(self.manual_url, {"rsvp_status": "declined"}, format="json").status_code, 403)
