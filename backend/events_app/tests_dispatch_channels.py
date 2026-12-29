from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from .lifecycle import EVENT_TIMEZONE
from .models import (
    CardGenerationSnapshot, Event, Guest, Invitation, InvitationDelivery,
    NotificationLog, RSVPChangeLog,
)
from .sms import SMSError


DISPATCH_SETTINGS = {
    "PRODUCTION": False,
    "NEXTSMS_ACCESS_TOKEN": "test-nextsms-token",
    "NEXTSMS_USERNAME": "test-nextsms-user", "NEXTSMS_PASSWORD": "test-nextsms-password",
    "NEXTSMS_BASE_URL": "https://messaging-service.co.tz", "NEXTSMS_SENDER_ID": "APEXKADI",
    "NEXTSMS_TEST_MODE": False, "NEXTSMS_MAX_SEGMENTS": 6,
    "NEXTSMS_WHATSAPP_ACCOUNT": "test-whatsapp-account",
    "WHATSAPP_TEMPLATE_NAME": "test-image-invitation",
    "NEXTSMS_WEBHOOK_VERIFY_TOKEN": "test-rsvp-token",
    "EMAIL_BACKEND": "django.core.mail.backends.locmem.EmailBackend",
    "DEFAULT_FROM_EMAIL": "APEXKADI <invitations@example.com>",
}


@override_settings(**DISPATCH_SETTINGS)
class InvitationChannelDispatchTests(APITestCase):
    def setUp(self):
        self.owner = get_user_model().objects.create_user(
            email="channel-owner@example.com", full_name="Invitation Host",
            phone_number="255700008301", password="test-password",
        )
        self.client.force_authenticate(self.owner)
        today = timezone.now().astimezone(EVENT_TIMEZONE).date()
        self.event = Event.objects.create(
            owner=self.owner, title="Amina and Juma", event_type="wedding",
            host_family_name="Familia ya Juma", venue="Garden Hall",
            event_date=today + timedelta(days=20), rsvp_deadline=today + timedelta(days=10),
            rsvp_reply_phone="0712345678", status=Event.Status.ACTIVE,
        )
        self.snapshot = CardGenerationSnapshot.objects.create(
            event=self.event, template=None,
            event_data={
                "title": self.event.title, "event_date": self.event.event_date.isoformat(),
                "venue": self.event.venue, "rsvp_reply_phone": self.event.rsvp_reply_phone,
                "rsvp_deadline": self.event.rsvp_deadline.isoformat(),
            },
            template_data={"layout": "centered"},
        )
        self.card_count = 0
        self.invitation = self.create_card()
        self.url = f"/api/events/{self.event.pk}/invitations/dispatch/"
        # Patch the actual transport functions used by dispatch, retaining real
        # request validation, recipient preparation, claims and database logs.
        self.sms = patch("events_app.sms.send_sms", return_value="sms-provider-id").start()
        self.whatsapp = patch("events_app.whatsapp.send_invitation_template", return_value="wa-provider-id").start()
        self.email = patch("events_app.invitation_email.send_invitation_email", return_value="<email-id@example.com>").start()
        self.addCleanup(patch.stopall)

    def create_card(self):
        self.card_count += 1
        guest = Guest.objects.create(
            event=self.event, full_name=f"Guest {self.card_count}",
            phone="0712345678", email=f"guest{self.card_count}@example.com",
        )
        return Invitation.objects.create(
            event=self.event, guest=guest, guest_name=guest.full_name, guest_phone=guest.phone,
            invitation_code=f"{self.card_count:04d}", qr_data=f"CARD-CHANNEL-{self.card_count}",
            template_id="saved-design", channel="sms", package="standard",
            card_generation=self.snapshot,
            guest_snapshot={"full_name": guest.full_name, "email": guest.email},
        )

    def send(self, mode, invitation=None):
        response = self.client.post(self.url, {
            "invitation_ids": [(invitation or self.invitation).pk], "channel": mode,
        }, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        return response

    def states(self, invitation=None):
        return dict(InvitationDelivery.objects.filter(
            invitation=invitation or self.invitation,
        ).values_list("channel", "status"))

    def channel_results(self, response):
        return {item["channel"]: item for item in response.data["results"][0]["channels"]}

    def test_expired_login_is_rejected_before_any_channel_claim(self):
        token = AccessToken.for_user(self.owner)
        token.set_exp(lifetime=-timedelta(seconds=1))
        self.client.force_authenticate(user=None)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")

        response = self.client.post(self.url, {
            "invitation_ids": [self.invitation.pk], "channel": "all",
        }, format="json")

        self.assertEqual(response.status_code, 401)
        self.invitation.refresh_from_db()
        self.assertEqual(self.invitation.status, "draft")
        self.assertFalse(InvitationDelivery.objects.exists())
        self.assertFalse(NotificationLog.objects.exists())
        for sender in (self.sms, self.whatsapp, self.email):
            sender.assert_not_called()

    def test_each_single_combined_mode_and_legacy_alias_dispatches_its_requested_channels(self):
        modes = {
            "sms": ("sms",), "whatsapp": ("whatsapp",), "email": ("email",),
            "sms_whatsapp": ("sms", "whatsapp"),
            "all": ("sms", "whatsapp", "email"),
            "sms_whatsapp_email": ("sms", "whatsapp", "email"),
        }
        senders = {"sms": self.sms, "whatsapp": self.whatsapp, "email": self.email}
        for mode, expected in modes.items():
            with self.subTest(mode=mode):
                invitation = self.create_card()
                for sender in senders.values():
                    sender.reset_mock()
                response = self.send(mode, invitation)
                normalized = "all" if mode == "sms_whatsapp_email" else mode
                self.assertEqual(response.data["channel"], normalized)
                self.assertEqual(response.data["sent_count"], 1)
                self.assertEqual(response.data["partial_count"], 0)
                self.assertEqual(response.data["results"][0]["status"], "sent")
                self.assertEqual(set(self.channel_results(response)), set(expected))
                states = self.states(invitation)
                self.assertEqual({channel: states[channel] for channel in expected}, dict.fromkeys(expected, "sent"))
                self.assertTrue(all(state == "draft" for channel, state in states.items() if channel not in expected))
                self.assertEqual(set(invitation.notification_logs.values_list("channel", flat=True)), set(expected))
                for channel, sender in senders.items():
                    self.assertEqual(sender.call_count, int(channel in expected), channel)
                if "sms" in expected:
                    self.assertEqual(self.sms.call_args.args[0], "255712345678")
                if "email" in expected:
                    self.assertEqual(self.email.call_args.kwargs["recipient"], invitation.guest.email)
                invitation.refresh_from_db()
                self.assertEqual(invitation.channel, normalized)
                invitation.guest.refresh_from_db()
                self.assertEqual(invitation.guest.invitation_status, Guest.InvitationStatus.SENT)

    def test_sms_then_whatsapp_has_independent_claims_and_preserves_sms_delivery(self):
        self.send("sms")
        self.assertEqual(self.states(), {"sms": "sent"})
        self.send("whatsapp")
        self.assertEqual(self.states(), {"sms": "sent", "whatsapp": "sent"})
        repeated_sms = self.send("sms")
        self.assertEqual(repeated_sms.data["results"][0]["status"], "skipped")
        self.sms.assert_called_once()
        self.whatsapp.assert_called_once()
        self.email.assert_not_called()
        self.assertEqual(NotificationLog.objects.count(), 2)

    def test_repeated_all_skips_every_successful_channel_without_another_attempt(self):
        self.send("all")
        response = self.send("all")
        self.assertEqual(response.data["sent_count"], 0)
        self.assertEqual(response.data["partial_count"], 0)
        self.assertEqual(response.data["results"][0]["status"], "skipped")
        for result in self.channel_results(response).values():
            self.assertEqual(result["status"], "skipped")
            self.assertEqual(result["delivery_status"], "sent")
        self.sms.assert_called_once()
        self.whatsapp.assert_called_once()
        self.email.assert_called_once()
        self.assertEqual(NotificationLog.objects.count(), 3)

    def test_partial_failure_retries_only_failed_whatsapp_channel(self):
        self.whatsapp.side_effect = SMSError("WhatsApp rejected the request")
        first = self.send("all")
        self.assertEqual(first.data["sent_count"], 0)
        self.assertEqual(first.data["partial_count"], 1)
        self.assertEqual(first.data["results"][0]["status"], "partial")
        self.assertEqual(self.states(), {"sms": "sent", "whatsapp": "failed", "email": "sent"})
        self.whatsapp.side_effect = None
        retried = self.send("all")
        self.assertEqual(retried.data["sent_count"], 1)
        self.assertEqual(retried.data["results"][0]["status"], "sent")
        outcomes = {channel: item["status"] for channel, item in self.channel_results(retried).items()}
        self.assertEqual(outcomes, {"sms": "skipped", "whatsapp": "sent", "email": "skipped"})
        self.assertEqual(self.states(), dict.fromkeys(("sms", "whatsapp", "email"), "sent"))
        self.assertEqual(self.sms.call_count, 1)
        self.assertEqual(self.whatsapp.call_count, 2)
        self.assertEqual(self.email.call_count, 1)
        self.assertEqual(list(NotificationLog.objects.filter(channel="whatsapp").order_by("pk").values_list("status", flat=True)), ["failed", "sent"])
        self.assertEqual(NotificationLog.objects.count(), 4)

    def test_uncertain_whatsapp_send_blocks_only_whatsapp_and_does_not_retry(self):
        self.whatsapp.side_effect = SMSError("Timed out after submission", uncertain=True)
        first = self.send("all")
        self.assertEqual(first.data["results"][0]["status"], "partial")
        self.assertEqual(self.states(), {"sms": "sent", "whatsapp": "unknown", "email": "sent"})
        repeated = self.send("all")
        self.assertEqual(repeated.data["sent_count"], 0)
        self.assertEqual(repeated.data["partial_count"], 1)
        self.assertEqual(repeated.data["results"][0]["status"], "partial")
        self.assertEqual(self.channel_results(repeated)["whatsapp"]["status"], "skipped")
        self.assertEqual(self.channel_results(repeated)["whatsapp"]["delivery_status"], "unknown")
        self.assertIn("Timed out", self.channel_results(repeated)["whatsapp"]["error"])
        self.sms.assert_called_once()
        self.whatsapp.assert_called_once()
        self.email.assert_called_once()
        self.assertEqual(NotificationLog.objects.count(), 3)

    def test_missing_email_is_partial_and_never_creates_a_successful_email_attempt(self):
        self.invitation.guest.email = ""
        self.invitation.guest.save(update_fields=["email"])
        response = self.send("all")
        self.assertEqual(response.data["sent_count"], 0)
        self.assertEqual(response.data["partial_count"], 1)
        self.assertEqual(response.data["results"][0]["status"], "partial")
        self.assertEqual(self.states(), {"sms": "sent", "whatsapp": "sent", "email": "failed"})
        self.assertTrue(self.channel_results(response)["email"]["error"])
        self.email.assert_not_called()
        self.assertFalse(NotificationLog.objects.filter(channel="email").exists())
        self.sms.assert_called_once()
        self.whatsapp.assert_called_once()

    def test_invalid_phone_does_not_prevent_email_delivery(self):
        self.invitation.guest_phone = "invalid-phone"
        self.invitation.save(update_fields=["guest_phone"])
        response = self.send("all")
        self.assertEqual(response.data["results"][0]["status"], "partial")
        self.assertEqual(self.states(), {"sms": "failed", "whatsapp": "failed", "email": "sent"})
        self.sms.assert_not_called()
        self.whatsapp.assert_not_called()
        self.email.assert_called_once()
        self.assertEqual(list(NotificationLog.objects.values_list("channel", flat=True)), ["email"])

    def test_invalid_current_email_does_not_prevent_phone_channels(self):
        self.invitation.guest.email = "invalid-email"
        self.invitation.guest.save(update_fields=["email"])
        response = self.send("all")
        self.assertEqual(response.data["results"][0]["status"], "partial")
        self.assertEqual(self.states(), {"sms": "sent", "whatsapp": "sent", "email": "failed"})
        self.email.assert_not_called()
        self.sms.assert_called_once()
        self.whatsapp.assert_called_once()

    def test_corrected_guest_email_is_used_without_regenerating_the_saved_card(self):
        original_snapshot = dict(self.invitation.guest_snapshot)
        generation_id = self.invitation.card_generation_id
        qr_data = self.invitation.qr_data
        edited = self.client.patch(
            f"/api/events/{self.event.pk}/guests/{self.invitation.guest_id}/",
            {"full_name": self.invitation.guest.full_name, "email": "corrected@example.com"}, format="json",
        )
        self.assertEqual(edited.status_code, 200, edited.data)
        response = self.send("email")
        self.assertEqual(response.data["results"][0]["status"], "sent")
        self.assertEqual(self.email.call_args.kwargs["recipient"], "corrected@example.com")
        self.assertEqual(NotificationLog.objects.get(channel="email").recipient, "corrected@example.com")
        self.invitation.refresh_from_db()
        self.assertEqual(self.invitation.guest_snapshot, original_snapshot)
        self.assertEqual(self.invitation.card_generation_id, generation_id)
        self.assertEqual(self.invitation.qr_data, qr_data)

    def test_cleared_guest_email_does_not_fall_back_to_contact_in_old_card_snapshot(self):
        original_snapshot = dict(self.invitation.guest_snapshot)
        self.assertTrue(original_snapshot["email"])
        edited = self.client.patch(
            f"/api/events/{self.event.pk}/guests/{self.invitation.guest_id}/",
            {"full_name": self.invitation.guest.full_name, "email": ""}, format="json",
        )
        self.assertEqual(edited.status_code, 200, edited.data)
        response = self.send("email")
        self.assertEqual(response.data["results"][0]["status"], "failed")
        self.email.assert_not_called()
        self.assertFalse(NotificationLog.objects.exists())
        self.assertEqual(self.states()["email"], "failed")
        self.invitation.refresh_from_db()
        self.assertEqual(self.invitation.guest_snapshot, original_snapshot)

    @override_settings(NEXTSMS_WHATSAPP_ACCOUNT="")
    def test_missing_whatsapp_config_keeps_combined_sms_and_email_usable(self):
        response = self.send("all")
        self.assertEqual(response.data["results"][0]["status"], "partial")
        self.assertEqual(self.states(), {"sms": "sent", "whatsapp": "failed", "email": "sent"})
        self.assertIn("NEXTSMS_WHATSAPP_ACCOUNT", self.channel_results(response)["whatsapp"]["error"])
        self.assertFalse(NotificationLog.objects.filter(channel="whatsapp").exists())
        self.whatsapp.assert_not_called()
        self.sms.assert_called_once()
        self.email.assert_called_once()

    def test_single_channel_missing_config_returns_503_without_claiming_or_attempting(self):
        cases = (
            ("sms", {"NEXTSMS_ACCESS_TOKEN": "", "NEXTSMS_USERNAME": "", "NEXTSMS_PASSWORD": ""}),
            ("whatsapp", {"NEXTSMS_WHATSAPP_ACCOUNT": ""}),
            ("email", {"DEFAULT_FROM_EMAIL": ""}),
        )
        for mode, configuration in cases:
            with self.subTest(mode=mode), override_settings(**configuration):
                response = self.client.post(self.url, {
                    "invitation_ids": [self.invitation.pk], "channel": mode,
                }, format="json")
                self.assertEqual(response.status_code, 503, response.data)
        self.assertFalse(InvitationDelivery.objects.exists())
        self.assertFalse(NotificationLog.objects.exists())
        self.invitation.refresh_from_db()
        self.assertEqual(self.invitation.status, "draft")
        self.sms.assert_not_called()
        self.whatsapp.assert_not_called()
        self.email.assert_not_called()

    def test_whatsapp_rsvp_survives_all_mode_and_a_later_email_retry(self):
        self.email.side_effect = SMSError("Email address temporarily rejected")
        self.assertEqual(self.send("all").data["results"][0]["status"], "partial")
        self.invitation.refresh_from_db()
        self.assertEqual(self.invitation.channel, "all")
        callback_url = "/api/whatsapp/nextsms/webhook/"

        def reply(answer):
            response = self.client.post(callback_url, {
                "token": DISPATCH_SETTINGS["NEXTSMS_WEBHOOK_VERIFY_TOKEN"],
                "messageId": "wa-provider-id", "payload": f"RSVP_{answer}|{self.invitation.pk}",
                "response": "Nitahudhuria" if answer == "YES" else "Sitahudhuria",
            }, format="json")
            self.assertEqual(response.status_code, 200, response.content)

        reply("YES")
        self.invitation.refresh_from_db()
        self.invitation.guest.refresh_from_db()
        self.assertEqual(self.invitation.rsvp_status, Guest.RSVPStatus.ACCEPTED)
        self.assertEqual(self.invitation.guest.rsvp_status, Guest.RSVPStatus.ACCEPTED)
        self.email.side_effect = None
        self.assertEqual(self.send("email").data["results"][0]["status"], "sent")
        self.invitation.refresh_from_db()
        self.assertEqual(self.invitation.channel, "email")
        reply("NO")
        self.invitation.refresh_from_db()
        self.invitation.guest.refresh_from_db()
        self.assertEqual(self.invitation.rsvp_status, Guest.RSVPStatus.DECLINED)
        self.assertEqual(self.invitation.guest.rsvp_status, Guest.RSVPStatus.DECLINED)
        self.assertEqual(RSVPChangeLog.objects.count(), 2)
        self.assertEqual(self.states(), dict.fromkeys(("sms", "whatsapp", "email"), "sent"))
        self.whatsapp.assert_called_once()
        self.assertEqual(self.email.call_count, 2)

    def test_legacy_sent_channel_remains_blocked_after_sending_another_channel(self):
        self.invitation.status, self.invitation.channel = "sent", "whatsapp"
        self.invitation.save(update_fields=["status", "channel"])
        self.assertFalse(InvitationDelivery.objects.exists())
        self.assertFalse(NotificationLog.objects.exists())
        # A historical single-channel send must survive the new SMS request
        # changing the aggregate channel field before WhatsApp is requested.
        self.assertEqual(self.send("sms").data["results"][0]["status"], "sent")
        repeated = self.send("whatsapp")
        self.assertEqual(repeated.data["results"][0]["status"], "skipped")
        self.assertEqual(self.states(), {"sms": "sent", "whatsapp": "sent"})
        self.sms.assert_called_once()
        self.whatsapp.assert_not_called()
        self.email.assert_not_called()

    def test_invitation_serializer_exposes_independent_delivery_statuses(self):
        self.whatsapp.side_effect = SMSError("Delivery unconfirmed", uncertain=True)
        self.email.side_effect = SMSError("Email rejected")
        self.send("all")
        expected = {"sms": "sent", "whatsapp": "unknown", "email": "failed"}
        response = self.client.get(f"/api/events/{self.event.pk}/invitations/{self.invitation.pk}/")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["delivery_statuses"], expected)
        listing = self.client.get(f"/api/events/{self.event.pk}/invitations/")
        self.assertEqual(listing.status_code, 200, listing.data)
        self.assertEqual(listing.data[0]["delivery_statuses"], expected)
