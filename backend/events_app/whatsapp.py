"""Minimal WhatsApp Cloud API helpers for invitation templates and replies."""
import json
import re
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from django.conf import settings

from .sms import SMSError, normalize_phone


def _request(payload):
    if not settings.WHATSAPP_ACCESS_TOKEN or not settings.WHATSAPP_PHONE_NUMBER_ID:
        raise SMSError("WhatsApp access token and phone number ID are required.")
    url = f"https://graph.facebook.com/{settings.WHATSAPP_API_VERSION}/{settings.WHATSAPP_PHONE_NUMBER_ID}/messages"
    request = Request(
        url,
        data=json.dumps(payload).encode(),
        headers={
            "Authorization": f"Bearer {settings.WHATSAPP_ACCESS_TOKEN}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        method="POST",
    )
    try:
        with urlopen(request, timeout=8) as response:
            body = json.loads(response.read(65536))
    except HTTPError as exc:
        raise SMSError(f"WhatsApp API HTTP {exc.code}.", uncertain=exc.code >= 500) from None
    except (URLError, TimeoutError, OSError, ValueError):
        raise SMSError("WhatsApp delivery could not be confirmed.", uncertain=True) from None
    messages = body.get("messages") if isinstance(body, dict) else None
    if not isinstance(messages, list) or not messages or not messages[0].get("id"):
        raise SMSError("WhatsApp API returned an unknown response.", uncertain=True)
    return str(messages[0]["id"])


def send_invitation_template(invitation):
    event = invitation.event

    def date(value):
        return value.strftime("%d/%m/%Y") if value else ""

    def time(value):
        return value.strftime("%H:%M") if value else ""

    body_values = [
        invitation.guest_name,
        event.title,
        event.host_family_name,
        date(event.event_date),
        time(event.event_time),
        event.venue,
        event.rsvp_reply_phone,
        date(event.rsvp_deadline),
        invitation.invitation_code,
        event.dress_code_text,
    ]
    payload = {
        "messaging_product": "whatsapp",
        "to": normalize_phone(invitation.guest_phone or invitation.guest.phone),
        "type": "template",
        "template": {
            "name": settings.WHATSAPP_TEMPLATE_NAME,
            "language": {"code": settings.WHATSAPP_TEMPLATE_LANGUAGE},
            "components": [
                {"type": "body", "parameters": [{"type": "text", "text": str(value or "-")} for value in body_values]},
                {"type": "button", "sub_type": "quick_reply", "index": "0", "parameters": [{"type": "payload", "payload": f"RSVP_YES|{invitation.pk}"}]},
                {"type": "button", "sub_type": "quick_reply", "index": "1", "parameters": [{"type": "payload", "payload": f"RSVP_NO|{invitation.pk}"}]},
            ],
        },
    }
    return _request(payload)


def send_rsvp_confirmation(recipient):
    return _request({
        "messaging_product": "whatsapp",
        "to": recipient,
        "type": "text",
        "text": {"body": "Asante, jibu lako limepokelewa"},
    })


def parse_quick_reply(payload):
    match = re.fullmatch(r"RSVP_(YES|NO)\|(\d+)", str(payload or ""))
    if not match:
        return None
    return ("accepted" if match.group(1) == "YES" else "declined", int(match.group(2)))
