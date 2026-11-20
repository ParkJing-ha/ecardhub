import re

import django.core.validators
from django.db import migrations, models


def assign_four_digit_codes(apps, schema_editor):
    Invitation = apps.get_model("events_app", "Invitation")
    database = schema_editor.connection.alias
    invitations = Invitation.objects.using(database)
    event_ids = invitations.order_by().values_list("event_id", flat=True).distinct()
    for event_id in event_ids.iterator():
        cards = list(invitations.filter(event_id=event_id).order_by("pk"))
        used = set()
        pending = []
        for card in cards:
            if re.fullmatch(r"[0-9]{4}", card.invitation_code or "") and card.invitation_code not in used:
                used.add(card.invitation_code)
            else:
                pending.append(card)
        available = (f"{number:04d}" for number in range(1, 10_000)
                     if f"{number:04d}" not in used)
        for card in pending:
            try:
                card.invitation_code = next(available)
            except StopIteration as exc:
                raise RuntimeError(
                    f"Event {event_id} has too many cards for four-digit numbering."
                ) from exc
        if pending:
            # Change only the printed number. Existing QR payloads and check-in
            # relationships continue to identify the same invitations.
            invitations.bulk_update(pending, ["invitation_code"], batch_size=500)


class Migration(migrations.Migration):
    dependencies = [
        ("events_app", "0008_usher_user"),
    ]

    operations = [
        # Events may reuse numbers, so remove global uniqueness before renumbering.
        migrations.AlterField(
            model_name="invitation",
            name="invitation_code",
            field=models.CharField(max_length=40),
        ),
        # Old visible numbers cannot always be recovered from the separate QR
        # payload. Keep the data migration irreversible rather than inventing them.
        migrations.RunPython(assign_four_digit_codes),
        migrations.AlterField(
            model_name="invitation",
            name="invitation_code",
            field=models.CharField(
                max_length=4,
                validators=[django.core.validators.RegexValidator(
                    regex=r"\A[0-9]{4}\Z",
                    message="Card number must contain exactly four digits.",
                )],
            ),
        ),
        migrations.AddConstraint(
            model_name="invitation",
            constraint=models.UniqueConstraint(
                fields=("event", "invitation_code"),
                name="unique_invitation_code_per_event",
            ),
        ),
    ]
