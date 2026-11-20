import re
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from smtplib import SMTPException
from threading import Barrier
from unittest.mock import patch

from django.contrib.auth.hashers import check_password
from django.core import mail
from django.core.cache import cache
from django.db import connections
from django.test import override_settings, skipUnlessDBFeature
from django.utils import timezone
from rest_framework.test import APITestCase, APITransactionTestCase, APIClient
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken

from .models import User, TwoFactorChallenge

TEST_SETTINGS = dict(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    EMAIL_HOST_USER="apexnotify", DEFAULT_FROM_EMAIL="APEXKADI <no-reply@apexkadi.co.tz>",
    PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"],
)


@override_settings(**TEST_SETTINGS)
class EmailTwoFactorTests(APITestCase):
    password = "StrongAccount@123"

    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(email="owner@example.com", full_name="Owner", phone_number="255700001234", password=self.password)

    def code(self):
        return re.search(r"code: ([0-9]{6})", mail.outbox[-1].body).group(1)

    def enabled(self):
        self.user.two_factor_enabled = True
        self.user.auth_version = 1
        self.user.save(update_fields=["two_factor_enabled", "auth_version"])

    def login(self, password=None):
        self.client.force_authenticate(None)
        self.client.credentials()
        return self.client.post("/api/auth/login/", {"email": self.user.email, "password": password or self.password}, format="json")

    def verify(self, request_id, code):
        return self.client.post("/api/auth/two-factor/login/verify/", {"request_id": request_id, "code": code}, format="json")

    def start_settings(self, action="enable"):
        self.client.force_authenticate(self.user)
        return self.client.post("/api/auth/two-factor/request/", {"action": action, "email": "attacker@example.com"}, format="json")

    def confirm_settings(self, request_id, code):
        return self.client.post("/api/auth/two-factor/confirm/", {"request_id": request_id, "code": code}, format="json")

    def test_enabling_requires_email_confirmation_and_revokes_old_sessions(self):
        old_tokens = self.login().data
        response = self.start_settings()
        self.assertEqual(response.status_code, 202)
        self.user.refresh_from_db()
        self.assertFalse(self.user.two_factor_enabled)
        self.assertEqual(mail.outbox[-1].to, [self.user.email])
        self.assertEqual(mail.outbox[-1].from_email, "APEXKADI <no-reply@apexkadi.co.tz>")
        self.assertEqual(self.confirm_settings(response.data["request_id"], self.code()).status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.two_factor_enabled)
        self.assertEqual(self.user.auth_version, 1)
        self.client.force_authenticate(None)
        self.client.credentials(HTTP_AUTHORIZATION="Bearer " + old_tokens["access"])
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        self.client.credentials()
        self.assertEqual(self.client.post("/api/token/refresh/", {"refresh": old_tokens["refresh"]}, format="json").status_code, 401)

    def test_enabled_login_never_mints_tokens_before_code(self):
        self.enabled()
        response = self.login()
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["requires_two_factor"])
        self.assertNotIn("access", response.data)
        self.assertNotIn("refresh", response.data)
        self.assertNotIn("code", response.data)
        self.assertEqual(OutstandingToken.objects.count(), 0)
        challenge = TwoFactorChallenge.objects.get()
        self.assertNotEqual(challenge.code_hash, self.code())
        self.assertTrue(check_password(self.code(), challenge.code_hash))
        self.assertTrue(challenge.delivered)

    def test_correct_leading_zero_code_is_single_use_and_refresh_preserves_mfa(self):
        self.enabled()
        with patch("accounts_app.two_factor.secrets.randbelow", return_value=42):
            started = self.login()
        self.assertEqual(self.code(), "000042")
        verified = self.verify(started.data["request_id"], "000042")
        self.assertEqual(verified.status_code, 200)
        self.assertEqual(self.verify(started.data["request_id"], "000042").status_code, 400)
        self.client.credentials(HTTP_AUTHORIZATION="Bearer " + verified.data["access"])
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 200)
        self.client.credentials()
        refreshed = self.client.post("/api/token/refresh/", {"refresh": verified.data["refresh"]}, format="json")
        self.assertEqual(refreshed.status_code, 200)
        token = RefreshToken(refreshed.data["refresh"])
        self.assertIs(token["mfa"], True)
        self.assertEqual(token["auth_version"], 1)

    def test_wrong_password_sends_no_code(self):
        self.enabled()
        self.assertEqual(self.login("WrongPassword@123").status_code, 401)
        self.assertEqual(len(mail.outbox), 0)
        self.assertFalse(TwoFactorChallenge.objects.exists())

    def test_five_wrong_attempts_lock_challenge(self):
        self.enabled()
        response = self.login()
        code = self.code()
        wrong = "111111" if code != "111111" else "222222"
        for _ in range(5):
            self.assertEqual(self.verify(response.data["request_id"], wrong).status_code, 400)
        self.assertEqual(self.verify(response.data["request_id"], code).status_code, 400)
        challenge = TwoFactorChallenge.objects.get()
        self.assertEqual(challenge.attempts, 5)
        self.assertTrue(challenge.consumed)

    def test_expired_or_undelivered_code_cannot_log_in(self):
        self.enabled()
        response = self.login()
        code = self.code()
        TwoFactorChallenge.objects.update(delivered=False)
        self.assertEqual(self.verify(response.data["request_id"], code).status_code, 400)
        TwoFactorChallenge.objects.update(delivered=True, expires_at=timezone.now()-timedelta(seconds=1))
        self.assertEqual(self.verify(response.data["request_id"], code).status_code, 400)
        self.assertEqual(OutstandingToken.objects.count(), 0)

    def test_code_is_bound_to_email_password_version_and_enabled_state(self):
        self.enabled()
        response = self.login()
        code = self.code()
        for field, value in [("email", "changed@example.com"), ("password", "changed-hash"), ("auth_version", 2), ("two_factor_enabled", False)]:
            old = getattr(self.user, field)
            User.objects.filter(pk=self.user.pk).update(**{field: value})
            self.assertEqual(self.verify(response.data["request_id"], code).status_code, 400, field)
            User.objects.filter(pk=self.user.pk).update(**{field: old})

    def test_resend_has_cooldown_rotates_code_and_keeps_initial_deadline(self):
        self.enabled()
        started = self.login()
        request_id = started.data["request_id"]
        old_code = self.code()
        path = "/api/auth/two-factor/login/resend/"
        self.assertEqual(self.client.post(path, {"request_id": request_id}, format="json").status_code, 429)
        first = TwoFactorChallenge.objects.get(pk=request_id)
        TwoFactorChallenge.objects.filter(pk=request_id).update(created_at=timezone.now()-timedelta(seconds=61))
        resent = self.client.post(path, {"request_id": request_id}, format="json")
        self.assertEqual(resent.status_code, 202)
        self.assertNotEqual(resent.data["request_id"], request_id)
        self.assertEqual(TwoFactorChallenge.objects.get(pk=resent.data["request_id"]).expires_at, first.expires_at)
        self.assertEqual(self.verify(request_id, old_code).status_code, 400)
        self.assertEqual(self.verify(resent.data["request_id"], self.code()).status_code, 200)

    def test_expired_challenge_cannot_be_extended_through_resend(self):
        self.enabled()
        started = self.login()
        TwoFactorChallenge.objects.update(expires_at=timezone.now()-timedelta(seconds=1), created_at=timezone.now()-timedelta(minutes=11))
        resent = self.client.post("/api/auth/two-factor/login/resend/", {"request_id": started.data["request_id"]}, format="json")
        self.assertEqual(resent.status_code, 400)
        self.assertEqual(TwoFactorChallenge.objects.count(), 1)

    @patch("accounts_app.security_email.send_mail", side_effect=SMTPException("private provider detail"))
    def test_failed_delivery_is_not_usable_and_still_has_cooldown(self, send):
        self.enabled()
        with patch("accounts_app.two_factor.secrets.randbelow", return_value=42):
            response = self.login()
        self.assertEqual(response.status_code, 503)
        self.assertNotIn("private provider", str(response.data))
        self.assertFalse(TwoFactorChallenge.objects.get().delivered)
        self.assertEqual(self.verify(str(TwoFactorChallenge.objects.get().pk), "000042").status_code, 400)
        self.assertEqual(self.login().status_code, 429)

    def test_direct_profile_updates_cannot_bypass_2fa(self):
        self.enabled()
        self.client.force_authenticate(self.user)
        for payload in [{"two_factor_enabled": False}, {"auth_version": 0}, {"email": "attacker@example.com", "current_password": self.password}]:
            self.assertEqual(self.client.patch("/api/auth/me/", payload, format="json").status_code, 400)

    def test_enrollment_code_cannot_log_in_or_change_another_users_settings(self):
        started = self.start_settings()
        code = self.code()
        self.client.force_authenticate(None)
        self.assertEqual(self.verify(started.data["request_id"], code).status_code, 400)
        other = User.objects.create_user(email="other@example.com", full_name="Other", phone_number="255700001235", password=self.password)
        self.client.force_authenticate(other)
        self.assertEqual(self.confirm_settings(started.data["request_id"], code).status_code, 400)
        self.user.refresh_from_db()
        self.assertFalse(self.user.two_factor_enabled)

    def test_disabling_needs_confirmation_and_revokes_mfa_tokens(self):
        self.enabled()
        started = self.login()
        tokens = self.verify(started.data["request_id"], self.code()).data
        disabling = self.start_settings("disable")
        self.user.refresh_from_db()
        self.assertTrue(self.user.two_factor_enabled)
        self.assertEqual(self.confirm_settings(disabling.data["request_id"], self.code()).status_code, 200)
        self.user.refresh_from_db()
        self.assertFalse(self.user.two_factor_enabled)
        self.assertEqual(self.user.auth_version, 2)
        self.client.force_authenticate(None)
        self.client.credentials(HTTP_AUTHORIZATION="Bearer " + tokens["access"])
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

    def test_even_signed_tokens_without_mfa_claim_cannot_access_or_refresh(self):
        self.enabled()
        token = RefreshToken.for_user(self.user)
        token["auth_version"] = self.user.auth_version
        self.client.credentials(HTTP_AUTHORIZATION="Bearer " + str(token.access_token))
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        self.client.credentials()
        self.assertEqual(self.client.post("/api/token/refresh/", {"refresh": str(token)}, format="json").status_code, 401)

    def test_password_reset_preserves_2fa_and_consumes_pending_login_code(self):
        self.enabled()
        started = self.login()
        old_code = self.code()
        recovery = self.client.post("/api/auth/password-recovery/request/", {"channel": "email", "identifier": self.user.email}, format="json")
        changed = self.client.post("/api/auth/password-recovery/confirm/", {"request_id": recovery.data["request_id"], "code": self.code(), "password": "AnotherStrong@123", "confirm_password": "AnotherStrong@123"}, format="json")
        self.assertEqual(changed.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.two_factor_enabled)
        self.assertEqual(self.verify(started.data["request_id"], old_code).status_code, 400)
        TwoFactorChallenge.objects.update(created_at=timezone.now()-timedelta(seconds=61))
        self.assertTrue(self.login("AnotherStrong@123").data["requires_two_factor"])

    def test_password_reset_racing_with_authenticate_rechecks_locked_password(self):
        self.enabled()
        def authenticate(**kwargs):
            User.objects.filter(pk=self.user.pk).update(password="replacement-hash")
            return self.user
        with patch("rest_framework_simplejwt.serializers.authenticate", side_effect=authenticate):
            self.assertEqual(self.login().status_code, 401)
        self.assertFalse(TwoFactorChallenge.objects.exists())
        self.assertFalse(OutstandingToken.objects.exists())

    def test_cancel_consumes_pending_login(self):
        self.enabled()
        started = self.login()
        code = self.code()
        response = self.client.post("/api/auth/two-factor/login/cancel/", {"request_id": started.data["request_id"]}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.verify(started.data["request_id"], code).status_code, 400)

    def test_settings_require_authentication(self):
        self.assertEqual(self.client.post("/api/auth/two-factor/request/", {"action": "enable"}, format="json").status_code, 401)

    def test_resuming_login_only_returns_metadata_and_does_not_consume_code(self):
        self.enabled()
        started = self.login()
        code = self.code()
        response = self.client.post("/api/auth/two-factor/login/status/", {"request_id": started.data["request_id"]}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["requires_two_factor"])
        self.assertNotIn("access", response.data)
        self.assertNotIn("code", response.data)
        self.assertEqual(self.verify(started.data["request_id"], code).status_code, 200)

    @patch("accounts_app.security_email.send_mail", side_effect=SMTPException("failure"))
    def test_failed_sends_also_obey_hourly_account_limit(self, send):
        self.enabled()
        for _ in range(5):
            TwoFactorChallenge.objects.update(created_at=timezone.now()-timedelta(seconds=61))
            self.assertEqual(self.login().status_code, 503)
        TwoFactorChallenge.objects.update(created_at=timezone.now()-timedelta(seconds=61))
        response = self.login()
        self.assertEqual(response.status_code, 429)
        self.assertIn("five", str(response.data))
        self.assertEqual(send.call_count, 5)


@override_settings(**TEST_SETTINGS)
@skipUnlessDBFeature("has_select_for_update")
class ConcurrentTwoFactorTests(APITransactionTestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(email="concurrent@example.com", full_name="Concurrent", phone_number="255700001236", password="StrongAccount@123")
        self.user.two_factor_enabled = True
        self.user.auth_version = 1
        self.user.save()
        response = self.client.post("/api/auth/login/", {"email": self.user.email, "password": "StrongAccount@123"}, format="json")
        self.request_id = response.data["request_id"]
        self.code = re.search(r"code: ([0-9]{6})", mail.outbox[-1].body).group(1)

    def parallel(self, codes):
        barrier = Barrier(len(codes))
        def verify(code):
            connections.close_all()
            try:
                barrier.wait(timeout=10)
                return APIClient().post("/api/auth/two-factor/login/verify/", {"request_id": self.request_id, "code": code}, format="json").status_code
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=len(codes)) as pool:
            return list(pool.map(verify, codes))

    def test_concurrent_valid_code_issues_only_one_session(self):
        self.assertEqual(sorted(self.parallel([self.code, self.code])), [200, 400])
        self.assertEqual(OutstandingToken.objects.count(), 1)

    def test_concurrent_guesses_cannot_exceed_attempt_limit(self):
        wrong = "000000" if self.code != "000000" else "111111"
        self.assertEqual(self.parallel([wrong]*8), [400]*8)
        self.assertEqual(TwoFactorChallenge.objects.get(pk=self.request_id).attempts, 5)


@override_settings(**TEST_SETTINGS)
class AdminTwoFactorBoundaryTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="staff@example.com", full_name="Staff", phone_number="255700001237", password="StrongAccount@123")
        self.user.is_staff = True
        self.user.save()

    def test_password_only_admin_login_cannot_bypass_enabled_mfa(self):
        self.user.two_factor_enabled = True
        self.user.save()
        response = self.client.post("/admin/login/?next=/admin/", {"username": self.user.email, "password": "StrongAccount@123"})
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "two-step verification")
        self.assertNotIn("_auth_user_id", self.client.session)

    def test_existing_admin_session_does_not_revive_after_enable_then_disable(self):
        self.client.force_login(self.user)
        self.assertEqual(self.client.get("/admin/").status_code, 200)
        User.objects.filter(pk=self.user.pk).update(two_factor_enabled=True, auth_version=1)
        self.assertEqual(self.client.get("/admin/").status_code, 302)
        User.objects.filter(pk=self.user.pk).update(two_factor_enabled=False, auth_version=2)
        self.assertEqual(self.client.get("/admin/").status_code, 302)

    def test_regular_staff_admin_login_records_current_security_version(self):
        self.user.auth_version = 2
        self.user.save()
        response = self.client.post("/admin/login/?next=/admin/", {"username": self.user.email, "password": "StrongAccount@123"})
        self.assertEqual(response.status_code, 302)
        self.assertEqual(self.client.session["auth_version"], 2)
        self.assertEqual(self.client.get("/admin/").status_code, 200)
