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
    purpose = models.CharField(max_length=8, default="recovery", choices=[("recovery", "Recovery"), ("change", "Change")])
    code_hash = models.CharField(max_length=128)
    password_fingerprint = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    delivered = models.BooleanField(default=False)
    consumed = models.BooleanField(default=False)

    class Meta:
        indexes = [models.Index(fields=["user", "created_at"], name="recovery_user_created_idx")]
