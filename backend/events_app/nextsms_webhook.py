"""Receive the documented NextSMS JSON callback for WhatsApp quick replies."""

import hmac
import json
import logging
from uuid import uuid4

from django.conf import settings
from django.db import transaction
from django.http import HttpResponse, JsonResponse
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST

from .lifecycle import EVENT_TIMEZONE, event_lifecycle_error, refresh_event_lifecycle
from .models import Event, Guest, Invitation, InvitationDelivery, NotificationLog, RSVPChangeLog
from .sms import SMSError, normalize_phone
from .whatsapp import parse_quick_reply


logger = logging.getLogger(__name__)


def _send_rsvp_feedback(recipient, rsvp_phone):
    """Send feedback to the guest who tapped the WhatsApp button."""
    from .whatsapp import send_nextsms_rsvp_confirmation

    try:
        send_nextsms_rsvp_confirmation(recipient, rsvp_phone)
    except Exception:
        masked_recipient = f"***{recipient[-4:]}" if recipient else "unknown"
        logger.warning("NextSMS RSVP feedback failed for guest %s", masked_recipient, exc_info=True)


def _apply_reply(payload):
    """Authenticate a reply's invitation using the recorded outbound message.

    NextSMS supplies the original outbound messageId, with no sender number or
    distinct inbound reply ID. A callback can also bind a single in-flight send
    whose API response has not arrived, relying on the authenticated provider
    token and the send's recorded invitation, event, guest and recipient.
    """
    reply = payload.get("payload")
    if not isinstance(reply, str) or len(reply) > 128:
        return
    parsed = parse_quick_reply(reply)
    if not parsed:
        return
    next_status, invitation_id = parsed
    if invitation_id > 2**63 - 1:
        return

    message_id = payload.get("messageId")
    if isinstance(message_id, bool) or not isinstance(message_id, (str, int)):
        return
    message_id = str(message_id)
    if not message_id or not message_id.isascii() or not message_id.isprintable() or len(message_id) > 255:
        return
    logs = list(NotificationLog.objects.filter(
        provider_message_id=message_id,
    )[:2])
    if not logs:
        logs = list(NotificationLog.objects.filter(
            invitation_id=invitation_id, channel="whatsapp", provider_message_id="",
            status__in=("sending", "unknown"),
        )[:2])
    if len(logs) != 1 or logs[0].channel != "whatsapp":
        logger.warning("NextSMS RSVP ignored: outbound message unavailable or ambiguous")
        return
    notification = logs[0]
    if notification.invitation_id != invitation_id:
        logger.warning("NextSMS RSVP ignored: invitation does not match outbound message")
        return

    # Match dispatch finalization's order, and manual RSVP's guest before
    # invitation order, so a concurrent answer cannot deadlock either flow.
    with transaction.atomic():
        event = Event.objects.select_for_update().filter(pk=notification.event_id).first()
        if not event:
            return
        event = refresh_event_lifecycle(event, locked=True)
        if event_lifecycle_error(event, active_required=True):
            return
        today = timezone.now().astimezone(EVENT_TIMEZONE).date()
        if event.rsvp_deadline and event.rsvp_deadline < today:
            return
        guest = Guest.objects.select_for_update().filter(pk=notification.guest_id, event=event).first()
        if not guest:
            return
        invitation = Invitation.objects.select_for_update().filter(
            pk=invitation_id, event=event, guest=guest,
        ).first()
        if not invitation:
            return
        delivery = InvitationDelivery.objects.select_for_update().filter(
            invitation=invitation, channel="whatsapp",
        ).first()
        notification = NotificationLog.objects.select_for_update().filter(
            pk=notification.pk, invitation=invitation, event=event,
            guest=guest, channel="whatsapp",
        ).first()
        if not notification:
            return
        try:
            recipient = normalize_phone(notification.recipient)
            expected = normalize_phone(invitation.guest_phone or guest.phone)
        except SMSError:
            return
        if recipient != expected:
            logger.warning("NextSMS RSVP ignored: recipient does not match invitation")
            return
        if NotificationLog.objects.filter(provider_message_id=message_id).exclude(pk=notification.pk).exists():
            return
        if notification.provider_message_id != message_id:
            if (
                notification.provider_message_id
                or notification.status not in ("sending", "unknown")
            ):
                return
            if delivery:
                if delivery.status not in ("sending", "unknown") or delivery.notification_id != notification.pk:
                    return
            elif invitation.channel != "whatsapp":
                # Only legacy single-channel rows may lack a delivery record.
                # New combined modes must identify their pending WhatsApp send.
                return
            candidates = NotificationLog.objects.filter(
                invitation=invitation, channel="whatsapp", provider_message_id="",
                status__in=("sending", "unknown"),
            )
            if candidates.count() != 1:
                return
        # A verified button reply proves this specific WhatsApp delivery,
        # including when its send response was lost or is still in flight.
        # Later SMS/email sends and the requested combined mode stay independent.
        if notification.provider_message_id != message_id or notification.status != "sent" or notification.error:
            notification.provider_message_id = message_id
            notification.status = "sent"
            notification.error = ""
            notification.save(update_fields=["provider_message_id", "status", "error"])
        if not delivery:
            # The invitation lock also serializes creation with dispatch. A
            # known provider message can repair legacy rows in any overall mode.
            delivery = InvitationDelivery.objects.create(
                invitation=invitation, channel="whatsapp", status="sent",
                notification=notification,
            )
        elif delivery.status != "sent" or delivery.notification_id != notification.pk:
            delivery.status = "sent"
            delivery.notification = notification
            delivery.save(update_fields=["status", "notification", "updated_at"])
        Invitation.objects.filter(pk=invitation.pk).update(status="sent")
        Guest.objects.filter(pk=guest.pk).update(invitation_status=Guest.InvitationStatus.SENT)
        if guest.rsvp_status == next_status:
            return

        old_status = guest.rsvp_status
        now = timezone.now()
        Guest.objects.filter(pk=guest.pk).update(
            rsvp_status=next_status,
            rsvp_source=Guest.RSVPSource.WHATSAPP,
            rsvp_updated_at=now,
            rsvp_date=now,
        )
        Invitation.objects.filter(pk=invitation.pk).update(
            rsvp_status=next_status,
            rsvp_source=Guest.RSVPSource.WHATSAPP,
            rsvp_updated_at=now,
        )
        # The provider has no inbound event ID. Same-answer redelivery is a
        # no-op above; using messageId as a unique event would block guests
        # changing their answer. Keep a unique ID for each actual transition.
        RSVPChangeLog.objects.create(
            guest=guest,
            invitation=invitation,
            old_status=old_status,
            new_status=next_status,
            source=Guest.RSVPSource.WHATSAPP,
            external_event_id=f"nextsms:{notification.pk}:{uuid4().hex}",
        )
        # The reply goes to the guest who tapped the button. The event's RSVP
        # contact number is included in the message body, never used as target.
        guest_recipient = notification.recipient
        reply_phone = (event.rsvp_reply_phone or "").strip() or (event.owner.phone_number or "").strip()
        transaction.on_commit(
            lambda recipient=guest_recipient, phone=reply_phone: _send_rsvp_feedback(recipient, phone)
        )


@csrf_exempt  # NextSMS authenticates callbacks with its JSON Verify Token.
@require_POST
def nextsms_whatsapp_webhook(request):
    token = getattr(settings, "NEXTSMS_WEBHOOK_VERIFY_TOKEN", "")
    if not token:
        return HttpResponse("Callback token is not configured", status=503)
    try:
        payload = json.loads(request.body)
    except (ValueError, UnicodeDecodeError):
        return HttpResponse("Invalid JSON", status=400)
    supplied = payload.get("token") if isinstance(payload, dict) else None
    if not isinstance(supplied, str) or not hmac.compare_digest(
        supplied.encode("utf-8", errors="surrogatepass"),
        token.encode("utf-8", errors="surrogatepass"),
    ):
        return HttpResponse("Unauthorized", status=401)

    # Acknowledge delivery callbacks and the dashboard's verification probe too.
    # Only a recognised, correlated quick-reply payload changes RSVP state.
    _apply_reply(payload)
    return JsonResponse({"received": True})
