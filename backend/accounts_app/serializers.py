from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer, TokenObtainSerializer
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.exceptions import TokenError

from .models import User


class RegisterSerializer(serializers.ModelSerializer):

    password = serializers.CharField(
        write_only=True, trim_whitespace=False, max_length=128
    )

    confirm_password = serializers.CharField(
        write_only=True, trim_whitespace=False, max_length=128
    )

    class Meta:
        model = User

        fields = [
            "full_name",
            "email",
            "phone_number",
            "password",
            "confirm_password",
        ]

    def validate_email(self, value):
        return validate_contact_email(value)

    def validate_phone_number(self, value):
        return validate_contact_phone(value)

    def validate_password(self, value):
        validate_password(value)
        return value

    def validate(self, attrs):

        if attrs["password"] != attrs["confirm_password"]:
            raise serializers.ValidationError({
                "confirm_password": "Passwords do not match."
            })

        # Validate against the prospective user's identity as well as complexity.
        candidate = User(email=attrs.get("email", ""), full_name=attrs.get("full_name", ""))
        from django.core.exceptions import ValidationError as DjangoValidationError
        try:
            validate_password(attrs["password"], user=candidate)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": exc.messages}) from None
        return attrs

    def create(self, validated_data):
        raise NotImplementedError("Create accounts only through verified registration.")


class LoginSerializer(TokenObtainPairSerializer):

    admin_only = False

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        # SimpleJWT replaces declared fields in its initializer.
        self.fields["password"] = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)

    username_field = "email"

    def validate(self, attrs):

        email = attrs["email"].strip()
        matches = list(User.objects.filter(email__iexact=email).values_list("email", flat=True)[:2])
        if len(matches) > 1:
            from rest_framework.exceptions import AuthenticationFailed
            raise AuthenticationFailed("No active account found with the given credentials")
        attrs["email"] = matches[0] if matches else email.lower()
        # Authenticate the first factor without minting JWTs yet.
        TokenObtainSerializer.validate(self, attrs)
        from django.db import transaction
        from rest_framework.exceptions import AuthenticationFailed
        from .authentication import session_tokens
        from .two_factor import issue_locked, challenge_response
        with transaction.atomic():
            user = User.objects.select_for_update().filter(pk=self.user.pk).first()
            # A concurrent reset may have changed the password after authenticate().
            if not user or not user.is_active or not user.check_password(attrs["password"]):
                raise AuthenticationFailed("No active account found with the given credentials")
            if self.admin_only and user.role != User.Role.SUPER_ADMIN:
                # Keep the response indistinguishable from an invalid login and do
                # not create an OTP challenge or JWT for non-administrators.
                raise AuthenticationFailed("No active account found with the given credentials")
            if self.admin_only and not user.two_factor_enabled:
                from .two_factor import issue_locked, challenge_response
                challenge = issue_locked(user, "admin_enable")
                result = challenge_response(challenge, user)
                result.update({"requires_two_factor": False, "requires_security_setup": True})
                return result
            if not user.two_factor_enabled:
                return session_tokens(user)
            challenge = issue_locked(user, "admin_login" if self.admin_only else "login")
        return challenge_response(challenge, user)


class LogoutSerializer(serializers.Serializer):

    refresh = serializers.CharField(
        write_only=True
    )

    def save(self, **kwargs):

        refresh_token = self.validated_data["refresh"]

        try:
            token = RefreshToken(refresh_token)
            token.blacklist()

        except TokenError:
            raise serializers.ValidationError({
                "refresh": "Invalid or already blacklisted refresh token."
            })   


def validate_contact_email(value, instance=None):
    value = value.strip().lower()
    others = User.objects.filter(email__iexact=value)
    if instance:
        others = others.exclude(pk=instance.pk)
    if others.exists():
        raise serializers.ValidationError("This email address is already registered.")
    return value


def validate_contact_phone(value, instance=None):
    from events_app.sms import normalize_phone, SMSError
    try:
        number = normalize_phone(value)
    except SMSError:
        raise serializers.ValidationError("Enter a valid Tanzanian mobile number.") from None
    variants = [number, "+" + number, "00" + number, "0" + number[3:]]
    others = User.objects.filter(phone_number__in=variants)
    if instance:
        others = others.exclude(pk=instance.pk)
    if others.exists():
        raise serializers.ValidationError("This phone number is already registered.")
    return number


class ProfileSerializer(serializers.ModelSerializer):
    current_password = serializers.CharField(write_only=True, required=False, trim_whitespace=False, max_length=128)

    class Meta:
        model = User
        fields = ["id", "full_name", "email", "phone_number", "role", "two_factor_enabled", "current_password"]
        read_only_fields = ["id", "role", "two_factor_enabled"]

    def validate_email(self, value):
        return validate_contact_email(value, self.instance)

    def validate_phone_number(self, value):
        return validate_contact_phone(value, self.instance)

    def validate(self, attrs):
        editable = {"full_name", "email", "phone_number", "current_password"}
        disallowed = set(self.initial_data) - editable
        if disallowed:
            raise serializers.ValidationError({key: "This field cannot be updated here." for key in disallowed})
        if self.instance.two_factor_enabled and "email" in attrs and attrs["email"] != self.instance.email:
            raise serializers.ValidationError({"email": "Confirm disabling two-step verification before changing your email."})
        changed_contact = any(field in attrs and attrs[field] != getattr(self.instance, field) for field in ("email", "phone_number"))
        if changed_contact and not self.instance.check_password(attrs.get("current_password", "")):
            raise serializers.ValidationError({"current_password": "Enter your current password to change your email or phone number."})
        return attrs

    def update(self, instance, validated_data):
        from .models import PasswordRecovery
        validated_data.pop("current_password", None)
        contact_changed = False
        for field, verified_field in [("email", "email_verified_at"), ("phone_number", "phone_verified_at")]:
            if field in validated_data and validated_data[field] != getattr(instance, field):
                setattr(instance, verified_field, None)
                contact_changed = True
        instance = super().update(instance, validated_data)
        if contact_changed:
            # Codes delivered to a previous contact must never change this account.
            PasswordRecovery.objects.filter(user=instance, consumed=False).update(consumed=True)
            from .models import TwoFactorChallenge
            TwoFactorChallenge.objects.filter(user=instance, consumed=False).update(consumed=True)
        return instance
