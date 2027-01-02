"""Admin-only authentication steps built on ApexKadi's existing JWT and OTP services."""
from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from django.utils.crypto import salted_hmac
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny, BasePermission
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import RefreshToken

from .authentication import SessionJWTAuthentication, validate_session
from .models import PasswordRecovery, TwoFactorChallenge
from .serializers import LoginSerializer, ProfileSerializer
from .two_factor import INVALID, challenge_response, challenge_valid, issue_locked
from events_app.admin_console import AdminConsolePermission

User = get_user_model()


class AdminLoginThrottle(AnonRateThrottle):
    scope = "admin_login"
    rate = "10/min"

    def get_cache_key(self, request, view):
        email = str(request.data.get("email", "")).strip().casefold()
        identity = salted_hmac("admin-login-throttle", self.get_ident(request) + ":" + email).hexdigest()
        return self.cache_format % {"scope": self.scope, "ident": identity}


class AdminChallengeThrottle(AnonRateThrottle):
    scope = "admin_auth_challenge"
    rate = "30/min"

    def get_cache_key(self, request, view):
        identity = salted_hmac(
            "admin-challenge-throttle",
            self.get_ident(request) + ":" + str(request.data.get("request_id", "")),
        ).hexdigest()
        return self.cache_format % {"scope": self.scope, "ident": identity}


class AdminLoginSerializer(LoginSerializer):
    """The shared password check with the admin role gate applied before OTP/JWT issuance."""

    admin_only = True


class AdminLoginView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [AdminLoginThrottle]

    def get_authenticate_header(self, request):
        # Keep credential/role failures as a consistent 401 on this public route.
        return "Bearer"

    def post(self, request):
        serializer = AdminLoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(serializer.validated_data, status=status.HTTP_202_ACCEPTED)


class AdminChallengeSerializer(serializers.Serializer):
    request_id = serializers.UUIDField()


class AdminCodeSerializer(AdminChallengeSerializer):
    code = serializers.RegexField(r"^[0-9]{6}$", max_length=6, trim_whitespace=True)


class AdminAuthChallengeView(APIView):
    """Verify or manage login/setup OTPs; each flow is bound to an active Super Admin."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [AdminChallengeThrottle]

    def post(self, request, flow, action):
        purposes = {"login": "admin_login", "security-setup": "admin_enable"}
        if flow not in purposes or action not in {"status", "verify", "resend", "cancel"}:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        serializer = AdminCodeSerializer(data=request.data) if action == "verify" else AdminChallengeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        request_id = serializer.validated_data["request_id"]
        purpose = purposes[flow]
        owner_id = TwoFactorChallenge.objects.filter(pk=request_id, purpose=purpose).values_list("user_id", flat=True).first()
        if owner_id is None:
            return Response({"detail": INVALID}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            user = User.objects.select_for_update().filter(pk=owner_id).first()
            challenge = TwoFactorChallenge.objects.select_for_update().filter(pk=request_id).first()
            if (
                not user or user.role != User.Role.SUPER_ADMIN
                or not challenge or not challenge_valid(challenge, user, purpose)
            ):
                return Response({"detail": INVALID, "restart_required": True}, status=status.HTTP_400_BAD_REQUEST)

            if action == "status":
                data = challenge_response(challenge, user)
                data["requires_two_factor"] = flow == "login"
                data["requires_security_setup"] = flow == "security-setup"
                return Response(data)

            if action == "cancel":
                challenge.consumed = True
                challenge.save(update_fields=["consumed"])
                return Response({"message": "Verification cancelled."})

            if action == "resend":
                replacement = issue_locked(user, purpose, deadline=challenge.expires_at)
                return Response(challenge_response(replacement, user), status=status.HTTP_202_ACCEPTED)

            from django.contrib.auth.hashers import check_password

            challenge.attempts += 1
            valid_code = check_password(serializer.validated_data["code"], challenge.code_hash)
            challenge.consumed = valid_code or challenge.attempts >= 5
            challenge.save(update_fields=["attempts", "consumed"])
            if not valid_code:
                return Response({"detail": INVALID, "restart_required": challenge.consumed}, status=status.HTTP_400_BAD_REQUEST)

            if flow == "login":
                from .authentication import session_tokens
                return Response(session_tokens(user, mfa=True, admin_console=True))

            # First-time administrator enrollment proves both password and saved email.
            user.two_factor_enabled = True
            user.email_verified_at = timezone.now()
            user.auth_version += 1
            user.save(update_fields=["two_factor_enabled", "email_verified_at", "auth_version"])
            TwoFactorChallenge.objects.filter(user=user, consumed=False).update(consumed=True)
            PasswordRecovery.objects.filter(user=user, consumed=False).update(consumed=True)
            return Response({
                "security_setup_complete": True,
                "reauthentication_required": True,
                "message": "Two-step verification is enabled. Sign in again to continue.",
            })


class AdminLogoutSerializer(serializers.Serializer):
    refresh = serializers.CharField(required=False, allow_blank=True, write_only=True, max_length=4096)


class AdminSessionView(APIView):
    authentication_classes = [SessionJWTAuthentication]
    permission_classes = [AdminConsolePermission]

    def get(self, request):
        return Response(ProfileSerializer(request.user).data)


class AdminSessionRevocationPermission(BasePermission):
    """Let an active admin-issued session revoke itself after a role change."""

    def has_permission(self, request, view):
        user = request.user
        token = getattr(request.auth, "payload", {}) or {}
        return bool(
            user and user.is_authenticated and user.is_active and user.two_factor_enabled
            and token.get("mfa") is True and token.get("admin_console") is True
        )


class AdminLogoutView(APIView):
    """Invalidate the account session version so access tokens stop working immediately."""

    authentication_classes = [SessionJWTAuthentication]
    permission_classes = [AdminSessionRevocationPermission]

    def post(self, request):
        serializer = AdminLogoutSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            user = User.objects.select_for_update().get(pk=request.user.pk)
            validate_session(user, request.auth)

            raw_refresh = serializer.validated_data.get("refresh", "")
            if raw_refresh:
                try:
                    refresh = RefreshToken(raw_refresh)
                    if str(refresh.get(api_settings.USER_ID_CLAIM)) == str(user.pk):
                        refresh.blacklist()
                except TokenError:
                    # Incrementing auth_version below still revokes every access token.
                    pass

            user.auth_version += 1
            user.save(update_fields=["auth_version"])
        return Response({"message": "Administrator session revoked."})
