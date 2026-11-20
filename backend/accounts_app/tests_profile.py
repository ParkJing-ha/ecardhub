from datetime import timedelta
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken
from .models import User, PasswordRecovery
from .recovery import fingerprint


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class ProfileManagementTests(APITestCase):
    password = "TestOnly@Strong123"

    def setUp(self):
        cache.clear()
        self.owner = User.objects.create_user(email="owner@example.com", full_name="Profile Owner", phone_number="0712000001", password=self.password)
        self.other = User.objects.create_user(email="other@example.com", full_name="Other User", phone_number="0712000002", password=self.password)
        self.client.credentials(HTTP_AUTHORIZATION="Bearer " + str(RefreshToken.for_user(self.owner).access_token))

    def update(self, **data):
        return self.client.patch("/api/auth/me/", data, format="json")

    def test_view_own_profile_excludes_secrets(self):
        response = self.client.get("/api/auth/me/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["email"], self.owner.email)
        self.assertEqual(response.data["phone_number"], self.owner.phone_number)
        self.assertNotIn("password", response.data)
        self.assertNotIn("current_password", response.data)

    def test_unauthenticated_view_and_update_are_rejected(self):
        self.client.credentials()
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        self.assertEqual(self.update(full_name="No access").status_code, 401)

    def test_name_update_is_persisted_and_returned_on_next_get(self):
        response = self.update(full_name="  Updated Profile Owner  ")
        self.assertEqual(response.status_code, 200)
        self.owner.refresh_from_db()
        self.assertEqual(self.owner.full_name, "Updated Profile Owner")
        self.assertEqual(self.client.get("/api/auth/me/").data["full_name"], "Updated Profile Owner")
        self.assertTrue(self.owner.check_password(self.password))

    def test_contact_change_requires_correct_current_password(self):
        for extra in ({}, {"current_password": "wrong"}):
            with self.subTest(extra=bool(extra)):
                self.assertEqual(self.update(email="new@example.com", **extra).status_code, 400)
        self.owner.refresh_from_db()
        self.assertEqual(self.owner.email, "owner@example.com")

    def test_email_update_changes_login_address_and_does_not_return_password(self):
        response = self.update(email="NEW@Example.com", current_password=self.password)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["email"], "new@example.com")
        self.assertNotIn("current_password", response.data)
        self.assertNotIn("password", response.data)
        login = self.client.post("/api/auth/login/", {"email": "new@example.com", "password": self.password}, format="json")
        self.assertEqual(login.status_code, 200)
        login = self.client.post("/api/auth/login/", {"email": "owner@example.com", "password": self.password}, format="json")
        self.assertEqual(login.status_code, 401)

    def test_phone_number_is_normalized(self):
        response = self.update(phone_number="+255 712 345 678", current_password=self.password)
        self.assertEqual(response.status_code, 200)
        self.owner.refresh_from_db()
        self.assertEqual(self.owner.phone_number, "255712345678")

    def test_duplicate_email_case_insensitive_is_rejected(self):
        self.assertEqual(self.update(email="OTHER@EXAMPLE.COM", current_password=self.password).status_code, 400)

    def test_duplicate_phone_in_legacy_local_format_is_rejected(self):
        for number in ("0712000002", "+255712000002", "255712000002"):
            with self.subTest(number=number):
                self.assertEqual(self.update(phone_number=number, current_password=self.password).status_code, 400)

    def test_invalid_or_empty_fields_do_not_change_saved_profile(self):
        for data in ({"full_name": " "}, {"email": "bad-email"}, {"phone_number": "123"}, {"phone_number": ""}):
            with self.subTest(data=data):
                self.assertEqual(self.update(**data, current_password=self.password).status_code, 400)
        self.owner.refresh_from_db()
        self.assertEqual(self.owner.full_name, "Profile Owner")

    def test_privileged_fields_and_other_user_ids_are_rejected(self):
        for data in ({"role": "super_admin"}, {"is_staff": True}, {"is_superuser": True}, {"id": self.other.pk}, {"password": "Replacement@123"}, {"user_id": self.other.pk}):
            with self.subTest(field=list(data)[0]):
                self.assertEqual(self.update(**data).status_code, 400)
        self.owner.refresh_from_db()
        self.other.refresh_from_db()
        self.assertEqual(self.owner.role, "event_host")
        self.assertFalse(self.owner.is_staff)
        self.assertEqual(self.other.full_name, "Other User")
        self.assertTrue(self.owner.check_password(self.password))

    def test_contact_change_clears_verification_and_invalidates_old_codes(self):
        self.owner.email_verified_at = timezone.now()
        self.owner.phone_verified_at = timezone.now()
        self.owner.save()
        for purpose in ("recovery", "change"):
            PasswordRecovery.objects.create(user=self.owner, channel="email", purpose=purpose, code_hash="unusable-test-hash", password_fingerprint=fingerprint(self.owner), expires_at=timezone.now()+timedelta(minutes=10))
        response = self.update(email="new@example.com", current_password=self.password)
        self.assertEqual(response.status_code, 200)
        self.owner.refresh_from_db()
        self.assertIsNone(self.owner.email_verified_at)
        self.assertIsNotNone(self.owner.phone_verified_at)
        self.assertFalse(PasswordRecovery.objects.filter(user=self.owner, consumed=False).exists())

    def test_view_cannot_target_another_user(self):
        response = self.client.get("/api/auth/me/", {"user_id": self.other.pk})
        self.assertEqual(response.data["id"], self.owner.pk)

    def test_validation_failure_does_not_partially_save_name(self):
        self.assertEqual(self.update(full_name="Should not save", email="other@example.com", current_password=self.password).status_code, 400)
        self.owner.refresh_from_db()
        self.assertEqual(self.owner.full_name, "Profile Owner")

    def test_registration_rejects_email_case_and_phone_format_duplicates(self):
        base = {"full_name": "New User", "password": self.password, "confirm_password": self.password}
        for data in ({"email": "OWNER@EXAMPLE.COM", "phone_number": "0712345678"}, {"email": "new@example.com", "phone_number": "+255712000001"}):
            with self.subTest(data=data):
                response = self.client.post("/api/auth/register/", {**base, **data}, format="json")
                self.assertEqual(response.status_code, 400)
        self.assertEqual(User.objects.count(), 2)
