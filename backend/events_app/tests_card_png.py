import base64
import io
from types import SimpleNamespace
from unittest.mock import patch
from urllib.request import urlopen

from django.test import SimpleTestCase
from PIL import Image
import qrcode

from .card_generation import render_card_png


class CardPngRenderingTests(SimpleTestCase):
    def setUp(self):
        self.invitation = SimpleNamespace(
            invitation_code="0042", qr_data="CARD-PERSONALIZED-OPAQUE-QR",
        )
        self.snapshot = {
            "event": {
                "title": "Amina & Juma", "event_date": "2027-01-01",
                "event_time": "18:00:00", "venue": "Garden Hall",
            },
            "guest": {"full_name": "Asha Juma"},
            "template": {"layout": "botanical"},
        }

    def render(self):
        with patch("events_app.card_generation.card_snapshot", return_value=self.snapshot):
            return render_card_png(self.invitation)

    def assert_qr_modules(self, image, x, y, size):
        # Check every rendered module against the original QR, including its
        # quiet zone, so a valid PNG with an omitted or damaged QR cannot pass.
        qr = qrcode.QRCode(box_size=8, border=4)
        qr.add_data(self.invitation.qr_data)
        qr.make(fit=True)
        matrix = qr.get_matrix()
        pixels = image.convert("RGB")
        for row, modules in enumerate(matrix):
            for column, dark in enumerate(modules):
                sample_x = int(x + (column + 0.5) * size / len(matrix))
                sample_y = int(y + (row + 0.5) * size / len(matrix))
                pixel = pixels.getpixel((sample_x, sample_y))
                self.assertEqual(max(pixel) < 128, dark, (row, column, pixel))

    def test_personalized_card_is_png_with_intact_qr_under_provider_size_limit(self):
        content = self.render()
        self.assertLess(len(content), 3_000_000)
        with Image.open(io.BytesIO(content)) as image:
            self.assertEqual(image.format, "PNG")
            self.assertEqual(image.size, (600, 800))
            self.assert_qr_modules(image, 238, 578, 124)
        self.snapshot["guest"]["full_name"] = "Neema Bakari"
        self.assertNotEqual(content, self.render())
        self.snapshot["guest"]["full_name"] = "Asha Juma"
        self.invitation.qr_data = "CARD-ANOTHER-PERSONALIZED-OPAQUE-QR"
        self.assertNotEqual(content, self.render())

    def test_uploaded_artwork_and_personalized_qr_are_both_preserved(self):
        buffer = io.BytesIO()
        Image.new("RGB", (600, 800), (10, 120, 200)).save(buffer, format="PNG")
        self.snapshot["template"]["image_data_url"] = (
            "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")
        )
        with Image.open(io.BytesIO(self.render())) as image:
            self.assertEqual(image.convert("RGB").getpixel((1, 1)), (10, 120, 200))
            self.assert_qr_modules(image, 242, 586, 116)

    def test_render_does_not_fetch_external_assets(self):
        self.snapshot["template"]["image_data_url"] = "https://example.invalid/private-art.png"

        def embedded_only(request):
            self.assertTrue(request.full_url.startswith("data:"), request.full_url)
            return urlopen(request)

        with patch("cairosvg.url.urlopen", side_effect=embedded_only):
            self.assertTrue(self.render().startswith(b"\x89PNG\r\n\x1a\n"))

        # Keep the rasterizer itself closed to HTTP and local file reads even
        # if a later SVG renderer accidentally introduces an external image.
        for url in ("https://example.invalid/private-art.png", "file:///etc/passwd"):
            with self.subTest(url=url), patch(
                "events_app.card_generation.render_card_svg",
                return_value=(
                    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800">'
                    f'<image href="{url}" width="600" height="800"/></svg>'
                ),
            ), patch("cairosvg.url.urlopen", side_effect=AssertionError("External asset fetched")):
                self.assertTrue(render_card_png(self.invitation).startswith(b"\x89PNG\r\n\x1a\n"))

    def test_invalid_uploaded_artwork_has_an_actionable_render_error(self):
        self.snapshot["template"]["image_data_url"] = "data:image/png;base64,bm90LWFuLWltYWdl"
        with self.assertRaisesMessage(ValueError, "could not be rendered as an image"):
            self.render()

    def test_card_without_generation_is_rejected(self):
        self.snapshot = {}
        with self.assertRaisesMessage(ValueError, "Generate the invitation card"):
            self.render()
