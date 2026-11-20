from datetime import date
from types import SimpleNamespace
from unittest.mock import patch
from xml.etree import ElementTree as ET

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APITestCase

from .card_generation import render_card_svg
from .models import CardTemplate, Event, Guest


NEW_LAYOUTS = ("botanical", "arch", "confetti", "geometric", "ornate")
SVG = "{http://www.w3.org/2000/svg}"


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class TemplateLayoutGenerationTests(APITestCase):
    def test_new_designs_save_generate_and_keep_their_personalized_snapshot(self):
        owner = get_user_model().objects.create_user(
            email="template-layouts@example.com", full_name="Designer",
            phone_number="255700009991", password="test-password",
        )
        event = Event.objects.create(
            owner=owner, title="Amina & Juma", event_type="wedding",
            event_date=date(2027, 1, 1), venue="Garden Hall",
        )
        self.client.force_authenticate(owner)
        for layout in NEW_LAYOUTS:
            with self.subTest(layout=layout):
                guest = Guest.objects.create(event=event, full_name=f"Guest {layout}")
                response = self.client.post(f"/api/events/{event.pk}/templates/", {
                    "name": f"Saved {layout}", "layout": layout,
                    "primary_color": "#365444", "accent_color": "#7D936A",
                    "background_color": "#F7F8F0", "text_color": "#283B30",
                }, format="json")
                self.assertEqual(response.status_code, 201, response.data)
                template_id = response.data["id"]
                generated = self.client.post(f"/api/events/{event.pk}/invitations/generate/", {
                    "template_id": template_id, "guest_ids": [guest.pk],
                }, format="json")
                self.assertEqual(generated.status_code, 201, generated.data)
                card_id = generated.data["invitations"][0]["id"]
                detail_url = f"/api/events/{event.pk}/invitations/{card_id}/"
                card = self.client.get(detail_url).data
                self.assertEqual(card["card_snapshot"]["template"]["layout"], layout)
                artifact = ET.fromstring(card["card_svg"])
                self.assertEqual(len(artifact.findall(f"{SVG}g[@data-template-layout='{layout}']")), 1)
                self.assertIn(guest.full_name, " ".join(artifact.itertext()))
                self.assertIn(event.title, " ".join(artifact.itertext()))
                self.assertIn(card["invitation_code"], " ".join(artifact.itertext()))
                qr_image = artifact.find(f"{SVG}image")
                self.assertEqual(qr_image.attrib["x"], "238")
                self.assertEqual(qr_image.attrib["y"], "578")
                self.assertTrue(qr_image.attrib["href"].startswith("data:image/svg+xml;base64,"))
                CardTemplate.objects.filter(pk=template_id).update(layout="minimal", accent_color="#000000")
                self.assertEqual(self.client.get(detail_url).data["card_svg"], card["card_svg"])


class TemplateDecorationRenderingTests(SimpleTestCase):
    def render(self, template):
        snapshot = {
            "event": {"title": "Our celebration", "event_date": "2027-01-01", "venue": "Hall"},
            "guest": {"full_name": "Amina <Guest>"}, "template": template,
        }
        with patch("events_app.card_generation.card_snapshot", return_value=snapshot):
            return render_card_svg(SimpleNamespace(invitation_code="0001", qr_data="CARD-TEST-OPAQUE-TOKEN"))

    def test_uploaded_artwork_remains_clear_of_preset_decorations(self):
        for layout in NEW_LAYOUTS:
            with self.subTest(layout=layout):
                artifact = ET.fromstring(self.render({
                    "layout": layout, "image_data_url": "data:image/png;base64,dGVzdA==",
                }))
                self.assertFalse(artifact.findall(f"{SVG}g[@data-template-layout]"))
                self.assertEqual(len(artifact.findall(f"{SVG}image")), 2)

    def test_existing_layouts_keep_their_original_geometry(self):
        for layout in ("centered", "split", "frame", "minimal"):
            with self.subTest(layout=layout):
                artifact = ET.fromstring(self.render({"layout": layout}))
                self.assertFalse(artifact.findall(f"{SVG}g[@data-template-layout]"))
                rectangles = artifact.findall(f"{SVG}rect")
                self.assertEqual(len(rectangles), {"frame": 3, "split": 2}.get(layout, 1))
                self.assertEqual(artifact.find(f"{SVG}image").attrib["x"], "408" if layout == "split" else "238")

    def test_new_decorations_escape_text_and_reject_unsafe_colors(self):
        for layout in NEW_LAYOUTS:
            with self.subTest(layout=layout):
                rendered = self.render({"layout": layout, "accent_color": "url(https://example.com/image)",
                                        "primary_color": "<script>alert(1)</script>"})
                artifact = ET.fromstring(rendered)
                self.assertIn("Amina <Guest>", " ".join(artifact.itertext()))
                self.assertNotIn("<script", rendered)
                self.assertNotIn("example.com", rendered)
