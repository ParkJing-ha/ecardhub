from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("events_app", "0006_notification_sms_result")]
    operations = [
        migrations.AddField(
            model_name="event", name="dress_code_text",
            field=models.CharField(max_length=120, blank=True),
        ),
    ]
