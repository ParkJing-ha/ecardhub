"""JWT sessions must retain the security state verified at sign-in."""
from django.contrib.auth.models import update_last_login
from django.db import transaction
from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.utils import get_md5_hash_password

from .models import User


def validate_session(user, token):
    if (not user.is_active or token.get("auth_version", 0) != user.auth_version
            or (user.two_factor_enabled and token.get("mfa") is not True)
            or (api_settings.CHECK_REVOKE_TOKEN and token.get(api_settings.REVOKE_TOKEN_CLAIM) != get_md5_hash_password(user.password))):
        raise AuthenticationFailed("This session has expired. Sign in again.", code="session_revoked")


class SessionJWTAuthentication(JWTAuthentication):
    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        validate_session(user, validated_token)
        return user


class SessionTokenRefreshSerializer(TokenRefreshSerializer):
    def validate(self, attrs):
        token = RefreshToken(attrs["refresh"])
        with transaction.atomic():
            try:
                user = User.objects.select_for_update().get(pk=token[api_settings.USER_ID_CLAIM])
            except (User.DoesNotExist, KeyError, ValueError, TypeError):
                raise AuthenticationFailed("This session has expired. Sign in again.") from None
            validate_session(user, token)
            # SimpleJWT preserves the session version and authorization claims when rotating.
            return super().validate(attrs)


def session_tokens(user, *, mfa=False, admin_console=False):
    refresh = RefreshToken.for_user(user)
    refresh["auth_version"] = user.auth_version
    refresh["mfa"] = mfa
    refresh["admin_console"] = admin_console
    if api_settings.UPDATE_LAST_LOGIN:
        update_last_login(None, user)
    return {
        "refresh": str(refresh), "access": str(refresh.access_token),
        "user": {
            "id": user.pk, "full_name": user.full_name, "email": user.email,
            "phone_number": user.phone_number, "role": user.role,
            "two_factor_enabled": user.two_factor_enabled,
        },
    }
