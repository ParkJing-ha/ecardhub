"""Local, self-contained invitation artifacts from immutable card data."""

import base64
import io
import re
import secrets
import textwrap
from functools import lru_cache
from xml.etree import ElementTree as ET

from django.utils import timezone
import qrcode
from qrcode.image.svg import SvgPathFillImage

from .models import Guest, Invitation


SVG_NS = "http://www.w3.org/2000/svg"
ET.register_namespace("", SVG_NS)


def new_card_code():
    # 128 random bits; independent of event/guest IDs and safe for QR lookup.
    return f"CARD-{secrets.token_hex(16).upper()}"


class CardNumberCapacityError(ValueError):
    pass


def allocate_card_numbers(event, count):
    """Reserve visible numbers while the caller holds the event row lock."""
    if not count:
        return []
    used = set(Invitation.objects.filter(event=event).values_list("invitation_code", flat=True))
    numbers = []
    for number in range(1, 10_000):
        code = f"{number:04d}"
        if code not in used:
            numbers.append(code)
            if len(numbers) == count:
                return numbers
    raise CardNumberCapacityError("This event has no four-digit card numbers available.")


def bulk_create_invitations(cards):
    """Persist a bounded batch while preserving Invitation.save RSVP behavior."""
    if not cards:
        return []
    persisted = Invitation.objects.bulk_create(cards, batch_size=100)
    # bulk_create bypasses save(). Keep its RSVP date side effect in one update,
    # preserving an existing date instead of changing it on retries or races.
    rsvp_guest_ids = {
        card.guest_id for card in cards
        if card.rsvp_status != "pending" and not card.guest.rsvp_date
    }
    if rsvp_guest_ids:
        Guest.objects.filter(pk__in=rsvp_guest_ids, rsvp_date__isnull=True).update(
            rsvp_date=timezone.now(),
        )
    return persisted


def svg_data_url(value):
    encoded = base64.b64encode(value.encode("utf-8")).decode("ascii")
    return f"data:image/svg+xml;base64,{encoded}"


@lru_cache(maxsize=256)
def qr_svg(data):
    if not data:
        return ""
    buffer = io.BytesIO()
    code = qrcode.QRCode(box_size=8, border=4)
    code.add_data(data)
    code.make(fit=True)
    code.make_image(image_factory=SvgPathFillImage).save(buffer)
    return buffer.getvalue().decode("utf-8")


def card_snapshot(invitation):
    if not invitation.card_generation_id:
        return {}
    generation = invitation.card_generation
    return {
        "event": generation.event_data,
        "template": generation.template_data,
        "guest": invitation.guest_snapshot,
        "invitation_code": invitation.invitation_code,
    }


def _clean_text(value):
    # XML 1.0 rejects control characters, including those in user supplied text.
    return "".join(
        character for character in str(value or "")
        if character in "\t\n\r" or 32 <= ord(character) <= 0xD7FF
        or 0xE000 <= ord(character) <= 0xFFFD
        or 0x10000 <= ord(character) <= 0x10FFFF
    )


def _color(value, fallback):
    return value if isinstance(value, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", value) else fallback


def _template_decoration(element, layout, primary, accent):
    """Keep these edge motifs in sync with frontend TemplateDecoration.tsx."""
    if layout not in {"botanical", "arch", "confetti", "geometric", "ornate"}:
        return
    group = element("g", {"fill": "none", "data-template-layout": layout})

    def shape(tag, attrs, parent=group):
        return element(tag, attrs, parent)

    if layout == "botanical":
        leaves = [(26, 174, -20), (43, 149, 38), (36, 110, -20),
                  (60, 85, 45), (83, 47, 65), (121, 30, 70)]
        for flipped in (False, True):
            branch = shape("g", {"transform": "translate(600 800) rotate(180)"} if flipped else {})
            shape("path", {"d": "M20 210Q28 72 164 22", "stroke": primary,
                           "stroke-width": 2, "opacity": "0.6"}, branch)
            for x, y, angle in leaves:
                shape("ellipse", {"cx": x, "cy": y, "rx": 9, "ry": 22,
                                  "transform": f"rotate({angle} {x} {y})",
                                  "fill": accent, "opacity": "0.55"}, branch)
            shape("circle", {"cx": 35, "cy": 45, "r": 8,
                             "fill": primary, "opacity": "0.25"}, branch)
    elif layout == "arch":
        shape("path", {"d": "M34 754V130Q34 30 134 30H466Q566 30 566 130V754Z",
                       "stroke": accent, "stroke-width": 2})
        shape("path", {"d": "M46 742V134Q46 42 138 42H462Q554 42 554 134V742Z",
                       "stroke": accent, "opacity": "0.5"})
        shape("path", {"d": "M260 766H340", "stroke": primary, "stroke-width": 2})
    elif layout == "confetti":
        points = [(26, 74), (560, 90), (35, 215), (570, 245), (30, 380),
                  (565, 420), (28, 524), (570, 550), (30, 714), (560, 724),
                  (120, 770), (480, 774), (235, 28), (405, 24)]
        for index, (x, y) in enumerate(points):
            piece = shape("g", {"transform": f"translate({x} {y}) rotate({index * 29})",
                                "opacity": "0.65"})
            if index % 3 == 0:
                shape("circle", {"r": 5, "fill": accent}, piece)
            elif index % 3 == 1:
                shape("path", {"d": "M-5-5L5 5M-5 5L5-5", "stroke": primary,
                               "stroke-width": 3}, piece)
            else:
                shape("path", {"d": "M0-7L6 5H-6Z", "fill": accent}, piece)
        shape("path", {"d": "M14 94Q48 112 20 132M580 640Q550 658 584 676",
                       "stroke": primary, "stroke-width": 3, "opacity": "0.5"})
    elif layout == "geometric":
        shape("path", {"d": "M0 0H195L0 195Z", "fill": accent, "opacity": "0.14"})
        shape("path", {"d": "M600 800H405L600 605Z", "fill": accent, "opacity": "0.14"})
        shape("path", {"d": "M0 155L155 0M445 800L600 645", "stroke": accent,
                       "stroke-width": 2, "opacity": "0.65"})
        shape("path", {"d": "M0 175L175 0M425 800L600 625", "stroke": primary,
                       "opacity": "0.5"})
        shape("circle", {"cx": 560, "cy": 42, "r": 13, "stroke": accent})
        shape("circle", {"cx": 40, "cy": 758, "r": 13, "stroke": accent})
    elif layout == "ornate":
        shape("rect", {"x": 30, "y": 30, "width": 540, "height": 740,
                       "stroke": accent, "stroke-width": 2})
        shape("rect", {"x": 40, "y": 40, "width": 520, "height": 720,
                       "stroke": accent})
        for x, y in [(40, 40), (560, 40), (40, 760), (560, 760)]:
            shape("path", {"d": "M0-10L10 0 0 10-10 0Z", "transform": f"translate({x} {y})",
                           "fill": accent})
        shape("path", {"d": "M245 50H280L300 62 320 50H355M245 750H280L300 738 320 750H355",
                       "stroke": accent, "stroke-width": 2})


def render_card_svg(invitation):
    """Generate an SVG with no scripts, external URLs, or unescaped user HTML."""
    snapshot = card_snapshot(invitation)
    if not snapshot:
        return ""
    event, template, guest = (snapshot[key] for key in ("event", "template", "guest"))
    background = _color(template.get("background_color"), "#FBF7F0")
    primary = _color(template.get("primary_color"), "#7A2E45")
    accent = _color(template.get("accent_color"), "#C9A24B")
    foreground = _color(template.get("text_color"), "#2A1A2E")
    font = _clean_text(template.get("font_family") or "Georgia")
    sans_serif = any(name in font.lower() for name in (
        "inter", "arial", "helvetica", "roboto", "montserrat", "poppins", "sans",
    ))
    font_stack = f"{font}, Arial, sans-serif" if sans_serif else f"{font}, Georgia, serif"
    svg = ET.Element(f"{{{SVG_NS}}}svg", {
        "viewBox": "0 0 600 800", "width": "600", "height": "800",
        "role": "img", "aria-label": _clean_text(f"Invitation for {guest.get('full_name', '')}"),
    })

    def element(tag, attrs, parent=svg):
        return ET.SubElement(parent, f"{{{SVG_NS}}}{tag}", {key: str(value) for key, value in attrs.items()})

    element("rect", {"width": 600, "height": 800, "fill": background})
    image = template.get("image_data_url", "")
    uploaded = isinstance(image, str) and image.startswith((
        "data:image/png;base64,", "data:image/jpeg;base64,", "data:image/webp;base64,",
    ))
    if uploaded:
        element("image", {
            "href": image, "width": 600, "height": 800,
            "preserveAspectRatio": "xMidYMid slice",
        })
        element("rect", {
            "x": 54, "y": 68, "width": 492, "height": 102,
            "rx": 12, "fill": background, "fill-opacity": "0.92",
        })
        element("rect", {
            "x": 174, "y": 578, "width": 252, "height": 164,
            "rx": 12, "fill": background, "fill-opacity": "0.96",
        })
    layout = template.get("layout") or "centered"
    if not uploaded and layout == "frame":
        element("rect", {"x": 38, "y": 38, "width": 524, "height": 724, "rx": 12,
                         "fill": "none", "stroke": accent, "stroke-width": 2})
        element("rect", {"x": 46, "y": 46, "width": 508, "height": 708, "rx": 8,
                         "fill": "none", "stroke": accent, "stroke-width": 1})
    elif not uploaded and layout == "split":
        element("rect", {"x": 574, "width": 26, "height": 800, "fill": primary})
    if not uploaded:
        _template_decoration(element, layout, primary, accent)
    left = not uploaded and layout in {"left-aligned", "left", "split"}
    text_x, anchor = (66, "start") if left else (300, "middle")

    def text(value, y, size=20, color=foreground, max_lines=2, chars=40, line_height=None):
        node = element("text", {
            "x": text_x, "y": y, "text-anchor": anchor, "font-size": size,
            "fill": color, "font-family": font_stack,
        })
        lines = textwrap.wrap(_clean_text(value), width=chars) or [""]
        if len(lines) > max_lines:
            lines = lines[:max_lines]
            lines[-1] = lines[-1].rstrip() + "…"
        for index, line in enumerate(lines):
            span = element("tspan", {"x": text_x, "dy": 0 if index == 0 else line_height or size * 1.3}, node)
            span.text = line

    if uploaded:
        # Uploaded artwork already carries the saved event design. Add only the
        # per-guest elements rather than covering or reprinting that artwork.
        text("Dear", 94, 14, primary, max_lines=1)
        text(guest.get("full_name"), 124, 24, primary, chars=36, max_lines=2)
        element("image", {"href": svg_data_url(qr_svg(invitation.qr_data)),
                          "x": 242, "y": 586, "width": 116, "height": 116})
        node = element("text", {"x": 300, "y": 725, "text-anchor": "middle",
                                "font-family": "monospace", "font-size": 18, "fill": foreground})
        node.text = invitation.invitation_code
        return ET.tostring(svg, encoding="unicode")

    text("YOU ARE INVITED", 90, 14, primary, max_lines=1)
    text(event.get("title"), 132, 30, primary, chars=28)
    text(event.get("host_family_name"), 205, 16, chars=45, max_lines=1)
    text("Dear", 245, 16, chars=45, max_lines=1)
    text(guest.get("full_name"), 275, 26, primary, chars=32)
    text(event.get("card_message") or "Please join us for this special celebration.",
         350, 18, chars=45, max_lines=4, line_height=23)
    event_date = event.get("event_date") or ""
    event_time = (event.get("event_time") or "")[:5]
    text(" · ".join(filter(None, [event_date, event_time])), 452, 20, primary, max_lines=1)
    text(event.get("venue"), 480, 18, chars=45, max_lines=2)
    if event.get("rsvp_deadline") or event.get("rsvp_reply_phone"):
        text("RSVP " + " · ".join(filter(None, [event.get("rsvp_deadline"), event.get("rsvp_reply_phone")])),
             537, 13, chars=60, max_lines=1)
    colors = event.get("dress_code_colors") or []
    for index, color in enumerate(colors[:8]):
        element("circle", {"cx": 300 + (index - (min(len(colors), 8) - 1) / 2) * 20,
                           "cy": 558, "r": 6, "fill": _color(color, accent)})
    element("image", {"href": svg_data_url(qr_svg(invitation.qr_data)),
                      "x": 408 if layout == "split" else 238, "y": 578,
                      "width": 124, "height": 124})
    code_node = element("text", {"x": 300, "y": 727, "text-anchor": "middle",
                                 "font-family": "monospace", "font-size": 20, "fill": foreground})
    code_node.text = invitation.invitation_code
    return ET.tostring(svg, encoding="unicode")


def render_card_png(invitation):
    """Rasterize the saved, personalized card for WhatsApp image templates.

    Render the same immutable SVG used by the card download. CairoSVG's safe
    mode only permits embedded data URLs, including our QR and uploaded art;
    no network request or public card URL is needed to produce the image.
    At 600 by 800 pixels even an uncompressed RGBA image stays below NextSMS's
    3 MB image limit, while retaining the existing card and QR dimensions.
    """
    svg = render_card_svg(invitation)
    if not svg:
        raise ValueError("Generate the invitation card before sending it on WhatsApp.")

    # Keep rendering dependencies out of unrelated card and invitation reads.
    from cairosvg import svg2png

    try:
        image = svg2png(
            bytestring=svg.encode("utf-8"), output_width=600, output_height=800,
            unsafe=False,
        )
    except Exception as exc:
        raise ValueError("The invitation card could not be rendered as an image.") from exc
    if len(image) > 3_000_000:
        raise ValueError("The invitation card image exceeds the WhatsApp 3 MB limit.")
    return image
