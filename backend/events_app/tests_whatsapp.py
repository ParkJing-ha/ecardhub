import base64
import io
import json
from datetime import timedelta
from http.client import IncompleteRead
from types import SimpleNamespace
from unittest.mock import patch
from urllib.error import HTTPError

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APITestCase

from .card_generation import render_card_png
from .lifecycle import EVENT_TIMEZONE
from .models import CardTemplate, Event, Guest, Invitation, NotificationLog, RSVPChangeLog
from .sms import NoRedirect, SMSError
from .whatsapp import INVITATION_BODY, send_invitation_template, send_nextsms_rsvp_confirmation


WHATSAPP_SETTINGS = {
    "NEXTSMS_ACCESS_TOKEN": "nextsms-test-access-token",
    "NEXTSMS_BASE_URL": "https://messaging-service.co.tz",
    "NEXTSMS_WHATSAPP_ACCOUNT": "Zisivision Solutions",
    "NEXTSMS_WEBHOOK_VERIFY_TOKEN": "nextsms-test-callback-secret",
    "NEXTSMS_TEST_MODE": False,
    "WHATSAPP_TEMPLATE_NAME": "apexkadi invitation",
    "WHATSAPP_ACCESS_TOKEN": "",
    "WHATSAPP_PHONE_NUMBER_ID": "",
}


def accepted_response(message_id=7391827364512378881, group="PENDING", status_id=51):
    return {"messages": [{
        "messageId": message_id,
        "status": {"groupName": group, "id": status_id, "name": "ENROUTE (SENT)"},
    }]}


@override_settings(**WHATSAPP_SETTINGS)
class NextSMSWhatsAppTransportTests(SimpleTestCase):
    def setUp(self):
        self.invitation = SimpleNamespace(
            pk=42, invitation_code="0042", guest_phone="0712345678",
        )
        self.render = patch("events_app.whatsapp.render_card_png", return_value=b"generated-card-image").start()
        self.addCleanup(patch.stopall)
        self.opener = patch("events_app.whatsapp.build_opener").start()
        self.response = self.opener.return_value.open.return_value.__enter__.return_value
        self.response.read.return_value = json.dumps(accepted_response()).encode()

    def test_image_template_uses_nextsms_account_and_two_correlated_rsvp_payloads(self):
        result = send_invitation_template(self.invitation)
        self.assertEqual(result, "7391827364512378881")
        handler = self.opener.call_args.args[0]
        self.assertIsInstance(handler, NoRedirect)
        request = self.opener.return_value.open.call_args.args[0]
        self.assertEqual(request.full_url, "https://messaging-service.co.tz/api/whatsapp/v2/text/single")
        self.assertEqual(request.get_header("Authorization"), "Bearer nextsms-test-access-token")
        self.assertEqual(request.get_header("Accept"), "application/json")
        body = json.loads(request.data)
        self.assertEqual(body["account"], "Zisivision Solutions")
        self.assertEqual(body["template"], "apexkadi invitation")
        self.assertEqual(body["to"], [255712345678])
        self.assertEqual(base64.b64decode(body["header"]["image"]["file"]), b"generated-card-image")
        self.assertEqual(body["header"]["image"]["name"], "invitation-0042.png")
        self.assertEqual(body["button"]["personalisation"]["quick_reply"]["parameters"], {
            "0": ["RSVP_YES|42"], "1": ["RSVP_NO|42"],
        })
        self.assertNotIn("personalisation", body)
        self.assertEqual(body["reference"], "invitation-42")

    @override_settings(NEXTSMS_RSVP_CONFIRMATION_TEMPLATE="rsvp confirmation",
                       NEXTSMS_RSVP_CONFIRMATION_PARAMETER="rsvp_phone")
    def test_confirmation_uses_approved_template_and_event_contact(self):
        self.assertEqual(send_nextsms_rsvp_confirmation("0712345678", "0755000012", 42),
                         "7391827364512378881")
        request = self.opener.return_value.open.call_args.args[0]
        body = json.loads(request.data)
        self.assertEqual(body, {
            "account": "Zisivision Solutions",
            "template": "rsvp confirmation",
            "to": [255712345678],
            "personalisation": [{"rsvp_phone": "0755000012"}],
            "reference": "rsvp-confirmation-42",
        })
        self.render.assert_not_called()

    @override_settings(NEXTSMS_RSVP_CONFIRMATION_TEMPLATE="apexkadi invitation")
    def test_confirmation_cannot_use_invitation_template(self):
        with self.assertRaises(SMSError):
            send_nextsms_rsvp_confirmation("0712345678", "0755000012", 42)
        self.opener.assert_not_called()

    def test_malformed_success_responses_are_uncertain_instead_of_crashing(self):
        responses = [None, [], {}, {"messages": []}, {"messages": [None]},
                     accepted_response(message_id=True), accepted_response(message_id=""),
                     accepted_response(message_id="x" * 256), accepted_response(message_id="\ud800"),
                     accepted_response(message_id="invalid\u0000id"),
                     accepted_response(group=[]), accepted_response(group={}),
                     accepted_response(status_id=[]), accepted_response(status_id={})]
        for body in responses:
            with self.subTest(body=body):
                self.response.read.return_value = json.dumps(body).encode()
                with self.assertRaises(SMSError) as caught:
                    send_invitation_template(self.invitation)
                self.assertTrue(caught.exception.uncertain)

    def test_provider_rejections_are_definite_failures_and_do_not_expose_provider_text(self):
        body = accepted_response(group="REJECTED", status_id=111)
        body["messages"][0]["status"]["name"] = "secret injected error <token>"
        self.response.read.return_value = json.dumps(body).encode()
        with self.assertRaises(SMSError) as caught:
            send_invitation_template(self.invitation)
        self.assertFalse(caught.exception.uncertain)
        self.assertNotIn("secret", str(caught.exception))

    def test_protocol_error_and_timeout_are_uncertain_without_retry(self):
        for error in (IncompleteRead(b'{"messages":'), TimeoutError()):
            with self.subTest(error=type(error).__name__):
                self.opener.return_value.open.reset_mock()
                self.response.read.side_effect = error
                with self.assertRaises(SMSError) as caught:
                    send_invitation_template(self.invitation)
                self.assertTrue(caught.exception.uncertain)
                self.opener.return_value.open.assert_called_once()

    def test_http_errors_distinguish_definite_rejection_from_ambiguous_server_failure(self):
        for code, uncertain in ((302, False), (401, False), (422, False), (500, True), (503, True)):
            with self.subTest(code=code):
                self.opener.return_value.open.side_effect = HTTPError("https://provider.invalid", code, "error", {}, None)
                with self.assertRaises(SMSError) as caught:
                    send_invitation_template(self.invitation)
                self.assertEqual(caught.exception.uncertain, uncertain)

    def test_missing_configuration_and_test_mode_never_render_or_contact_provider(self):
        for settings in (
            {"NEXTSMS_ACCESS_TOKEN": ""}, {"NEXTSMS_WHATSAPP_ACCOUNT": "   "},
            {"WHATSAPP_TEMPLATE_NAME": ""}, {"NEXTSMS_WEBHOOK_VERIFY_TOKEN": ""},
            {"NEXTSMS_BASE_URL": "https://other.invalid"}, {"NEXTSMS_TEST_MODE": True},
        ):
            with self.subTest(settings=settings), override_settings(**settings):
                with self.assertRaises(SMSError) as caught:
                    send_invitation_template(self.invitation)
                self.assertFalse(caught.exception.uncertain)
        self.render.assert_not_called()
        self.opener.assert_not_called()

    def test_invalid_phone_or_image_cannot_reach_provider(self):
        self.invitation.guest_phone = "not-a-phone"
        with self.assertRaises(SMSError):
            send_invitation_template(self.invitation)
        self.render.assert_not_called()
        self.invitation.guest_phone = "0712345678"
        for error in (ValueError("invalid art"), ImportError("missing renderer")):
            with self.subTest(error=type(error).__name__):
                self.render.side_effect = error
                with self.assertRaises(SMSError) as caught:
                    send_invitation_template(self.invitation)
                self.assertFalse(caught.exception.uncertain)
        self.opener.assert_not_called()


@override_settings(**WHATSAPP_SETTINGS)
class NextSMSWhatsAppDispatchTests(APITestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email="whatsapp-send@example.com", full_name="Host", phone_number="255700001901", password="test-password",
        )
        self.client.force_authenticate(self.user)
        today = timezone.now().astimezone(EVENT_TIMEZONE).date()
        self.event = Event.objects.create(
            owner=self.user, title="Amina and Juma", event_type="wedding",
            event_date=today + timedelta(days=10), venue="Garden Hall",
            rsvp_deadline=today + timedelta(days=5), rsvp_reply_phone="0712345678",
        )
        self.guest = Guest.objects.create(event=self.event, full_name="Asha", phone="0712345678")
        template = CardTemplate.objects.create(owner=self.user, event=self.event, name="Saved invitation", layout="botanical")
        generated = self.client.post(f"/api/events/{self.event.pk}/invitations/generate/", {
            "template_id": template.pk, "guest_ids": [self.guest.pk],
        }, format="json")
        self.assertEqual(generated.status_code, 201, generated.data)
        self.invitation = Invitation.objects.get(pk=generated.data["invitations"][0]["id"])
        self.url = f"/api/events/{self.event.pk}/invitations/dispatch/"

    def send(self, **changes):
        return self.client.post(self.url, {
            "invitation_ids": [self.invitation.pk], "channel": "whatsapp", **changes,
        }, format="json")

    @patch("events_app.whatsapp.build_opener")
    def test_generated_card_send_and_rsvp_round_trip(self, opener):
        response = opener.return_value.open.return_value.__enter__.return_value
        response.read.return_value = json.dumps(accepted_response()).encode()
        image_before = render_card_png(self.invitation)
        # The sent card must remain the saved card, even after event edits.
        self.event.title = "Changed after generation"
        self.event.save(update_fields=["title"])
        result = self.send()
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.data["sent_count"], 1)
        body = json.loads(opener.return_value.open.call_args.args[0].data)
        image = base64.b64decode(body["header"]["image"]["file"])
        self.assertEqual(image, image_before)
        with Image.open(io.BytesIO(image)) as card:
            self.assertEqual(card.format, "PNG")
            self.assertEqual(card.size, (600, 800))
        log = NotificationLog.objects.get()
        self.assertEqual(log.provider_message_id, "7391827364512378881")
        self.assertEqual(log.recipient, "255712345678")
        self.assertEqual(log.message, INVITATION_BODY)
        self.assertNotIn(body["header"]["image"]["file"], log.message)
        self.client.force_authenticate(user=None)
        reply = self.client.post("/api/whatsapp/nextsms/webhook/", {
            "token": "nextsms-test-callback-secret", "messageId": log.provider_message_id,
            "payload": body["button"]["personalisation"]["quick_reply"]["parameters"]["0"][0],
            "response": "Nitahudhuria", "text": "Nitahudhuria",
        }, format="json")
        self.assertEqual(reply.status_code, 200)
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.rsvp_status, "accepted")
        self.assertEqual(self.guest.invitation_status, "sent")
        self.assertEqual(RSVPChangeLog.objects.count(), 1)

    @patch("events_app.whatsapp.build_opener")
    def test_timeout_records_unknown_and_blocks_resend(self, opener):
        opener.return_value.open.side_effect = TimeoutError()
        self.assertEqual(self.send().data["results"][0]["status"], "unknown")
        self.assertEqual(self.send().data["results"][0]["status"], "skipped")
        opener.return_value.open.assert_called_once()
        self.assertEqual(NotificationLog.objects.get().status, "unknown")
        self.guest.refresh_from_db()
        self.assertNotEqual(self.guest.invitation_status, "sent")

    @patch("events_app.whatsapp.build_opener")
    def test_reply_before_send_response_preserves_delivery_if_transport_times_out(self, opener):
        from django.test import Client

        def reply_then_timeout(request, **kwargs):
            body = json.loads(request.data)
            reply = Client().post("/api/whatsapp/nextsms/webhook/", {
                "token": "nextsms-test-callback-secret", "messageId": "7391827364512378881",
                "payload": body["button"]["personalisation"]["quick_reply"]["parameters"]["0"][0],
                "response": "Nitahudhuria",
            }, content_type="application/json")
            self.assertEqual(reply.status_code, 200)
            raise TimeoutError()

        opener.return_value.open.side_effect = reply_then_timeout
        result = self.send()
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.data["sent_count"], 1)
        self.assertEqual(result.data["results"][0]["provider_message_id"], "7391827364512378881")
        self.assertIsNone(result.data["results"][0]["error"])
        self.invitation.refresh_from_db()
        self.guest.refresh_from_db()
        log = NotificationLog.objects.get()
        self.assertEqual(self.invitation.status, "sent")
        self.assertEqual(self.guest.rsvp_status, "accepted")
        self.assertEqual(log.status, "sent")
        self.assertEqual(log.provider_message_id, "7391827364512378881")
        self.assertEqual(log.error, "")
        self.assertEqual(self.send().data["results"][0]["status"], "skipped")
        opener.return_value.open.assert_called_once()

    @patch("events_app.whatsapp.build_opener")
    def test_sent_invitation_cannot_be_charged_twice(self, opener):
        opener.return_value.open.return_value.__enter__.return_value.read.return_value = json.dumps(accepted_response()).encode()
        self.assertEqual(self.send().data["sent_count"], 1)
        self.assertEqual(self.send().data["results"][0]["status"], "skipped")
        opener.return_value.open.assert_called_once()

    @patch("events_app.whatsapp.build_opener")
    def test_configuration_errors_do_not_claim_cards_or_create_logs(self, opener):
        for settings in ({"NEXTSMS_TEST_MODE": True}, {"NEXTSMS_WHATSAPP_ACCOUNT": ""}, {"NEXTSMS_WEBHOOK_VERIFY_TOKEN": ""}):
            with self.subTest(settings=settings), override_settings(**settings):
                self.assertEqual(self.send().status_code, 503)
        self.invitation.refresh_from_db()
        self.assertEqual(self.invitation.status, "draft")
        self.assertFalse(NotificationLog.objects.exists())
        opener.assert_not_called()

    @patch("events_app.whatsapp.build_opener")
    def test_missing_card_image_is_a_definite_failure_without_sending(self, opener):
        Invitation.objects.filter(pk=self.invitation.pk).update(card_generation=None)
        result = self.send()
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.data["results"][0]["status"], "failed")
        self.assertEqual(NotificationLog.objects.get().status, "failed")
        opener.assert_not_called()

    @patch("events_app.whatsapp.build_opener")
    def test_other_owner_cannot_dispatch_a_card(self, opener):
        other = get_user_model().objects.create_user(
            email="other-whatsapp@example.com", full_name="Other", phone_number="255700001902", password="test-password",
        )
        self.client.force_authenticate(other)
        self.assertEqual(self.send().status_code, 404)
        opener.assert_not_called()
