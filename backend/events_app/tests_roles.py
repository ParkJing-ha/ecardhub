from datetime import timedelta
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken
from accounts_app.models import User
from .models import Event, Guest, Invitation, Usher, CheckIn, CardTemplate, WalletTransaction, AuditLog
from unittest.mock import patch
import hashlib


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"], NEXTSMS_TEST_MODE=True)
class RoleAccessRequirementsTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.host = User.objects.create_user(email="host@example.com", full_name="Host", phone_number="0712000001", password="Strong@Pass123")
        self.other = User.objects.create_user(email="other@example.com", full_name="Other", phone_number="0712000002", password="Strong@Pass123")
        self.usher = User.objects.create_user(email="usher@example.com", full_name="Usher", phone_number="0712000003", password="Strong@Pass123")
        self.usher.role = "usher"; self.usher.save()
        self.admin = User.objects.create_superuser(email="admin@example.com", full_name="Admin", phone_number="0712000004", password="Strong@Pass123")
        self.event = Event.objects.create(owner=self.host, title="Private Event", event_type="wedding", event_date=timezone.localdate() + timedelta(days=30), venue="Hall", status=Event.Status.ACTIVE)
        self.other_event = Event.objects.create(owner=self.other, title="Other Private Event", event_type="birthday", event_date=timezone.localdate() + timedelta(days=31), venue="Other Hall")
        self.guest = Guest.objects.create(event=self.event, full_name="Guest", phone="0712345678", notes="Private host notes")
        self.card = Invitation.objects.create(event=self.event, guest=self.guest, guest_name="Guest", invitation_code="0001", qr_data="CARD-ROLE-1", template_id="1", channel="sms", package="standard")
        self.assignment = Usher.objects.create(event=self.event, host=self.host, user=self.usher, usher_name="Usher", checkpoints=["Entrance"])


    def auth(self, user):
        self.client.credentials(HTTP_AUTHORIZATION="Bearer " + str(RefreshToken.for_user(user).access_token))

    def test_fr21_usher_cannot_create_events(self):
        self.auth(self.usher)
        response = self.client.post("/api/events/", {"title":"Unauthorized", "event_type":"wedding", "event_date":"2026-12-01", "venue":"Hall"}, format="json")
        self.assertEqual(response.status_code, 403)

    def test_fr21_usher_cannot_access_financial_endpoints(self):
        self.auth(self.usher)
        self.assertEqual(self.client.get("/api/wallet/transactions/").status_code, 403)

    def test_fr21_host_cannot_access_another_hosts_event(self):
        self.auth(self.other)
        self.assertEqual(self.client.get(f"/api/events/{self.event.pk}/").status_code, 404)

    def test_fr21_admin_can_manage_event_across_owners(self):
        self.auth(self.admin)
        self.assertEqual(self.client.get(f"/api/events/{self.event.pk}/").status_code, 200)

    def test_fr21_superuser_has_correct_role(self):
        self.assertEqual(self.admin.role, "super_admin")

    def test_fr21_usher_sees_only_actively_assigned_events(self):
        self.auth(self.usher)
        self.assertEqual([r["id"] for r in self.client.get("/api/events/").data], [self.event.pk])
        self.assertEqual(self.client.get(f"/api/events/{self.other_event.pk}/").status_code, 404)
        for endpoint in ["guests", "invitations", "checkins"]:
            self.assertEqual(self.client.get(f"/api/events/{self.other_event.pk}/{endpoint}/").status_code, 404)

    def test_fr21_assigned_usher_can_view_required_checkin_data_without_private_fields(self):
        self.auth(self.usher)
        guests = self.client.get(f"/api/events/{self.event.pk}/guests/")
        cards = self.client.get(f"/api/events/{self.event.pk}/invitations/")
        self.assertEqual(guests.status_code, 200)
        self.assertEqual(cards.status_code, 200)
        self.assertEqual(cards.data[0]["invitation_code"], self.card.invitation_code)
        for field in ["email", "phone", "notes", "contribution_status"]:
            self.assertNotIn(field, guests.data[0])
        for field in ["guest_phone", "package", "card_snapshot", "card_svg"]:
            self.assertNotIn(field, cards.data[0])

    def test_fr21_assigned_usher_can_check_in_only_at_assigned_checkpoint(self):
        self.auth(self.usher)
        url = f"/api/events/{self.event.pk}/checkins/"
        bad = self.client.post(url, {"invitation_id":self.card.pk,"checkpoint":"Food"}, format="json")
        self.assertEqual(bad.status_code, 403)
        good = self.client.post(url, {"invitation_id":self.card.pk,"checkpoint":"Entrance"}, format="json")
        self.assertEqual(good.status_code, 201)
        record = CheckIn.objects.get()
        self.assertEqual(record.usher_id, self.assignment.pk)
        self.assertEqual(record.guest_id, self.guest.pk)
        self.assertEqual(self.client.post(url, {"invitation_id":self.card.pk,"checkpoint":"Entrance"}, format="json").status_code, 409)
        self.assertEqual(CheckIn.objects.count(), 1)

    def test_fr21_usher_cannot_impersonate_another_usher(self):
        other_assignment = Usher.objects.create(event=self.event, host=self.host, usher_name="Someone Else", checkpoints=["Entrance"])
        self.auth(self.usher)
        response = self.client.post(f"/api/events/{self.event.pk}/checkins/", {"invitation_id":self.card.pk,"checkpoint":"Entrance","usher_id":other_assignment.pk}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertFalse(CheckIn.objects.exists())

    @patch("events_app.sms.send_sms")
    def test_fr21_usher_cannot_use_management_or_finance_routes(self, send):
        self.auth(self.usher)
        base = f"/api/events/{self.event.pk}"
        for endpoint in ["templates", "ushers", "contributions", "notifications"]:
            self.assertEqual(self.client.get(f"{base}/{endpoint}/").status_code, 403)
        for endpoint in ["guests", "templates", "invitations", "invitations/generate", "invitations/dispatch", "ushers", "contributions"]:
            self.assertEqual(self.client.post(f"{base}/{endpoint}/", {}, format="json").status_code, 403)
        self.assertEqual(self.client.patch(f"{base}/", {"title":"Changed"}, format="json").status_code, 403)
        self.assertEqual(self.client.delete(f"{base}/").status_code, 403)
        self.assertEqual(self.client.get("/api/audit-logs/").status_code, 403)
        self.assertEqual(self.client.post("/api/wallet/transactions/", {}, format="json").status_code, 403)
        send.assert_not_called()
        self.event.refresh_from_db()
        self.assertEqual(self.event.title, "Private Event")

    def test_fr21_disabled_assignment_immediately_removes_access(self):
        self.assignment.status = "disabled"; self.assignment.save()
        self.auth(self.usher)
        self.assertEqual(self.client.get("/api/events/").data, [])
        self.assertEqual(self.client.get(f"/api/events/{self.event.pk}/").status_code, 404)
        response = self.client.post(f"/api/events/{self.event.pk}/checkins/", {"invitation_id":self.card.pk,"checkpoint":"Entrance"}, format="json")
        self.assertEqual(response.status_code, 404)

    def test_fr21_roles_are_read_from_database_not_stale_jwt(self):
        self.auth(self.host)
        self.host.role = "usher"; self.host.save()
        response = self.client.post("/api/events/", {"title":"Forbidden","event_type":"wedding","event_date":"2026-12-01","venue":"Hall"}, format="json")
        self.assertEqual(response.status_code, 403)

    def test_fr21_host_can_assign_registered_usher_but_not_an_event_host(self):
        self.auth(self.host)
        response = self.client.post(f"/api/events/{self.event.pk}/ushers/", {"usher_name":"Assigned", "usher_email":self.usher.email,"checkpoints":["Food"]}, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertIsNone(response.data["user_id"])
        self.assertIsNone(Usher.objects.get(pk=response.data["id"]).user_id)
        response = self.client.post(f"/api/events/{self.event.pk}/ushers/", {"usher_name":"Unlinked", "user_id":self.other.pk}, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertIsNone(response.data["user_id"])

    def test_usher_invite_is_hashed_single_use_and_requires_matching_usher_account(self):
        self.auth(self.host)
        response = self.client.post(f"/api/events/{self.event.pk}/ushers/{self.assignment.pk}/invite/")
        self.assertEqual(response.status_code, 201)
        token = response.data["invite_url"].rsplit("/", 1)[-1]
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.invitation_token_hash, hashlib.sha256(token.encode()).hexdigest())
        self.assertNotIn(token, self.assignment.invitation_token_hash)
        self.client.credentials()
        activated = self.client.post("/api/usher/invitations/activate/", {"token": token}, format="json")
        self.assertEqual(activated.status_code, 200)
        self.assertIn("access", activated.data)
        self.assertEqual(activated.data["user"]["role"], "usher")
        self.assertEqual(self.client.post("/api/usher/invitations/activate/", {"token": token}, format="json").status_code, 400)

    def test_usher_invite_rejects_expired_token_and_revocation_removes_access(self):
        self.auth(self.host)
        response = self.client.post(f"/api/events/{self.event.pk}/ushers/{self.assignment.pk}/invite/")
        token = response.data["invite_url"].rsplit("/", 1)[-1]
        self.assignment.refresh_from_db()
        self.assignment.invitation_expires_at = timezone.now() - timedelta(seconds=1)
        self.assignment.save(update_fields=["invitation_expires_at"])
        self.client.credentials()
        self.assertEqual(self.client.post("/api/usher/invitations/activate/", {"token": token}, format="json").status_code, 400)
        self.auth(self.host)
        self.assertEqual(self.client.post(f"/api/events/{self.event.pk}/ushers/{self.assignment.pk}/revoke/").status_code, 200)
        self.auth(self.usher)
        self.assertEqual(self.client.get(f"/api/events/{self.event.pk}/").status_code, 404)

    def test_unlinked_usher_invite_creates_separate_usher_session_without_login(self):
        assignment = Usher.objects.create(
            event=self.event, host=self.host, usher_name="Independent usher",
            usher_email="independent@example.com", checkpoints=["Entrance"],
        )
        self.auth(self.host)
        invitation = self.client.post(f"/api/events/{self.event.pk}/ushers/{assignment.pk}/invite/")
        token = invitation.data["invite_url"].rsplit("/", 1)[-1]
        self.client.credentials()
        activated = self.client.post("/api/usher/invitations/activate/", {"token": token}, format="json")
        self.assertEqual(activated.status_code, 200)
        self.assertEqual(activated.data["user"]["role"], User.Role.USHER)
        self.assertNotEqual(activated.data["user"]["email"], self.host.email)
        assignment.refresh_from_db()
        self.assertEqual(assignment.user_id, activated.data["user"]["id"])

    def test_fr21_host_cannot_assign_ushers_or_wallet_entries_to_other_event(self):
        self.auth(self.other)
        self.assertEqual(self.client.post(f"/api/events/{self.event.pk}/ushers/", {"usher_name":"Foreign"}, format="json").status_code, 404)
        response = self.client.post("/api/wallet/transactions/", {"event":self.event.pk,"direction":"credit","amount":"10"}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertFalse(WalletTransaction.objects.exists())

    def test_fr21_admin_can_edit_and_add_guests_to_another_hosts_event(self):
        self.auth(self.admin)
        self.assertEqual(self.client.patch(f"/api/events/{self.event.pk}/", {"venue":"New Hall"}, format="json").status_code, 200)
        self.assertEqual(self.client.post(f"/api/events/{self.event.pk}/guests/", {"full_name":"Admin Guest"}, format="json").status_code, 201)
        self.event.refresh_from_db()
        self.assertEqual(self.event.owner_id, self.host.pk)
        self.assertEqual(self.event.venue, "New Hall")

    def test_fr21_admin_templates_keep_the_event_owners_identity(self):
        self.auth(self.admin)
        response = self.client.post(f"/api/events/{self.event.pk}/templates/", {"name":"Admin template","layout":"centered"}, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(CardTemplate.objects.get(pk=response.data["id"]).owner_id, self.host.pk)

    def test_fr21_admin_can_view_finance_but_hosts_see_only_their_records(self):
        record = WalletTransaction.objects.create(owner=self.host,event=self.event,direction="credit",amount=10)
        self.auth(self.other)
        self.assertEqual(self.client.get("/api/wallet/transactions/").data, [])
        self.auth(self.admin)
        self.assertEqual(self.client.get("/api/wallet/transactions/").data[0]["id"], record.pk)

    def test_fr21_unauthenticated_event_routes_are_denied(self):
        self.client.credentials()
        for url in ["/api/events/",f"/api/events/{self.event.pk}/",f"/api/events/{self.event.pk}/guests/",f"/api/events/{self.event.pk}/checkins/","/api/wallet/transactions/"]:
            self.assertEqual(self.client.get(url).status_code, 401)

    def test_fr21_staff_flag_alone_does_not_grant_system_admin_access(self):
        self.other.is_staff = True; self.other.save()
        self.auth(self.other)
        self.assertEqual(self.client.get(f"/api/events/{self.event.pk}/").status_code, 404)

    def test_fr21_invalid_checkpoint_assignments_are_rejected(self):
        self.auth(self.host)
        for checkpoints in ("Entrance", {"Entrance": True}, [123], [""], ["a" * 81]):
            with self.subTest(checkpoints=checkpoints):
                response = self.client.post(f"/api/events/{self.event.pk}/ushers/", {"usher_name":"Bad assignment","user_id":self.usher.pk,"checkpoints":checkpoints}, format="json")
                self.assertEqual(response.status_code, 400)

    def test_fr21_multiple_assignments_allow_the_correct_checkpoint(self):
        Usher.objects.create(event=self.event, host=self.host, user=self.usher, usher_name="Second assignment", checkpoints=["Food"])
        self.auth(self.usher)
        response = self.client.post(f"/api/events/{self.event.pk}/checkins/", {"invitation_id":self.card.pk,"checkpoint":"Food"}, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(CheckIn.objects.get().usher.checkpoints, ["Food"])
