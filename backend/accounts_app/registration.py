"""Verify both signup contacts before creating an account or issuing a session."""
import logging
import math
import secrets
from datetime import timedelta
from smtplib import SMTPException

from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.crypto import salted_hmac
from rest_framework import serializers
from rest_framework.exceptions import Throttled
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from events_app.sms import send_sms, SMSError
from .models import User, PendingRegistration, RegistrationRecipient, RegistrationCode
from .security_email import send_security_code
from .serializers import RegisterSerializer, validate_contact_email, validate_contact_phone

logger = logging.getLogger(__name__)
INVALID = "Invalid or expired registration. Start registration again."


def recipient_keys(email, phone):
    return {channel: salted_hmac("registration-recipient", f"{channel}:{value}", algorithm="sha256").hexdigest()
            for channel, value in [("email", email), ("sms", phone)]}


def lock_recipients(keys):
    for key in sorted(keys.values()):
        RegistrationRecipient.objects.get_or_create(pk=key)
        RegistrationRecipient.objects.select_for_update().get(pk=key)


def check_quota(key):
    now = timezone.now()
    recent = RegistrationCode.objects.filter(recipient_id=key, created_at__gte=now - timedelta(hours=1))
    latest = recent.order_by("-created_at").first()
    if latest and latest.created_at > now - timedelta(seconds=60):
        raise Throttled(wait=math.ceil(60 - (now - latest.created_at).total_seconds()))
    if recent.count() >= 5:
        raise Throttled(wait=3600, detail="At most five verification codes per contact per hour.")


def issue_code(registration, channel, key):
    # The recipient row is locked by the caller. Failed sends also use quota.
    RegistrationCode.objects.filter(registration=registration, channel=channel, consumed=False).update(consumed=True)
    code = f"{secrets.randbelow(1_000_000):06d}"
    challenge = RegistrationCode.objects.create(
        registration=registration, channel=channel, recipient_id=key, code_hash=make_password(code),
    )
    try:
        if channel == "email":
            send_security_code(registration.email, code, "register")
        else:
            if settings.NEXTSMS_TEST_MODE or settings.NEXTSMS_SENDER_ID != "APEXKADI":
                raise SMSError("Registration requires live SMS with APEXKADI sender.")
            send_sms(registration.phone_number,
                     f"APEXKADI account registration code: {code}. Expires 10 minutes after your registration request. Do not share this code. Ignore if not requested.")
    except (SMTPException, OSError, ValueError, SMSError):
        logger.warning("Registration %s delivery failed for request %s", channel, registration.pk)
    else:
        challenge.delivered = True
        challenge.save(update_fields=["delivered"])


def metadata(registration):
    now = timezone.now()
    keys = recipient_keys(registration.email, registration.phone_number)
    latest = {channel: registration.codes.filter(channel=channel).order_by("-pk").first() for channel in keys}
    cooldown = {}
    for channel, key in keys.items():
        sent = RegistrationCode.objects.filter(recipient_id=key).order_by("-created_at").first()
        cooldown[channel] = max(0, math.ceil(60 - (now - sent.created_at).total_seconds())) if sent else 0
    local, _, domain = registration.email.partition("@")
    return {
        "requires_verification": True, "request_id": str(registration.pk),
        "masked_email": f"{local[:1]}***@{domain}", "masked_phone": f"+255***{registration.phone_number[-4:]}",
        "expires_in": max(0, math.ceil((registration.expires_at - now).total_seconds())),
        "email_verified": registration.email_verified_at is not None,
        "sms_verified": registration.phone_verified_at is not None,
        "email_delivered": bool(latest["email"] and latest["email"].delivered),
        "sms_delivered": bool(latest["sms"] and latest["sms"].delivered),
        "resend_after": cooldown,
    }


class RegistrationThrottle(AnonRateThrottle):
    scope = "registration"
    rate = "30/min"

    def get_cache_key(self, request, view):
        # The web proxy shares an IP. Separate visitors retain separate limits;
        # the database additionally enforces recipient quotas across new IDs.
        identity = str(request.data.get("request_id") or request.data.get("email", "")).strip().casefold()
        digest = salted_hmac("registration-throttle", self.get_ident(request) + ":" + identity).hexdigest()
        return self.cache_format % {"scope": self.scope, "ident": digest}


class PublicRegistrationView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [RegistrationThrottle]


class RegistrationStartThrottle(AnonRateThrottle):
    scope = "registration_start"
    rate = "60/min"


class RegisterView(PublicRegistrationView):
    throttle_classes = [RegistrationStartThrottle, RegistrationThrottle]

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        keys = recipient_keys(data["email"], data["phone_number"])
        with transaction.atomic():
            lock_recipients(keys)
            for key in keys.values():
                check_quota(key)
            registration = PendingRegistration.objects.create(
                full_name=data["full_name"], email=data["email"], phone_number=data["phone_number"],
                password_hash=make_password(data["password"]), expires_at=timezone.now() + timedelta(minutes=10),
            )
            for channel, key in keys.items():
                issue_code(registration, channel, key)
            answer = metadata(registration)
        return Response(answer, status=202)


class RegistrationActionSerializer(serializers.Serializer):
    request_id = serializers.UUIDField()
    channel = serializers.ChoiceField(choices=["email", "sms"], required=False)
    code = serializers.RegexField(r"^[0-9]{6}$", max_length=6, required=False)

    def validate(self, attrs):
        action = self.context["action"]
        if action in {"resend", "verify"} and "channel" not in attrs:
            raise serializers.ValidationError({"channel": "Choose email or sms."})
        if action == "verify" and "code" not in attrs:
            raise serializers.ValidationError({"code": "Enter the six-digit verification code."})
        return attrs


class RegistrationChallengeView(PublicRegistrationView):
    def post(self, request, action):
        serializer = RegistrationActionSerializer(data=request.data, context={"action": action})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        with transaction.atomic():
            if action == "resend":
                pending = PendingRegistration.objects.filter(pk=data["request_id"]).first()
                if pending:
                    lock_recipients(recipient_keys(pending.email, pending.phone_number))
            registration = PendingRegistration.objects.select_for_update().filter(pk=data["request_id"]).first()
            if not registration or registration.consumed or registration.expires_at <= timezone.now():
                if registration and not registration.consumed:
                    registration.consumed = True
                    registration.password_hash = ""
                    registration.save(update_fields=["consumed", "password_hash"])
                return Response({"detail": INVALID, "restart_required": True}, status=400)
            if action == "cancel":
                registration.consumed = True
                registration.password_hash = ""
                registration.save(update_fields=["consumed", "password_hash"])
                registration.codes.update(consumed=True)
                return Response({"message": "Registration cancelled."})
            if action == "status":
                return Response(metadata(registration))
            channel = data["channel"]
            field = "email_verified_at" if channel == "email" else "phone_verified_at"
            if getattr(registration, field) is not None:
                return Response({"detail": "This contact has already been verified."}, status=400)
            if action == "resend":
                key = recipient_keys(registration.email, registration.phone_number)[channel]
                check_quota(key)
                issue_code(registration, channel, key)
                return Response(metadata(registration), status=202)
            challenge = registration.codes.select_for_update().filter(channel=channel).order_by("-pk").first()
            if not challenge or challenge.consumed or not challenge.delivered or challenge.attempts >= 5:
                return Response({"detail": "Invalid verification code. Request another code."}, status=400)
            challenge.attempts += 1
            valid = check_password(data["code"], challenge.code_hash)
            challenge.consumed = valid or challenge.attempts >= 5
            challenge.save(update_fields=["attempts", "consumed"])
            if not valid:
                return Response({"detail": "Invalid verification code. Check the code and try again."}, status=400)
            setattr(registration, field, timezone.now())
            registration.save(update_fields=[field])
            if not (registration.email_verified_at and registration.phone_verified_at):
                return Response(metadata(registration))
            try:
                # Recheck contacts: another signup or profile edit may have taken
                # one since this registration started. The unique insert is final.
                with transaction.atomic():
                    validate_contact_email(registration.email)
                    validate_contact_phone(registration.phone_number)
                    User.objects.create(
                        full_name=registration.full_name, email=registration.email,
                        phone_number=registration.phone_number, password=registration.password_hash,
                        email_verified_at=registration.email_verified_at, phone_verified_at=registration.phone_verified_at,
                    )
            except (IntegrityError, serializers.ValidationError):
                registration.consumed = True
                registration.password_hash = ""
                registration.save(update_fields=["consumed", "password_hash"])
                return Response({"detail": "Email or phone number is already registered. Sign in or start registration again.", "restart_required": True}, status=400)
            registration.consumed = True
            registration.password_hash = ""
            registration.save(update_fields=["consumed", "password_hash"])
            registration.codes.update(consumed=True)
            return Response({"registration_complete": True, "message": "Email and phone verified. Account created. Sign in to continue."}, status=201)
