"""Automatic event lifecycle transitions and seven-day data retention."""

from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.db import transaction
from django.utils import timezone

from .models import (
    CardGenerationSnapshot,
    CardTemplate,
    CheckIn,
    Contribution,
    Event,
    EventAggregateStats,
    EventStatusChange,
    Guest,
    Invitation,
    NotificationLog,
    Usher,
)


EVENT_TIMEZONE = ZoneInfo("Africa/Dar_es_Salaam")
RETENTION_DAYS = 7


def event_end_boundary(event_date):
    """Exclusive end boundary: midnight EAT after the single event date."""
    return timezone.make_aware(
        datetime.combine(event_date + timedelta(days=1), time.min),
        EVENT_TIMEZONE,
    )


def _record_transition(event, new_status, reason, changed_at, *, terminal_at=None):
    old_status = event.status
    if old_status == new_status:
        return False
    event.status = new_status
    fields = ["status", "updated_at"]
    if new_status == Event.Status.COMPLETED:
        event.completed_at = terminal_at or changed_at
        fields.append("completed_at")
    elif new_status == Event.Status.EXPIRED:
        event.expired_at = terminal_at or changed_at
        fields.append("expired_at")
    event.save(update_fields=fields)
    EventStatusChange.objects.create(
        event=event,
        old_status=old_status,
        new_status=new_status,
        reason=reason,
        changed_at=changed_at,
    )
    return True


def _transition_if_due(event, now):
    if event.status not in (Event.Status.DRAFT, Event.Status.ACTIVE):
        return event
    boundary = event_end_boundary(event.event_date)
    if now < boundary:
        return event
    if event.status == Event.Status.DRAFT:
        _record_transition(
            event, Event.Status.EXPIRED, EventStatusChange.Reason.SCHEDULED_EXPIRY,
            now, terminal_at=boundary,
        )
    else:
        _record_transition(
            event, Event.Status.COMPLETED, EventStatusChange.Reason.SCHEDULED_COMPLETION,
            now, terminal_at=boundary,
        )
    return event


def refresh_event_lifecycle(event_or_id, now=None, *, locked=False):
    """Apply a due transition safely, including when an API request beats the job."""
    now = now or timezone.now()
    if locked:
        return _transition_if_due(event_or_id, now)
    event_id = event_or_id.pk if isinstance(event_or_id, Event) else event_or_id
    with transaction.atomic():
        event = Event.objects.select_for_update().get(pk=event_id)
        return _transition_if_due(event, now)


def activate_event_for_card(event_or_id, now=None, *, locked=False):
    """Activate a draft after its first card is persisted, in the caller's transaction."""
    now = now or timezone.now()
    if locked:
        event = event_or_id
        _transition_if_due(event, now)
        if event.status == Event.Status.DRAFT:
            _record_transition(
                event, Event.Status.ACTIVE, EventStatusChange.Reason.CARD_GENERATED,
                now,
            )
        return event
    event_id = event_or_id.pk if isinstance(event_or_id, Event) else event_or_id
    with transaction.atomic():
        event = Event.objects.select_for_update().get(pk=event_id)
        _transition_if_due(event, now)
        if event.status == Event.Status.DRAFT:
            _record_transition(
                event, Event.Status.ACTIVE, EventStatusChange.Reason.CARD_GENERATED,
                now,
            )
        return event


def event_lifecycle_error(event, *, active_required=False):
    """Return a stable API error payload when an operation is not allowed."""
    if event.status == Event.Status.COMPLETED:
        return {"code": "EVENT_COMPLETED", "detail": "This event has been completed and is read-only."}
    if event.status == Event.Status.EXPIRED:
        return {"code": "EVENT_EXPIRED", "detail": "This event has expired and is read-only."}
    if active_required and event.status != Event.Status.ACTIVE:
        return {"code": "EVENT_NOT_ACTIVE", "detail": "Generate an invitation card before sending or checking in guests."}
    return None


def _aggregate_counts(event):
    guests = Guest.objects.filter(event=event)
    return {
        "invited": event.invitations.filter(status__in=("sent", "delivered")).count(),
        "accepted": guests.filter(rsvp_status=Guest.RSVPStatus.ACCEPTED).count(),
        "declined": guests.filter(rsvp_status=Guest.RSVPStatus.DECLINED).count(),
        "pending": guests.filter(rsvp_status=Guest.RSVPStatus.PENDING).count(),
        "checked_in": CheckIn.objects.filter(
            event=event, status=CheckIn.Status.CHECKED_IN,
        ).values("guest_id").distinct().count(),
        "no_show": (
            guests.filter(rsvp_status=Guest.RSVPStatus.ACCEPTED)
            .exclude(checkins__status=CheckIn.Status.CHECKED_IN).distinct().count()
            if event.status == Event.Status.COMPLETED else 0
        ),
    }


def purge_event_personal_data(event_or_id, now=None):
    """Retain only aggregate counts after the terminal timestamp plus seven days."""
    now = now or timezone.now()
    event_id = event_or_id.pk if isinstance(event_or_id, Event) else event_or_id
    cutoff = now - timedelta(days=RETENTION_DAYS)
    with transaction.atomic():
        event = Event.objects.select_for_update().get(pk=event_id)
        terminal_at = event.completed_at if event.status == Event.Status.COMPLETED else event.expired_at
        if event.status not in (Event.Status.COMPLETED, Event.Status.EXPIRED) or not terminal_at or terminal_at > cutoff:
            return False
        if EventAggregateStats.objects.filter(event=event).exists():
            return False

        EventAggregateStats.objects.create(event=event, purged_at=now, **_aggregate_counts(event))
        Invitation.objects.filter(event=event).update(card_generation=None)
        Invitation.objects.filter(event=event).delete()
        Guest.objects.filter(event=event).delete()
        NotificationLog.objects.filter(event=event).delete()
        Contribution.objects.filter(event=event).delete()
        CardTemplate.objects.filter(event=event).delete()
        CardGenerationSnapshot.objects.filter(event=event).delete()
        Usher.objects.filter(event=event).delete()

        # Keep the event shell and wallet ledger link, but clear personal/content fields.
        event.title = f"Archived event {event.pk}"
        event.host_family_name = ""
        event.event_time = None
        event.venue = ""
        event.rsvp_deadline = None
        event.rsvp_reply_phone = ""
        event.card_message = ""
        event.dress_code_text = ""
        event.dress_code_colors = []
        event.description = ""
        event.save(update_fields=[
            "title", "host_family_name", "event_time", "venue", "rsvp_deadline",
            "rsvp_reply_phone", "card_message", "dress_code_text", "dress_code_colors",
            "description", "updated_at",
        ])
        return True


def process_event_lifecycle(now=None):
    """Run due transitions and retention purge; safe to invoke more than once."""
    now = now or timezone.now()
    today_eat = now.astimezone(EVENT_TIMEZONE).date()
    due_ids = list(Event.objects.filter(
        status__in=(Event.Status.DRAFT, Event.Status.ACTIVE),
        event_date__lt=today_eat,
    ).order_by("pk").values_list("pk", flat=True))
    transitions = 0
    for event_id in due_ids:
        previous = Event.objects.filter(pk=event_id).values_list("status", flat=True).first()
        event = refresh_event_lifecycle(event_id, now)
        transitions += previous != event.status

    cutoff = now - timedelta(days=RETENTION_DAYS)
    purge_ids = Event.objects.filter(
        status=Event.Status.COMPLETED, completed_at__lte=cutoff,
    ).values_list("pk", flat=True)
    purge_ids = list(purge_ids) + list(Event.objects.filter(
        status=Event.Status.EXPIRED, expired_at__lte=cutoff,
    ).values_list("pk", flat=True))
    purged = sum(purge_event_personal_data(event_id, now) for event_id in purge_ids)
    return {"transitioned": transitions, "purged": purged}
