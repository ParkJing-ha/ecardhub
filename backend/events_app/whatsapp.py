"""NextSMS image invitations and legacy Meta RSVP confirmation support."""
import base64
import json
import re
from http.client import HTTPException
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener, urlopen

from django.conf import settings

from .card_generation import render_card_png
from .sms import NoRedirect, SMSError, normalize_phone


INVITATION_BODY = (
    "Tafadhali thibitisha ushiriki wako kupitia vitufe vilivyo hapa chini."
)


def validate_whatsapp_config():
    if settings.NEXTSMS_TEST_MODE:
        # NextSMS documents test endpoints for SMS, but not image templates.
        # Never quietly turn a requested dry run into a paid WhatsApp message.
        raise SMSError("WhatsApp sending requires NEXTSMS_TEST_MODE=false; WhatsApp has no supported test endpoint.")
    if settings.NEXTSMS_BASE_URL.rstrip("/") != "https://messaging-service.co.tz":
        raise SMSError("NEXTSMS_BASE_URL must be https://messaging-service.co.tz.")
    if not settings.NEXTSMS_ACCESS_TOKEN:
        raise SMSError("Set NEXTSMS_ACCESS_TOKEN on the backend for WhatsApp sending.")
    if not settings.NEXTSMS_WHATSAPP_ACCOUNT.strip():
        raise SMSError("Set NEXTSMS_WHATSAPP_ACCOUNT to the connected WhatsApp account name.")
    if not settings.WHATSAPP_TEMPLATE_NAME.strip():
        raise SMSError("Set WHATSAPP_TEMPLATE_NAME to the approved image invitation template.")
    if not settings.NEXTSMS_WEBHOOK_VERIFY_TOKEN:
        raise SMSError("Set NEXTSMS_WEBHOOK_VERIFY_TOKEN for WhatsApp RSVP callbacks.")


def _nextsms_request(payload):
    request = Request(
        "https://messaging-service.co.tz/api/whatsapp/v2/text/single",
        data=json.dumps(payload).encode(),
        headers={
            "Authorization": f"Bearer {settings.NEXTSMS_ACCESS_TOKEN}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        method="POST",
    )
    try:
        # Redirects must not forward credentials or turn this POST into a GET.
        # No automatic retry: the remote send may have completed on timeout.
        with build_opener(NoRedirect()).open(request, timeout=8) as response:
            body = json.loads(response.read(65536))
    except HTTPError as exc:
        raise SMSError(f"NextSMS WhatsApp HTTP {exc.code}.", uncertain=exc.code >= 500) from None
    except (URLError, TimeoutError, OSError, ValueError, HTTPException):
        raise SMSError("NextSMS WhatsApp delivery could not be confirmed; check the dashboard before resending.", uncertain=True) from None

    messages = body.get("messages") if isinstance(body, dict) else None
    if isinstance(messages, list) and len(messages) == 1 and isinstance(messages[0], dict):
        item = messages[0]
        state = item.get("status")
        if isinstance(state, dict):
            group, state_id = state.get("groupName"), state.get("id")
            if not isinstance(group, str) or type(state_id) is not int:
                raise SMSError("NextSMS WhatsApp returned an invalid status; check the dashboard before resending.", uncertain=True)
            if group in {"REJECTED", "FAILED", "UNDELIVERABLE", "EXPIRED"} or state_id in {74, 75, 76, 78, 79, 80, 112, 114, 120}:
                name = state.get("name")
                safe_name = name if isinstance(name, str) and re.fullmatch(r"[A-Z_ ()-]{1,80}", name) else "REJECTED"
                raise SMSError(f"NextSMS WhatsApp: {safe_name}.")
            accepted = group in {"PENDING", "DELIVERED"} or (group == "DELIVERY" and state_id in {73, 77, 108, 109})
            message_id = item.get("messageId")
            if accepted and isinstance(message_id, (str, int)) and not isinstance(message_id, bool):
                message_id = str(message_id)
                if message_id and message_id.isascii() and message_id.isprintable() and len(message_id) <= 255:
                    return message_id
    raise SMSError("NextSMS WhatsApp returned an unknown response; check the dashboard before resending.", uncertain=True)


def _request(payload):
    """Only for optional confirmations to replies from the old Meta sender."""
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
    validate_whatsapp_config()
    recipient = normalize_phone(invitation.guest_phone or invitation.guest.phone)
    try:
        image = render_card_png(invitation)
    except ImportError:
        raise SMSError("The card image renderer is not installed. Rebuild the backend with its updated dependencies.") from None
    except (ValueError, RuntimeError, OSError):
        raise SMSError("The generated card could not be prepared for WhatsApp. Regenerate the card or check the image renderer.") from None
    payload = {
        "account": settings.NEXTSMS_WHATSAPP_ACCOUNT,
        "template": settings.WHATSAPP_TEMPLATE_NAME,
        "to": [int(recipient)],
        "header": {"image": {
            "file": base64.b64encode(image).decode("ascii"),
            "name": f"invitation-{invitation.invitation_code}.png",
        }},
        "button": {
            "personalisation": {"quick_reply": {"parameters": {
                "0": [f"RSVP_YES|{invitation.pk}"],
                "1": [f"RSVP_NO|{invitation.pk}"],
            }}},
        },
        "reference": f"invitation-{invitation.pk}",
    }
    return _nextsms_request(payload)


RSVP_CONFIRMATION_BODY = (
    "Asante! Tumepokea jibu lako kuhusu ushiriki wako katika hafla yetu.\n\n"
    "Endapo kutakuwa na mabadiliko, tafadhali wasiliana nasi kupitia namba {rsvp_phone} "
    "kabla ya tarehe ya mwisho ya kuthibitisha ushiriki.\n\n"
    "Asante kwa ushirikiano wako.\n— ApexKadi"
)


def rsvp_confirmation_contact(value):
    """Validate a contact displayed to guests, not an outbound recipient."""
    contact = (value or "").strip()
    digits = re.sub(r"[^0-9]", "", contact)
    if not re.fullmatch(r"\+?[0-9][0-9 ()-]{5,19}", contact) or not 7 <= len(digits) <= 15:
        raise SMSError("RSVP contact number is missing or invalid.")
    return contact


def send_nextsms_rsvp_confirmation(recipient, rsvp_phone, notification_id):
    validate_whatsapp_config()
    template = settings.NEXTSMS_RSVP_CONFIRMATION_TEMPLATE.strip()
    parameter = settings.NEXTSMS_RSVP_CONFIRMATION_PARAMETER.strip()
    if not template or template == settings.WHATSAPP_TEMPLATE_NAME.strip():
        raise SMSError("Set a separate approved NextSMS RSVP confirmation template.")
    if not re.fullmatch(r"[A-Za-z0-9_]+", parameter):
        raise SMSError("Set the approved RSVP template's exact contact parameter name.")
    return _nextsms_request({
        "account": settings.NEXTSMS_WHATSAPP_ACCOUNT,
        "template": template,
        "to": [int(normalize_phone(recipient))],
        "personalisation": [{parameter: rsvp_confirmation_contact(rsvp_phone)}],
        "reference": f"rsvp-confirmation-{notification_id}",
    })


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
