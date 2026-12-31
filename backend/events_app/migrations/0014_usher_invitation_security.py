from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("events_app", "0013_invitation_delivery")]

    operations = [
        migrations.AddField(
            model_name="usher",
            name="invitation_token_hash",
            field=models.CharField(blank=True, db_index=True, max_length=64),
        ),
        migrations.AddField(
            model_name="usher",
            name="invitation_expires_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="usher",
            name="invitation_used_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="usher",
            name="revoked_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
