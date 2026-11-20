from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("events_app", "0005_card_generation_snapshots")]
    operations = [
        migrations.AddField(model_name="notificationlog", name="provider_message_id", field=models.CharField(max_length=255, blank=True)),
        migrations.AddField(model_name="notificationlog", name="error", field=models.TextField(blank=True)),
    ]
