import re
from datetime import timedelta

from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken

from .models import PasswordRecovery, TwoFactorChallenge, User


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"],
)
class AdminAuthenticationTests(APITestCase):
    password = "StrongAccount@123"
    login_url = "/api/admin-console/auth/login/"

    def setUp(self):
        cache.clear()
        self.admin = self.make_user("admin@example.test", User.Role.SUPER_ADMIN, two_factor=True)

    def make_user(self, email, role, *, two_factor=False, active=True):
        user = User.objects.create_user(
            email=email,
            full_name="ApexKadi Operator",
            phone_number=f"2557{User.objects.count():08d}",
            password=self.password,
        )
        user.role = role
        user.two_factor_enabled = two_factor
        user.is_active = active
        user.save(update_fields=["role", "two_factor_enabled", "is_active"])
        return user

    @staticmethod
    def email_code():
        return re.search(r"code: ([0-9]{6})", mail.outbox[-1].body).group(1)

    def begin_admin_login(self, user=None):
        user = user or self.admin
        return self.client.post(self.login_url, {"email": user.email, "password": self.password}, format="json")

    def verify(self, flow, request_id, code):
        return self.client.post(
            f"/api/admin-console/auth/challenge/{flow}/verify/",
            {"request_id": request_id, "code": code},
            format="json",
        )

    def test_admin_login_requires_code_then_issues_mfa_session(self):
        started = self.begin_admin_login()
        self.assertEqual(started.status_code, 202)
        self.assertTrue(started.data["requires_two_factor"])
        self.assertNotIn("access", started.data)
        self.assertNotIn("refresh", started.data)
        self.assertEqual(TwoFactorChallenge.objects.get().purpose, "admin_login")
        self.assertEqual(OutstandingToken.objects.count(), 0)

        verified = self.verify("login", started.data["request_id"], self.email_code())
        self.assertEqual(verified.status_code, 200)
        self.assertEqual(verified.data["user"]["role"], User.Role.SUPER_ADMIN)
        self.assertTrue(verified.data["user"]["two_factor_enabled"])
        self.assertTrue(verified.data["access"])
        self.assertTrue(verified.data["refresh"])
        refresh_claims = RefreshToken(verified.data["refresh"])
        self.assertTrue(refresh_claims["mfa"])
        self.assertTrue(refresh_claims["admin_console"])

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {verified.data['access']}")
        self.assertEqual(self.client.get("/api/admin-console/users/").status_code, 200)
        session = self.client.get("/api/admin-console/auth/session/")
        self.assertEqual(session.status_code, 200)
        self.assertEqual(session.data["id"], self.admin.pk)
        self.assertEqual(session.data["role"], User.Role.SUPER_ADMIN)

    def test_admin_session_endpoint_requires_admin_mfa_claim(self):
        from .authentication import session_tokens

        regular_session = session_tokens(self.admin, mfa=True)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {regular_session['access']}")
        self.assertEqual(self.client.get("/api/admin-console/auth/session/").status_code, 403)

        admin_session = session_tokens(self.admin, mfa=True, admin_console=True)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {admin_session['access']}")
        self.assertEqual(self.client.get("/api/admin-console/auth/session/").status_code, 200)

    def test_valid_admin_refresh_preserves_admin_session_access(self):
        started = self.begin_admin_login()
        signed_in = self.verify("login", started.data["request_id"], self.email_code())

        refreshed = self.client.post("/api/token/refresh/", {"refresh": signed_in.data["refresh"]}, format="json")
        self.assertEqual(refreshed.status_code, 200)
        self.assertTrue(RefreshToken(refreshed.data["refresh"])["mfa"])
        self.assertTrue(RefreshToken(refreshed.data["refresh"])["admin_console"])
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {refreshed.data['access']}")
        session = self.client.get("/api/admin-console/auth/session/")
        self.assertEqual(session.status_code, 200)
        self.assertEqual(session.data["id"], self.admin.pk)

    def test_event_host_and_usher_are_rejected_before_otp_or_tokens(self):
        for role, email in [
            (User.Role.EVENT_HOST, "host@example.test"),
            (User.Role.USHER, "usher@example.test"),
        ]:
            with self.subTest(role=role):
                user = self.make_user(email, role, two_factor=True)
                response = self.begin_admin_login(user)
                self.assertEqual(response.status_code, 401)
                self.assertNotIn("request_id", response.data)
                self.assertNotIn("access", response.data)
                self.assertNotIn("refresh", response.data)
        self.assertFalse(TwoFactorChallenge.objects.exists())
        self.assertEqual(OutstandingToken.objects.count(), 0)
        self.assertEqual(len(mail.outbox), 0)

    def test_suspended_administrator_cannot_start_admin_login(self):
        self.admin.is_active = False
        self.admin.save(update_fields=["is_active"])
        response = self.begin_admin_login()
        self.assertEqual(response.status_code, 401)
        self.assertNotIn("request_id", response.data)
        self.assertFalse(TwoFactorChallenge.objects.exists())
        self.assertEqual(OutstandingToken.objects.count(), 0)

    def test_administrator_without_mfa_must_enroll_before_any_session(self):
        self.admin.two_factor_enabled = False
        self.admin.save(update_fields=["two_factor_enabled"])
        started = self.begin_admin_login()
        self.assertEqual(started.status_code, 202)
        self.assertTrue(started.data["requires_security_setup"])
        self.assertNotIn("access", started.data)
        self.assertNotIn("refresh", started.data)
        self.assertEqual(TwoFactorChallenge.objects.get().purpose, "admin_enable")
        self.assertEqual(OutstandingToken.objects.count(), 0)
        self.assertEqual(mail.outbox[-1].to, [self.admin.email])

        setup = self.verify("security-setup", started.data["request_id"], self.email_code())
        self.assertEqual(setup.status_code, 200)
        self.assertTrue(setup.data["security_setup_complete"])
        self.assertNotIn("access", setup.data)
        self.assertNotIn("refresh", setup.data)
        self.admin.refresh_from_db()
        self.assertTrue(self.admin.two_factor_enabled)
        self.assertEqual(self.admin.auth_version, 1)

        second = self.begin_admin_login()
        self.assertEqual(second.status_code, 202)
        self.assertTrue(second.data["requires_two_factor"])
        signed_in = self.verify("login", second.data["request_id"], self.email_code())
        self.assertEqual(signed_in.status_code, 200)
        self.assertTrue(signed_in.data["access"])

    def test_admin_and_standard_login_challenges_cannot_be_cross_verified(self):
        standard = self.client.post(
            "/api/auth/login/",
            {"email": self.admin.email, "password": self.password},
            format="json",
        )
        self.assertEqual(standard.status_code, 200)
        self.assertTrue(standard.data["requires_two_factor"])
        standard_code = self.email_code()
        self.assertEqual(TwoFactorChallenge.objects.get(pk=standard.data["request_id"]).purpose, "login")
        admin_rejects_standard = self.verify("login", standard.data["request_id"], standard_code)
        self.assertEqual(admin_rejects_standard.status_code, 400)
        standard_accepts_own = self.client.post(
            "/api/auth/two-factor/login/verify/",
            {"request_id": standard.data["request_id"], "code": standard_code},
            format="json",
        )
        self.assertEqual(standard_accepts_own.status_code, 200)
        self.assertFalse(RefreshToken(standard_accepts_own.data["refresh"]).get("admin_console", False))

        administrator = self.begin_admin_login()
        admin_code = self.email_code()
        self.assertEqual(TwoFactorChallenge.objects.get(pk=administrator.data["request_id"]).purpose, "admin_login")
        standard_rejects_admin = self.client.post(
            "/api/auth/two-factor/login/verify/",
            {"request_id": administrator.data["request_id"], "code": admin_code},
            format="json",
        )
        self.assertEqual(standard_rejects_admin.status_code, 400)
        admin_accepts_own = self.verify("login", administrator.data["request_id"], admin_code)
        self.assertEqual(admin_accepts_own.status_code, 200)
        self.assertTrue(RefreshToken(admin_accepts_own.data["refresh"])["admin_console"])

    def test_setup_challenge_is_invalidated_when_account_loses_admin_role(self):
        self.admin.two_factor_enabled = False
        self.admin.save(update_fields=["two_factor_enabled"])
        started = self.begin_admin_login()
        code = self.email_code()
        User.objects.filter(pk=self.admin.pk).update(role=User.Role.EVENT_HOST)
        response = self.verify("security-setup", started.data["request_id"], code)
        self.assertEqual(response.status_code, 400)
        self.assertNotIn("access", response.data)
        self.assertNotIn("refresh", response.data)
        self.admin.refresh_from_db()
        self.assertFalse(self.admin.two_factor_enabled)

    def test_admin_otp_expires_and_locks_after_five_wrong_attempts(self):
        started = self.begin_admin_login()
        request_id = started.data["request_id"]
        wrong = "111111" if self.email_code() != "111111" else "222222"
        for _ in range(5):
            response = self.verify("login", request_id, wrong)
        self.assertEqual(response.status_code, 400)
        self.assertTrue(response.data.get("restart_required"))
        self.assertEqual(TwoFactorChallenge.objects.get(pk=request_id).attempts, 5)

        TwoFactorChallenge.objects.filter(pk=request_id).update(created_at=timezone.now() - timedelta(seconds=61))
        expired = self.begin_admin_login()
        TwoFactorChallenge.objects.filter(pk=expired.data["request_id"]).update(expires_at=timezone.now() - timedelta(seconds=1))
        rejected = self.verify("login", expired.data["request_id"], self.email_code())
        self.assertEqual(rejected.status_code, 400)
        self.assertNotIn("access", rejected.data)
        self.assertNotIn("refresh", rejected.data)

    def test_admin_logout_revokes_access_and_refresh_sessions(self):
        started = self.begin_admin_login()
        signed_in = self.verify("login", started.data["request_id"], self.email_code())
        access = signed_in.data["access"]
        refresh = signed_in.data["refresh"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        response = self.client.post("/api/admin-console/auth/logout/", {"refresh": refresh}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get("/api/admin-console/users/").status_code, 401)
        self.client.credentials()
        self.assertEqual(self.client.post("/api/token/refresh/", {"refresh": refresh}, format="json").status_code, 401)

    def test_admin_logout_still_revokes_access_when_refresh_cookie_is_missing(self):
        started = self.begin_admin_login()
        signed_in = self.verify("login", started.data["request_id"], self.email_code())
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {signed_in.data['access']}")
        response = self.client.post("/api/admin-console/auth/logout/", {}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get("/api/admin-console/users/").status_code, 401)

    def test_password_recovery_revokes_admin_session_and_requires_mfa_again(self):
        started = self.begin_admin_login()
        signed_in = self.verify("login", started.data["request_id"], self.email_code())
        access = signed_in.data["access"]
        refresh = signed_in.data["refresh"]

        recovery = self.client.post(
            "/api/admin-console/auth/recovery/request/",
            {"channel": "email", "identifier": self.admin.email},
            format="json",
        )
        self.assertEqual(recovery.status_code, 202)
        self.assertEqual(PasswordRecovery.objects.get().purpose, "admin")
        changed = self.client.post(
            "/api/admin-console/auth/recovery/confirm/",
            {"request_id": recovery.data["request_id"], "code": self.email_code(),
             "password": "AnotherStrong@456", "confirm_password": "AnotherStrong@456"},
            format="json",
        )
        self.assertEqual(changed.status_code, 200)

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        self.assertEqual(self.client.get("/api/admin-console/users/").status_code, 401)
        self.client.credentials()
        self.assertEqual(self.client.post("/api/token/refresh/", {"refresh": refresh}, format="json").status_code, 401)
        self.admin.refresh_from_db()
        self.assertTrue(self.admin.two_factor_enabled)

    def test_public_recovery_does_not_create_admin_challenge(self):
        response = self.client.post(
            "/api/auth/password-recovery/request/",
            {"channel": "email", "identifier": self.admin.email},
            format="json",
        )
        self.assertEqual(response.status_code, 202)
        self.assertFalse(PasswordRecovery.objects.exists())
        self.assertEqual(len(mail.outbox), 0)

    def test_admin_recovery_is_separate_from_public_recovery(self):
        host = self.make_user("host-recovery@example.test", User.Role.EVENT_HOST)
        ignored_host = self.client.post(
            "/api/admin-console/auth/recovery/request/",
            {"channel": "email", "identifier": host.email},
            format="json",
        )
        self.assertEqual(ignored_host.status_code, 202)
        self.assertFalse(PasswordRecovery.objects.exists())

        started = self.client.post(
            "/api/admin-console/auth/recovery/request/",
            {"channel": "email", "identifier": self.admin.email},
            format="json",
        )
        self.assertEqual(started.status_code, 202)
        challenge = PasswordRecovery.objects.get()
        self.assertEqual(challenge.purpose, "admin")
        code = self.email_code()
        public_confirm = self.client.post(
            "/api/auth/password-recovery/confirm/",
            {"request_id": started.data["request_id"], "code": code,
             "password": "AnotherStrong@456", "confirm_password": "AnotherStrong@456"},
            format="json",
        )
        self.assertEqual(public_confirm.status_code, 400)
        self.admin.refresh_from_db()
        self.assertTrue(self.admin.check_password(self.password))

        admin_confirm = self.client.post(
            "/api/admin-console/auth/recovery/confirm/",
            {"request_id": started.data["request_id"], "code": code,
             "password": "AnotherStrong@456", "confirm_password": "AnotherStrong@456"},
            format="json",
        )
        self.assertEqual(admin_confirm.status_code, 200)
        self.admin.refresh_from_db()
        self.assertTrue(self.admin.check_password("AnotherStrong@456"))

    def test_role_change_and_suspension_are_rechecked_after_token_refresh(self):
        started = self.begin_admin_login()
        signed_in = self.verify("login", started.data["request_id"], self.email_code())
        self.admin.role = User.Role.EVENT_HOST
        self.admin.save(update_fields=["role"])
        refreshed = self.client.post("/api/token/refresh/", {"refresh": signed_in.data["refresh"]}, format="json")
        self.assertEqual(refreshed.status_code, 200)
        self.assertTrue(RefreshToken(refreshed.data["refresh"])["admin_console"])
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {refreshed.data['access']}")
        self.assertEqual(self.client.get("/api/admin-console/users/").status_code, 403)

        self.admin.is_active = False
        self.admin.save(update_fields=["is_active"])
        self.assertEqual(self.client.get("/api/admin-console/users/").status_code, 401)
        self.client.credentials()
        self.assertEqual(self.client.post("/api/token/refresh/", {"refresh": refreshed.data["refresh"]}, format="json").status_code, 401)

    def test_event_host_and_usher_standard_login_remains_unchanged(self):
        for role, email in [
            (User.Role.EVENT_HOST, "host-regression@example.test"),
            (User.Role.USHER, "usher-regression@example.test"),
        ]:
            with self.subTest(role=role):
                self.make_user(email, role, two_factor=False)
                response = self.client.post("/api/auth/login/", {"email": email, "password": self.password}, format="json")
                self.assertEqual(response.status_code, 200)
                self.assertIn("access", response.data)
                self.assertEqual(response.data["user"]["role"], role)
                self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.data['access']}")
                me = self.client.get("/api/auth/me/")
                self.assertEqual(me.status_code, 200)
                self.assertEqual(me.data["role"], role)
                self.client.credentials()
