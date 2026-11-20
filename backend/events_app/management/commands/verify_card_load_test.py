"""Check persisted load-test results after the timed HTTP workload."""

import json
import re
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from events_app.models import Event, Invitation
from .prepare_card_load_test import Command as FixtureCommand


class Command(BaseCommand):
    help = "Verify persisted results of fresh synthetic card-generation workloads."

    def add_arguments(self, parser):
        parser.add_argument("--fixtures", required=True)
        parser.add_argument("--users", type=int, default=1000)
        parser.add_argument("--iterations", type=int, default=1)
        parser.add_argument("--offset", type=int, default=0)

    def handle(self, *args, **options):
        FixtureCommand().require_isolated_database()
        records = json.loads(Path(options["fixtures"]).read_text())["users"]
        offset, count, iterations = options["offset"], options["users"], options["iterations"]
        if count < 1 or offset < 0 or iterations < 1 or len(records) < offset + count:
            raise CommandError("Invalid fixture selection.")
        expected = 0
        seen_qr_data = set()
        for user in records[offset:offset + count]:
            if len(user["workloads"]) < iterations:
                raise CommandError("Missing iteration fixture.")
            for work in user["workloads"][:iterations]:
                event = Event.objects.get(pk=work["event_id"], owner_id=user["user_id"])
                cards = Invitation.objects.filter(event=event)
                if set(cards.values_list("guest_id", flat=True)) != set(work["guest_ids"]):
                    raise CommandError(f"Event {event.pk}: missing or unexpected guest cards.")
                if cards.count() != len(work["guest_ids"]):
                    raise CommandError(f"Event {event.pk}: duplicate or missing cards.")
                identifiers = list(cards.values_list("invitation_code", "qr_data"))
                codes = {code for code, _ in identifiers}
                qr_data = {token for _, token in identifiers}
                if (len(codes) != len(identifiers)
                        or any(re.fullmatch(r"[0-9]{4}", code) is None for code in codes)):
                    raise CommandError(f"Event {event.pk}: invalid or duplicate four-digit card numbers.")
                if (len(qr_data) != len(identifiers) or seen_qr_data.intersection(qr_data)
                        or any(re.fullmatch(r"CARD-[0-9A-F]{32}", token) is None for token in qr_data)
                        or cards.filter(card_generation__isnull=True).exists()):
                    raise CommandError(f"Event {event.pk}: invalid QR or missing saved design snapshot.")
                seen_qr_data.update(qr_data)
                if cards.exclude(card_generation__template_id=work["template_id"]).exists():
                    raise CommandError(f"Event {event.pk}: unexpected saved design.")
                expected += len(work["guest_ids"])
        # Card numbers are unique within each event; QR tokens are checked across
        # all selected workloads. Constraints also enforce one card per event/guest;
        # the HTTP test checks returned identifiers and artifacts.
        self.stdout.write(self.style.SUCCESS(f"Verified {count * iterations} events and {expected} persisted cards."))
