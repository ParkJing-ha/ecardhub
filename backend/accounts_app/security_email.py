"""Verification mail shared by password changes and two-step sign-in."""
import re
from smtplib import SMTPException

from django.conf import settings
from django.core.mail import send_mail
from django.utils.html import escape


def send_security_code(recipient, code, purpose, *, send=None):
    actions = {
        "login": "sign-in",
        "admin_login": "administrator sign-in",
        "enable": "two-step verification activation",
        "admin_enable": "administrator two-step verification setup",
        "disable": "two-step verification deactivation",
        "change": "password change",
        "recovery": "password reset",
        "admin": "administrator password reset",
        "register": "account registration",
    }
    if purpose not in actions or not re.fullmatch(r"[0-9]{6}", code):
        raise ValueError("Invalid verification message.")
    if settings.EMAIL_BACKEND not in {
        "django.core.mail.backends.smtp.EmailBackend",
        "django.core.mail.backends.locmem.EmailBackend",
    }:
        raise ValueError("Email delivery is not configured.")
    if settings.EMAIL_BACKEND.endswith("smtp.EmailBackend") and not (
        settings.EMAIL_HOST and settings.EMAIL_HOST_USER and settings.EMAIL_HOST_PASSWORD
    ):
        raise ValueError("SMTP credentials are missing.")
    action = actions[purpose]
    expiry = ("Expires 10 minutes after the original request." if purpose in {"login", "register"}
              else "Valid for 10 minutes.")
    text = (
        f"APEXKADI {action} code: {code}. {expiry} "
        "Do not share this code. Ignore if you did not request this.\n\n"
        "Code hii inaisha baada ya dakika 10. Usiishirikishe na mtu mwingine."
    )
    html = (
        '<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:28px;color:#202630">'
        '<h1 style="font-size:22px;color:#8f650d">APEXKADI</h1>'
        f'<h2 style="font-size:18px">Verify your {escape(action)}</h2>'
        '<p>Your verification code is:</p>'
        f'<p style="font-size:32px;font-weight:bold;letter-spacing:8px">{escape(code)}</p>'
        f'<p>{escape(expiry)} Do not share this code.</p>'
        '<p>Code hii inaisha baada ya dakika 10. Usiishirikishe na mtu mwingine.</p>'
        '<p>If you did not request this, you can ignore this email.</p></div>'
    )
    accepted = (send or send_mail)(
        f"APEXKADI {action} verification", text, settings.DEFAULT_FROM_EMAIL,
        [recipient], fail_silently=False, html_message=html,
    )
    if accepted != 1:
        raise SMTPException("Verification message was not accepted.")
    return True
