import re
import uuid
from datetime import timedelta
from smtplib import SMTPException
from unittest.mock import patch

from django.conf import settings
from django.core import mail
from django.core.cache import cache
from django.contrib.auth.hashers import make_password, check_password
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from .models import User, PasswordRecovery


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    DEFAULT_FROM_EMAIL="APEXKADI <parkjingha@gmail.com>",
    NEXTSMS_TEST_MODE=False, NEXTSMS_SENDER_ID="APEXKADI",
    PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"],
)
class PasswordRecoveryTests(APITestCase):
    request_url = "/api/auth/password-recovery/request/"
    confirm_url = "/api/auth/password-recovery/confirm/"
    old_password = "OldSecure@Pass123"
    new_password = "NewSecure@Pass456"

    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(email="owner@example.com", full_name="Owner", phone_number="0749717702", password=self.old_password)

    def start(self, channel="email", identifier="owner@example.com", **extra):
        return self.client.post(self.request_url, {"channel": channel, "identifier": identifier, **extra}, format="json")

    def email_code(self):
        return re.search(r"code: ([0-9]{6})", mail.outbox[-1].body).group(1)

    def confirm(self, request_id, code, password=None, **extra):
        password = password or self.new_password
        return self.client.post(self.confirm_url, {"request_id": request_id, "code": code, "password": password, "confirm_password": password, **extra}, format="json")

    def test_email_code_resets_password_and_records_verified_address(self):
        response = self.start()
        self.assertEqual(response.status_code, 202)
        self.assertNotIn("code", response.data)
        email = mail.outbox[-1]
        self.assertEqual(email.to, [self.user.email])
        self.assertIn("parkjingha@gmail.com", email.from_email)
        challenge = PasswordRecovery.objects.get()
        code = self.email_code()
        self.assertNotEqual(challenge.code_hash, code)
        self.assertTrue(check_password(code, challenge.code_hash))
        self.assertEqual(self.confirm(response.data["request_id"], code).status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(self.new_password))
        self.assertFalse(self.user.check_password(self.old_password))
        self.assertIsNotNone(self.user.email_verified_at)
        self.assertIsNone(self.user.phone_verified_at)

    @patch("accounts_app.recovery.send_sms", return_value="provider-1")
    def test_sms_delivers_only_to_saved_phone_then_verifies_it(self, send):
        response = self.start("sms", "+255749717702", to="255683586646")
        self.assertEqual(response.status_code, 202)
        args = send.call_args.args
        self.assertEqual(args[0], "255749717702")
        code = re.search(r"code: ([0-9]{6})", args[1]).group(1)
        self.assertEqual(self.confirm(response.data["request_id"], code).status_code, 200)
        self.user.refresh_from_db()
        self.assertIsNotNone(self.user.phone_verified_at)
        self.assertIsNone(self.user.email_verified_at)

    def test_unknown_and_inactive_accounts_get_same_response_without_email(self):
        unknown = self.start(identifier="unknown@example.com")
        self.user.is_active = False
        self.user.save()
        inactive = self.start()
        self.assertEqual(unknown.status_code, inactive.status_code)
        self.assertEqual(unknown.data["message"], inactive.data["message"])
        self.assertEqual(set(unknown.data), {"message", "request_id"})
        self.assertFalse(PasswordRecovery.objects.exists())
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(self.confirm(unknown.data["request_id"], "123456").status_code, 400)

    def test_wrong_code_is_limited_and_cannot_change_password(self):
        response = self.start()
        code = self.email_code()
        wrong = "000000" if code != "000000" else "111111"
        for _ in range(5):
            self.assertEqual(self.confirm(response.data["request_id"], wrong).status_code, 400)
        self.assertEqual(self.confirm(response.data["request_id"], code).status_code, 400)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(self.old_password))
        self.assertEqual(PasswordRecovery.objects.get().attempts, 5)

    def test_expired_code_is_rejected(self):
        response = self.start()
        code = self.email_code()
        PasswordRecovery.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.confirm(response.data["request_id"], code).status_code, 400)

    def test_code_is_single_use(self):
        response = self.start()
        code = self.email_code()
        self.assertEqual(self.confirm(response.data["request_id"], code).status_code, 200)
        self.assertEqual(self.confirm(response.data["request_id"], code, "AnotherStrong@123").status_code, 400)

    def test_password_validation_and_confirmation(self):
        response = self.start()
        code = self.email_code()
        self.assertEqual(self.confirm(response.data["request_id"], code, "weak").status_code, 400)
        self.assertEqual(self.confirm(response.data["request_id"], code, confirm_password="Different@123").status_code, 400)
        self.assertEqual(self.confirm(response.data["request_id"], code, self.old_password).status_code, 400)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(self.old_password))

    def test_password_change_invalidates_existing_codes(self):
        response = self.start()
        code = self.email_code()
        self.user.set_password("ChangedElsewhere@123")
        self.user.save()
        self.assertEqual(self.confirm(response.data["request_id"], code).status_code, 400)

    def test_request_cooldown_does_not_send_twice(self):
        first = self.start()
        second = self.start()
        self.assertEqual(first.status_code, second.status_code)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(PasswordRecovery.objects.count(), 1)

    def test_account_hourly_limit(self):
        from .recovery import fingerprint
        for _ in range(5):
            row = PasswordRecovery.objects.create(user=self.user, channel="email", code_hash=make_password("123456"), password_fingerprint=fingerprint(self.user), expires_at=timezone.now()+timedelta(minutes=10))
            PasswordRecovery.objects.filter(pk=row.pk).update(created_at=timezone.now()-timedelta(minutes=5))
        self.assertEqual(self.start().status_code, 202)
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(PasswordRecovery.objects.count(), 5)

    @patch("accounts_app.recovery.send_mail", side_effect=SMTPException("secret provider details"))
    def test_delivery_failure_does_not_activate_code(self, send):
        response = self.start()
        self.assertEqual(response.status_code, 202)
        self.assertNotIn("secret", str(response.data))
        self.assertFalse(PasswordRecovery.objects.get().delivered)

    @override_settings(NEXTSMS_TEST_MODE=True)
    @patch("accounts_app.recovery.send_sms")
    def test_dummy_sms_never_activates_recovery(self, send):
        self.assertEqual(self.start("sms", "0749717702").status_code, 202)
        send.assert_not_called()
        self.assertFalse(PasswordRecovery.objects.get().delivered)

    def test_existing_jwt_access_and_refresh_are_revoked(self):
        refresh = RefreshToken.for_user(self.user)
        access = str(refresh.access_token)
        response = self.start()
        self.assertEqual(self.confirm(response.data["request_id"], self.email_code()).status_code, 200)
        self.client.credentials(HTTP_AUTHORIZATION="Bearer " + access)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        self.client.credentials()
        self.assertEqual(self.client.post("/api/token/refresh/", {"refresh": str(refresh)}, format="json").status_code, 401)
        login = self.client.post("/api/auth/login/", {"email": self.user.email, "password": self.new_password}, format="json")
        self.assertEqual(login.status_code, 200)

    def test_codes_are_bound_to_request_and_user(self):
        first = self.start()
        code = self.email_code()
        self.assertEqual(self.confirm(str(uuid.uuid4()), code).status_code, 400)
        self.assertFalse(PasswordRecovery.objects.get(pk=first.data["request_id"]).consumed)

    def test_malformed_requests_are_rejected(self):
        self.assertEqual(self.start("email", "not-an-email").status_code, 400)
        self.assertEqual(self.start("sms", "123").status_code, 400)
        self.assertEqual(self.start("whatsapp", "0749717702").status_code, 400)
        self.assertEqual(self.confirm("bad-id", "123456").status_code, 400)

    def test_anonymous_request_throttle(self):
        for _ in range(10):
            self.assertEqual(self.start(identifier="unknown@example.com").status_code, 202)
        self.assertEqual(self.start(identifier="unknown@example.com").status_code, 429)


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    DEFAULT_FROM_EMAIL="APEXKADI <parkjingha@gmail.com>",
    NEXTSMS_TEST_MODE=False, NEXTSMS_SENDER_ID="APEXKADI",
    PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"],
)
class AccountPasswordChangeTests(APITestCase):
    request_url = "/api/auth/password-change/request/"
    confirm_url = "/api/auth/password-change/confirm/"
    old_password = "OldSecure@Pass123"
    new_password = "NewSecure@Pass456"
    email_code = PasswordRecoveryTests.email_code
    confirm = PasswordRecoveryTests.confirm

    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(email="owner@example.com", full_name="Owner", phone_number="0749717702", password=self.old_password)
        self.other = User.objects.create_user(email="other@example.com", full_name="Other", phone_number="0683586646", password=self.old_password)
        self.client.force_authenticate(self.user)

    def start(self, channel="email", **extra):
        return self.client.post(self.request_url, {"channel": channel, **extra}, format="json")

    def test_change_requires_login(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.start().status_code, 401)
        self.assertEqual(self.confirm(str(uuid.uuid4()), "123456").status_code, 401)

    def test_change_binds_to_signed_in_user_not_submitted_identifier(self):
        response = self.start(identifier=self.other.email, user_id=self.other.pk)
        self.assertEqual(response.status_code, 202)
        self.assertEqual(mail.outbox[-1].to, [self.user.email])
        self.assertEqual(PasswordRecovery.objects.get().purpose, "change")
        self.assertEqual(self.confirm(response.data["request_id"], self.email_code()).status_code, 200)
        self.user.refresh_from_db()
        self.other.refresh_from_db()
        self.assertTrue(self.user.check_password(self.new_password))
        self.assertTrue(self.other.check_password(self.old_password))
        self.assertIsNotNone(self.user.email_verified_at)

    @patch("accounts_app.recovery.send_sms", return_value="provider-1")
    def test_sms_change_sends_only_to_current_users_registered_phone(self, send):
        response = self.start("sms", identifier=self.other.phone_number, to=self.other.phone_number)
        self.assertEqual(response.status_code, 202)
        self.assertEqual(send.call_args.args[0], "255749717702")
        self.assertIn("password change code", send.call_args.args[1])
        code = re.search(r"code: ([0-9]{6})", send.call_args.args[1]).group(1)
        self.assertEqual(self.confirm(response.data["request_id"], code).status_code, 200)
        self.user.refresh_from_db()
        self.assertIsNotNone(self.user.phone_verified_at)

    def test_other_user_cannot_consume_change_code(self):
        response = self.start()
        code = self.email_code()
        self.client.force_authenticate(self.other)
        self.assertEqual(self.confirm(response.data["request_id"], code).status_code, 400)
        challenge = PasswordRecovery.objects.get()
        self.assertEqual(challenge.attempts, 0)
        self.assertFalse(challenge.consumed)

    def test_change_code_cannot_be_used_in_public_recovery(self):
        response = self.start()
        code = self.email_code()
        self.client.force_authenticate(None)
        result = self.client.post("/api/auth/password-recovery/confirm/", {"request_id": response.data["request_id"], "code": code, "password": self.new_password, "confirm_password": self.new_password}, format="json")
        self.assertEqual(result.status_code, 400)
        self.assertFalse(PasswordRecovery.objects.get().consumed)

    def test_recovery_code_cannot_be_used_as_change_code(self):
        response = self.client.post("/api/auth/password-recovery/request/", {"channel": "email", "identifier": self.user.email}, format="json")
        self.assertEqual(self.confirm(response.data["request_id"], self.email_code()).status_code, 400)

    def test_wrong_code_cannot_change_password(self):
        response = self.start()
        code = self.email_code()
        wrong = "000000" if code != "000000" else "111111"
        for _ in range(5):
            self.assertEqual(self.confirm(response.data["request_id"], wrong).status_code, 400)
        self.assertEqual(self.confirm(response.data["request_id"], code).status_code, 400)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(self.old_password))

    def test_code_expiry_is_enforced_for_change(self):
        response = self.start()
        code = self.email_code()
        PasswordRecovery.objects.update(expires_at=timezone.now()-timedelta(seconds=1))
        self.assertEqual(self.confirm(response.data["request_id"], code).status_code, 400)

    @patch("accounts_app.recovery.send_mail", side_effect=SMTPException("failure"))
    def test_failed_delivery_is_reported_without_changing_password(self, send):
        self.assertEqual(self.start().status_code, 503)
        self.assertFalse(PasswordRecovery.objects.get().delivered)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(self.old_password))

    def test_change_and_recovery_share_account_cooldown(self):
        self.assertEqual(self.start().status_code, 202)
        self.assertEqual(self.start().status_code, 429)
        self.assertEqual(len(mail.outbox), 1)

    def test_old_tokens_revoked_after_change(self):
        refresh = RefreshToken.for_user(self.user)
        access = str(refresh.access_token)
        response = self.start()
        code = self.email_code()
        self.assertEqual(self.confirm(response.data["request_id"], code).status_code, 200)
        self.client.force_authenticate(None)
        self.client.credentials(HTTP_AUTHORIZATION="Bearer " + access)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        self.client.credentials()
        self.assertEqual(self.client.post("/api/token/refresh/", {"refresh": str(refresh)}, format="json").status_code, 401)
