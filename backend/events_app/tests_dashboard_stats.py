from datetime import date

from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework.test import APITestCase

from .models import CheckIn, Event, Guest, Invitation, Usher
from .serializers import EventSerializer


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class EventDashboardStatisticsTests(APITestCase):
    count_fields = (
        "guest_count", "invitation_count", "sent_count", "tested_count",
        "rsvp_count", "checked_in_count",
    )

    def setUp(self):
        users = get_user_model()
        self.owner = users.objects.create_user(
            email="stats-owner@example.com", full_name="Stats owner",
            phone_number="255700001001", password="test-password",
        )
        self.other_owner = users.objects.create_user(
            email="stats-other@example.com", full_name="Other owner",
            phone_number="255700001002", password="test-password",
        )
        self.event = self.make_event(self.owner, "Wedding")
        self.other_event = self.make_event(self.other_owner, "Other wedding")
        self.client.force_authenticate(user=self.owner)

    def make_event(self, owner, title):
        return Event.objects.create(
            owner=owner, title=title, event_type=Event.EventType.WEDDING,
            event_date=date(2027, 1, 1), venue="Hall", status=Event.Status.ACTIVE,
        )

    def make_card(self, event=None, *, status="draft", rsvp_status="pending"):
        event = event or self.event
        number = event.invitations.count() + 1
        guest = Guest.objects.create(
            event=event, full_name=f"Guest {number}", rsvp_status=rsvp_status,
        )
        return Invitation.objects.create(
            event=event, guest=guest, guest_name=guest.full_name,
            invitation_code=f"{number:04d}", qr_data=f"CARD-{event.pk}-{number}",
            template_id="preset-0", channel="sms", package="standard",
            status=status, rsvp_status=rsvp_status,
        )

    def check_in(self, card, checkpoint="Entrance", *, status=CheckIn.Status.CHECKED_IN):
        return CheckIn.objects.create(
            event=card.event, invitation=card, guest=card.guest,
            checkpoint=checkpoint, status=status,
        )

    def event_stats(self, event=None):
        response = self.client.get(f"/api/events/{(event or self.event).pk}/")
        self.assertEqual(response.status_code, 200)
        return {name: response.data[name] for name in self.count_fields}

    def test_empty_event_list_and_detail_include_zero_counts(self):
        expected = dict.fromkeys(self.count_fields, 0)
        self.assertEqual(self.event_stats(), expected)
        response = self.client.get("/api/events/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(
            {name: response.data[0][name] for name in self.count_fields}, expected,
        )

    def test_counts_use_current_records_without_multiplying_related_rows(self):
        attending = self.make_card(status="sent", rsvp_status="accepted")
        self.make_card(status="delivered", rsvp_status="accepted")
        self.make_card(status="failed", rsvp_status="declined")
        self.make_card(status="tested", rsvp_status="pending")
        Guest.objects.create(event=self.event, full_name="Guest without a card")
        self.check_in(attending)
        self.check_in(attending, "Food")
        foreign = self.make_card(self.other_event, status="sent", rsvp_status="accepted")
        self.check_in(foreign)

        expected = {
            "guest_count": 5, "invitation_count": 4, "sent_count": 2,
            "tested_count": 1, "rsvp_count": 2, "checked_in_count": 1,
        }
        self.assertEqual(self.event_stats(), expected)
        listed = self.client.get("/api/events/").data[0]
        self.assertEqual({name: listed[name] for name in self.count_fields}, expected)

    def test_sent_excludes_tests_queued_failed_and_uncertain_deliveries(self):
        for state in ("draft", "queued", "sending", "tested", "failed", "unknown", "sent", "delivered"):
            self.make_card(status=state)
        stats = self.event_stats()
        self.assertEqual(stats["invitation_count"], 8)
        self.assertEqual(stats["sent_count"], 2)
        self.assertEqual(stats["tested_count"], 1)

    def test_checkins_count_each_guest_once_and_ignore_rejections(self):
        admitted = self.make_card()
        rejected = self.make_card()
        self.check_in(admitted, "Entrance")
        self.check_in(admitted, "Food")
        self.check_in(rejected, status=CheckIn.Status.REJECTED)
        self.assertEqual(self.event_stats()["checked_in_count"], 1)

    def test_counts_change_after_api_checkin_and_database_updates(self):
        card = self.make_card()
        self.assertEqual(self.event_stats()["sent_count"], 0)
        Invitation.objects.filter(pk=card.pk).update(status="sent")
        Guest.objects.filter(pk=card.guest_id).update(rsvp_status="accepted")
        response = self.client.post(f"/api/events/{self.event.pk}/checkins/", {
            "invitation_id": card.pk, "checkpoint": "Entrance",
        }, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.event_stats(), {
            "guest_count": 1, "invitation_count": 1, "sent_count": 1,
            "tested_count": 0, "rsvp_count": 1, "checked_in_count": 1,
        })
        response = self.client.post(f"/api/events/{self.event.pk}/checkins/", {
            "invitation_id": card.pk, "checkpoint": "Food",
        }, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.event_stats()["checked_in_count"], 1)

    def test_event_list_fetches_statistics_in_one_query_for_many_events(self):
        self.make_card(status="sent")
        for index in range(4):
            event = self.make_event(self.owner, f"Extra event {index}")
            card = self.make_card(event, status="sent", rsvp_status="accepted")
            self.check_in(card)
        with self.assertNumQueries(1):
            response = self.client.get("/api/events/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 5)
        self.assertTrue(all(item["sent_count"] == 1 for item in response.data))

    def test_host_only_sees_owned_event_statistics(self):
        self.make_card(self.other_event, status="sent")
        self.assertEqual(self.client.get(f"/api/events/{self.other_event.pk}/").status_code, 404)
        self.assertEqual([row["id"] for row in self.client.get("/api/events/").data], [self.event.pk])
        self.assertEqual(self.event_stats()["sent_count"], 0)

    def test_admin_can_read_statistics_across_owners(self):
        admin = get_user_model().objects.create_superuser(
            email="stats-admin@example.com", full_name="Admin",
            phone_number="255700001003", password="test-password",
        )
        self.make_card(self.other_event, status="sent")
        self.client.force_authenticate(user=admin)
        self.assertEqual(self.event_stats(self.other_event)["sent_count"], 1)
        self.assertEqual(len(self.client.get("/api/events/").data), 2)

    def test_usher_statistics_follow_active_event_assignments(self):
        usher = get_user_model().objects.create_user(
            email="stats-usher@example.com", full_name="Usher",
            phone_number="255700001004", password="test-password",
        )
        usher.role = "usher"
        usher.save(update_fields=["role"])
        assignment = Usher.objects.create(
            event=self.event, host=self.owner, user=usher,
            usher_name="Usher", checkpoints=["Entrance"],
        )
        # Multiple active checkpoint assignments must not duplicate an event.
        Usher.objects.create(
            event=self.event, host=self.owner, user=usher,
            usher_name="Food usher", checkpoints=["Food"],
        )
        self.check_in(self.make_card(status="sent"))
        self.client.force_authenticate(user=usher)
        response = self.client.get("/api/events/")
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["checked_in_count"], 1)
        self.assertEqual(self.client.get(f"/api/events/{self.other_event.pk}/").status_code, 404)
        assignment.status = Usher.Status.DISABLED
        assignment.save()
        Usher.objects.filter(event=self.event, user=usher).update(status=Usher.Status.DISABLED)
        self.assertEqual(self.client.get("/api/events/").data, [])
        self.assertEqual(self.client.get(f"/api/events/{self.event.pk}/").status_code, 404)

    def test_statistics_require_authentication(self):
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.get("/api/events/").status_code, 401)
        self.assertEqual(self.client.get(f"/api/events/{self.event.pk}/").status_code, 401)

    def test_statistics_are_read_only_on_event_create_and_update(self):
        submitted_counts = dict.fromkeys(self.count_fields, 999)
        response = self.client.post("/api/events/", {
            "title": "New event", "event_type": "birthday", "event_date": "2027-02-01",
            "venue": "Hall", **submitted_counts,
        }, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertTrue(all(response.data[name] == 0 for name in self.count_fields))
        self.make_card(status="sent")
        response = self.client.patch(f"/api/events/{self.event.pk}/", submitted_counts, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["sent_count"], 1)

    def test_card_snapshot_serialization_accepts_an_unannotated_event(self):
        data = EventSerializer(self.event).data
        self.assertEqual(data["title"], self.event.title)
        self.assertTrue(all(data[name] == 0 for name in self.count_fields))
