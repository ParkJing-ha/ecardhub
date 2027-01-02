"""Email OTP challenges for login and confirmed 2FA settings changes."""
import logging
import math
import secrets
from datetime import timedelta
from smtplib import SMTPException

from django.contrib.auth.hashers import check_password, make_password
from django.db import transaction
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac
from rest_framework import serializers
from rest_framework.exceptions import APIException, Throttled
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle
from rest_framework.views import APIView

from .authentication import session_tokens, validate_session
from .models import User, TwoFactorChallenge, PasswordRecovery
from .security_email import send_security_code

logger = logging.getLogger(__name__)
INVALID = "Invalid or expired verification code. Sign in or request a new code again."


class DeliveryUnavailable(APIException):
    status_code = 503
    default_detail = "Unable to send the email code. Please try again later."


def fingerprint(user):
    return salted_hmac("two-factor-challenge", f"{user.password}|{user.email.casefold()}|{user.auth_version}|{user.two_factor_enabled}").hexdigest()


def challenge_valid(challenge, user, purpose):
    return (
        user.is_active and challenge.purpose == purpose and challenge.delivered
        and not challenge.consumed and challenge.attempts < 5
        and challenge.expires_at > timezone.now()
        and constant_time_compare(challenge.security_fingerprint, fingerprint(user))
        and (not user.two_factor_enabled if purpose in {"enable", "admin_enable"} else user.two_factor_enabled)
    )


def issue_locked(user, purpose, *, deadline=None):
    """Caller holds the user row lock. Failed delivery remains rate-limited."""
    now = timezone.now()
    recent = TwoFactorChallenge.objects.filter(user=user, purpose=purpose, created_at__gte=now - timedelta(hours=1))
    latest = recent.order_by("-created_at").first()
    if latest and latest.created_at > now - timedelta(seconds=60):
        raise Throttled(wait=math.ceil(60 - (now - latest.created_at).total_seconds()))
    if recent.count() >= 5:
        raise Throttled(wait=3600, detail="At most five email codes per hour. Please try later.")
    code = f"{secrets.randbelow(1_000_000):06d}"
    TwoFactorChallenge.objects.filter(user=user, purpose=purpose, consumed=False).update(consumed=True)
    challenge = TwoFactorChallenge.objects.create(
        user=user, purpose=purpose, code_hash=make_password(code),
        security_fingerprint=fingerprint(user), expires_at=deadline or now + timedelta(minutes=10),
    )
    try:
        send_security_code(user.email, code, purpose)
    except (SMTPException, OSError, ValueError):
        logger.warning("Two-factor email delivery failed for request %s", challenge.pk)
    else:
        challenge.delivered = True
        challenge.save(update_fields=["delivered"])
    return challenge


def challenge_response(challenge, user):
    if not challenge.delivered:
        raise DeliveryUnavailable()
    local, _, domain = user.email.partition("@")
    return {
        "requires_two_factor": challenge.purpose in {"login", "admin_login"},
        "request_id": str(challenge.pk), "masked_email": f"{local[:1]}***@{domain}",
        "expires_in": max(0, math.ceil((challenge.expires_at - timezone.now()).total_seconds())),
        "resend_after": max(0, math.ceil(60 - (timezone.now() - challenge.created_at).total_seconds())),
        "message": "Verification code sent to your registered email. It expires in 10 minutes.",
    }


class ChallengeSerializer(serializers.Serializer):
    request_id = serializers.UUIDField()


class CodeSerializer(ChallengeSerializer):
    code = serializers.RegexField(r"^[0-9]{6}$", max_length=6)


class ActionSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["enable", "disable"])


class LoginCodeThrottle(AnonRateThrottle):
    scope = "two_factor_login"
    rate = "30/min"

    def get_cache_key(self, request, view):
        # Browser requests share the Next proxy IP; scope limits to a challenge.
        identity = salted_hmac("two-factor-throttle", self.get_ident(request) + ":" + str(request.data.get("request_id", ""))).hexdigest()
        return self.cache_format % {"scope": self.scope, "ident": identity}


class SettingsCodeThrottle(UserRateThrottle):
    scope = "two_factor_settings"
    rate = "10/min"


class LoginChallengeView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [LoginCodeThrottle]

    def post(self, request, action):
        serializer = CodeSerializer(data=request.data) if action == "verify" else ChallengeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        request_id = serializer.validated_data["request_id"]
        owner_id = TwoFactorChallenge.objects.filter(pk=request_id, purpose="login").values_list("user_id", flat=True).first()
        if owner_id is None:
            return Response({"detail": INVALID}, status=400)
        with transaction.atomic():
            user = User.objects.select_for_update().filter(pk=owner_id).first()
            challenge = TwoFactorChallenge.objects.select_for_update().filter(pk=request_id).first()
            if not user or not challenge or not challenge_valid(challenge, user, "login"):
                return Response({"detail": INVALID}, status=400)
            if action == "status":
                return Response(challenge_response(challenge, user))
            if action == "cancel":
                challenge.consumed = True
                challenge.save(update_fields=["consumed"])
                return Response({"message": "Sign-in cancelled."})
            if action == "resend":
                # Resends cannot extend the deadline for the original password proof.
                replacement = issue_locked(user, "login", deadline=challenge.expires_at)
            else:
                challenge.attempts += 1
                valid = check_password(serializer.validated_data["code"], challenge.code_hash)
                challenge.consumed = valid or challenge.attempts >= 5
                challenge.save(update_fields=["attempts", "consumed"])
                if not valid:
                    return Response({"detail": INVALID}, status=400)
                user.email_verified_at = timezone.now()
                user.save(update_fields=["email_verified_at"])
                return Response(session_tokens(user, mfa=True))
        if not replacement.delivered:
            return Response({"detail": DeliveryUnavailable.default_detail, "restart_required": True}, status=503)
        return Response(challenge_response(replacement, user), status=202)


class SettingsChallengeView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [SettingsCodeThrottle]

    def post(self, request, action):
        serializer = ActionSerializer(data=request.data) if action == "request" else CodeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            user = User.objects.select_for_update().get(pk=request.user.pk)
            if request.auth is not None:
                validate_session(user, request.auth)
            if action == "request":
                purpose = serializer.validated_data["action"]
                if user.two_factor_enabled == (purpose == "enable"):
                    return Response({"detail": "Two-step verification is already in that state."}, status=400)
                challenge = issue_locked(user, purpose)
            else:
                challenge = TwoFactorChallenge.objects.select_for_update().filter(
                    pk=serializer.validated_data["request_id"], user=user,
                    purpose__in=["enable", "disable"],
                ).first()
                if not challenge or not challenge_valid(challenge, user, challenge.purpose):
                    return Response({"detail": INVALID}, status=400)
                challenge.attempts += 1
                if not check_password(serializer.validated_data["code"], challenge.code_hash):
                    challenge.consumed = challenge.attempts >= 5
                    challenge.save(update_fields=["attempts", "consumed"])
                    return Response({"detail": INVALID}, status=400)
                user.two_factor_enabled = challenge.purpose == "enable"
                user.email_verified_at = timezone.now()
                user.auth_version += 1
                user.save(update_fields=["two_factor_enabled", "email_verified_at", "auth_version"])
                TwoFactorChallenge.objects.filter(user=user, consumed=False).update(consumed=True)
                PasswordRecovery.objects.filter(user=user, consumed=False).update(consumed=True)
                return Response({"two_factor_enabled": user.two_factor_enabled, "reauthentication_required": True,
                                 "message": "Two-step verification updated. Sign in again."})
        return Response(challenge_response(challenge, user), status=202)
