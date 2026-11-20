import uuid
from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("accounts_app", "0004_passwordrecovery_purpose")]
    operations = [
        migrations.AddField(model_name="user", name="two_factor_enabled", field=models.BooleanField(default=False)),
        migrations.AddField(model_name="user", name="auth_version", field=models.PositiveIntegerField(default=0)),
        migrations.CreateModel(
            name="TwoFactorChallenge",
            fields=[
                ("id", models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
                ("purpose", models.CharField(max_length=8, choices=[("login", "Login"), ("enable", "Enable"), ("disable", "Disable")])),
                ("code_hash", models.CharField(max_length=128)),
                ("security_fingerprint", models.CharField(max_length=64)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("expires_at", models.DateTimeField()),
                ("attempts", models.PositiveSmallIntegerField(default=0)),
                ("delivered", models.BooleanField(default=False)),
                ("consumed", models.BooleanField(default=False)),
                ("user", models.ForeignKey(to=settings.AUTH_USER_MODEL, on_delete=django.db.models.deletion.CASCADE, related_name="two_factor_challenges")),
            ],
            options={"indexes": [models.Index(fields=["user", "purpose", "created_at"], name="twofactor_user_purpose_idx")]},
        ),
    ]
