"""Run event status transitions and retention cleanup on an hourly interval."""

import time

from django.core.management.base import BaseCommand, CommandError
from django.db import DatabaseError

from events_app.lifecycle import process_event_lifecycle


class Command(BaseCommand):
    help = "Complete/expire due events and purge expired personal data."

    def add_arguments(self, parser):
        parser.add_argument("--interval", type=int, default=3600)
        parser.add_argument("--once", action="store_true")

    def handle(self, *args, **options):
        interval = options["interval"]
        if interval < 1:
            raise CommandError("--interval must be at least one second.")

        while True:
            try:
                result = process_event_lifecycle()
            except DatabaseError as exc:
                if options["once"]:
                    raise
                self.stderr.write(f"Lifecycle database check failed; retrying shortly: {exc}")
                time.sleep(min(interval, 60))
                continue
            self.stdout.write(
                f"Lifecycle run finished: {result['transitioned']} transitions, "
                f"{result['purged']} event purges."
            )
            if options["once"]:
                return
            time.sleep(interval)
