"""Queue one optional paid RSVP acknowledgement per invitation."""

import logging
from datetime import timedelta

from django.conf import settings
from django.utils import timezone

from .lifecycle import EVENT_TIMEZONE, event_lifecycle_error
from .models import NotificationLog
from .sms import SMSError
from .whatsapp import RSVP_CONFIRMATION_BODY, rsvp_confirmation_contact, send_nextsms_rsvp_confirmation

logger = logging.getLogger(__name__)
CHANNEL = "whatsapp_rsvp_confirmation"


def enabled():
    return bool(settings.NEXTSMS_RSVP_CONFIRMATION_TEMPLATE.strip()) and not settings.NEXTSMS_TEST_MODE


def queue_confirmation(invitation, event, guest, recipient):
    """Caller holds the invitation lock and commits together with the RSVP."""
    if not enabled():
        return
    if NotificationLog.objects.filter(invitation=invitation, channel=CHANNEL).exists():
        return
    try:
        contact = rsvp_confirmation_contact(event.rsvp_reply_phone)
    except SMSError:
        logger.warning("RSVP confirmation skipped: missing or invalid event RSVP contact")
        return
    NotificationLog.objects.create(
        invitation=invitation, event=event, guest=guest,
        channel=CHANNEL, status="queued", recipient=recipient,
        message=RSVP_CONFIRMATION_BODY.format(rsvp_phone=contact),
    )


def process_confirmations(batch_size=20):
    """Claim once, outside the webhook. Never automatically retry a paid send.

    A crash after claiming leaves a sending row for operator reconciliation,
    rather than risking a repeat charge.
    """
    if not enabled():
        return 0
    ids = list(NotificationLog.objects.filter(channel=CHANNEL, status="queued")
               .order_by("created_at", "pk").values_list("pk", flat=True)[:batch_size])
    handled = 0
    for pk in ids:
        if not NotificationLog.objects.filter(pk=pk, channel=CHANNEL, status="queued").update(status="sending"):
            continue
        log = NotificationLog.objects.select_related("event").filter(pk=pk, channel=CHANNEL).first()
        if log is None:
            continue
        handled += 1
        message_id = ""
        outcome = "failed"
        error = ""
        try:
            now = timezone.now()
            today = now.astimezone(EVENT_TIMEZONE).date()
            if (now - log.created_at > timedelta(hours=24)
                    or event_lifecycle_error(log.event, active_required=True)
                    or (log.event.rsvp_deadline and log.event.rsvp_deadline < today)):
                raise SMSError("RSVP confirmation expired before sending.")
            contact = rsvp_confirmation_contact(log.event.rsvp_reply_phone)
            message = RSVP_CONFIRMATION_BODY.format(rsvp_phone=contact)
            # Persist the exact body before contacting the provider.
            if not NotificationLog.objects.filter(pk=pk, channel=CHANNEL, status="sending").update(message=message):
                continue
            message_id = send_nextsms_rsvp_confirmation(log.recipient, contact, log.pk)
            outcome = "sent"
        except SMSError as exc:
            outcome = "unknown" if exc.uncertain else "failed"
            error = str(exc)
        except Exception:
            # Don't expose contact data/tokens, and don't retry an uncertain send.
            outcome = "unknown"
            error = "RSVP confirmation outcome could not be confirmed."
            logger.error("Unexpected RSVP confirmation error for log %s", pk)
        NotificationLog.objects.filter(pk=pk, channel=CHANNEL, status="sending").update(
            status=outcome, provider_message_id=message_id, error=error,
        )
    return handled
