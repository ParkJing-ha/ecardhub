"""Do not let Django's separate password-only admin bypass app MFA."""
from django import forms
from django.contrib.admin import AdminSite
from django.contrib.admin.forms import AdminAuthenticationForm


class ProtectedAdminForm(AdminAuthenticationForm):
    def confirm_login_allowed(self, user):
        super().confirm_login_allowed(user)
        if user.two_factor_enabled:
            raise forms.ValidationError(
                "This account uses email two-step verification. Use the ApexKadi app. "
                "Django admin is unavailable while two-step verification is enabled.",
                code="mfa_required",
            )


class ProtectedAdminSite(AdminSite):
    login_form = ProtectedAdminForm

    def has_permission(self, request):
        if not super().has_permission(request) or request.user.two_factor_enabled:
            return False
        return request.session.get("auth_version", 0) == request.user.auth_version

    def login(self, request, extra_context=None):
        response = super().login(request, extra_context)
        if request.method == "POST" and response.status_code == 302 and request.user.is_authenticated:
            request.session["auth_version"] = request.user.auth_version
        return response
