"""Per-channel invitation claims, attempt logs and partial-send results."""

from django.conf import settings
from django.db import transaction

from .models import Event, Guest, Invitation, InvitationDelivery, NotificationLog
from .sms import SMSError


CHANNEL_GROUPS = {
    "sms": ("sms",),
    "whatsapp": ("whatsapp",),
    "email": ("email",),
    "sms_whatsapp": ("sms", "whatsapp"),
    "all": ("sms", "whatsapp", "email"),
    "sms_whatsapp_email": ("sms", "whatsapp", "email"),
}
BLOCKED = {"sending", "sent", "unknown"}


def refresh_delivery_summary(invitation):
    """Caller holds event, guest and invitation locks in that order."""
    states = set(invitation.deliveries.values_list("status", flat=True))
    state = next((state for state in ("sent", "unknown", "sending", "failed", "tested") if state in states), "draft")
    Invitation.objects.filter(pk=invitation.pk).update(status=state)
    if state == "sent":
        Guest.objects.filter(pk=invitation.guest_id).update(invitation_status=Guest.InvitationStatus.SENT)
    return state


def _locked_invitation(invitation):
    Event.objects.select_for_update().get(pk=invitation.event_id)
    Guest.objects.select_for_update().get(pk=invitation.guest_id)
    return Invitation.objects.select_for_update(of=("self",)).select_related("guest", "card_generation").get(pk=invitation.pk)


def _delivery(invitation, channel):
    existing = InvitationDelivery.objects.select_for_update().filter(invitation=invitation, channel=channel).first()
    if existing:
        return existing
    # The migration seeds existing records. This also covers legacy cards
    # imported after migration and old clients that created aggregate states.
    priorities = {"sent": 4, "unknown": 3, "sending": 2, "tested": 1, "failed": 1, "draft": 0}
    aliases = {"delivered": "sent", "queued": "sending"}
    best = None
    for log in invitation.notification_logs.filter(channel=channel).order_by("created_at", "pk"):
        state = aliases.get(log.status, log.status)
        state = state if state in priorities else "unknown"
        if best is None or priorities[state] >= priorities[best[0]]:
            best = (state, log)
    status, notification = best if best else ("draft", None)
    legacy_state = aliases.get(invitation.status, invitation.status)
    if best is None and invitation.channel == channel and legacy_state in BLOCKED:
        status = legacy_state
    return InvitationDelivery.objects.create(
        invitation=invitation, channel=channel, status=status, notification=notification,
    )


def _result(channel, status, *, delivery_status=None, provider_id="", error=None):
    return {
        "channel": channel, "status": status, "delivery_status": delivery_status or status,
        "provider_message_id": provider_id, "error": error,
    }


def _prepare(invitation, channel):
    from .invitation_email import invitation_email_recipient
    from .sms import invitation_message, normalize_phone
    from .whatsapp import INVITATION_BODY
    if channel == "email":
        return invitation_email_recipient(invitation), "Kadi yako ya mwaliko imeambatanishwa."
    recipient = normalize_phone(invitation.guest_phone or invitation.guest.phone)
    return recipient, invitation_message(invitation.event, invitation) if channel == "sms" else INVITATION_BODY


def _send(invitation, channel, recipient, message):
    from .invitation_email import send_invitation_email
    from .sms import send_sms
    from .whatsapp import send_invitation_template
    if channel == "sms":
        return send_sms(recipient, message)
    if channel == "whatsapp":
        return send_invitation_template(invitation)
    return send_invitation_email(invitation, recipient=recipient)


def dispatch_channel(invitation, channel, mode, configuration_error=None):
    with transaction.atomic():
        locked = _locked_invitation(invitation)
        delivery = _delivery(locked, channel)
        if delivery.status in BLOCKED:
            notification = delivery.notification
            return _result(
                channel, "skipped", delivery_status=delivery.status,
                provider_id=notification.provider_message_id if notification else "",
                error=notification.error or None if notification else None,
            )
        try:
            if configuration_error:
                raise SMSError(configuration_error)
            recipient, message = _prepare(locked, channel)
        except SMSError as exc:
            delivery.status = "failed"
            delivery.save(update_fields=["status", "updated_at"])
            # No request was made. Keep the card unclaimed, with no send log.
            return _result(channel, "failed", error=str(exc))
        log = NotificationLog.objects.create(
            invitation=locked, event_id=locked.event_id, guest_id=locked.guest_id,
            channel=channel, status="sending", recipient=recipient, message=message,
        )
        delivery.status, delivery.notification = "sending", log
        delivery.save(update_fields=["status", "notification", "updated_at"])
        Invitation.objects.filter(pk=locked.pk).update(channel=mode)
        refresh_delivery_summary(locked)

    try:
        provider_id = _send(locked, channel, recipient, message)
        outcome = "tested" if channel == "sms" and settings.NEXTSMS_TEST_MODE else "sent"
        error = None
    except SMSError as exc:
        provider_id, outcome, error = "", "unknown" if exc.uncertain else "failed", str(exc)

    with transaction.atomic():
        locked = _locked_invitation(invitation)
        delivery = InvitationDelivery.objects.select_for_update().get(pk=delivery.pk)
        log = NotificationLog.objects.select_for_update().get(pk=log.pk)
        if channel == "whatsapp" and log.status == "sent" and log.provider_message_id:
            provider_id, outcome, error = log.provider_message_id, "sent", None
        log.status, log.provider_message_id, log.error = outcome, provider_id, error or ""
        log.save(update_fields=["status", "provider_message_id", "error"])
        # An earlier WhatsApp attempt may have been confirmed while this send
        # was running. Never replace proven delivery with a failed/unknown retry.
        if delivery.status != "sent" or delivery.notification_id == log.pk:
            delivery.status, delivery.notification = outcome, log
            delivery.save(update_fields=["status", "notification", "updated_at"])
        refresh_delivery_summary(locked)
        return _result(channel, outcome, delivery_status=delivery.status, provider_id=provider_id, error=error)


def dispatch_result(invitation, mode, configuration_errors):
    with transaction.atomic():
        legacy = _locked_invitation(invitation)
        # Preserve the original transport before another channel replaces the
        # aggregate mode (also covers cards imported after the data migration).
        if legacy.channel in {"sms", "whatsapp", "email"}:
            _delivery(legacy, legacy.channel)
    results = [dispatch_channel(invitation, channel, mode, configuration_errors.get(channel)) for channel in CHANNEL_GROUPS[mode]]
    states = [result["delivery_status"] for result in results]
    if all(result["status"] == "skipped" for result in results) and (len(results) == 1 or all(state == "sent" for state in states)):
        status = "skipped"
    elif all(state == "sent" for state in states):
        status = "sent"
    elif "sent" in states:
        status = "partial"
    elif any(state in {"sending", "unknown"} for state in states):
        status = "unknown"
    elif "failed" in states:
        status = "failed"
    else:
        status = "tested"
    error = "; ".join(f"{result['channel']}: {result['error']}" for result in results if result["error"]) or None
    return {
        "id": invitation.pk, "status": status, "channels": results, "error": error,
        "provider_message_id": results[0]["provider_message_id"] if len(results) == 1 else "",
    }
