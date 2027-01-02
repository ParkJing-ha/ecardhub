"""FR-19: possession of the saved contact is verified before password changes."""
import logging
import secrets
import uuid
from datetime import timedelta
from smtplib import SMTPException

from django.conf import settings
from django.contrib.auth.hashers import make_password, check_password
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone
from django.utils.crypto import salted_hmac, constant_time_compare
from rest_framework import serializers
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle
from rest_framework.views import APIView
from .authentication import SessionJWTAuthentication
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken, BlacklistedToken

from events_app.sms import normalize_phone, send_sms, SMSError
from .models import User, PasswordRecovery, TwoFactorChallenge
from .security_email import send_security_code

logger = logging.getLogger(__name__)
GENERIC_MESSAGE = "If an active account matches, a verification code will be sent to its registered contact. Codes expire in 10 minutes."
INVALID_CODE = "Invalid or expired verification code. Request a new code and try again."


def fingerprint(user):
    return salted_hmac("password-recovery", user.password).hexdigest()


class RecoveryRequestSerializer(serializers.Serializer):
    channel = serializers.ChoiceField(choices=["email", "sms"])
    identifier = serializers.CharField(max_length=254)

    def validate(self, attrs):
        if attrs["channel"] == "email":
            attrs["identifier"] = serializers.EmailField().run_validation(attrs["identifier"])
        else:
            try:
                attrs["identifier"] = normalize_phone(attrs["identifier"])
            except SMSError:
                raise serializers.ValidationError({"identifier": "Enter a valid Tanzanian mobile number."}) from None
        return attrs


class RecoveryConfirmSerializer(serializers.Serializer):
    request_id = serializers.UUIDField()
    code = serializers.RegexField(r"^[0-9]{6}$", max_length=6, trim_whitespace=True)
    password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)
    confirm_password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)

    def validate(self, attrs):
        if attrs["password"] != attrs["confirm_password"]:
            raise serializers.ValidationError({"confirm_password": "Passwords do not match."})
        return attrs


class RecoveryThrottle(AnonRateThrottle):
    scope = "password_recovery"
    rate = "10/min"


class RecoveryView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [RecoveryThrottle]


class PasswordChangeRequestSerializer(serializers.Serializer):
    channel = serializers.ChoiceField(choices=["email", "sms"])


class PasswordRecoveryRequestView(RecoveryView):
    purpose = "recovery"

    def eligible_candidates(self, candidates):
        if self.purpose == "recovery":
            return candidates.exclude(role=User.Role.SUPER_ADMIN)
        return candidates

    def post(self, request):
        serializer_class = PasswordChangeRequestSerializer if self.purpose == "change" else RecoveryRequestSerializer
        serializer = serializer_class(data=request.data)
        serializer.is_valid(raise_exception=True)
        channel = serializer.validated_data["channel"]
        request_id = uuid.uuid4()
        answer = {"message": GENERIC_MESSAGE, "request_id": str(request_id)}
        if self.purpose == "change":
            candidates = User.objects.filter(pk=request.user.pk, is_active=True)
        else:
            identifier = serializer.validated_data["identifier"]
            if channel == "email":
                candidates = User.objects.filter(email__iexact=identifier, is_active=True)
            else:
                candidates = User.objects.filter(is_active=True, phone_number__in=[identifier, "+" + identifier, "00" + identifier, "0" + identifier[3:]])
        candidates = self.eligible_candidates(candidates)
        # Ambiguous legacy contacts must not reset an arbitrary account.
        ids = list(candidates.values_list("pk", flat=True)[:2])
        if len(ids) != 1:
            return Response(answer, status=202)
        code = f"{secrets.randbelow(1000000):06d}"
        now = timezone.now()
        with transaction.atomic():
            user = User.objects.select_for_update().get(pk=ids[0])
            recent = PasswordRecovery.objects.filter(user=user, created_at__gte=now - timedelta(hours=1))
            if recent.count() >= 5 or recent.filter(created_at__gte=now - timedelta(seconds=60)).exists():
                if self.purpose == "change":
                    return Response({"detail": "Wait at least 60 seconds between requests; at most 5 codes per hour."}, status=429)
                return Response(answer, status=202)
            challenge = PasswordRecovery.objects.create(
                id=request_id, user=user, channel=channel, purpose=self.purpose,
                code_hash=make_password(code), password_fingerprint=fingerprint(user),
                expires_at=now + timedelta(minutes=10),
            )
        delivered = False
        try:
            action = "change" if self.purpose == "change" else "reset"
            text = f"APEXKADI password {action} code: {code}. Valid for 10 minutes. Do not share this code. Ignore if you did not request this."
            if channel == "sms":
                if settings.NEXTSMS_TEST_MODE or settings.NEXTSMS_SENDER_ID != "APEXKADI":
                    raise SMSError("Recovery requires live SMS with APEXKADI sender.")
                send_sms(normalize_phone(user.phone_number), text)
                delivered = True  # Provider accepted; possession still requires the code.
            else:
                delivered = send_security_code(user.email, code, self.purpose, send=send_mail)
        except (SMTPException, OSError, ValueError, SMSError):
            # No OTP, contact, credentials or provider payload in application logs.
            logger.warning("Password recovery delivery failed for request %s", request_id)
        if delivered:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=user.pk)
                challenge.delivered = True
                challenge.save(update_fields=["delivered"])
        if self.purpose == "change":
            if not delivered:
                return Response({"detail": "Unable to send the code. Try another registered verification method or contact support."}, status=503)
            answer["message"] = "Verification code sent to your registered contact. It expires in 10 minutes."
        return Response(answer, status=202)


class PasswordRecoveryConfirmView(RecoveryView):
    purpose = "recovery"

    def eligible_user(self, user):
        return self.purpose != "recovery" or user.role != User.Role.SUPER_ADMIN

    def post(self, request):
        serializer = RecoveryConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        challenges = PasswordRecovery.objects.filter(pk=data["request_id"], purpose=self.purpose)
        if self.purpose == "change":
            challenges = challenges.filter(user=request.user)
        user_id = challenges.values_list("user_id", flat=True).first()
        if user_id is None:
            return Response({"detail": INVALID_CODE}, status=400)
        with transaction.atomic():
            user = User.objects.select_for_update().get(pk=user_id)
            challenge = PasswordRecovery.objects.select_for_update().get(pk=data["request_id"])
            if (not self.eligible_user(user) or not user.is_active or not challenge.delivered or challenge.consumed or
                    challenge.expires_at <= timezone.now() or challenge.attempts >= 5 or
                    not constant_time_compare(challenge.password_fingerprint, fingerprint(user))):
                return Response({"detail": INVALID_CODE}, status=400)
            challenge.attempts += 1
            challenge.save(update_fields=["attempts"])
            if not check_password(data["code"], challenge.code_hash):
                return Response({"detail": INVALID_CODE}, status=400)
            try:
                validate_password(data["password"], user=user)
            except DjangoValidationError as exc:
                return Response({"password": exc.messages}, status=400)
            if user.check_password(data["password"]):
                return Response({"password": ["Choose a password different from your current password."]}, status=400)
            user.set_password(data["password"])
            user.auth_version += 1
            verified_field = "email_verified_at" if challenge.channel == "email" else "phone_verified_at"
            setattr(user, verified_field, timezone.now())
            user.save(update_fields=["password", verified_field, "auth_version"])
            PasswordRecovery.objects.filter(user=user, consumed=False).update(consumed=True)
            TwoFactorChallenge.objects.filter(user=user, consumed=False).update(consumed=True)
            for token in OutstandingToken.objects.filter(user=user):
                BlacklistedToken.objects.get_or_create(token=token)
        return Response({"message": "Password reset successfully. Sign in with your new password."})


class AdminPasswordRecoveryRequestView(PasswordRecoveryRequestView):
    """Same recovery service, isolated purpose and Super Admin account scope."""

    purpose = "admin"

    def eligible_candidates(self, candidates):
        return candidates.filter(role=User.Role.SUPER_ADMIN)


class AdminPasswordRecoveryConfirmView(PasswordRecoveryConfirmView):
    purpose = "admin"

    def eligible_user(self, user):
        return user.role == User.Role.SUPER_ADMIN


class PasswordChangeThrottle(UserRateThrottle):
    scope = "password_change"
    rate = "10/min"


class PasswordChangeRequestView(PasswordRecoveryRequestView):
    purpose = "change"
    permission_classes = [IsAuthenticated]
    authentication_classes = [SessionJWTAuthentication]
    throttle_classes = [PasswordChangeThrottle]


class PasswordChangeConfirmView(PasswordRecoveryConfirmView):
    purpose = "change"
    permission_classes = [IsAuthenticated]
    authentication_classes = [SessionJWTAuthentication]
    throttle_classes = [PasswordChangeThrottle]
