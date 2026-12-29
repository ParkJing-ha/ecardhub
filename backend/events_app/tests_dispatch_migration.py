from importlib import import_module
from types import SimpleNamespace
from datetime import timedelta

from django.apps import apps
from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase
from django.utils import timezone

from .models import Event, Guest, Invitation, InvitationDelivery, NotificationLog


class ExistingDeliveryBackfillTests(TestCase):
    def setUp(self):
        owner = get_user_model().objects.create_user(
            email="delivery-backfill@example.com", full_name="Host", phone_number="255700003701", password="test-password",
        )
        self.event = Event.objects.create(
            owner=owner, title="Invitation", event_type="wedding", venue="Hall",
            event_date=timezone.localdate() + timedelta(days=10), status="active",
        )
        guest = Guest.objects.create(event=self.event, full_name="Asha", phone="0712345678")
        self.invitation = Invitation.objects.create(
            event=self.event, guest=guest, guest_name="Asha", guest_phone=guest.phone,
            invitation_code="0001", qr_data="BACKFILL-QR", template_id="1",
            channel="whatsapp", status="draft", package="standard",
        )

    def log(self, channel, status, provider_id=""):
        return NotificationLog.objects.create(
            invitation=self.invitation, event=self.event, guest=self.invitation.guest,
            channel=channel, status=status, provider_message_id=provider_id, recipient="255712345678",
        )

    def backfill(self):
        migration = import_module("events_app.migrations.0013_invitation_delivery")
        migration.preserve_existing_sends(apps, SimpleNamespace(connection=connection))

    def test_earlier_success_survives_a_newer_failed_attempt_on_same_channel(self):
        sent = self.log("whatsapp", "sent", "1234567")
        self.log("whatsapp", "failed")
        sms = self.log("sms", "unknown")
        email = self.log("email", "failed")
        self.backfill()
        deliveries = {row.channel: row for row in InvitationDelivery.objects.all()}
        self.assertEqual(set(deliveries), {"sms", "whatsapp", "email"})
        self.assertEqual((deliveries["whatsapp"].status, deliveries["whatsapp"].notification_id), ("sent", sent.pk))
        self.assertEqual((deliveries["sms"].status, deliveries["sms"].notification_id), ("unknown", sms.pk))
        self.assertEqual((deliveries["email"].status, deliveries["email"].notification_id), ("failed", email.pk))

    def test_logless_legacy_sent_channel_is_retained(self):
        self.invitation.channel, self.invitation.status = "email", "sent"
        self.invitation.save(update_fields=["channel", "status"])
        self.backfill()
        delivery = InvitationDelivery.objects.get()
        self.assertEqual((delivery.channel, delivery.status), ("email", "sent"))
        self.assertIsNone(delivery.notification_id)

    def test_legacy_queued_and_delivered_states_keep_safe_normalized_meanings(self):
        self.log("sms", "queued")
        self.log("whatsapp", "delivered", "12345")
        self.backfill()
        states = dict(InvitationDelivery.objects.values_list("channel", "status"))
        self.assertEqual(states, {"sms": "sending", "whatsapp": "sent"})

    def test_unrecognized_historical_result_blocks_an_accidental_resend(self):
        self.log("whatsapp", "provider_custom")
        self.backfill()
        self.assertEqual(InvitationDelivery.objects.get().status, "unknown")
