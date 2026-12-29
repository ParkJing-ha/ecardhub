import base64
import hashlib
import hmac
import json
from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from .models import Event, Guest, Invitation, InvitationDelivery, NotificationLog, RSVPChangeLog, Usher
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
            event_date=timezone.localdate() + timedelta(days=30),
            rsvp_deadline=timezone.localdate() + timedelta(days=20), venue="Hall",
            status=Event.Status.ACTIVE,
        )
        self.guest = Guest.objects.create(event=self.event, full_name="Asha", phone="255700003003")
        self.invitation = Invitation.objects.create(
            event=self.event, guest=self.guest, guest_name=self.guest.full_name,
            guest_phone=self.guest.phone, invitation_code="0001", qr_data="RSVP-1",
            template_id="approved", channel="whatsapp", package="standard",
        )
        self.notification = NotificationLog.objects.create(
            invitation=self.invitation, event=self.event, guest=self.guest,
            channel="whatsapp", status="sent", recipient=self.guest.phone,
            provider_message_id="wamid.legacy-outbound",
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
        NEXTSMS_ACCESS_TOKEN="test-access-token", NEXTSMS_TEST_MODE=False,
        NEXTSMS_BASE_URL="https://messaging-service.co.tz",
        NEXTSMS_WHATSAPP_ACCOUNT="test-whatsapp-account",
        NEXTSMS_WEBHOOK_VERIFY_TOKEN="nextsms-verify-test-token",
        WHATSAPP_TEMPLATE_NAME="invite_template",
    )
    @patch("events_app.whatsapp.render_card_png", return_value=b"generated-card-png")
    @patch("events_app.whatsapp.build_opener")
    def test_template_send_has_generated_card_and_exact_yes_and_no_quick_replies(self, build_opener, render_card_png):
        opener = build_opener.return_value
        response = opener.open.return_value.__enter__.return_value
        response.read.return_value = json.dumps({"messages": [{
            "messageId": "123456789", "status": {"groupName": "PENDING", "id": 51},
        }]}).encode()
        self.assertEqual(send_invitation_template(self.invitation), "123456789")
        render_card_png.assert_called_once_with(self.invitation)
        request = opener.open.call_args.args[0]
        self.assertEqual(request.full_url, "https://messaging-service.co.tz/api/whatsapp/v2/text/single")
        payload = json.loads(request.data)
        self.assertEqual(payload["account"], "test-whatsapp-account")
        self.assertEqual(payload["template"], "invite_template")
        self.assertEqual(payload["to"], [255700003003])
        self.assertEqual(payload["header"]["image"]["name"], "invitation-0001.png")
        self.assertEqual(base64.b64decode(payload["header"]["image"]["file"]), b"generated-card-png")
        self.assertEqual(payload["button"]["personalisation"]["quick_reply"]["parameters"], {
            "0": [f"RSVP_YES|{self.invitation.pk}"],
            "1": [f"RSVP_NO|{self.invitation.pk}"],
        })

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

    def test_legacy_meta_reply_survives_email_and_combined_invitation_modes(self):
        whatsapp = InvitationDelivery.objects.create(
            invitation=self.invitation, channel="whatsapp", status="sent", notification=self.notification,
        )
        email = InvitationDelivery.objects.create(
            invitation=self.invitation, channel="email", status="sending",
        )
        for index, mode in enumerate(("email", "all", "sms_whatsapp", "sms")):
            with self.subTest(mode=mode):
                Invitation.objects.filter(pk=self.invitation.pk).update(channel=mode)
                answer = "YES" if index % 2 == 0 else "NO"
                result = self.webhook(self.reply(f"RSVP_{answer}|{self.invitation.pk}", f"meta-mode-{mode}"))
                self.assertEqual(result.status_code, 200)
                self.guest.refresh_from_db()
                self.invitation.refresh_from_db()
                whatsapp.refresh_from_db()
                email.refresh_from_db()
                self.assertEqual(self.guest.rsvp_status, "accepted" if answer == "YES" else "declined")
                self.assertEqual(self.invitation.channel, mode)
                self.assertEqual(whatsapp.status, "sent")
                self.assertEqual(email.status, "sending")

    def test_meta_reply_requires_whatsapp_send_for_the_same_invitation(self):
        self.notification.channel = "sms"
        self.notification.save(update_fields=["channel"])
        self.assertEqual(self.webhook(self.reply(f"RSVP_YES|{self.invitation.pk}", "meta-sms-only")).status_code, 200)
        other_guest = Guest.objects.create(event=self.event, full_name="Other", phone=self.guest.phone)
        other_invitation = Invitation.objects.create(
            event=self.event, guest=other_guest, guest_name="Other", guest_phone=other_guest.phone,
            invitation_code="0002", qr_data="RSVP-2", template_id="approved", channel="whatsapp", package="standard",
        )
        NotificationLog.objects.create(
            invitation=other_invitation, event=self.event, guest=other_guest,
            channel="whatsapp", status="sent", recipient=other_guest.phone,
            provider_message_id="wamid.unrelated",
        )
        self.assertEqual(self.webhook(self.reply(f"RSVP_YES|{self.invitation.pk}", "meta-unrelated-send")).status_code, 200)
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.PENDING)
        self.assertFalse(RSVPChangeLog.objects.exists())

    def test_meta_reply_without_any_recorded_send_is_ignored(self):
        self.notification.delete()
        self.assertEqual(self.webhook(self.reply(f"RSVP_YES|{self.invitation.pk}", "meta-missing-send")).status_code, 200)
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.PENDING)
        self.assertFalse(RSVPChangeLog.objects.exists())

    def test_meta_reply_requires_matching_sender_and_recorded_recipient(self):
        payload = self.reply(f"RSVP_YES|{self.invitation.pk}", "meta-wrong-sender")
        payload["entry"][0]["changes"][0]["value"]["messages"][0]["from"] = "255700003999"
        self.assertEqual(self.webhook(payload).status_code, 200)
        self.notification.recipient = "255700003999"
        self.notification.save(update_fields=["recipient"])
        self.assertEqual(self.webhook(self.reply(f"RSVP_YES|{self.invitation.pk}", "meta-wrong-recipient")).status_code, 200)
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.PENDING)
        self.assertFalse(RSVPChangeLog.objects.exists())

    def test_meta_reply_context_matches_original_outbound_message_when_supplied(self):
        payload = self.reply(f"RSVP_YES|{self.invitation.pk}", "meta-context")
        message = payload["entry"][0]["changes"][0]["value"]["messages"][0]
        message["context"] = {"id": "wamid.unrelated"}
        self.assertEqual(self.webhook(payload).status_code, 200)
        self.assertFalse(RSVPChangeLog.objects.exists())
        message["context"] = {"id": self.notification.provider_message_id}
        self.assertEqual(self.webhook(payload).status_code, 200)
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.ACCEPTED)

    @override_settings(WHATSAPP_SEND_RSVP_CONFIRMATION=True)
    @patch("events_app.whatsapp.send_rsvp_confirmation", return_value="wamid.confirmation")
    def test_legacy_meta_confirmation_is_sent_once_after_reply_in_combined_mode(self, confirmation):
        Invitation.objects.filter(pk=self.invitation.pk).update(channel="all")
        payload = self.reply(f"RSVP_YES|{self.invitation.pk}", "meta-confirm-once")
        self.assertEqual(self.webhook(payload).status_code, 200)
        self.assertEqual(self.webhook(payload).status_code, 200)
        confirmation.assert_called_once_with(self.guest.phone)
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
