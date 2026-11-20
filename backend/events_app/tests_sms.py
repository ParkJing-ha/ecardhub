from datetime import date, time
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from django.test import SimpleTestCase, override_settings
from .sms import SMSError, invitation_message, normalize_phone, send_sms


@override_settings(NEXTSMS_ACCESS_TOKEN="", NEXTSMS_BASE_URL="https://messaging-service.co.tz", NEXTSMS_USERNAME="user", NEXTSMS_PASSWORD="secret", NEXTSMS_SENDER_ID="BRAND", NEXTSMS_TEST_MODE=True)
class SMSTests(SimpleTestCase):
    def test_local_and_international_phone(self):
        for number in ["0712 345 678", "+255712345678", "00255712345678"]:
            self.assertEqual(normalize_phone(number), "255712345678")
        with self.assertRaises(SMSError):
            normalize_phone("123")

    def test_event_details_and_rsvp_without_link(self):
        event = SimpleNamespace(title="Harusi", host_family_name="Familia A", event_date=date(2026,12,20), event_time=time(18), venue="Ukumbi", dress_code_colors=["Blue"], description="Karibu", card_message="Tunakuomba ufike", rsvp_reply_phone="0712345678", rsvp_deadline=date(2026,12,10))
        invitation = SimpleNamespace(guest_name="Asha", customized_text="")
        text = invitation_message(event, invitation)
        for value in ["Harusi", "Familia A", "20/12/2026", "18:00", "Ukumbi", "0712345678", "10/12/2026"]:
            self.assertIn(value, text)
        self.assertNotIn("http", text)
        self.assertIn("\n", text)
        self.assertNotIn("Blue", text)
        self.assertNotIn("Tunakuomba ufike", text)
        event.title = "https://example.com"
        with self.assertRaises(SMSError):
            invitation_message(event, invitation)

    @patch("events_app.sms.build_opener")
    def test_provider_acceptance_and_auth(self, opener):
        response = MagicMock()
        response.read.return_value = b'{"messages":[{"messageId":"abc","status":{"groupName":"PENDING"}}]}'
        opener.return_value.open.return_value.__enter__.return_value = response
        self.assertEqual(send_sms("255712345678", "Mwaliko"), "abc")
        request = opener.return_value.open.call_args.args[0]
        self.assertIn("/test/text/single", request.full_url)
        self.assertEqual(request.get_header("Authorization"), "Basic dXNlcjpzZWNyZXQ=")

    @patch("events_app.sms.build_opener")
    def test_timeout_is_unknown_without_retry(self, opener):
        opener.return_value.open.side_effect = TimeoutError()
        with self.assertRaises(SMSError) as error:
            send_sms("255712345678", "Mwaliko")
        self.assertTrue(error.exception.uncertain)
        self.assertEqual(opener.return_value.open.call_count, 1)

    @patch("events_app.sms.build_opener")
    def test_rejected_and_malformed_results(self, opener):
        response = MagicMock()
        opener.return_value.open.return_value.__enter__.return_value = response
        for body, uncertain in [(b'{"messages":[{"status":{"groupName":"REJECTED"}}]}', False), (b'{}', True), (b'not-json', True)]:
            response.read.return_value = body
            with self.assertRaises(SMSError) as error:
                send_sms("255712345678", "Mwaliko")
            self.assertEqual(error.exception.uncertain, uncertain)

    @override_settings(NEXTSMS_PASSWORD="")
    @patch("events_app.sms.build_opener")
    def test_missing_credentials_never_calls_provider(self, opener):
        with self.assertRaises(SMSError):
            send_sms("255712345678", "Mwaliko")
        opener.assert_not_called()

    @override_settings(NEXTSMS_ACCESS_TOKEN="test-token")
    @patch("events_app.sms.build_opener")
    def test_v2_bearer_auth(self, opener):
        response = MagicMock()
        response.read.return_value = b'{"messages":[{"messageId":123,"status":{"groupName":"PENDING","id":51}}]}'
        opener.return_value.open.return_value.__enter__.return_value = response
        self.assertEqual(send_sms("255749717702", "Mwaliko"), "123")
        request = opener.return_value.open.call_args.args[0]
        self.assertEqual(request.full_url, "https://messaging-service.co.tz/api/sms/v2/test/text/single")
        self.assertEqual(request.get_header("Authorization"), "Bearer test-token")

    @patch("events_app.sms.build_opener")
    def test_failed_credits_and_delivery_failure(self, opener):
        response = MagicMock()
        opener.return_value.open.return_value.__enter__.return_value = response
        for payload in [b'{"messages":[{"status":{"groupName":"FAILED","id":57,"name":"FAILED_NOT_ENOUGH_CREDITS"}}]}', b'{"messages":[{"messageId":123,"status":{"groupName":"DELIVERY","id":76}}]}']:
            response.read.return_value = payload
            with self.assertRaises(SMSError) as error:
                send_sms("255749717702", "Mwaliko")
            self.assertFalse(error.exception.uncertain)

    def test_missing_venue_or_rsvp_is_rejected(self):
        for field in ("venue", "rsvp_reply_phone"):
            for value in (None, "", "   "):
                with self.subTest(field=field, value=value):
                    event = SimpleNamespace(venue="Ukumbi", rsvp_reply_phone="0712345678")
                    setattr(event, field, value)
                    with self.assertRaises(SMSError):
                        invitation_message(event, SimpleNamespace(guest_name="Asha"))

    @patch("events_app.sms.build_opener")
    def test_http_protocol_errors_are_uncertain_without_retry(self, opener):
        from http.client import BadStatusLine, IncompleteRead
        for error in (BadStatusLine("invalid status"), IncompleteRead(b'{"messages":')):
            with self.subTest(error=type(error).__name__):
                opener.reset_mock()
                opener.return_value.open.side_effect = error
                with self.assertRaises(SMSError) as caught:
                    send_sms("255712345678", "Mwaliko")
                self.assertTrue(caught.exception.uncertain)
                opener.return_value.open.assert_called_once()

    @patch("events_app.sms.build_opener")
    def test_incomplete_response_body_is_uncertain(self, opener):
        from http.client import IncompleteRead
        response = MagicMock()
        response.read.side_effect = IncompleteRead(b'{"messages":')
        opener.return_value.open.return_value.__enter__.return_value = response
        with self.assertRaises(SMSError) as caught:
            send_sms("255712345678", "Mwaliko")
        self.assertTrue(caught.exception.uncertain)
        opener.return_value.open.assert_called_once()

    @override_settings(PRODUCTION=True, NEXTSMS_TEST_MODE=True)
    @patch("events_app.sms.build_opener")
    def test_production_refuses_test_mode(self, opener):
        with self.assertRaisesMessage(SMSError, "NEXTSMS_TEST_MODE"):
            send_sms("255712345678", "Mwaliko")
        opener.assert_not_called()

    def test_sms_encoding_and_segment_boundaries(self):
        from .sms import sms_length
        cases = [
            ("a" * 160, "GSM-7", 160, 1),
            ("a" * 161, "GSM-7", 161, 2),
            ("a" * 306, "GSM-7", 306, 2),
            ("a" * 307, "GSM-7", 307, 3),
            ("^" * 80, "GSM-7", 160, 1),
            ("^" * 81, "GSM-7", 162, 2),
            ("a" * 152 + "^" + "a" * 150 + "^", "GSM-7", 306, 3),
            ("“" * 70, "UCS-2", 70, 1),
            ("“" * 71, "UCS-2", 71, 2),
            ("“" * 134, "UCS-2", 134, 2),
            ("“" * 135, "UCS-2", 135, 3),
            ("😀" * 35, "UCS-2", 70, 1),
            ("😀" * 36, "UCS-2", 72, 2),
            ("😀" * 67, "UCS-2", 134, 3),
            ("“" + "a" * 70, "UCS-2", 71, 2),
        ]
        for text, encoding, units, segments in cases:
            with self.subTest(encoding=encoding, units=units, segments=segments):
                self.assertEqual(sms_length(text), {"encoding": encoding, "units": units, "segments": segments})

    @override_settings(NEXTSMS_MAX_SEGMENTS=1)
    @patch("events_app.sms.build_opener")
    def test_segment_limit_rejects_before_provider_call(self, opener):
        for text in ("a" * 161, "“" * 71, "😀" * 36):
            with self.subTest(text=text[:1]):
                with self.assertRaisesMessage(SMSError, "kikomo ni 1") as caught:
                    send_sms("255712345678", text)
                self.assertFalse(caught.exception.uncertain)
        opener.assert_not_called()

    def test_empty_or_invalid_unicode_is_rejected(self):
        from .sms import sms_length
        for text in ("", "   ", "\ud800"):
            with self.subTest(text=repr(text)):
                with self.assertRaises(SMSError):
                    sms_length(text)

    def test_named_dress_code_is_included_without_hex_colors(self):
        event = SimpleNamespace(title="Harusi", host_family_name="", event_date=date(2026,12,20), event_time=None, venue="Ukumbi", rsvp_reply_phone="0712345678", rsvp_deadline=None, dress_code_text="Bluu na Dhahabu", dress_code_colors=["#0000FF"])
        text = invitation_message(event, SimpleNamespace(guest_name="Asha"))
        self.assertIn("Mavazi (Dress Code): Bluu na Dhahabu", text)
        self.assertNotIn("#0000FF", text)
        self.assertIn("\n", text)

    def test_requested_multiline_invitation_format(self):
        event = SimpleNamespace(event_type="wedding", title="Clara wedding", host_family_name="KIJA FAMILY", event_date=date(2026,10,24), event_time=time(16,30), venue="UJASI VENUE", rsvp_reply_phone="0749717702", rsvp_deadline=date(2026,10,23), dress_code_text="Bluu na Dhahabu")
        text = invitation_message(event, SimpleNamespace(guest_name="Asha", invitation_code="0001"))
        self.assertEqual(text, (
            "MWALIKO WA HARUSI\n"
            "Dear Asha,\n"
            "Unaalikwa kwenye sherehe ya Clara wedding iliyoandaliwa na KIJA FAMILY.\n"
            "Tarehe: 24/10/2026\n"
            "Saa: 16:30\n"
            "Mahali: UJASI VENUE\n"
            "RSVP: 0749717702\n"
            "Thibitisha kabla ya: 23/10/2026\n"
            "Card ID: 0001\n"
            "Mavazi (Dress Code): Bluu na Dhahabu\n"
            "Tafadhali fika na ujumbe huu kwa ajili ya uthibitisho wa mwaliko wako.\n"
            "Karibu sana!"
        ))
        self.assertNotIn("**", text)

    def test_optional_fields_do_not_produce_none_or_empty_labels(self):
        event = SimpleNamespace(event_type="graduation", title="Mahafali", host_family_name=None, event_date=date(2026,10,24), event_time=None, venue="Ukumbi", rsvp_reply_phone="0712345678", rsvp_deadline=None, dress_code_text=None)
        text = invitation_message(event, SimpleNamespace(invitation_code="0001"))
        self.assertTrue(text.startswith("MWALIKO WA MAHAFALI\n"))
        for unwanted in ("None", "Saa:", "Mavazi (Dress Code):", "Thibitisha kabla ya:", "iliyoandaliwa na"):
            self.assertNotIn(unwanted, text)
