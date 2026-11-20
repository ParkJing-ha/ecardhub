import hashlib
import hmac
import json
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from .lifecycle import event_end_boundary, process_event_lifecycle
from .models import (
    CardTemplate,
    CheckIn,
    Event,
    EventAggregateStats,
    EventStatusChange,
    Guest,
    Invitation,
    WalletTransaction,
)


EAT = ZoneInfo("Africa/Dar_es_Salaam")


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class EventLifecycleTests(APITestCase):
    def setUp(self):
        self.owner = get_user_model().objects.create_user(
            email="lifecycle-owner@example.com", full_name="Lifecycle Owner",
            phone_number="255700008001", password="test-password",
        )
        self.client.force_authenticate(user=self.owner)
        self.today_eat = timezone.now().astimezone(EAT).date()
        self.event = self.make_event(date(2099, 1, 1))

    def make_event(self, event_date, *, status=Event.Status.DRAFT):
        return Event.objects.create(
            owner=self.owner, title="Lifecycle Wedding", host_family_name="Family",
            event_type=Event.EventType.WEDDING, event_date=event_date,
            event_time=time(18), venue="Garden", rsvp_reply_phone="255700001234",
            status=status,
        )

    def make_invitation(self, event=None, guest=None, *, channel="sms", state="draft"):
        event = event or self.event
        guest = guest or Guest.objects.create(event=event, full_name=f"Guest {event.invitations.count() + 1}")
        number = event.invitations.count() + 1
        return Invitation.objects.create(
            event=event, guest=guest, guest_name=guest.full_name,
            invitation_code=f"{number:04d}", qr_data=f"CARD-{event.pk}-{number}",
            template_id="test-template", channel=channel, package="standard", status=state,
        )

    def test_first_generated_card_activates_event_and_deleting_cards_does_not_revert(self):
        guest = Guest.objects.create(event=self.event, full_name="Asha")
        template = CardTemplate.objects.create(owner=self.owner, event=self.event, name="Saved design")
        response = self.client.post(
            f"/api/events/{self.event.pk}/invitations/generate/",
            {"guest_ids": [guest.pk], "template_id": template.pk}, format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.event.refresh_from_db()
        self.assertEqual(self.event.status, Event.Status.ACTIVE)
        change = EventStatusChange.objects.get(event=self.event)
        self.assertEqual((change.old_status, change.new_status, change.reason), (
            Event.Status.DRAFT, Event.Status.ACTIVE, EventStatusChange.Reason.CARD_GENERATED,
        ))
        Invitation.objects.filter(event=self.event).delete()
        self.event.refresh_from_db()
        self.assertEqual(self.event.status, Event.Status.ACTIVE)

    def test_draft_cannot_send_with_stable_code(self):
        invitation = self.make_invitation()
        response = self.client.post(
            f"/api/events/{self.event.pk}/invitations/dispatch/",
            {"invitation_ids": [invitation.pk], "channel": "sms"}, format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["code"], "EVENT_NOT_ACTIVE")

    @override_settings(NEXTSMS_TEST_MODE=False)
    @patch("events_app.sms.send_sms", return_value="provider-1")
    @patch("events_app.sms.validate_config")
    @patch("events_app.sms.validate_sms_event")
    @patch("events_app.sms.normalize_phone", return_value="255700000001")
    def test_active_event_allows_send_rsvp_and_checkin(self, normalize, validate_event, validate_config, send_sms):
        event = self.make_event(self.today_eat + timedelta(days=1), status=Event.Status.ACTIVE)
        guest = Guest.objects.create(event=event, full_name="Amina", phone="255700000001")
        invitation = self.make_invitation(event, guest)
        sent = self.client.post(
            f"/api/events/{event.pk}/invitations/dispatch/",
            {"invitation_ids": [invitation.pk], "channel": "sms"}, format="json",
        )
        self.assertEqual(sent.status_code, 200)
        self.assertEqual(sent.data["results"][0]["status"], "sent")
        rsvp = self.client.patch(
            f"/api/events/{event.pk}/guests/{guest.pk}/rsvp/",
            {"rsvp_status": "accepted"}, format="json",
        )
        self.assertEqual(rsvp.status_code, 200)
        checked_in = self.client.post(
            f"/api/events/{event.pk}/checkins/",
            {"invitation_id": invitation.pk, "checkpoint": "entrance"}, format="json",
        )
        self.assertEqual(checked_in.status_code, 201)

    def test_boundary_keeps_event_active_through_235959_then_transitions_at_midnight(self):
        event = self.make_event(date(2030, 4, 10), status=Event.Status.ACTIVE)
        last_second = datetime(2030, 4, 10, 23, 59, 59, tzinfo=EAT)
        self.assertEqual(process_event_lifecycle(last_second)["transitioned"], 0)
        event.refresh_from_db()
        self.assertEqual(event.status, Event.Status.ACTIVE)
        midnight = event_end_boundary(event.event_date)
        self.assertEqual(midnight, datetime(2030, 4, 11, 0, 0, tzinfo=EAT))
        self.assertEqual(process_event_lifecycle(midnight)["transitioned"], 1)
        event.refresh_from_db()
        self.assertEqual(event.status, Event.Status.COMPLETED)
        self.assertEqual(event.completed_at, midnight)

    def test_completion_counts_accepted_no_shows_and_job_is_idempotent(self):
        event = self.make_event(date(2030, 4, 10), status=Event.Status.ACTIVE)
        attended = Guest.objects.create(event=event, full_name="Attended", rsvp_status="accepted")
        absent = Guest.objects.create(event=event, full_name="Absent", rsvp_status="accepted")
        self.make_invitation(event, attended, state="sent")
        self.make_invitation(event, absent, state="delivered")
        attended_card = attended.invitations.get()
        CheckIn.objects.create(event=event, invitation=attended_card, guest=attended, checkpoint="entry")
        midnight = event_end_boundary(event.event_date)
        first = process_event_lifecycle(midnight)
        second = process_event_lifecycle(midnight + timedelta(hours=1))
        event.refresh_from_db()
        self.assertEqual(event.status, Event.Status.COMPLETED)
        self.assertEqual(event.completed_at, midnight)
        self.assertEqual(first["transitioned"], 1)
        self.assertEqual(second["transitioned"], 0)
        self.assertEqual(EventStatusChange.objects.filter(event=event).count(), 1)
        response = self.client.get(f"/api/events/{event.pk}/")
        self.assertEqual(response.data["accepted"], 2)
        self.assertEqual(response.data["invited"], 2)
        self.assertEqual(response.data["checked_in"], 1)
        self.assertEqual(response.data["no_show"], 1)

    def test_past_draft_expires_and_cannot_generate_or_send(self):
        event = self.make_event(date(2030, 4, 10))
        guest = Guest.objects.create(event=event, full_name="Late guest")
        template = CardTemplate.objects.create(owner=self.owner, event=event, name="Saved design")
        after_midnight = event_end_boundary(event.event_date)
        process_event_lifecycle(after_midnight)
        event.refresh_from_db()
        self.assertEqual(event.status, Event.Status.EXPIRED)
        generated = self.client.post(
            f"/api/events/{event.pk}/invitations/generate/",
            {"guest_ids": [guest.pk], "template_id": template.pk}, format="json",
        )
        self.assertEqual(generated.status_code, 400)
        self.assertEqual(generated.data["code"], "EVENT_EXPIRED")
        sent = self.client.post(
            f"/api/events/{event.pk}/invitations/dispatch/",
            {"invitation_ids": [1], "channel": "sms"}, format="json",
        )
        self.assertEqual(sent.status_code, 400)
        self.assertEqual(sent.data["code"], "EVENT_EXPIRED")

    @override_settings(WHATSAPP_APP_SECRET="lifecycle-secret")
    def test_completed_event_rejects_edit_rsvp_send_checkin_and_whatsapp(self):
        event = self.make_event(self.today_eat - timedelta(days=1), status=Event.Status.ACTIVE)
        guest = Guest.objects.create(event=event, full_name="Closed guest")
        invitation = self.make_invitation(event, guest, channel="whatsapp")
        payload = {"entry": [{"changes": [{"value": {"messages": [{
            "id": "wamid.completed", "from": "255700000001", "type": "button",
            "button": {"payload": f"RSVP_YES|{invitation.pk}"},
        }]}}]}]}
        body = json.dumps(payload).encode()
        signature = "sha256=" + hmac.new(b"lifecycle-secret", body, hashlib.sha256).hexdigest()
        webhook = self.client.generic(
            "POST", "/api/whatsapp/webhook/", body,
            content_type="application/json", HTTP_X_HUB_SIGNATURE_256=signature,
        )
        self.assertEqual(webhook.status_code, 400)
        self.assertEqual(webhook.json()["code"], "EVENT_COMPLETED")
        endpoints = [
            self.client.patch(f"/api/events/{event.pk}/guests/{guest.pk}/", {"full_name": "Edited"}, format="json"),
            self.client.patch(f"/api/events/{event.pk}/guests/{guest.pk}/rsvp/", {"rsvp_status": "accepted"}, format="json"),
            self.client.post(f"/api/events/{event.pk}/invitations/dispatch/", {"invitation_ids": [invitation.pk]}, format="json"),
            self.client.post(f"/api/events/{event.pk}/checkins/", {"invitation_id": invitation.pk, "checkpoint": "entry"}, format="json"),
        ]
        for response in endpoints:
            self.assertEqual(response.status_code, 400)
            self.assertEqual(response.data["code"], "EVENT_COMPLETED")
        event.refresh_from_db()
        self.assertEqual(event.status, Event.Status.COMPLETED)

    def test_status_filter_and_expired_retention_preserve_aggregates_and_wallet(self):
        expired = self.make_event(date(2030, 4, 10), status=Event.Status.DRAFT)
        boundary = event_end_boundary(expired.event_date)
        process_event_lifecycle(boundary + timedelta(days=7))
        expired.refresh_from_db()
        self.assertEqual(expired.status, Event.Status.EXPIRED)
        self.assertTrue(EventAggregateStats.objects.filter(event=expired).exists())
        self.assertFalse(expired.guests.exists())
        transaction = WalletTransaction.objects.create(
            owner=self.owner, event=expired, direction="credit", amount="1000.00",
            provider="test", status="completed",
        )
        transaction.refresh_from_db()
        self.assertEqual(transaction.event_id, expired.pk)
        listed = self.client.get("/api/events/?status=expired")
        self.assertEqual([row["id"] for row in listed.data], [expired.pk])
        self.assertEqual(listed.data[0]["pending"], 0)

    def test_completed_retention_purges_guest_card_and_checkin_rows_but_keeps_totals(self):
        event = self.make_event(date(2030, 4, 10), status=Event.Status.ACTIVE)
        guest = Guest.objects.create(event=event, full_name="Accepted no-show", rsvp_status="accepted")
        template = CardTemplate.objects.create(owner=self.owner, event=event, name="Personal design")
        from .models import CardGenerationSnapshot
        generation = CardGenerationSnapshot.objects.create(
            event=event, template=template, event_data={"title": event.title},
            template_data={"name": template.name},
        )
        invitation = self.make_invitation(event, guest, state="delivered")
        invitation.card_generation = generation
        invitation.save(update_fields=["card_generation"])
        attendee = Guest.objects.create(event=event, full_name="Checked-in guest", rsvp_status="accepted")
        checked_card = self.make_invitation(event, attendee, state="sent")
        checked_card.card_generation = generation
        checked_card.save(update_fields=["card_generation"])
        CheckIn.objects.create(event=event, guest=attendee, invitation=checked_card, checkpoint="entrance")
        wallet_entry = WalletTransaction.objects.create(
            owner=self.owner, event=event, direction="credit", amount="25.00", status="completed",
        )
        boundary = event_end_boundary(event.event_date)
        process_event_lifecycle(boundary + timedelta(days=7))
        event.refresh_from_db()
        stats = event.aggregate_stats
        self.assertEqual(event.status, Event.Status.COMPLETED)
        self.assertEqual((stats.invited, stats.accepted, stats.checked_in, stats.no_show), (2, 2, 1, 1))
        self.assertFalse(event.guests.exists())
        self.assertFalse(event.invitations.exists())
        self.assertFalse(event.checkins.exists())
        wallet_entry.refresh_from_db()
        self.assertEqual(wallet_entry.event_id, event.pk)

