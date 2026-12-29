import io
from smtplib import (
    SMTPAuthenticationError, SMTPDataError, SMTPException, SMTPNotSupportedError,
    SMTPRecipientsRefused, SMTPSenderRefused, SMTPServerDisconnected,
)
from types import SimpleNamespace
from unittest.mock import patch

from django.core import mail
from django.test import SimpleTestCase, override_settings
from PIL import Image

from .card_generation import render_card_png
from .invitation_email import (
    invitation_email_recipient, normalize_email_recipient, send_invitation_email,
    validate_email_config,
)
from .sms import SMSError


EMAIL_SETTINGS = {
    "EMAIL_BACKEND": "django.core.mail.backends.smtp.EmailBackend",
    "EMAIL_HOST": "smtp.example.com", "EMAIL_PORT": 587,
    "EMAIL_HOST_USER": "smtp-test-user", "EMAIL_HOST_PASSWORD": "smtp-test-secret",
    "EMAIL_USE_TLS": True, "EMAIL_USE_SSL": False, "EMAIL_TIMEOUT": 10,
    "DEFAULT_FROM_EMAIL": "APEXKADI <invitations@example.com>", "PRODUCTION": False,
}


def generated_invitation():
    return SimpleNamespace(
        invitation_code="0042", qr_data="CARD-EMAIL-OPAQUE-GUEST-QR",
        card_generation_id=1,
        card_generation=SimpleNamespace(
            event_data={
                "title": "Harusi ya <Neema & Baraka>", "host_family_name": "Familia ya Juma",
                "event_date": "2027-01-10", "event_time": "18:30:00", "venue": "Garden Hall",
                "rsvp_reply_phone": "0712345678", "rsvp_deadline": "2027-01-05",
                "dress_code_text": "Bluu na nyeupe",
            },
            template_data={"layout": "botanical"},
        ),
        guest_snapshot={"full_name": "Asha <Guest>", "email": "SavedGuest@EXAMPLE.COM"},
        guest=SimpleNamespace(full_name="Changed guest", email="current@example.com"),
        event=SimpleNamespace(title="Changed event", venue="Changed venue"),
    )


@override_settings(**EMAIL_SETTINGS)
class InvitationEmailConfigurationTests(SimpleTestCase):
    def test_valid_smtp_and_nonproduction_memory_backends_are_supported(self):
        validate_email_config()
        with override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend", EMAIL_HOST_PASSWORD=""):
            validate_email_config()

    def test_invalid_configuration_fails_before_rendering_or_smtp(self):
        changes = (
            {"EMAIL_BACKEND": "django.core.mail.backends.console.EmailBackend"},
            {"EMAIL_BACKEND": "django.core.mail.backends.locmem.EmailBackend", "PRODUCTION": True},
            {"EMAIL_HOST": ""}, {"EMAIL_HOST": "https://smtp.example.com"},
            {"EMAIL_HOST_USER": ""}, {"EMAIL_HOST_USER": "   "}, {"EMAIL_HOST_PASSWORD": ""},
            {"EMAIL_HOST_USER": 123}, {"EMAIL_HOST_PASSWORD": 123},
            {"EMAIL_PORT": 0}, {"EMAIL_PORT": 65536}, {"EMAIL_PORT": True},
            {"EMAIL_PORT": "587"}, {"EMAIL_TIMEOUT": None}, {"EMAIL_TIMEOUT": 0},
            {"EMAIL_TIMEOUT": float("inf")}, {"EMAIL_TIMEOUT": float("nan")},
            {"EMAIL_TIMEOUT": True}, {"EMAIL_USE_TLS": True, "EMAIL_USE_SSL": True},
            {"DEFAULT_FROM_EMAIL": ""}, {"DEFAULT_FROM_EMAIL": "invalid"},
            {"DEFAULT_FROM_EMAIL": "sender@example.com\r\nBcc: other@example.com"},
            {"DEFAULT_FROM_EMAIL": "one@example.com, two@example.com"},
        )
        with patch("events_app.invitation_email.render_card_png") as render, patch(
            "events_app.invitation_email.EmailMultiAlternatives.send",
        ) as send:
            for values in changes:
                with self.subTest(values=values), override_settings(**values):
                    with self.assertRaises(SMSError) as caught:
                        send_invitation_email(generated_invitation())
                    self.assertFalse(caught.exception.uncertain)
            render.assert_not_called()
            send.assert_not_called()

    def test_recipient_validation_accepts_only_one_plain_email(self):
        self.assertEqual(normalize_email_recipient(" SavedGuest@EXAMPLE.COM "), "SavedGuest@example.com")
        for value in (None, "", "not-email", "a@example.com,b@example.com", "Name <a@example.com>",
                      "a@example.com\r\nBcc: b@example.com", "a@example.com\n", ["a@example.com"]):
            with self.subTest(value=value), self.assertRaises(SMSError):
                normalize_email_recipient(value)

    def test_current_recipient_is_used_unless_an_explicit_recipient_is_supplied(self):
        invitation = generated_invitation()
        self.assertEqual(invitation_email_recipient(invitation), "current@example.com")
        self.assertEqual(invitation_email_recipient(invitation, "override@example.com"), "override@example.com")
        invitation.guest_snapshot["email"] = "invalid"
        self.assertEqual(invitation_email_recipient(invitation), "current@example.com")
        invitation.guest.email = "invalid"
        with self.assertRaises(SMSError):
            invitation_email_recipient(invitation)
        invitation.guest.email = ""
        invitation.guest_snapshot["email"] = "old@example.com"
        with self.assertRaises(SMSError):
            invitation_email_recipient(invitation)
        self.assertEqual(invitation_email_recipient(invitation, "override@example.com"), "override@example.com")


@override_settings(**{**EMAIL_SETTINGS, "EMAIL_BACKEND": "django.core.mail.backends.locmem.EmailBackend"})
class InvitationEmailContentTests(SimpleTestCase):
    def test_saved_card_is_attached_with_safe_html_and_no_invented_rsvp_links(self):
        invitation = generated_invitation()
        expected_image = render_card_png(invitation)
        message_id = send_invitation_email(invitation)
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, ["current@example.com"])
        self.assertEqual(message.from_email, EMAIL_SETTINGS["DEFAULT_FROM_EMAIL"])
        self.assertEqual(message.subject, "Mwaliko: Harusi ya <Neema & Baraka>")
        self.assertEqual(message.extra_headers["Message-ID"], message_id)
        self.assertTrue(message_id.startswith("<"))
        self.assertTrue(message_id.endswith("@example.com>"))
        self.assertLessEqual(len(message_id), 255)
        for text in ("Habari Asha <Guest>", "10/01/2027", "18:30", "Garden Hall", "Familia ya Juma",
                     "0712345678", "05/01/2027", "Bluu na nyeupe", "Namba ya kadi: 0042"):
            self.assertIn(text, message.body)
        self.assertNotIn("Changed", message.body)
        html, mimetype = message.alternatives[0]
        self.assertEqual(mimetype, "text/html")
        self.assertIn("&lt;Neema &amp; Baraka&gt;", html)
        self.assertIn("Asha &lt;Guest&gt;", html)
        self.assertNotIn("<Neema", html)
        self.assertNotIn("<a ", html)
        self.assertNotIn("<button", html)
        self.assertEqual(len(message.attachments), 1)
        attachment = message.attachments[0]
        self.assertEqual(attachment.filename, "invitation-0042.png")
        self.assertEqual(attachment.mimetype, "image/png")
        self.assertEqual(attachment.content, expected_image)
        with Image.open(io.BytesIO(attachment.content)) as image:
            self.assertEqual(image.format, "PNG")
            self.assertEqual(image.size, (600, 800))
        # Build the MIME message too, so attachment and header serialization
        # failures cannot be hidden by the in-memory backend.
        self.assertIn(b"invitation-0042.png", message.message().as_bytes())

    def test_correcting_or_clearing_guest_email_keeps_saved_card_artwork_immutable(self):
        invitation = generated_invitation()
        saved_image = render_card_png(invitation)
        invitation.guest.email = "CorrectedGuest@EXAMPLE.COM"
        send_invitation_email(invitation)
        self.assertEqual(mail.outbox[0].to, ["CorrectedGuest@example.com"])
        self.assertEqual(mail.outbox[0].attachments[0].content, saved_image)
        self.assertIn("Habari Asha <Guest>", mail.outbox[0].body)
        self.assertEqual(invitation.guest_snapshot["email"], "SavedGuest@EXAMPLE.COM")
        invitation.guest.email = ""
        with self.assertRaises(SMSError):
            send_invitation_email(invitation)
        self.assertEqual(len(mail.outbox), 1)

    def test_explicit_recipient_and_injected_content_remain_safe(self):
        invitation = generated_invitation()
        invitation.card_generation.event_data["title"] = "Event\r\nBcc: injected@example.com"
        invitation.guest_snapshot["full_name"] = '<script>alert("guest")</script>'
        send_invitation_email(invitation, "override@example.com")
        message = mail.outbox[0]
        self.assertEqual(message.to, ["override@example.com"])
        self.assertNotIn("\r", message.subject)
        self.assertNotIn("\n", message.subject)
        self.assertNotIn("<script>", message.alternatives[0].content)
        self.assertNotIn("Bcc", message.message())

    def test_ungenerated_card_and_invalid_recipient_do_not_send(self):
        invitation = generated_invitation()
        with patch("events_app.invitation_email.render_card_png") as render, patch(
            "events_app.invitation_email.EmailMultiAlternatives.send",
        ) as send:
            invitation.card_generation_id = None
            with self.assertRaisesMessage(SMSError, "Generate the invitation card"):
                send_invitation_email(invitation)
            invitation.card_generation_id = 1
            with self.assertRaises(SMSError):
                send_invitation_email(invitation, "invalid-address")
            render.assert_not_called()
            send.assert_not_called()

    def test_image_render_failure_is_definite_and_cannot_send(self):
        with patch("events_app.invitation_email.render_card_png") as render, patch(
            "events_app.invitation_email.EmailMultiAlternatives.send",
        ) as send:
            for error in (ValueError("secret artwork"), ImportError("secret install"), OSError("secret file")):
                with self.subTest(error=type(error).__name__):
                    render.side_effect = error
                    with self.assertRaises(SMSError) as caught:
                        send_invitation_email(generated_invitation())
                    self.assertFalse(caught.exception.uncertain)
                    self.assertNotIn("secret", str(caught.exception))
            send.assert_not_called()


@override_settings(**EMAIL_SETTINGS)
class InvitationEmailSMTPFailureTests(SimpleTestCase):
    def setUp(self):
        self.render = patch("events_app.invitation_email.render_card_png", return_value=b"PNG").start()
        self.send = patch("events_app.invitation_email.EmailMultiAlternatives.send").start()
        self.addCleanup(patch.stopall)

    def test_recipient_sender_auth_and_explicit_data_rejections_are_definite(self):
        errors = (
            SMTPRecipientsRefused({"guest@example.com": (550, b"secret provider text")}),
            SMTPSenderRefused(550, b"secret provider text", "sender@example.com"),
            SMTPAuthenticationError(535, b"secret provider text"),
            SMTPDataError(554, b"secret provider text"),
            SMTPNotSupportedError("secret provider text"),
            ValueError("secret invalid header"),
        )
        for error in errors:
            with self.subTest(error=type(error).__name__):
                self.send.reset_mock()
                self.send.side_effect = error
                with self.assertRaises(SMSError) as caught:
                    send_invitation_email(generated_invitation())
                self.assertFalse(caught.exception.uncertain)
                self.assertNotIn("secret", str(caught.exception))
                self.send.assert_called_once_with(fail_silently=False)

    def test_transport_failures_are_uncertain_and_never_retried(self):
        for error in (TimeoutError("secret timeout"), ConnectionError("secret connection"),
                      SMTPServerDisconnected("secret disconnected"), SMTPException("secret unknown")):
            with self.subTest(error=type(error).__name__):
                self.send.reset_mock()
                self.send.side_effect = error
                with self.assertRaises(SMSError) as caught:
                    send_invitation_email(generated_invitation())
                self.assertTrue(caught.exception.uncertain)
                self.assertNotIn("secret", str(caught.exception))
                self.send.assert_called_once_with(fail_silently=False)

    def test_unconfirmed_send_count_is_uncertain(self):
        for accepted in (0, None, True, 2):
            with self.subTest(accepted=accepted):
                self.send.return_value = accepted
                with self.assertRaises(SMSError) as caught:
                    send_invitation_email(generated_invitation())
                self.assertTrue(caught.exception.uncertain)
