from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


def normalize_legacy_rsvp_values(apps, schema_editor):
    Guest = apps.get_model("events_app", "Guest")
    Invitation = apps.get_model("events_app", "Invitation")
    database = schema_editor.connection.alias
    for model in (Guest, Invitation):
        model.objects.using(database).filter(rsvp_status="attending").update(rsvp_status="accepted")
        model.objects.using(database).filter(rsvp_status="not_attending").update(rsvp_status="declined")
        model.objects.using(database).filter(rsvp_status="maybe").update(rsvp_status="pending")


class Migration(migrations.Migration):
    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("events_app", "0009_four_digit_invitation_codes"),
    ]

    operations = [
        migrations.RunPython(normalize_legacy_rsvp_values, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="guest",
            name="rsvp_status",
            field=models.CharField(choices=[("pending", "Pending"), ("accepted", "Accepted"), ("declined", "Declined")], default="pending", max_length=20),
        ),
        migrations.AddField(
            model_name="guest",
            name="rsvp_source",
            field=models.CharField(blank=True, choices=[("manual", "Manual"), ("whatsapp", "WhatsApp")], max_length=20, null=True),
        ),
        migrations.AddField(
            model_name="guest",
            name="rsvp_updated_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AlterField(
            model_name="invitation",
            name="rsvp_status",
            field=models.CharField(choices=[("pending", "Pending"), ("accepted", "Accepted"), ("declined", "Declined")], default="pending", max_length=20),
        ),
        migrations.AddField(
            model_name="invitation",
            name="rsvp_source",
            field=models.CharField(blank=True, choices=[("manual", "Manual"), ("whatsapp", "WhatsApp")], max_length=20, null=True),
        ),
        migrations.AddField(
            model_name="invitation",
            name="rsvp_updated_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.CreateModel(
            name="RSVPChangeLog",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("old_status", models.CharField(choices=[("pending", "Pending"), ("accepted", "Accepted"), ("declined", "Declined")], max_length=20)),
                ("new_status", models.CharField(choices=[("pending", "Pending"), ("accepted", "Accepted"), ("declined", "Declined")], max_length=20)),
                ("source", models.CharField(choices=[("manual", "Manual"), ("whatsapp", "WhatsApp")], max_length=20)),
                ("external_event_id", models.CharField(blank=True, max_length=255, null=True, unique=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("actor", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="rsvp_changes", to=settings.AUTH_USER_MODEL)),
                ("guest", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="rsvp_changes", to="events_app.guest")),
                ("invitation", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="rsvp_changes", to="events_app.invitation")),
            ],
            options={"ordering": ["-created_at"]},
        ),
    ]
