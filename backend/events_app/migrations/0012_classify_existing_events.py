from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.db import migrations
from django.utils import timezone


EAT = ZoneInfo("Africa/Dar_es_Salaam")


def classify_existing_events(apps, schema_editor):
    Event = apps.get_model("events_app", "Event")
    EventStatusChange = apps.get_model("events_app", "EventStatusChange")
    today = timezone.now().astimezone(EAT).date()
    for event in Event.objects.all().iterator():
        has_cards = event.invitations.exists()
        is_past = event.event_date < today
        old_status = event.status
        if old_status in ("completed", "expired"):
            new_status = old_status
        elif is_past:
            new_status = "completed" if has_cards or old_status == "active" else "expired"
        else:
            new_status = "active" if has_cards or old_status == "active" else "draft"
        boundary = timezone.make_aware(
            datetime.combine(event.event_date + timedelta(days=1), time.min), EAT,
        )
        updates = {"status": new_status}
        if new_status == "completed":
            updates["completed_at"] = event.completed_at or (boundary if is_past else timezone.now())
        elif new_status == "expired":
            updates["expired_at"] = event.expired_at or (boundary if is_past else timezone.now())
        Event.objects.filter(pk=event.pk).update(**updates)
        if old_status != new_status:
            reason = {
                "active": "card_generated",
                "completed": "scheduled_completion",
                "expired": "scheduled_expiry",
            }.get(new_status)
            if reason:
                if new_status == "completed":
                    changed_at = event.completed_at or boundary
                elif new_status == "expired":
                    changed_at = event.expired_at or boundary
                else:
                    changed_at = event.invitations.order_by("created_at").values_list(
                        "created_at", flat=True,
                    ).first() or timezone.now()
                EventStatusChange.objects.create(
                    event_id=event.pk,
                    old_status=old_status,
                    new_status=new_status,
                    reason=reason,
                    changed_at=changed_at,
                )


class Migration(migrations.Migration):
    dependencies = [
        ("events_app", "0011_event_completed_at_event_expired_at_and_more"),
    ]

    operations = [migrations.RunPython(classify_existing_events, migrations.RunPython.noop)]
