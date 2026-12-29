import django.db.models.deletion
from django.db import migrations, models


def preserve_existing_sends(apps, schema_editor):
    Invitation = apps.get_model("events_app", "Invitation")
    NotificationLog = apps.get_model("events_app", "NotificationLog")
    Delivery = apps.get_model("events_app", "InvitationDelivery")
    database = schema_editor.connection.alias
    channels = ("sms", "whatsapp", "email")
    priorities = {"sent": 4, "unknown": 3, "sending": 2, "tested": 1, "failed": 1, "draft": 0}
    aliases = {"delivered": "sent", "queued": "sending"}
    effective = {}
    logs = NotificationLog.objects.using(database).filter(channel__in=channels).order_by("created_at", "pk")
    for log in logs.iterator(chunk_size=500):
        state = aliases.get(log.status, log.status)
        if state not in priorities:
            # An unfamiliar historical result must not silently authorize a resend.
            state = "unknown"
        key = (log.invitation_id, log.channel)
        previous = effective.get(key)
        if previous is None or priorities[state] >= priorities[previous.status]:
            effective[key] = Delivery(
                invitation_id=log.invitation_id, channel=log.channel,
                status=state, notification_id=log.pk,
            )
    for invitation in Invitation.objects.using(database).filter(channel__in=channels).iterator(chunk_size=500):
        key = (invitation.pk, invitation.channel)
        state = aliases.get(invitation.status, invitation.status)
        if key not in effective and state in priorities and state != "draft":
            effective[key] = Delivery(invitation_id=invitation.pk, channel=invitation.channel, status=state)
    Delivery.objects.using(database).bulk_create(list(effective.values()), batch_size=500)


class Migration(migrations.Migration):
    dependencies = [("events_app", "0012_classify_existing_events")]
    operations = [
        migrations.CreateModel(
            name="InvitationDelivery",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("channel", models.CharField(choices=[("sms", "SMS"), ("whatsapp", "WhatsApp"), ("email", "Email")], max_length=12)),
                ("status", models.CharField(choices=[("draft", "Draft"), ("sending", "Sending"), ("sent", "Sent"), ("failed", "Failed"), ("unknown", "Unknown"), ("tested", "Tested")], default="draft", max_length=20)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("invitation", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="deliveries", to="events_app.invitation")),
                ("notification", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="delivery_states", to="events_app.notificationlog")),
            ],
            options={"constraints": [models.UniqueConstraint(fields=("invitation", "channel"), name="unique_invitation_delivery_channel")]},
        ),
        migrations.RunPython(preserve_existing_sends, migrations.RunPython.noop),
    ]
