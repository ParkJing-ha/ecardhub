import uuid
from django.db import models
from django.contrib.auth.models import AbstractBaseUser, PermissionsMixin
from django.utils import timezone

from .managers import UserManager


class User(AbstractBaseUser, PermissionsMixin):
    class Role(models.TextChoices):
        SUPER_ADMIN = "super_admin", "Super Admin"
        EVENT_HOST = "event_host", "Event Host"
        USHER = "usher", "Usher"

    full_name = models.CharField(max_length=150)

    email = models.EmailField(
        unique=True
    )

    phone_number = models.CharField(
        max_length=20,
        unique=True
    )

    is_active = models.BooleanField(
        default=True
    )

    is_staff = models.BooleanField(
        default=False
    )

    role = models.CharField(
        max_length=30,
        choices=Role.choices,
        default=Role.EVENT_HOST,
    )

    email_verified_at = models.DateTimeField(null=True, blank=True)
    phone_verified_at = models.DateTimeField(null=True, blank=True)
    two_factor_enabled = models.BooleanField(default=False)
    auth_version = models.PositiveIntegerField(default=0)

    date_joined = models.DateTimeField(
        default=timezone.now
    )

    USERNAME_FIELD = "email"

    REQUIRED_FIELDS = [
        "full_name",
        "phone_number",
    ]

    objects = UserManager()

    def __str__(self):
        return self.email


class PasswordRecovery(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="password_recoveries")
    channel = models.CharField(max_length=5, choices=[("email", "Email"), ("sms", "SMS")])
    purpose = models.CharField(max_length=8, default="recovery", choices=[("recovery", "Recovery"), ("change", "Change"), ("admin", "Administrator recovery")])
    code_hash = models.CharField(max_length=128)
    password_fingerprint = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    delivered = models.BooleanField(default=False)
    consumed = models.BooleanField(default=False)

    class Meta:
        indexes = [models.Index(fields=["user", "created_at"], name="recovery_user_created_idx")]


class TwoFactorChallenge(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="two_factor_challenges")
    purpose = models.CharField(max_length=16, choices=[
        ("login", "Login"),
        ("enable", "Enable"),
        ("disable", "Disable"),
        ("admin_login", "Administrator login"),
        ("admin_enable", "Administrator security setup"),
    ])
    code_hash = models.CharField(max_length=128)
    security_fingerprint = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    delivered = models.BooleanField(default=False)
    consumed = models.BooleanField(default=False)

    class Meta:
        indexes = [models.Index(fields=["user", "purpose", "created_at"], name="twofactor_user_purpose_idx")]


class PendingRegistration(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    full_name = models.CharField(max_length=150)
    email = models.EmailField()
    phone_number = models.CharField(max_length=20)
    password_hash = models.CharField(max_length=128)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    email_verified_at = models.DateTimeField(null=True, blank=True)
    phone_verified_at = models.DateTimeField(null=True, blank=True)
    consumed = models.BooleanField(default=False)


class RegistrationRecipient(models.Model):
    # A stable, private key permits locking quotas even before an account exists.
    key = models.CharField(max_length=64, primary_key=True)


class RegistrationCode(models.Model):
    registration = models.ForeignKey(PendingRegistration, on_delete=models.CASCADE, related_name="codes")
    recipient = models.ForeignKey(RegistrationRecipient, on_delete=models.CASCADE, related_name="codes")
    channel = models.CharField(max_length=5, choices=[("email", "Email"), ("sms", "SMS")])
    code_hash = models.CharField(max_length=128)
    created_at = models.DateTimeField(auto_now_add=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    delivered = models.BooleanField(default=False)
    consumed = models.BooleanField(default=False)

    class Meta:
        indexes = [models.Index(fields=["recipient", "created_at"], name="signup_recipient_created_idx")]
