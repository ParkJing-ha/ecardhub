"""Deliver queued RSVP confirmations without blocking provider callbacks."""

import time

from django.core.management.base import BaseCommand, CommandError
from django.db import DatabaseError, close_old_connections

from events_app.rsvp_confirmation import process_confirmations


class Command(BaseCommand):
    help = "Send queued WhatsApp RSVP confirmations once per invitation."

    def add_arguments(self, parser):
        parser.add_argument("--interval", type=int, default=5)
        parser.add_argument("--once", action="store_true")

    def handle(self, *args, **options):
        interval = options["interval"]
        if interval < 1:
            raise CommandError("--interval must be at least one second.")
        while True:
            close_old_connections()
            try:
                processed = process_confirmations()
            except DatabaseError:
                if options["once"]:
                    raise
                self.stderr.write("RSVP confirmation database check failed; retrying.")
            else:
                if processed:
                    self.stdout.write(f"Processed {processed} RSVP confirmation(s).")
            finally:
                close_old_connections()
            if options["once"]:
                return
            time.sleep(interval)
