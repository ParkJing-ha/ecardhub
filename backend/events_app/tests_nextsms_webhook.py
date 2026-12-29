import json
from datetime import timedelta

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from .lifecycle import EVENT_TIMEZONE
from .models import Event, Guest, Invitation, InvitationDelivery, NotificationLog, RSVPChangeLog
from .rsvp_confirmation import CHANNEL, process_confirmations
from .sms import SMSError


@override_settings(NEXTSMS_WEBHOOK_VERIFY_TOKEN="nextsms-callback-test-secret")
class NextSMSWhatsAppWebhookTests(TestCase):
    url = "/api/whatsapp/nextsms/webhook/"
    provider_id = "7391827364512378881"

    def setUp(self):
        self.owner = get_user_model().objects.create_user(
            email="nextsms-rsvp@example.com", full_name="Host",
            phone_number="255700009001", password="test-password",
        )
        today = timezone.now().astimezone(EVENT_TIMEZONE).date()
        self.event = Event.objects.create(
            owner=self.owner, title="Invitation", event_type="wedding",
            event_date=today + timedelta(days=10), venue="Hall",
            rsvp_deadline=today + timedelta(days=5), status=Event.Status.ACTIVE,
        )
        self.guest = Guest.objects.create(
            event=self.event, full_name="Asha", phone="0712345678",
        )
        self.invitation = Invitation.objects.create(
            event=self.event, guest=self.guest, guest_name="Asha",
            guest_phone="0712345678", invitation_code="0001", qr_data="NEXTSMS-1",
            template_id="image-invitation", channel="whatsapp", package="standard",
            status="sent",
        )
        self.notification = NotificationLog.objects.create(
            invitation=self.invitation, event=self.event, guest=self.guest,
            channel="whatsapp", status="sent", recipient="255712345678",
            provider_message_id=self.provider_id,
        )
        self.delivery = InvitationDelivery.objects.create(
            invitation=self.invitation, channel="whatsapp", status="sent",
            notification=self.notification,
        )

    def reply(self, answer="YES", **values):
        return {
            "token": "nextsms-callback-test-secret", "messageId": self.provider_id,
            "response": "Nitahudhuria" if answer == "YES" else "Sitahudhuria",
            "payload": f"RSVP_{answer}|{self.invitation.pk}",
            "text": "Nitahudhuria" if answer == "YES" else "Sitahudhuria",
            **values,
        }

    def post(self, payload):
        return self.client.post(self.url, json.dumps(payload), content_type="application/json")

    def assert_pending(self):
        self.guest.refresh_from_db()
        self.invitation.refresh_from_db()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.PENDING)
        self.assertEqual(self.invitation.rsvp_status, Guest.RSVPStatus.PENDING)
        self.assertFalse(RSVPChangeLog.objects.exists())

    def prepare_in_flight_send(self, status):
        self.invitation.status = status
        self.invitation.save(update_fields=["status"])
        self.notification.status = status
        self.notification.provider_message_id = ""
        self.notification.error = "Delivery could not be confirmed" if status == "unknown" else ""
        self.notification.save(update_fields=["status", "provider_message_id", "error"])
        self.delivery.status = status
        self.delivery.notification = self.notification
        self.delivery.save(update_fields=["status", "notification", "updated_at"])

    def assert_callback_confirmed_delivery(self):
        self.notification.refresh_from_db()
        self.invitation.refresh_from_db()
        self.guest.refresh_from_db()
        self.delivery.refresh_from_db()
        self.assertEqual(self.notification.provider_message_id, self.provider_id)
        self.assertEqual(self.notification.status, "sent")
        self.assertEqual(self.notification.error, "")
        self.assertEqual(self.invitation.status, "sent")
        self.assertEqual(self.guest.invitation_status, Guest.InvitationStatus.SENT)
        self.assertEqual(self.delivery.status, "sent")
        self.assertEqual(self.delivery.notification_id, self.notification.pk)

    @override_settings(NEXTSMS_RSVP_CONFIRMATION_TEMPLATE="rsvp confirmation", NEXTSMS_TEST_MODE=False)
    @patch("events_app.rsvp_confirmation.send_nextsms_rsvp_confirmation", return_value="confirmation-123")
    def test_rsvp_confirmation_is_queued_once_and_both_buttons_share_it(self, sender):
        self.event.rsvp_reply_phone = "0755000012"
        self.event.save(update_fields=["rsvp_reply_phone"])
        for answer in ("NO", "NO", "YES", "YES", "NO"):
            self.assertEqual(self.post(self.reply(answer)).status_code, 200)
        sender.assert_not_called()
        log = NotificationLog.objects.get(channel=CHANNEL)
        self.assertEqual(log.status, "queued")
        self.assertEqual(log.recipient, "255712345678")
        self.assertIn("0755000012", log.message)
        self.assertEqual(process_confirmations(), 1)
        self.assertEqual(process_confirmations(), 0)
        log.refresh_from_db()
        self.assertEqual(log.status, "sent")
        self.assertEqual(log.provider_message_id, "confirmation-123")
        sender.assert_called_once_with("255712345678", "0755000012", log.pk)
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.DECLINED)
        self.assertEqual(RSVPChangeLog.objects.count(), 3)

    @override_settings(NEXTSMS_RSVP_CONFIRMATION_TEMPLATE="rsvp confirmation", NEXTSMS_TEST_MODE=False)
    @patch("events_app.rsvp_confirmation.send_nextsms_rsvp_confirmation", return_value="confirmation-456")
    def test_yes_first_uses_same_confirmation_and_latest_event_contact(self, sender):
        self.event.rsvp_reply_phone = "0755000012"
        self.event.save(update_fields=["rsvp_reply_phone"])
        self.assertEqual(self.post(self.reply("YES")).status_code, 200)
        self.event.rsvp_reply_phone = "0755000013"
        self.event.save(update_fields=["rsvp_reply_phone"])
        self.assertEqual(process_confirmations(), 1)
        log = NotificationLog.objects.get(channel=CHANNEL)
        sender.assert_called_once_with("255712345678", "0755000013", log.pk)
        self.assertIn("0755000013", log.message)

    @override_settings(NEXTSMS_RSVP_CONFIRMATION_TEMPLATE="rsvp confirmation", NEXTSMS_TEST_MODE=False)
    def test_missing_event_contact_does_not_break_rsvp(self):
        self.assertEqual(self.post(self.reply("YES")).status_code, 200)
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.ACCEPTED)
        self.assertFalse(NotificationLog.objects.filter(channel=CHANNEL).exists())

    @override_settings(NEXTSMS_RSVP_CONFIRMATION_TEMPLATE="", NEXTSMS_TEST_MODE=False)
    def test_unconfigured_confirmation_never_queues(self):
        self.event.rsvp_reply_phone = "0755000012"
        self.event.save(update_fields=["rsvp_reply_phone"])
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assertFalse(NotificationLog.objects.filter(channel=CHANNEL).exists())
        self.assertEqual(process_confirmations(), 0)

    @override_settings(NEXTSMS_RSVP_CONFIRMATION_TEMPLATE="rsvp confirmation", NEXTSMS_TEST_MODE=True)
    def test_test_mode_never_queues_or_sends_paid_confirmation(self):
        self.event.rsvp_reply_phone = "0755000012"
        self.event.save(update_fields=["rsvp_reply_phone"])
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assertFalse(NotificationLog.objects.filter(channel=CHANNEL).exists())
        self.assertEqual(process_confirmations(), 0)

    @override_settings(NEXTSMS_RSVP_CONFIRMATION_TEMPLATE="rsvp confirmation", NEXTSMS_TEST_MODE=False)
    @patch("events_app.rsvp_confirmation.send_nextsms_rsvp_confirmation",
           side_effect=SMSError("Delivery uncertain", uncertain=True))
    def test_uncertain_confirmation_is_not_retried(self, sender):
        self.event.rsvp_reply_phone = "0755000012"
        self.event.save(update_fields=["rsvp_reply_phone"])
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assertEqual(process_confirmations(), 1)
        self.assertEqual(process_confirmations(), 0)
        self.assertEqual(self.post(self.reply("NO")).status_code, 200)
        self.assertEqual(process_confirmations(), 0)
        self.assertEqual(NotificationLog.objects.get(channel=CHANNEL).status, "unknown")
        sender.assert_called_once()

    @override_settings(NEXTSMS_RSVP_CONFIRMATION_TEMPLATE="rsvp confirmation", NEXTSMS_TEST_MODE=False)
    @patch("events_app.rsvp_confirmation.send_nextsms_rsvp_confirmation")
    def test_unauthorized_callback_never_queues_confirmation(self, sender):
        self.event.rsvp_reply_phone = "0755000012"
        self.event.save(update_fields=["rsvp_reply_phone"])
        self.assertEqual(self.post(self.reply(token="wrong")).status_code, 401)
        self.assertEqual(process_confirmations(), 0)
        sender.assert_not_called()

    def test_documented_reply_without_sender_updates_guest_and_invitation(self):
        result = self.post(self.reply())
        self.assertEqual(result.status_code, 200)
        self.guest.refresh_from_db()
        self.invitation.refresh_from_db()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.ACCEPTED)
        self.assertEqual(self.invitation.rsvp_status, Guest.RSVPStatus.ACCEPTED)
        self.assertEqual(self.guest.rsvp_source, Guest.RSVPSource.WHATSAPP)
        self.assertEqual(self.invitation.rsvp_source, Guest.RSVPSource.WHATSAPP)
        self.assertEqual(self.guest.rsvp_updated_at, self.invitation.rsvp_updated_at)
        self.assertIsNotNone(self.guest.rsvp_date)
        audit = RSVPChangeLog.objects.get()
        self.assertEqual(audit.old_status, Guest.RSVPStatus.PENDING)
        self.assertEqual(audit.new_status, Guest.RSVPStatus.ACCEPTED)
        self.assertEqual(audit.invitation, self.invitation)
        self.assertIsNone(audit.actor)
        self.assertTrue(audit.external_event_id.startswith(f"nextsms:{self.notification.pk}:"))

    def test_duplicate_answer_is_idempotent_and_guest_can_change_back(self):
        for answer in ("YES", "YES", "NO", "NO", "YES", "YES"):
            self.assertEqual(self.post(self.reply(answer)).status_code, 200)
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.ACCEPTED)
        changes = RSVPChangeLog.objects.filter(guest=self.guest).order_by("pk")
        self.assertEqual(list(changes.values_list("new_status", flat=True)), [
            Guest.RSVPStatus.ACCEPTED, Guest.RSVPStatus.DECLINED, Guest.RSVPStatus.ACCEPTED,
        ])
        self.assertEqual(changes.values("external_event_id").distinct().count(), 3)

    def test_large_numeric_message_id_preserves_exact_correlation(self):
        self.assertEqual(self.post(self.reply(messageId=int(self.provider_id))).status_code, 200)
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.ACCEPTED)

    def test_missing_wrong_and_non_ascii_verify_token_rejected(self):
        for token in (None, "", "wrong", "🔐", "\ud800", 123, {}, []):
            with self.subTest(token=token):
                self.assertEqual(self.post(self.reply(token=token)).status_code, 401)
        self.assert_pending()

    @override_settings(NEXTSMS_WEBHOOK_VERIFY_TOKEN="")
    def test_unconfigured_callback_is_closed(self):
        self.assertEqual(self.post(self.reply()).status_code, 503)
        self.assert_pending()

    def test_only_post_json_objects_are_accepted(self):
        self.assertEqual(self.client.get(self.url).status_code, 405)
        self.assertEqual(self.client.post(self.url, "{", content_type="application/json").status_code, 400)
        for value in ([], None, "token"):
            self.assertEqual(self.post(value).status_code, 401)
        self.assert_pending()

    def test_probe_and_delivery_status_are_acknowledged_without_rsvp(self):
        probe = {"token": "nextsms-callback-test-secret"}
        self.assertEqual(self.post(probe).status_code, 200)
        for state in ("SENT", "DELIVERED", "READ", "FAILED"):
            self.assertEqual(self.post({
                **probe, "messageId": self.provider_id, "status": state, "id": "73",
            }).status_code, 200)
        self.assert_pending()
        self.notification.refresh_from_db()
        self.assertEqual(self.notification.status, "sent")

    def test_payload_alone_cannot_target_another_invitation(self):
        guest = Guest.objects.create(event=self.event, full_name="Other", phone="0754000111")
        other = Invitation.objects.create(
            event=self.event, guest=guest, guest_name="Other", guest_phone=guest.phone,
            invitation_code="0002", qr_data="NEXTSMS-2", template_id="image-invitation",
            channel="whatsapp", package="standard",
        )
        self.assertEqual(self.post(self.reply(payload=f"RSVP_YES|{other.pk}")).status_code, 200)
        self.assert_pending()
        guest.refresh_from_db()
        self.assertEqual(guest.rsvp_status, Guest.RSVPStatus.PENDING)

    def test_unknown_or_invalid_message_ids_do_not_change_rsvp(self):
        for value in (None, "", "unknown", "\ud800", "\0", True, 1.5, [], {}, "x" * 256):
            with self.subTest(message_id=value):
                self.assertEqual(self.post(self.reply(messageId=value)).status_code, 200)
        self.assert_pending()

    def test_unsupported_or_malformed_reply_does_not_change_rsvp(self):
        for value in (None, "", "Nitahudhuria", "RSVP_MAYBE|1", "RSVP_YES|-1", "RSVP_YES|" + "9" * 100, [], {}, "x" * 129):
            with self.subTest(payload=value):
                self.assertEqual(self.post(self.reply(payload=value)).status_code, 200)
        self.assert_pending()

    def test_ambiguous_provider_message_id_does_not_change_rsvp(self):
        NotificationLog.objects.create(
            invitation=self.invitation, event=self.event, guest=self.guest,
            channel="whatsapp", status="sent", recipient="255712345678",
            provider_message_id=self.provider_id,
        )
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assert_pending()

    def test_sms_notification_is_not_a_valid_whatsapp_target(self):
        self.notification.channel = "sms"
        self.notification.save(update_fields=["channel"])
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assert_pending()

    def test_recorded_recipient_must_match_invitation(self):
        for value in ("255754000111", "invalid"):
            self.notification.recipient = value
            self.notification.save(update_fields=["recipient"])
            self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assert_pending()

    def test_inactive_and_past_events_acknowledge_without_accepting_rsvp(self):
        for state in (Event.Status.DRAFT, Event.Status.COMPLETED, Event.Status.EXPIRED):
            self.event.status = state
            self.event.save(update_fields=["status"])
            self.assertEqual(self.post(self.reply()).status_code, 200)
            self.assert_pending()
        self.event.status = Event.Status.ACTIVE
        self.event.event_date = timezone.now().astimezone(EVENT_TIMEZONE).date() - timedelta(days=1)
        self.event.save(update_fields=["status", "event_date"])
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assert_pending()
        self.event.refresh_from_db()
        self.assertEqual(self.event.status, Event.Status.COMPLETED)

    def test_closed_rsvp_deadline_acknowledges_without_accepting_rsvp(self):
        self.event.rsvp_deadline = timezone.now().astimezone(EVENT_TIMEZONE).date() - timedelta(days=1)
        self.event.save(update_fields=["rsvp_deadline"])
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assert_pending()

    def test_nextsms_callback_auth_does_not_require_browser_csrf(self):
        result = Client(enforce_csrf_checks=True).post(
            self.url, json.dumps(self.reply()), content_type="application/json",
        )
        self.assertEqual(result.status_code, 200)
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.ACCEPTED)

    def test_unknown_send_is_recovered_by_authenticated_button_reply(self):
        self.prepare_in_flight_send("unknown")
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assert_callback_confirmed_delivery()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.ACCEPTED)
        self.assertEqual(RSVPChangeLog.objects.count(), 1)
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assertEqual(RSVPChangeLog.objects.count(), 1)

    def test_early_reply_binds_message_id_before_send_response_is_persisted(self):
        self.prepare_in_flight_send("sending")
        self.assertEqual(self.post(self.reply("NO")).status_code, 200)
        self.assert_callback_confirmed_delivery()
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.DECLINED)

    def test_equal_rsvp_answer_still_confirms_unknown_delivery_without_new_audit(self):
        self.prepare_in_flight_send("unknown")
        Guest.objects.filter(pk=self.guest.pk).update(rsvp_status=Guest.RSVPStatus.ACCEPTED)
        Invitation.objects.filter(pk=self.invitation.pk).update(rsvp_status=Guest.RSVPStatus.ACCEPTED)
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assert_callback_confirmed_delivery()
        self.assertFalse(RSVPChangeLog.objects.exists())

    def test_ambiguous_in_flight_sends_are_not_bound_to_callback(self):
        self.prepare_in_flight_send("sending")
        NotificationLog.objects.create(
            invitation=self.invitation, event=self.event, guest=self.guest,
            channel="whatsapp", status="unknown", recipient="255712345678",
            provider_message_id="",
        )
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assert_pending()
        self.assertFalse(NotificationLog.objects.exclude(provider_message_id="").exists())

    def test_provider_id_cannot_be_bound_when_it_belongs_to_other_invitation(self):
        self.prepare_in_flight_send("sending")
        other_guest = Guest.objects.create(event=self.event, full_name="Other", phone="0754000111")
        other_invitation = Invitation.objects.create(
            event=self.event, guest=other_guest, guest_name="Other", guest_phone=other_guest.phone,
            invitation_code="0002", qr_data="NEXTSMS-2", template_id="image-invitation",
            channel="whatsapp", package="standard", status="sent",
        )
        NotificationLog.objects.create(
            invitation=other_invitation, event=self.event, guest=other_guest,
            channel="whatsapp", status="sent", recipient="255754000111",
            provider_message_id=self.provider_id,
        )
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assert_pending()
        self.notification.refresh_from_db()
        self.assertEqual(self.notification.provider_message_id, "")

    def test_provider_id_cannot_be_rebound_from_other_channel(self):
        self.prepare_in_flight_send("unknown")
        NotificationLog.objects.create(
            invitation=self.invitation, event=self.event, guest=self.guest,
            channel="sms", status="sent", recipient="255712345678",
            provider_message_id=self.provider_id,
        )
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assert_pending()
        self.notification.refresh_from_db()
        self.assertEqual(self.notification.provider_message_id, "")

    def test_fallback_requires_both_send_and_whatsapp_delivery_to_be_in_flight(self):
        for log_status, delivery_status in (("failed", "unknown"), ("unknown", "draft"), ("sending", "sent")):
            with self.subTest(log_status=log_status, delivery_status=delivery_status):
                self.prepare_in_flight_send(log_status)
                InvitationDelivery.objects.filter(pk=self.delivery.pk).update(status=delivery_status)
                self.assertEqual(self.post(self.reply()).status_code, 200)
                self.assert_pending()
                self.notification.refresh_from_db()
                self.assertEqual(self.notification.provider_message_id, "")

    def test_fallback_requires_matching_recipient_and_authentication(self):
        self.prepare_in_flight_send("unknown")
        self.assertEqual(self.post(self.reply(token="wrong")).status_code, 401)
        self.notification.recipient = "255754000111"
        self.notification.save(update_fields=["recipient"])
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assert_pending()
        self.notification.refresh_from_db()
        self.assertEqual(self.notification.provider_message_id, "")

    def test_fallback_rejects_notification_with_mismatched_guest(self):
        self.prepare_in_flight_send("unknown")
        other_guest = Guest.objects.create(event=self.event, full_name="Other", phone="0754000111")
        self.notification.guest = other_guest
        self.notification.save(update_fields=["guest"])
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assert_pending()
        self.notification.refresh_from_db()
        self.assertEqual(self.notification.provider_message_id, "")

    def test_fallback_rejects_notification_with_mismatched_event(self):
        self.prepare_in_flight_send("unknown")
        other_event = Event.objects.create(
            owner=self.owner, title="Other", event_type="wedding",
            event_date=self.event.event_date, venue="Other hall", status=Event.Status.ACTIVE,
        )
        self.notification.event = other_event
        self.notification.save(update_fields=["event"])
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assert_pending()
        self.notification.refresh_from_db()
        self.assertEqual(self.notification.provider_message_id, "")

    def test_fallback_cannot_borrow_another_invitations_pending_send(self):
        self.prepare_in_flight_send("sending")
        other_guest = Guest.objects.create(event=self.event, full_name="Other", phone="0754000111")
        other_invitation = Invitation.objects.create(
            event=self.event, guest=other_guest, guest_name="Other", guest_phone=other_guest.phone,
            invitation_code="0002", qr_data="NEXTSMS-2", template_id="image-invitation",
            channel="whatsapp", package="standard", status="sending",
        )
        self.assertEqual(self.post(self.reply(payload=f"RSVP_YES|{other_invitation.pk}")).status_code, 200)
        self.assert_pending()
        self.notification.refresh_from_db()
        self.assertEqual(self.notification.provider_message_id, "")
        other_guest.refresh_from_db()
        self.assertEqual(other_guest.rsvp_status, Guest.RSVPStatus.PENDING)

    def test_known_reply_survives_combined_modes_and_later_other_channel_sends(self):
        sms = InvitationDelivery.objects.create(
            invitation=self.invitation, channel="sms", status="failed",
        )
        email = InvitationDelivery.objects.create(
            invitation=self.invitation, channel="email", status="sending",
        )
        for index, mode in enumerate(("sms_whatsapp", "all", "email", "sms")):
            with self.subTest(mode=mode):
                Invitation.objects.filter(pk=self.invitation.pk).update(channel=mode, status="unknown")
                answer = "YES" if index % 2 == 0 else "NO"
                self.assertEqual(self.post(self.reply(answer)).status_code, 200)
                self.assert_callback_confirmed_delivery()
                self.assertEqual(self.invitation.channel, mode)
                self.assertEqual(self.guest.rsvp_status, "accepted" if answer == "YES" else "declined")
                sms.refresh_from_db()
                email.refresh_from_db()
                self.assertEqual(sms.status, "failed")
                self.assertEqual(email.status, "sending")

    def test_unknown_whatsapp_send_recovers_when_other_channel_already_succeeded(self):
        self.prepare_in_flight_send("unknown")
        Invitation.objects.filter(pk=self.invitation.pk).update(channel="all", status="sent")
        email = InvitationDelivery.objects.create(
            invitation=self.invitation, channel="email", status="sent",
        )
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assert_callback_confirmed_delivery()
        self.assertEqual(self.invitation.channel, "all")
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.ACCEPTED)
        email.refresh_from_db()
        self.assertEqual(email.status, "sent")

    def test_fallback_requires_delivery_to_point_to_the_same_pending_attempt(self):
        self.prepare_in_flight_send("unknown")
        other_attempt = NotificationLog.objects.create(
            invitation=self.invitation, event=self.event, guest=self.guest,
            channel="whatsapp", status="failed", recipient="255712345678",
        )
        for pointer in (None, other_attempt.pk):
            with self.subTest(notification_id=pointer):
                InvitationDelivery.objects.filter(pk=self.delivery.pk).update(notification_id=pointer)
                self.assertEqual(self.post(self.reply()).status_code, 200)
                self.assert_pending()
                self.notification.refresh_from_db()
                self.assertEqual(self.notification.provider_message_id, "")

    def test_older_known_reply_confirms_delivery_while_new_attempt_is_in_flight(self):
        latest_attempt = NotificationLog.objects.create(
            invitation=self.invitation, event=self.event, guest=self.guest,
            channel="whatsapp", status="sending", recipient="255712345678",
        )
        InvitationDelivery.objects.filter(pk=self.delivery.pk).update(
            status="sending", notification=latest_attempt,
        )
        Invitation.objects.filter(pk=self.invitation.pk).update(channel="all", status="sending")
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assert_callback_confirmed_delivery()
        self.assertEqual(self.invitation.channel, "all")
        self.assertEqual(self.guest.rsvp_status, Guest.RSVPStatus.ACCEPTED)
        latest_attempt.refresh_from_db()
        self.assertEqual(latest_attempt.status, "sending")
        self.assertEqual(latest_attempt.provider_message_id, "")

    def test_known_legacy_log_can_repair_missing_delivery_in_any_mode(self):
        self.delivery.delete()
        Invitation.objects.filter(pk=self.invitation.pk).update(channel="email")
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.delivery = InvitationDelivery.objects.get(invitation=self.invitation, channel="whatsapp")
        self.assert_callback_confirmed_delivery()
        self.assertEqual(self.invitation.channel, "email")

    def test_legacy_pending_whatsapp_log_can_repair_missing_delivery(self):
        self.prepare_in_flight_send("unknown")
        self.delivery.delete()
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.delivery = InvitationDelivery.objects.get(invitation=self.invitation, channel="whatsapp")
        self.assert_callback_confirmed_delivery()

    def test_fallback_in_combined_mode_requires_a_delivery_record(self):
        self.prepare_in_flight_send("unknown")
        self.delivery.delete()
        Invitation.objects.filter(pk=self.invitation.pk).update(channel="sms_whatsapp", status="sent")
        self.assertEqual(self.post(self.reply()).status_code, 200)
        self.assert_pending()
        self.assertFalse(InvitationDelivery.objects.filter(invitation=self.invitation, channel="whatsapp").exists())
        self.notification.refresh_from_db()
        self.assertEqual(self.notification.provider_message_id, "")
