"""Signup must prove both contacts without creating a usable account early."""
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from smtplib import SMTPException
from threading import Barrier
from unittest.mock import patch

from django.contrib.auth.hashers import check_password
from django.core import mail
from django.core.cache import cache
from django.db import IntegrityError, connections
from django.test import override_settings, skipUnlessDBFeature
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase, APITransactionTestCase
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken

from events_app.sms import SMSError
from .models import PendingRegistration, RegistrationCode, User


TEST_SETTINGS = dict(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    EMAIL_HOST_USER="apexnotify",
    DEFAULT_FROM_EMAIL="APEXKADI <no-reply@apexkadi.co.tz>",
    PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"],
    NEXTSMS_TEST_MODE=False,
    NEXTSMS_SENDER_ID="APEXKADI",
)


class RegistrationHelpers:
    password = "StrongAccount@123"

    def payload(self, **changes):
        data = dict(
            full_name="New Host", email="newhost@example.com", phone_number="0700001234",
            password=self.password, confirm_password=self.password,
        )
        data.update(changes)
        return data

    def start(self, email_code=42, sms_code=43, **changes):
        with patch("accounts_app.registration.secrets.randbelow", side_effect=[email_code, sms_code]):
            return self.client.post("/api/auth/register/", self.payload(**changes), format="json")

    def action(self, action, request_id, **changes):
        return self.client.post(f"/api/auth/register/{action}/", {"request_id": request_id, **changes}, format="json")

    def verify(self, request_id, channel, code):
        return self.action("verify", request_id, channel=channel, code=code)

    def age_codes(self):
        RegistrationCode.objects.update(created_at=timezone.now() - timedelta(seconds=61))

    def assert_no_session(self, response):
        self.assertNotIn("access", response.data)
        self.assertNotIn("refresh", response.data)
        self.assertNotIn("code", response.data)
        self.assertEqual(OutstandingToken.objects.count(), 0)


@override_settings(**TEST_SETTINGS)
class RegistrationVerificationTests(RegistrationHelpers, APITestCase):
    def setUp(self):
        cache.clear()
        sms_patch = patch("accounts_app.registration.send_sms", return_value={"status": "sent"})
        self.sms = sms_patch.start()
        self.addCleanup(sms_patch.stop)

    def test_start_hashes_password_and_codes_without_creating_account_or_tokens(self):
        response = self.start()
        self.assertEqual(response.status_code, 202)
        self.assertTrue(response.data["requires_verification"])
        self.assertFalse(response.data["email_verified"])
        self.assertFalse(response.data["sms_verified"])
        self.assertTrue(response.data["email_delivered"])
        self.assertTrue(response.data["sms_delivered"])
        self.assert_no_session(response)
        self.assertFalse(User.objects.exists())
        pending = PendingRegistration.objects.get(pk=response.data["request_id"])
        self.assertNotEqual(pending.password_hash, self.password)
        self.assertTrue(check_password(self.password, pending.password_hash))
        for channel, code in [("email", "000042"), ("sms", "000043")]:
            challenge = pending.codes.get(channel=channel)
            self.assertNotEqual(challenge.code_hash, code)
            self.assertTrue(check_password(code, challenge.code_hash))
            self.assertNotIn(code, str(response.data))
        self.assertNotIn(self.password, str(response.data))
        self.assertLessEqual(response.data["expires_in"], 600)
        self.assertGreater(response.data["expires_in"], 590)
        self.assertEqual(response.data["resend_after"], {"email": 60, "sms": 60})

    def test_contacts_are_canonical_and_codes_are_sent_only_to_saved_contacts(self):
        response = self.start(email="  NewHost@EXAMPLE.COM  ", phone_number="+255 700 001 234")
        self.assertEqual(response.status_code, 202)
        pending = PendingRegistration.objects.get()
        self.assertEqual(pending.email, "newhost@example.com")
        self.assertEqual(pending.phone_number, "255700001234")
        self.assertEqual(mail.outbox[-1].to, [pending.email])
        self.assertEqual(mail.outbox[-1].from_email, "APEXKADI <no-reply@apexkadi.co.tz>")
        self.assertEqual(re.search(r"code: ([0-9]{6})", mail.outbox[-1].body).group(1), "000042")
        self.assertEqual(self.sms.call_args.args[0], pending.phone_number)
        self.assertIn("000043", self.sms.call_args.args[1])
        self.assertIn("newhost", pending.email)
        self.assertNotIn(pending.email, str(response.data))
        self.assertNotIn(pending.phone_number, str(response.data))

    def test_email_then_phone_are_both_required_and_complete_without_auto_login(self):
        started = self.start()
        request_id = started.data["request_id"]
        email = self.verify(request_id, "email", "000042")
        self.assertEqual(email.status_code, 200)
        self.assertTrue(email.data["email_verified"])
        self.assertFalse(email.data["sms_verified"])
        self.assertFalse(User.objects.exists())
        self.assert_no_session(email)
        complete = self.verify(request_id, "sms", "000043")
        self.assertEqual(complete.status_code, 201)
        self.assertTrue(complete.data["registration_complete"])
        self.assert_no_session(complete)
        user = User.objects.get()
        self.assertTrue(user.is_active)
        self.assertTrue(user.check_password(self.password))
        self.assertIsNotNone(user.email_verified_at)
        self.assertIsNotNone(user.phone_verified_at)
        self.assertFalse(user.two_factor_enabled)
        self.assertFalse(user.is_staff)
        pending = PendingRegistration.objects.get()
        self.assertTrue(pending.consumed)
        self.assertEqual(pending.password_hash, "")
        self.assertFalse(pending.codes.filter(consumed=False).exists())
        login = self.client.post("/api/auth/login/", {"email": user.email, "password": self.password}, format="json")
        self.assertEqual(login.status_code, 200)
        self.assertIn("access", login.data)

    def test_phone_then_email_is_supported_and_partial_registration_cannot_log_in(self):
        started = self.start()
        request_id = started.data["request_id"]
        for partial in [False, True]:
            if partial:
                response = self.verify(request_id, "sms", "000043")
                self.assertEqual(response.status_code, 200)
                self.assertTrue(response.data["sms_verified"])
                self.assertFalse(response.data["email_verified"])
            login = self.client.post("/api/auth/login/", {"email": "newhost@example.com", "password": self.password}, format="json")
            self.assertEqual(login.status_code, 401)
            self.assertFalse(User.objects.exists())
            self.assertEqual(OutstandingToken.objects.count(), 0)
        self.assertEqual(self.verify(request_id, "email", "000042").status_code, 201)

    def test_forged_client_verified_and_privilege_fields_do_not_create_or_elevate_account(self):
        started = self.start(email_verified_at=timezone.now().isoformat(), phone_verified_at=timezone.now().isoformat(),
                             email_verified=True, sms_verified=True, is_active=True, is_staff=True,
                             is_superuser=True, role="super_admin", two_factor_enabled=True)
        self.assertEqual(started.status_code, 202)
        request_id = started.data["request_id"]
        pending = PendingRegistration.objects.get()
        self.assertIsNone(pending.email_verified_at)
        self.assertIsNone(pending.phone_verified_at)
        forged = self.action("status", request_id, email_verified=True, sms_verified=True,
                             email="attacker@example.com", phone_number="255700009999", password="replacement")
        self.assertFalse(forged.data["email_verified"])
        self.assertFalse(forged.data["sms_verified"])
        self.assertFalse(User.objects.exists())
        self.assertEqual(self.verify(request_id, "email", "000042").status_code, 200)
        self.assertEqual(self.verify(request_id, "sms", "000043").status_code, 201)
        user = User.objects.get()
        self.assertEqual(user.role, User.Role.EVENT_HOST)
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)
        self.assertFalse(user.two_factor_enabled)
        self.assertTrue(user.check_password(self.password))

    def test_wrong_channel_or_other_registrations_code_cannot_verify(self):
        first = self.start()
        second = self.start(email_code=44, sms_code=45, email="other@example.com", phone_number="0700001235")
        first_id, second_id = first.data["request_id"], second.data["request_id"]
        for request_id, channel, code in [(first_id, "email", "000043"), (first_id, "sms", "000042"),
                                          (second_id, "email", "000042"), (second_id, "sms", "000043")]:
            self.assertEqual(self.verify(request_id, channel, code).status_code, 400)
        self.assertFalse(PendingRegistration.objects.exclude(email_verified_at=None).exists())
        self.assertFalse(PendingRegistration.objects.exclude(phone_verified_at=None).exists())
        self.assertFalse(User.objects.exists())
        self.assertEqual(self.verify(first_id, "email", "000042").status_code, 200)
        self.assertEqual(self.verify(first_id, "sms", "000043").status_code, 201)

    def test_verified_contact_and_completed_registration_cannot_be_replayed(self):
        request_id = self.start().data["request_id"]
        self.assertEqual(self.verify(request_id, "email", "000042").status_code, 200)
        self.assertEqual(self.verify(request_id, "email", "000042").status_code, 400)
        self.assertEqual(self.action("resend", request_id, channel="email").status_code, 400)
        self.assertEqual(self.verify(request_id, "sms", "000043").status_code, 201)
        for action, data in [("verify", {"channel": "sms", "code": "000043"}),
                             ("resend", {"channel": "sms"}), ("status", {}), ("cancel", {})]:
            response = self.action(action, request_id, **data)
            self.assertEqual(response.status_code, 400)
            self.assertTrue(response.data["restart_required"])
        self.assertEqual(User.objects.count(), 1)

    def test_five_wrong_guesses_lock_only_that_channel_until_resend(self):
        request_id = self.start().data["request_id"]
        for _ in range(6):
            self.assertEqual(self.verify(request_id, "email", "999999").status_code, 400)
        email = RegistrationCode.objects.get(channel="email")
        self.assertEqual(email.attempts, 5)
        self.assertTrue(email.consumed)
        self.assertEqual(self.verify(request_id, "email", "000042").status_code, 400)
        self.assertEqual(self.verify(request_id, "sms", "000043").status_code, 200)
        self.assertFalse(User.objects.exists())
        self.age_codes()
        with patch("accounts_app.registration.secrets.randbelow", return_value=44):
            self.assertEqual(self.action("resend", request_id, channel="email").status_code, 202)
        self.assertEqual(self.verify(request_id, "email", "000044").status_code, 201)

    def test_expiry_consumes_pending_password_and_resend_cannot_extend_deadline(self):
        request_id = self.start().data["request_id"]
        PendingRegistration.objects.filter(pk=request_id).update(expires_at=timezone.now() - timedelta(seconds=1))
        self.age_codes()
        response = self.action("resend", request_id, channel="email")
        self.assertEqual(response.status_code, 400)
        self.assertTrue(response.data["restart_required"])
        self.assertEqual(RegistrationCode.objects.count(), 2)
        self.assertEqual(self.verify(request_id, "email", "000042").status_code, 400)
        pending = PendingRegistration.objects.get()
        self.assertTrue(pending.consumed)
        self.assertEqual(pending.password_hash, "")
        self.assertFalse(User.objects.exists())

    def test_resend_cooldown_rotates_only_selected_channel_with_original_expiry(self):
        request_id = self.start().data["request_id"]
        expiry = PendingRegistration.objects.get().expires_at
        response = self.action("resend", request_id, channel="email")
        self.assertEqual(response.status_code, 429)
        self.assertIn("Retry-After", response.headers)
        self.age_codes()
        with patch("accounts_app.registration.secrets.randbelow", return_value=44):
            response = self.action("resend", request_id, channel="email", email="attacker@example.com", phone_number="255700009999")
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.data["request_id"], request_id)
        self.assertEqual(PendingRegistration.objects.get().expires_at, expiry)
        self.assertEqual(mail.outbox[-1].to, ["newhost@example.com"])
        self.assertEqual(self.sms.call_count, 1)
        self.assertEqual(self.verify(request_id, "email", "000042").status_code, 400)
        self.assertEqual(self.verify(request_id, "email", "000044").status_code, 200)
        self.assertEqual(self.verify(request_id, "sms", "000043").status_code, 201)

    def test_status_reports_actual_progress_without_sending_or_creating_session(self):
        request_id = self.start().data["request_id"]
        self.assertEqual(self.verify(request_id, "email", "000042").status_code, 200)
        response = self.action("status", request_id)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["email_verified"])
        self.assertFalse(response.data["sms_verified"])
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(self.sms.call_count, 1)
        self.assert_no_session(response)

    def test_cancel_destroys_password_and_all_codes(self):
        request_id = self.start().data["request_id"]
        self.assertEqual(self.action("cancel", request_id).status_code, 200)
        pending = PendingRegistration.objects.get()
        self.assertTrue(pending.consumed)
        self.assertEqual(pending.password_hash, "")
        self.assertFalse(pending.codes.filter(consumed=False).exists())
        self.assertEqual(self.verify(request_id, "email", "000042").status_code, 400)
        self.assertEqual(self.verify(request_id, "sms", "000043").status_code, 400)
        self.assertFalse(User.objects.exists())

    def test_contact_cooldown_cannot_be_bypassed_with_new_id_or_contact_format(self):
        self.assertEqual(self.start().status_code, 202)
        variants = [dict(email="NEWHOST@example.com", phone_number="0700001235"),
                    dict(email="other@example.com", phone_number="+255700001234")]
        for changes in variants:
            self.assertEqual(self.start(**changes).status_code, 429)
        self.assertEqual(PendingRegistration.objects.count(), 1)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(self.sms.call_count, 1)

    def test_hourly_contact_quota_cannot_be_bypassed_with_new_registration_ids(self):
        for _ in range(5):
            self.age_codes()
            self.assertEqual(self.start().status_code, 202)
        self.age_codes()
        blocked = self.start()
        self.assertEqual(blocked.status_code, 429)
        self.assertIn("five", str(blocked.data))
        self.assertEqual(PendingRegistration.objects.count(), 5)
        self.assertEqual(self.sms.call_count, 5)
        self.assertEqual(len(mail.outbox), 5)

    def test_hourly_quota_applies_to_resends_and_resets_after_one_hour(self):
        request_id = self.start().data["request_id"]
        for code in range(44, 48):
            self.age_codes()
            with patch("accounts_app.registration.secrets.randbelow", return_value=code):
                self.assertEqual(self.action("resend", request_id, channel="email").status_code, 202)
        self.age_codes()
        self.assertEqual(self.action("resend", request_id, channel="email").status_code, 429)
        RegistrationCode.objects.update(created_at=timezone.now() - timedelta(hours=1, seconds=1))
        self.assertEqual(self.start().status_code, 202)

    @patch("accounts_app.security_email.send_mail", side_effect=SMTPException("private SMTP failure"))
    def test_failed_delivery_never_verifies_and_still_consumes_recipient_quota(self, send):
        self.sms.side_effect = SMSError("private SMS failure")
        for _ in range(5):
            self.age_codes()
            response = self.start()
            self.assertEqual(response.status_code, 202)
            self.assertFalse(response.data["email_delivered"])
            self.assertFalse(response.data["sms_delivered"])
            self.assertNotIn("private", str(response.data))
        request_id = response.data["request_id"]
        self.assertEqual(self.verify(request_id, "email", "000042").status_code, 400)
        self.assertEqual(self.verify(request_id, "sms", "000043").status_code, 400)
        self.age_codes()
        self.assertEqual(self.start().status_code, 429)
        self.assertEqual(send.call_count, 5)
        self.assertEqual(self.sms.call_count, 5)
        self.assertFalse(User.objects.exists())

    @override_settings(NEXTSMS_TEST_MODE=True)
    def test_dummy_sms_cannot_be_accepted_as_phone_verification(self):
        started = self.start()
        self.assertTrue(started.data["email_delivered"])
        self.assertFalse(started.data["sms_delivered"])
        self.sms.assert_not_called()
        self.assertEqual(self.verify(started.data["request_id"], "sms", "000043").status_code, 400)
        self.assertEqual(self.verify(started.data["request_id"], "email", "000042").status_code, 200)
        self.assertFalse(User.objects.exists())

    @override_settings(NEXTSMS_SENDER_ID="DUMMY")
    def test_unapproved_sms_sender_cannot_be_accepted_as_delivery(self):
        started = self.start()
        self.assertFalse(started.data["sms_delivered"])
        self.sms.assert_not_called()
        self.assertEqual(self.verify(started.data["request_id"], "sms", "000043").status_code, 400)

    @override_settings(EMAIL_BACKEND="django.core.mail.backends.console.EmailBackend")
    def test_console_email_cannot_be_accepted_as_email_verification(self):
        started = self.start()
        self.assertFalse(started.data["email_delivered"])
        self.assertTrue(started.data["sms_delivered"])
        self.assertEqual(self.verify(started.data["request_id"], "email", "000042").status_code, 400)
        self.assertFalse(User.objects.exists())

    @override_settings(EMAIL_BACKEND="django.core.mail.backends.smtp.EmailBackend", EMAIL_HOST_PASSWORD="")
    def test_missing_smtp_credentials_fail_without_trying_the_network(self):
        with patch("accounts_app.security_email.send_mail") as send:
            started = self.start()
        self.assertFalse(started.data["email_delivered"])
        send.assert_not_called()
        self.assertEqual(self.verify(started.data["request_id"], "email", "000042").status_code, 400)

    @patch("accounts_app.security_email.send_mail", return_value=0)
    def test_email_provider_not_accepting_message_does_not_mark_delivered(self, send):
        started = self.start()
        self.assertFalse(started.data["email_delivered"])
        self.assertEqual(self.verify(started.data["request_id"], "email", "000042").status_code, 400)

    def test_unknown_request_or_malformed_code_never_creates_account(self):
        request_id = self.start().data["request_id"]
        for code in ["12345", "1234567", "abcdef", "１２３４５６", "12345\n", ""]:
            self.assertEqual(self.verify(request_id, "email", code).status_code, 400, repr(code))
        for data in [{"channel": "email", "code": "000042"}, {"request_id": "not-a-uuid", "channel": "email", "code": "000042"},
                     {"request_id": request_id, "code": "000042"}, {"request_id": request_id, "channel": "email"},
                     {"request_id": request_id, "channel": "whatsapp", "code": "000042"}]:
            self.assertEqual(self.client.post("/api/auth/register/verify/", data, format="json").status_code, 400)
        self.assertEqual(self.verify("00000000-0000-0000-0000-000000000000", "email", "000042").status_code, 400)
        self.assertEqual(RegistrationCode.objects.get(channel="email").attempts, 0)
        self.assertFalse(User.objects.exists())

    def test_required_contacts_password_and_existing_contact_validation_send_nothing(self):
        for changes in [dict(email=""), dict(phone_number=""), dict(phone_number="12345"), dict(email="not-an-email"),
                        dict(confirm_password="different"), dict(password="weak", confirm_password="weak")]:
            self.assertEqual(self.start(**changes).status_code, 400)
        User.objects.create_user(email="NewHost@EXAMPLE.COM", full_name="Existing", phone_number="+255700001234", password=self.password)
        self.assertEqual(self.start().status_code, 400)
        self.assertEqual(self.start(email="other@example.com").status_code, 400)
        self.assertFalse(PendingRegistration.objects.exists())
        self.assertEqual(len(mail.outbox), 0)
        self.sms.assert_not_called()

    def completion_conflict(self, **contact):
        request_id = self.start().data["request_id"]
        self.assertEqual(self.verify(request_id, "email", "000042").status_code, 200)
        values = {"email": "taken@example.com", "phone_number": "255700009999", **contact}
        existing = User.objects.create_user(full_name="Existing", password="OtherStrong@123", **values)
        response = self.verify(request_id, "sms", "000043")
        self.assertEqual(response.status_code, 400)
        self.assertTrue(response.data["restart_required"])
        self.assertEqual(User.objects.count(), 1)
        existing.refresh_from_db()
        self.assertTrue(existing.check_password("OtherStrong@123"))
        self.assertIsNone(existing.email_verified_at)
        pending = PendingRegistration.objects.get()
        self.assertTrue(pending.consumed)
        self.assertEqual(pending.password_hash, "")
        self.assert_no_session(response)

    def test_email_taken_during_verification_cannot_be_overwritten(self):
        self.completion_conflict(email="NEWHOST@example.com")

    def test_phone_taken_during_verification_cannot_be_overwritten(self):
        self.completion_conflict(phone_number="+255700001234")

    def test_unique_insert_race_returns_controlled_error_and_consumes_pending_secret(self):
        request_id = self.start().data["request_id"]
        self.assertEqual(self.verify(request_id, "email", "000042").status_code, 200)
        with patch("accounts_app.registration.User.objects.create", side_effect=IntegrityError("private constraint")):
            response = self.verify(request_id, "sms", "000043")
        self.assertEqual(response.status_code, 400)
        self.assertTrue(response.data["restart_required"])
        self.assertNotIn("private constraint", str(response.data))
        self.assertFalse(User.objects.exists())
        pending = PendingRegistration.objects.get()
        self.assertTrue(pending.consumed)
        self.assertEqual(pending.password_hash, "")
        self.assertEqual(self.verify(request_id, "sms", "000043").status_code, 400)


@override_settings(**TEST_SETTINGS)
@skipUnlessDBFeature("has_select_for_update")
class ConcurrentRegistrationTests(RegistrationHelpers, APITransactionTestCase):
    def setUp(self):
        cache.clear()
        sms_patch = patch("accounts_app.registration.send_sms", return_value={"status": "sent"})
        sms_patch.start()
        self.addCleanup(sms_patch.stop)
        self.request_id = self.start().data["request_id"]

    def parallel(self, attempts):
        barrier = Barrier(len(attempts))
        def verify(attempt):
            connections.close_all()
            try:
                barrier.wait(timeout=10)
                channel, code = attempt
                return APIClient().post("/api/auth/register/verify/", {
                    "request_id": self.request_id, "channel": channel, "code": code,
                }, format="json").status_code
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=len(attempts)) as pool:
            return list(pool.map(verify, attempts))

    def test_same_final_code_creates_exactly_one_account(self):
        self.assertEqual(self.verify(self.request_id, "email", "000042").status_code, 200)
        self.assertEqual(sorted(self.parallel([("sms", "000043")] * 2)), [201, 400])
        self.assertEqual(User.objects.count(), 1)
        self.assertEqual(OutstandingToken.objects.count(), 0)

    def test_both_channels_verified_concurrently_create_exactly_one_account(self):
        self.assertEqual(sorted(self.parallel([("email", "000042"), ("sms", "000043")])), [200, 201])
        user = User.objects.get()
        self.assertIsNotNone(user.email_verified_at)
        self.assertIsNotNone(user.phone_verified_at)

    def test_parallel_wrong_guesses_cannot_exceed_five_attempts(self):
        self.assertEqual(self.parallel([("email", "999999")] * 8), [400] * 8)
        challenge = RegistrationCode.objects.get(channel="email")
        self.assertEqual(challenge.attempts, 5)
        self.assertTrue(challenge.consumed)
        self.assertFalse(User.objects.exists())
