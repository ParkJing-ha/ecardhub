from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts_app.authentication import session_tokens
from accounts_app.models import User
from events_app.models import AuditLog, Event


class AdminConsoleAccessTests(APITestCase):
    def setUp(self):
        self.phone_sequence = 0

    def create_user(self, email, role, *, two_factor=False, superuser=False):
        self.phone_sequence += 1
        user = User.objects.create_user(
            email=email,
            full_name=email.split("@", 1)[0].title(),
            phone_number=f"+255700{self.phone_sequence:06d}",
            password="Secure-Test-Password-19!",
        )
        user.role = role
        user.two_factor_enabled = two_factor
        user.is_superuser = superuser
        user.is_staff = superuser
        user.save(update_fields=["role", "two_factor_enabled", "is_superuser", "is_staff"])
        return user

    def authenticate_as(self, user, *, mfa, admin_console=None):
        if admin_console is None:
            admin_console = user.role == User.Role.SUPER_ADMIN
        tokens = session_tokens(user, mfa=mfa, admin_console=admin_console)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")

    def test_anonymous_request_is_rejected(self):
        response = self.client.get("/api/admin-console/overview/")
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_event_host_and_usher_are_rejected(self):
        for role, email in [
            (User.Role.EVENT_HOST, "host@example.test"),
            (User.Role.USHER, "usher@example.test"),
        ]:
            with self.subTest(role=role):
                user = self.create_user(email, role)
                self.authenticate_as(user, mfa=False)
                response = self.client.get("/api/admin-console/users/")
                self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_super_admin_requires_enabled_and_verified_mfa(self):
        admin = self.create_user("admin@example.test", User.Role.SUPER_ADMIN)
        self.authenticate_as(admin, mfa=False)
        response = self.client.get("/api/admin-console/overview/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        admin.two_factor_enabled = True
        admin.save(update_fields=["two_factor_enabled"])
        self.authenticate_as(admin, mfa=False)
        response = self.client.get("/api/admin-console/overview/")
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_general_mfa_session_is_not_an_administrator_session(self):
        admin = self.create_user("admin@example.test", User.Role.SUPER_ADMIN, two_factor=True)
        self.authenticate_as(admin, mfa=True, admin_console=False)
        response = self.client.get("/api/admin-console/overview/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        self.authenticate_as(admin, mfa=True, admin_console=True)
        self.assertEqual(self.client.get("/api/admin-console/overview/").status_code, status.HTTP_200_OK)

    def test_mfa_verified_super_admin_receives_real_overview_data(self):
        admin = self.create_user("admin@example.test", User.Role.SUPER_ADMIN, two_factor=True)
        host = self.create_user("host@example.test", User.Role.EVENT_HOST)
        Event.objects.create(
            owner=host,
            title="Verified event record",
            event_type=Event.EventType.WEDDING,
            event_date=timezone.localdate(),
            venue="Dar es Salaam",
        )
        self.authenticate_as(admin, mfa=True)
        response = self.client.get("/api/admin-console/overview/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["metrics"]["users_total"], 2)
        self.assertEqual(response.data["metrics"]["events_total"], 1)

    def test_user_listing_is_paginated_and_does_not_return_phone(self):
        admin = self.create_user("admin@example.test", User.Role.SUPER_ADMIN, two_factor=True)
        self.create_user("host@example.test", User.Role.EVENT_HOST)
        self.authenticate_as(admin, mfa=True)
        response = self.client.get("/api/admin-console/users/?page_size=1")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["page_size"], 1)
        self.assertEqual(len(response.data["results"]), 1)
        self.assertNotIn("phone_number", response.data["results"][0])

    def test_all_supported_read_views_return_real_empty_or_aggregate_states(self):
        admin = self.create_user("admin@example.test", User.Role.SUPER_ADMIN, two_factor=True)
        self.authenticate_as(admin, mfa=True)
        resources = [
            "users", "events", "templates", "invitations", "payments", "wallets",
            "contributions", "analytics", "notifications", "security", "audit-logs", "system-health",
        ]
        for resource in resources:
            with self.subTest(resource=resource):
                response = self.client.get(f"/api/admin-console/{resource}/")
                self.assertEqual(response.status_code, status.HTTP_200_OK, response.content.decode())

    def test_account_suspension_revokes_sessions_and_records_reason(self):
        admin = self.create_user("admin@example.test", User.Role.SUPER_ADMIN, two_factor=True)
        host = self.create_user("host@example.test", User.Role.EVENT_HOST)
        self.authenticate_as(admin, mfa=True)
        response = self.client.post(
            f"/api/admin-console/users/{host.pk}/status/",
            {"status": "suspended", "reason": "Confirmed policy violation."},
            format="json",
        )
        host.refresh_from_db()
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse(host.is_active)
        self.assertEqual(host.auth_version, 1)
        audit = AuditLog.objects.get(action="admin.user.suspend", entity_id=str(host.pk))
        self.assertEqual(audit.actor_id, admin.pk)
        self.assertIn("Confirmed policy violation.", audit.details)

    def test_admin_cannot_suspend_self_or_submit_reasonless_action(self):
        admin = self.create_user("admin@example.test", User.Role.SUPER_ADMIN, two_factor=True)
        self.authenticate_as(admin, mfa=True)
        response = self.client.post(
            f"/api/admin-console/users/{admin.pk}/status/",
            {"status": "suspended", "reason": "Self suspension request."},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        response = self.client.post(
            f"/api/admin-console/users/{admin.pk}/status/",
            {"status": "suspended", "reason": "short"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
