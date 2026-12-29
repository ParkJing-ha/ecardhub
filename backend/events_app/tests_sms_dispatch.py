from datetime import timedelta
from unittest.mock import patch
from django.contrib.auth import get_user_model
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase
from .models import Event, Guest, Invitation, NotificationLog
from .sms import SMSError


@override_settings(NEXTSMS_ACCESS_TOKEN="", NEXTSMS_BASE_URL="https://messaging-service.co.tz", NEXTSMS_USERNAME="user", NEXTSMS_PASSWORD="secret", NEXTSMS_SENDER_ID="BRAND", NEXTSMS_TEST_MODE=False)
class SMSDispatchTests(APITestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(email="sms@example.com", full_name="Host", phone_number="255700000001", password="test")
        self.client.force_authenticate(self.user)
        self.event = Event.objects.create(owner=self.user, title="Harusi", event_type="wedding", event_date=timezone.localdate() + timedelta(days=10), venue="Ukumbi", rsvp_reply_phone="0712345678", status=Event.Status.ACTIVE)
        self.guest = Guest.objects.create(event=self.event, full_name="Asha", phone="0712345678")
        self.invitation = Invitation.objects.create(event=self.event, guest=self.guest, guest_name="Asha", invitation_code="0001", qr_data="SMS-1", template_id="1", channel="sms", package="standard")
        self.url = f"/api/events/{self.event.pk}/invitations/dispatch/"

    def send(self, **extra):
        return self.client.post(self.url, {"invitation_ids": [self.invitation.pk], "channel": "sms", **extra}, format="json")

    @patch("events_app.sms.send_sms", return_value="provider-1")
    def test_acceptance_logged_and_second_send_skipped(self, send):
        self.assertEqual(self.send().data["sent_count"], 1)
        self.assertEqual(self.send().data["results"][0]["status"], "skipped")
        send.assert_called_once()
        log = NotificationLog.objects.get()
        self.assertEqual(log.provider_message_id, "provider-1")
        self.assertIn("0712345678", log.message)
        self.assertEqual(log.recipient, "255712345678")
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.invitation_status, "sent")

    @override_settings(NEXTSMS_TEST_MODE=True)
    @patch("events_app.sms.send_sms", return_value="test-1")
    def test_test_mode_does_not_mark_guest_sent(self, send):
        response = self.send()
        self.assertEqual(response.data["sent_count"], 0)
        self.assertEqual(response.data["results"][0]["status"], "tested")
        self.guest.refresh_from_db()
        self.assertNotEqual(self.guest.invitation_status, "sent")

    @patch("events_app.sms.send_sms", side_effect=SMSError("timeout", uncertain=True))
    def test_unknown_prevents_duplicate(self, send):
        self.assertEqual(self.send().data["results"][0]["status"], "unknown")
        self.assertEqual(self.send().data["results"][0]["status"], "skipped")
        send.assert_called_once()

    @patch("events_app.sms.send_sms", side_effect=SMSError("Rejected"))
    def test_failure_is_logged_without_marking_sent(self, send):
        self.assertEqual(self.send().data["sent_count"], 0)
        self.assertEqual(NotificationLog.objects.get().status, "failed")
        self.guest.refresh_from_db()
        self.assertNotEqual(self.guest.invitation_status, "sent")

    @patch("events_app.sms.send_sms")
    def test_validation_and_ownership_do_not_send(self, send):
        self.assertEqual(self.send(channel="whatsapp").status_code, 503)
        self.assertEqual(self.send(invitation_ids=[999999]).status_code, 400)
        self.assertEqual(self.send(invitation_ids=[]).status_code, 400)
        self.event.rsvp_reply_phone = ""
        self.event.save()
        self.assertEqual(self.send().status_code, 400)
        other = get_user_model().objects.create_user(email="other@example.com", full_name="Other", phone_number="255700000002", password="test")
        self.client.force_authenticate(other)
        self.assertEqual(self.send().status_code, 404)
        send.assert_not_called()

    @override_settings(PRODUCTION=True, NEXTSMS_TEST_MODE=True)
    @patch("events_app.sms.send_sms")
    def test_production_test_mode_returns_503_without_changing_records(self, send):
        response = self.send()
        self.assertEqual(response.status_code, 503)
        self.assertIn("NEXTSMS_TEST_MODE", response.data["detail"])
        send.assert_not_called()
        self.assertFalse(NotificationLog.objects.exists())
        self.invitation.refresh_from_db()
        self.guest.refresh_from_db()
        self.assertEqual(self.invitation.status, "draft")
        self.assertNotEqual(self.guest.invitation_status, "sent")

    @patch("events_app.sms.send_sms")
    def test_blank_event_fields_return_400_without_sending(self, send):
        for field in ("venue", "rsvp_reply_phone"):
            for value in ("", "   "):
                with self.subTest(field=field, value=value):
                    setattr(self.event, field, value)
                    self.event.save()
                    self.assertEqual(self.send().status_code, 400)
                    setattr(self.event, field, "Ukumbi" if field == "venue" else "0712345678")
                    self.event.save()
        send.assert_not_called()
        self.assertFalse(NotificationLog.objects.exists())

    @patch("events_app.sms.build_opener")
    def test_protocol_error_records_unknown_and_blocks_resend(self, opener):
        from http.client import IncompleteRead
        response = opener.return_value.open.return_value.__enter__.return_value
        response.read.side_effect = IncompleteRead(b'{"messages":')
        self.assertEqual(self.send().data["results"][0]["status"], "unknown")
        self.assertEqual(NotificationLog.objects.get().status, "unknown")
        self.assertEqual(self.send().data["results"][0]["status"], "skipped")
        opener.return_value.open.assert_called_once()
        self.guest.refresh_from_db()
        self.assertNotEqual(self.guest.invitation_status, "sent")

    @override_settings(NEXTSMS_MAX_SEGMENTS=1)
    @patch("events_app.sms.send_sms")
    def test_overlong_unicode_invitation_is_not_claimed_or_sent(self, send):
        self.event.title = "😀" * 40
        self.event.save()
        response = self.send()
        self.assertEqual(response.data["sent_count"], 0)
        self.assertEqual(response.data["results"][0]["status"], "failed")
        self.assertIn("UCS-2", response.data["results"][0]["error"])
        send.assert_not_called()
        self.assertFalse(NotificationLog.objects.exists())
        self.invitation.refresh_from_db()
        self.assertEqual(self.invitation.status, "draft")

    def test_event_api_saves_named_dress_code(self):
        response = self.client.patch(f"/api/events/{self.event.pk}/", {"dress_code_text": "Blue and Gold"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.event.refresh_from_db()
        self.assertEqual(self.event.dress_code_text, "Blue and Gold")
        self.assertEqual(response.data["dress_code_text"], "Blue and Gold")
        response = self.client.patch(f"/api/events/{self.event.pk}/", {"dress_code_text": "x" * 121}, format="json")
        self.assertEqual(response.status_code, 400)
