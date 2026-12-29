"""Personalized card invitations over SMTP, without automatic retries."""
from datetime import date
from email.utils import make_msgid, parseaddr
import math
from numbers import Real
import re
from smtplib import (
    SMTPAuthenticationError, SMTPException, SMTPNotSupportedError,
    SMTPRecipientsRefused, SMTPResponseException, SMTPSenderRefused,
)

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.mail import EmailMultiAlternatives
from django.core.validators import validate_email
from django.utils.html import escape

from .card_generation import card_snapshot, render_card_png
from .sms import SMSError


SMTP_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
MEMORY_BACKEND = "django.core.mail.backends.locmem.EmailBackend"


def normalize_email_recipient(value):
    """Validate one plain address while preserving its case-sensitive local part."""
    if not isinstance(value, str) or "\r" in value or "\n" in value:
        raise SMSError("Weka anwani sahihi ya barua pepe ya mgeni.")
    value = value.strip()
    try:
        validate_email(value)
    except ValidationError:
        raise SMSError("Weka anwani sahihi ya barua pepe ya mgeni.") from None
    local, domain = value.rsplit("@", 1)
    return f"{local}@{domain.lower()}"


def invitation_email_recipient(invitation, recipient=None):
    """Use the guest's current contact; saved card data is artwork/content only."""
    if recipient is None:
        recipient = getattr(invitation.guest, "email", "")
    return normalize_email_recipient(recipient)


def _sender_address():
    sender = settings.DEFAULT_FROM_EMAIL
    if not isinstance(sender, str) or not sender.strip() or re.search(r"[\x00-\x1f\x7f]", sender):
        raise SMSError("Set DEFAULT_FROM_EMAIL to a valid sender email address.")
    try:
        _, address = parseaddr(sender)
        validate_email(address)
    except (ValueError, ValidationError):
        raise SMSError("Set DEFAULT_FROM_EMAIL to a valid sender email address.") from None
    return address


def validate_email_config():
    """Allow real SMTP and the isolated in-memory test backend only."""
    backend = settings.EMAIL_BACKEND
    if backend not in {SMTP_BACKEND, MEMORY_BACKEND}:
        raise SMSError("Configure the SMTP email backend before sending invitations.")
    if backend == MEMORY_BACKEND and getattr(settings, "PRODUCTION", False):
        raise SMSError("Email invitations require the SMTP backend in production.")
    _sender_address()
    if backend == MEMORY_BACKEND:
        return
    host = settings.EMAIL_HOST
    if not isinstance(host, str) or not host or re.search(r"[\s/\\]", host):
        raise SMSError("Set EMAIL_HOST to the SMTP server hostname.")
    username, password = settings.EMAIL_HOST_USER, settings.EMAIL_HOST_PASSWORD
    if not isinstance(username, str) or not username.strip() or not isinstance(password, str) or not password:
        raise SMSError("Set EMAIL_HOST_USER and EMAIL_HOST_PASSWORD for SMTP invitation sending.")
    port = settings.EMAIL_PORT
    if type(port) is not int or not 1 <= port <= 65535:
        raise SMSError("Set EMAIL_PORT to a valid SMTP port.")
    timeout = settings.EMAIL_TIMEOUT
    if isinstance(timeout, bool) or not isinstance(timeout, Real) or not math.isfinite(timeout) or timeout <= 0:
        raise SMSError("Set EMAIL_TIMEOUT to a positive number of seconds.")
    if settings.EMAIL_USE_TLS and settings.EMAIL_USE_SSL:
        raise SMSError("Choose either EMAIL_USE_TLS or EMAIL_USE_SSL for SMTP.")


def _clean(value):
    return " ".join(str(value or "").split())


def _date_text(value):
    value = _clean(value)
    try:
        return date.fromisoformat(value).strftime("%d/%m/%Y")
    except ValueError:
        return value


def _invitation_content(invitation, snapshot):
    event, guest = snapshot["event"], snapshot["guest"]
    title = _clean(event.get("title")) or "Tukio"
    name = _clean(guest.get("full_name")) or "Mgeni"
    lines = [
        f"Habari {name},",
        "Tafadhali pokea kadi yako ya mwaliko iliyoambatanishwa.",
        f"Unaalikwa kwenye {title}.",
    ]
    for label, value in (
        ("Mwenyeji", _clean(event.get("host_family_name"))),
        ("Tarehe", _date_text(event.get("event_date"))),
        ("Saa", _clean(event.get("event_time"))[:5]),
        ("Mahali", _clean(event.get("venue"))),
        ("Mavazi", _clean(event.get("dress_code_text"))),
        ("Namba ya kadi", _clean(invitation.invitation_code)),
    ):
        if value:
            lines.append(f"{label}: {value}")
    phone = _clean(event.get("rsvp_reply_phone"))
    if phone:
        lines.append(f"Tafadhali thibitisha mahudhurio yako kwa kuwasiliana na {phone}.")
    deadline = _date_text(event.get("rsvp_deadline"))
    if deadline:
        lines.append(f"Thibitisha kabla ya: {deadline}")
    lines.extend([
        "Tafadhali fika na kadi hii kwa ajili ya uthibitisho wa mwaliko wako.",
        "Asante, karibu sana!",
        "Imetumwa kupitia ApexKadi",
    ])
    plain = "\n\n".join(lines)
    html = (
        '<div lang="sw" style="font-family:Arial,sans-serif;max-width:600px;'
        'margin:auto;padding:24px;color:#202630">'
        '<h1 style="font-size:22px">ApexKadi</h1>'
        + "".join(f"<p>{escape(line)}</p>" for line in lines)
        + "</div>"
    )
    return f"Mwaliko: {title}", plain, html


def send_invitation_email(invitation, recipient=None):
    """Return the Message-ID only after SMTP accepts the generated card email.

    Transport failures are uncertain because SMTP may have accepted DATA before
    the connection failed. Callers must record that state instead of retrying.
    """
    validate_email_config()
    recipient = invitation_email_recipient(invitation, recipient)
    snapshot = card_snapshot(invitation)
    if not snapshot:
        raise SMSError("Generate the invitation card before sending it by email.")
    try:
        image = render_card_png(invitation)
    except ImportError:
        raise SMSError("The card image renderer is not installed. Rebuild the backend with its updated dependencies.") from None
    except (ValueError, RuntimeError, OSError):
        raise SMSError("The generated card could not be prepared for email. Regenerate the card or check the image renderer.") from None

    subject, plain, html = _invitation_content(invitation, snapshot)
    domain = _sender_address().rsplit("@", 1)[1].encode("idna").decode("ascii")
    message_id = make_msgid(domain=domain)
    if len(message_id) > 255:
        raise SMSError("The sender email domain is too long for a tracked invitation message.")
    message = EmailMultiAlternatives(
        subject=subject, body=plain, from_email=settings.DEFAULT_FROM_EMAIL,
        to=[recipient], headers={"Message-ID": message_id},
    )
    message.attach_alternative(html, "text/html")
    message.attach(f"invitation-{invitation.invitation_code}.png", image, "image/png")
    try:
        accepted = message.send(fail_silently=False)
    except SMTPAuthenticationError:
        raise SMSError("The SMTP server rejected authentication. Check the email credentials.") from None
    except SMTPRecipientsRefused:
        raise SMSError("The SMTP server rejected the guest email address.") from None
    except SMTPSenderRefused:
        raise SMSError("The SMTP server rejected the sender address. Check DEFAULT_FROM_EMAIL.") from None
    except (SMTPResponseException, SMTPNotSupportedError):
        raise SMSError("The SMTP server rejected the invitation email. Check the mail server configuration.") from None
    except (SMTPException, OSError):
        raise SMSError("Email delivery could not be confirmed. Check the mail server before resending.", uncertain=True) from None
    except ValueError:
        raise SMSError("The invitation email contains invalid message headers or addresses.") from None
    if type(accepted) is not int or accepted != 1:
        raise SMSError("Email delivery could not be confirmed. Check the mail server before resending.", uncertain=True)
    return message_id
