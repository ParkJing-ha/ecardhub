from datetime import timedelta
import re
from unittest.mock import patch
from django.core import mail
from django.contrib.auth.hashers import check_password
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import AccessToken
from .models import User, PendingRegistration


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"], EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend", NEXTSMS_TEST_MODE=False, NEXTSMS_SENDER_ID="APEXKADI")
class AccountCreationRequirementsTests(APITestCase):
    password = "AccountSecure@123"

    def setUp(self):
        cache.clear()
        self.sms = patch("accounts_app.registration.send_sms").start()
        self.addCleanup(patch.stopall)
        self.payload = {"full_name": "New Account", "email": "new@example.com", "phone_number": "0712345678", "password": self.password, "confirm_password": self.password}

    def register(self, **changes):
        return self.client.post("/api/auth/register/", {**self.payload, **changes}, format="json")

    def complete(self, response):
        self.assertEqual(response.status_code, 202)
        request_id = response.data["request_id"]
        codes = {"email": re.search(r"code: ([0-9]{6})", mail.outbox[-1].body).group(1),
                 "sms": re.search(r"code: ([0-9]{6})", self.sms.call_args.args[1]).group(1)}
        for channel, code in codes.items():
            response = self.client.post("/api/auth/register/verify/", {"request_id": request_id, "channel": channel, "code": code}, format="json")
        self.assertEqual(response.status_code, 201)
        return response

    def test_fr01_valid_registration_hashes_password_and_defaults_to_host(self):
        response = self.register()
        self.assertEqual(response.status_code, 202)
        self.assertFalse(User.objects.exists())
        self.assertTrue(check_password(self.password, PendingRegistration.objects.get().password_hash))
        self.complete(response)
        user = User.objects.get()
        self.assertTrue(user.check_password(self.password))
        self.assertNotEqual(user.password, self.password)
        self.assertEqual(user.role, "event_host")
        self.assertFalse(user.is_staff or user.is_superuser)
        self.assertNotIn("password", response.data)
        self.assertIsNotNone(user.email_verified_at)
        self.assertIsNotNone(user.phone_verified_at)
        self.assertEqual(user.phone_number, "255712345678")

    def test_fr01_missing_required_fields_are_rejected(self):
        for field in self.payload:
            with self.subTest(field=field):
                data = self.payload.copy(); data.pop(field)
                self.assertEqual(self.client.post("/api/auth/register/", data, format="json").status_code, 400)
        self.assertFalse(User.objects.exists())

    def test_fr01_weak_passwords_and_mismatches_are_rejected(self):
        for value in ("short", "longbutalllower123!", "NOLOWERCASE123!", "MissingDigits!", "MissingSymbol123"):
            with self.subTest(value=value):
                self.assertEqual(self.register(password=value, confirm_password=value).status_code, 400)
        self.assertEqual(self.register(confirm_password="DifferentSecure@123").status_code, 400)
        self.assertFalse(User.objects.exists())

    def test_fr01_invalid_contacts_and_blank_name_are_rejected(self):
        for changes in ({"email": "invalid"}, {"phone_number": "123"}, {"full_name": " "}):
            self.assertEqual(self.register(**changes).status_code, 400)

    def test_fr01_duplicate_contacts_are_rejected(self):
        self.complete(self.register())
        self.assertEqual(self.register(email="NEW@EXAMPLE.COM", phone_number="0683586646").status_code, 400)
        self.assertEqual(self.register(email="other@example.com", phone_number="+255712345678").status_code, 400)

    def test_fr01_password_whitespace_is_preserved_for_login(self):
        value = "  Whitespace@Pass123  "
        self.complete(self.register(password=value, confirm_password=value))
        self.assertTrue(User.objects.get().check_password(value))
        response = self.client.post("/api/auth/login/", {"email": "new@example.com", "password": value}, format="json")
        self.assertEqual(response.status_code, 200)

    def test_fr21_public_registration_cannot_grant_admin_role(self):
        response = self.register(role="super_admin", is_staff=True, is_superuser=True)
        self.assertIn(response.status_code, [202, 400])
        if response.status_code == 202:
            self.complete(response)
            user = User.objects.get()
            self.assertEqual(user.role, "event_host")
            self.assertFalse(user.is_staff or user.is_superuser)

    def test_fr01_database_uniqueness_race_returns_validation_error(self):
        from unittest.mock import patch
        from django.db import IntegrityError
        started = self.register()
        request_id = started.data["request_id"]
        email_code = re.search(r"code: ([0-9]{6})", mail.outbox[-1].body).group(1)
        sms_code = re.search(r"code: ([0-9]{6})", self.sms.call_args.args[1]).group(1)
        self.client.post("/api/auth/register/verify/", {"request_id": request_id, "channel": "email", "code": email_code}, format="json")
        with patch("accounts_app.registration.User.objects.create", side_effect=IntegrityError("duplicate")):
            response = self.client.post("/api/auth/register/verify/", {"request_id": request_id, "channel": "sms", "code": sms_code}, format="json")
            self.assertEqual(response.status_code, 400)
        self.assertFalse(User.objects.exists())



@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class AuthenticationRequirementsTests(APITestCase):
    password = "AccountSecure@123"

    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(email="login@example.com", full_name="Login User", phone_number="0712345678", password=self.password)

    def login(self, **changes):
        return self.client.post("/api/auth/login/", {"email": self.user.email, "password": self.password, **changes}, format="json")

    def test_fr02_login_access_refresh_and_logout(self):
        response = self.login()
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("password", response.data["user"])
        self.client.credentials(HTTP_AUTHORIZATION="Bearer " + response.data["access"])
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 200)
        self.client.credentials()
        refreshed = self.client.post("/api/token/refresh/", {"refresh": response.data["refresh"]}, format="json")
        self.assertEqual(refreshed.status_code, 200)
        token = refreshed.data["refresh"]
        self.assertEqual(self.client.post("/api/auth/logout/", {"refresh": token}, format="json").status_code, 200)
        self.assertEqual(self.client.post("/api/token/refresh/", {"refresh": token}, format="json").status_code, 401)

    def test_fr02_incorrect_unknown_and_inactive_accounts_are_rejected(self):
        self.assertEqual(self.login(password="wrong").status_code, 401)
        self.assertEqual(self.login(email="unknown@example.com").status_code, 401)
        self.user.is_active = False; self.user.save()
        self.assertEqual(self.login().status_code, 401)

    def test_fr02_expired_and_tampered_access_tokens_are_rejected(self):
        token = AccessToken.for_user(self.user)
        token.set_exp(from_time=timezone.now()-timedelta(hours=1), lifetime=timedelta(seconds=1))
        for value in (str(token), "not-a-valid-token"):
            self.client.credentials(HTTP_AUTHORIZATION="Bearer " + value)
            self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

    def test_fr02_email_case_does_not_prevent_login(self):
        self.assertEqual(self.login(email="LOGIN@EXAMPLE.COM").status_code, 200)


    def test_fr02_login_attempts_are_throttled(self):
        for _ in range(10):
            self.assertEqual(self.login(password="wrong").status_code, 401)
        self.assertEqual(self.login(password="wrong").status_code, 429)

    def test_fr02_different_accounts_do_not_share_the_same_login_quota(self):
        for _ in range(10):
            self.assertEqual(self.login(email="unknown@example.com", password="wrong").status_code, 401)
        self.assertEqual(self.login().status_code, 200)
