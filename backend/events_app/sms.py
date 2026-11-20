"""NextSMS v2 transport. No retries: a timeout may already have sent the SMS."""
import base64
import json
import re
from http.client import HTTPException
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener, HTTPRedirectHandler

from django.conf import settings


class SMSError(Exception):
    def __init__(self, message, uncertain=False):
        super().__init__(message)
        self.uncertain = uncertain


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def normalize_phone(value):
    number = re.sub(r"[\s()+-]", "", value or "")
    if number.startswith("00"):
        number = number[2:]
    if re.fullmatch(r"0[67]\d{8}", number):
        number = "255" + number[1:]
    if not re.fullmatch(r"255[67]\d{8}", number):
        raise SMSError("Namba ya simu ya Tanzania si sahihi.")
    return number


# GSM 03.38 default alphabet; ESC is reserved for extension characters.
GSM_BASIC = frozenset(
    "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ"
    " !\"#¤%&'()*+,-./0123456789:;<=>?¡"
    "ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"
)
GSM_EXTENDED = frozenset("\f^{}\\[~]|€")


def sms_length(text):
    """Estimate standard SMS segments, keeping escape/surrogate pairs together."""
    if not isinstance(text, str) or not text.strip():
        raise SMSError("Ujumbe wa SMS hauwezi kuwa tupu.")
    if all(char in GSM_BASIC or char in GSM_EXTENDED for char in text):
        encoding = "GSM-7"
        costs = [2 if char in GSM_EXTENDED else 1 for char in text]
        single, multipart = 160, 153
    else:
        encoding = "UCS-2"
        if any(0xD800 <= ord(char) <= 0xDFFF for char in text):
            raise SMSError("Ujumbe una Unicode isiyo sahihi.")
        costs = [2 if ord(char) > 0xFFFF else 1 for char in text]
        single, multipart = 70, 67
    units = sum(costs)
    segments = 1
    if units > single:
        used = 0
        for cost in costs:
            if used + cost > multipart:
                segments += 1
                used = 0
            used += cost
    return {"encoding": encoding, "units": units, "segments": segments}


def validate_sms_text(text):
    info = sms_length(text)
    limit = settings.NEXTSMS_MAX_SEGMENTS
    if not isinstance(limit, int) or isinstance(limit, bool) or limit < 1:
        raise SMSError("NEXTSMS_MAX_SEGMENTS lazima iwe namba nzima zaidi ya sifuri.")
    if info["segments"] > limit:
        raise SMSError(
            f"Ujumbe ni {info['encoding']}, unakadiriwa vipande {info['segments']}; "
            f"kikomo ni {limit}. Fupisha ujumbe au punguza herufi maalum/emoji."
        )
    return info


def validate_sms_event(event):
    if not (event.venue or "").strip():
        raise SMSError("Weka mahali pa tukio kabla ya kutuma SMS.")
    if not (event.rsvp_reply_phone or "").strip():
        raise SMSError("Weka namba ya RSVP kwenye tukio kwanza.")


EVENT_TYPE_LABELS = {
    "wedding": "HARUSI",
    "graduation": "MAHAFALI",
    "birthday": "SIKU YA KUZALIWA",
    "kitchen_party": "KITCHEN PARTY",
    "holiday": "SIKUKUU",
    "anniversary": "MAADHIMISHO",
    "send_off": "SEND-OFF",
    "custom_ceremony": "SHEREHE MAALUM",
}


def invitation_message(event, invitation):
    """Build the requested multiline plain-text SMS invitation."""
    validate_sms_event(event)

    def clean(value):
        return " ".join(str(value or "").split())

    kind = EVENT_TYPE_LABELS.get(getattr(event, "event_type", ""), "SHEREHE")
    guest_name = clean(
        getattr(invitation, "guest_name", "")
        or getattr(getattr(invitation, "guest", None), "full_name", "")
        or "Mgeni"
    )
    introduction = f"Unaalikwa kwenye sherehe ya {clean(event.title)}"
    host = clean(event.host_family_name)
    if host:
        introduction += f" iliyoandaliwa na {host}"
    parts = [f"MWALIKO WA {kind}", f"Dear {guest_name},", introduction + ".", f"Tarehe: {event.event_date:%d/%m/%Y}"]
    if event.event_time:
        parts.append(f"Saa: {event.event_time:%H:%M}")
    parts.extend([f"Mahali: {clean(event.venue)}", f"RSVP: {clean(event.rsvp_reply_phone)}"])
    if event.rsvp_deadline:
        parts.append(f"Thibitisha kabla ya: {event.rsvp_deadline:%d/%m/%Y}")
    code = clean(getattr(invitation, "invitation_code", ""))
    if code:
        parts.append(f"Card ID: {code}")
    dress_code = clean(getattr(event, "dress_code_text", ""))
    if dress_code:
        parts.append(f"Mavazi (Dress Code): {dress_code}")
    parts.extend([
        "Tafadhali fika na ujumbe huu kwa ajili ya uthibitisho wa mwaliko wako.",
        "Karibu sana!",
    ])
    message = "\n".join(parts)
    if re.search(r"https?://|www\.", message, re.I):
        raise SMSError("Ondoa links kwenye taarifa za tukio kabla ya kutuma SMS.")
    validate_sms_text(message)
    return message


def validate_config():
    if settings.PRODUCTION and settings.NEXTSMS_TEST_MODE:
        raise SMSError("NEXTSMS_TEST_MODE lazima iwe false kwenye production.")
    credentials = settings.NEXTSMS_ACCESS_TOKEN or (settings.NEXTSMS_USERNAME and settings.NEXTSMS_PASSWORD)
    if not credentials or not settings.NEXTSMS_SENDER_ID:
        raise SMSError("Weka NEXTSMS_ACCESS_TOKEN na NEXTSMS_SENDER_ID kwenye backend (au username/password).")
    if settings.NEXTSMS_BASE_URL.rstrip("/") != "https://messaging-service.co.tz":
        raise SMSError("NEXTSMS_BASE_URL lazima iwe https://messaging-service.co.tz.")


def send_sms(recipient, text):
    validate_config()
    validate_sms_text(text)
    if settings.NEXTSMS_ACCESS_TOKEN:
        authorization = f"Bearer {settings.NEXTSMS_ACCESS_TOKEN}"
    else:
        token = base64.b64encode(f"{settings.NEXTSMS_USERNAME}:{settings.NEXTSMS_PASSWORD}".encode()).decode()
        authorization = f"Basic {token}"
    testing = "/test" if settings.NEXTSMS_TEST_MODE else ""
    request = Request(
        f"https://messaging-service.co.tz/api/sms/v2{testing}/text/single",
        data=json.dumps({"from": settings.NEXTSMS_SENDER_ID, "to": recipient, "text": text}).encode(),
        headers={"Authorization": authorization, "Content-Type": "application/json", "Accept": "application/json"},
        method="POST",
    )
    try:
        with build_opener(NoRedirect()).open(request, timeout=3) as response:
            payload = json.loads(response.read(65536))
    except HTTPError as exc:
        raise SMSError(f"NextSMS HTTP {exc.code}.", uncertain=exc.code >= 500) from None
    except (URLError, TimeoutError, OSError, ValueError, HTTPException):
        raise SMSError("Jibu la NextSMS halijathibitishwa; kagua dashboard kabla ya kutuma tena.", uncertain=True) from None
    if isinstance(payload, dict):
        messages = payload.get("messages", [])
        if isinstance(messages, list) and len(messages) == 1 and isinstance(messages[0], dict):
            item = messages[0]
            state = item.get("status", {})
            group = state.get("groupName") if isinstance(state, dict) else None
            state_id = state.get("id") if isinstance(state, dict) else None
            if group in {"REJECTED", "FAILED", "UNDELIVERABLE", "EXPIRED"} or state_id in {74, 75, 76, 78, 79, 80}:
                name = state.get("name", "REJECTED")
                # Do not expose arbitrary provider response text or credentials.
                safe_name = name if isinstance(name, str) and re.fullmatch(r"[A-Z_ ()-]{1,80}", name) else "REJECTED"
                raise SMSError(f"NextSMS: {safe_name}.")
            if (group in {"PENDING", "DELIVERED"} or (group == "DELIVERY" and state_id in {73, 77, 109})) and item.get("messageId"):
                return str(item["messageId"])
        if payload.get("success") is True and payload.get("message_id"):
            return str(payload["message_id"])
    raise SMSError("Jibu la NextSMS halijatambulika; kagua dashboard kabla ya kutuma tena.", uncertain=True)
