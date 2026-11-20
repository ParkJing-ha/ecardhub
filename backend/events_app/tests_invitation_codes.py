from datetime import date
from unittest import TestCase

from django.contrib.auth import get_user_model
from django.db import IntegrityError, connection, connections, transaction
from django.db.backends.sqlite3.base import DatabaseWrapper
from django.db.migrations.executor import MigrationExecutor
from rest_framework.test import APITestCase

from .models import CardTemplate, Event, Guest, Invitation


class FourDigitInvitationCodeTests(APITestCase):
    def setUp(self):
        self.owner = get_user_model().objects.create_user(
            email="short-codes@example.com", full_name="Card Owner",
            phone_number="255700000106", password="test-password",
        )
        self.client.force_authenticate(self.owner)
        self.events = [Event.objects.create(
            owner=self.owner, title=f"Short Codes {index}", event_type="wedding",
            event_date=date(2027, 1, 1), venue="Hall",
        ) for index in range(2)]
        self.guests = [Guest.objects.create(
            event=self.events[0], full_name=f"Guest {index}",
        ) for index in range(3)]
        self.other_guest = Guest.objects.create(event=self.events[1], full_name="Other Guest")
        self.url = f"/api/events/{self.events[0].pk}/invitations/"

    def payload(self, guest, code="0007"):
        return {
            "guest_id": guest.pk, "guest_name": guest.full_name,
            "invitation_code": code, "qr_data": f"CARD-OPAQUE-{guest.pk}",
            "template_id": "legacy", "channel": "whatsapp", "package": "standard",
        }

    def test_leading_zero_is_preserved_and_number_can_repeat_in_another_event(self):
        first = self.client.post(self.url, self.payload(self.guests[0]), format="json")
        other_url = f"/api/events/{self.events[1].pk}/invitations/"
        second = self.client.post(other_url, self.payload(self.other_guest), format="json")
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 201)
        self.assertEqual(first.data[0]["invitation_code"], "0007")
        self.assertEqual(second.data[0]["invitation_code"], "0007")
        self.assertEqual(self.client.get(self.url).data[0]["invitation_code"], "0007")
        self.assertEqual(self.client.get(other_url).data[0]["invitation_code"], "0007")
        self.assertNotEqual(first.data[0]["qr_data"], second.data[0]["qr_data"])

    def test_manual_code_must_contain_exactly_four_ascii_digits(self):
        for code in ("", "1", "123", "12345", "12A4", "CARD-1234", "１２３４", "١٢٣٤"):
            with self.subTest(code=code):
                result = self.client.post(self.url, self.payload(self.guests[0], code), format="json")
                self.assertEqual(result.status_code, 400)
        self.assertFalse(Invitation.objects.exists())

    def test_existing_number_in_same_event_rejects_another_guest(self):
        self.assertEqual(self.client.post(
            self.url, self.payload(self.guests[0]), format="json",
        ).status_code, 201)
        duplicate = self.client.post(self.url, self.payload(self.guests[1]), format="json")
        self.assertEqual(duplicate.status_code, 400)
        self.assertEqual(self.events[0].invitations.count(), 1)

    def test_batch_with_duplicate_numbers_is_rejected_atomically(self):
        result = self.client.post(self.url, [
            self.payload(self.guests[0]), self.payload(self.guests[1]),
        ], format="json")
        self.assertEqual(result.status_code, 400)
        self.assertFalse(Invitation.objects.exists())

    def test_generation_skips_existing_numbers_and_preserves_manual_card(self):
        created = self.client.post(self.url, self.payload(self.guests[0], "0001"), format="json")
        self.assertEqual(created.status_code, 201)
        original_qr = created.data[0]["qr_data"]
        CardTemplate.objects.create(owner=self.owner, event=self.events[0], name="Saved Design")
        generated = self.client.post(self.url + "generate/", {"all_guests": True}, format="json")
        self.assertEqual(generated.status_code, 201)
        self.assertEqual(generated.data["created_count"], 2)
        self.assertEqual(generated.data["existing_count"], 1)
        codes = [card["invitation_code"] for card in generated.data["invitations"]]
        self.assertEqual(len(set(codes)), 3)
        self.assertTrue(all(len(code) == 4 and code.isascii() and code.isdecimal() for code in codes))
        manual = Invitation.objects.get(guest=self.guests[0])
        self.assertEqual(manual.invitation_code, "0001")
        self.assertEqual(manual.qr_data, original_qr)

    def test_database_rejects_duplicate_number_in_same_event(self):
        Invitation.objects.create(event=self.events[0], guest=self.guests[0], **{
            key: value for key, value in self.payload(self.guests[0]).items()
            if key != "guest_id"
        })
        with self.assertRaises(IntegrityError), transaction.atomic():
            Invitation.objects.create(event=self.events[0], guest=self.guests[1], **{
                key: value for key, value in self.payload(self.guests[1]).items()
                if key != "guest_id"
            })


class FourDigitInvitationMigrationTests(TestCase):
    migrate_from = ("events_app", "0008_usher_user")
    migrate_to = ("events_app", "0009_four_digit_invitation_codes")

    def test_existing_cards_keep_qr_and_valid_short_numbers_when_renumbered(self):
        # This migration is intentionally irreversible. Build the old schema in
        # an independent, disposable in-memory database and only migrate forward.
        alias = "four_digit_migration"
        configuration = {
            **connection.settings_dict,
            "ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:", "OPTIONS": {},
        }
        migration_connection = DatabaseWrapper(configuration, alias=alias)
        connections.databases[alias] = configuration
        connections[alias] = migration_connection

        def dispose_database():
            migration_connection.close()
            del connections[alias]
            del connections.databases[alias]

        self.addCleanup(dispose_database)
        executor = MigrationExecutor(migration_connection)
        executor.migrate([self.migrate_from])
        old_apps = executor.loader.project_state([self.migrate_from]).apps
        User = old_apps.get_model("accounts_app", "User")
        OldEvent = old_apps.get_model("events_app", "Event")
        OldGuest = old_apps.get_model("events_app", "Guest")
        OldInvitation = old_apps.get_model("events_app", "Invitation")
        owner = User.objects.using(alias).create(email="migration@example.com", full_name="Host", phone_number="255700000107")
        events = [OldEvent.objects.using(alias).create(
            owner=owner, title=f"Migration {index}", event_type="wedding",
            event_date=date(2027, 1, 1), venue="Hall",
        ) for index in range(2)]
        originals = {}
        for index, (event, code) in enumerate([
            (events[0], "CARD-OLD-A"), (events[0], "0001"),
            (events[0], "CARD-OLD-B"), (events[1], "CARD-OLD-C"),
            (events[1], "0000"),
        ]):
            guest = OldGuest.objects.using(alias).create(event=event, full_name=f"Guest {index}")
            card = OldInvitation.objects.using(alias).create(
                event=event, guest=guest, guest_name=guest.full_name,
                invitation_code=code, qr_data=f"EXISTING-QR-{index}",
                template_id="legacy", channel="whatsapp", package="standard",
            )
            originals[card.pk] = (code, card.qr_data)
        executor = MigrationExecutor(migration_connection)
        executor.migrate([self.migrate_to])
        new_apps = executor.loader.project_state([self.migrate_to]).apps
        MigratedInvitation = new_apps.get_model("events_app", "Invitation")
        rows = list(MigratedInvitation.objects.using(alias).order_by("pk"))
        self.assertEqual(len(rows), len(originals))
        for card in rows:
            old_code, old_qr = originals[card.pk]
            self.assertRegex(card.invitation_code, r"^[0-9]{4}$")
            self.assertEqual(card.qr_data, old_qr)
            if old_code in {"0000", "0001"}:
                self.assertEqual(card.invitation_code, old_code)
        for event in events:
            event_codes = [card.invitation_code for card in rows if card.event_id == event.pk]
            self.assertEqual(len(event_codes), len(set(event_codes)))
