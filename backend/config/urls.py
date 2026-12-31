from django.contrib import admin
from django.urls import path
from .health import readiness

from accounts_app.recovery import PasswordRecoveryRequestView, PasswordRecoveryConfirmView, PasswordChangeRequestView, PasswordChangeConfirmView

from accounts_app.views import (
    LoginView,
    MeView,
    LogoutView,
)

from rest_framework_simplejwt.views import TokenRefreshView
from accounts_app.registration import RegisterView, RegistrationChallengeView
from accounts_app.authentication import SessionTokenRefreshSerializer
from accounts_app.two_factor import LoginChallengeView, SettingsChallengeView

from events_app.views import (
    AuditLogListCreateView,
    CardTemplateGlobalListCreateView,
    CardTemplateListCreateView,
    CheckInListCreateView,
    ContributionListCreateView,
    EventListCreateView,
    EventDetailView,
    GuestDetailView,
    GuestListCreateView,
    GuestRSVPView,
    InvitationDispatchView,
    InvitationDetailView,
    InvitationGenerateView,
    InvitationListCreateView,
    NotificationLogListView,
    UsherListCreateView,
    UsherInviteView,
    UsherInviteActivateView,
    UsherRevokeView,
    WalletTransactionListCreateView,
    whatsapp_webhook,
)
from events_app.nextsms_webhook import nextsms_whatsapp_webhook


urlpatterns = [
    path("health/", readiness, name="readiness"),
    path("api/whatsapp/webhook/", whatsapp_webhook, name="whatsapp-webhook"),
    path("api/whatsapp/nextsms/webhook/", nextsms_whatsapp_webhook, name="nextsms-whatsapp-webhook"),
    path("admin/", admin.site.urls),

    path("api/auth/password-recovery/request/", PasswordRecoveryRequestView.as_view(), name="password-recovery-request"),
    path("api/auth/password-recovery/confirm/", PasswordRecoveryConfirmView.as_view(), name="password-recovery-confirm"),

    path("api/auth/password-change/request/", PasswordChangeRequestView.as_view(), name="password-change-request"),
    path("api/auth/password-change/confirm/", PasswordChangeConfirmView.as_view(), name="password-change-confirm"),
    path("api/auth/two-factor/login/verify/", LoginChallengeView.as_view(), {"action": "verify"}, name="two-factor-login-verify"),
    path("api/auth/two-factor/login/resend/", LoginChallengeView.as_view(), {"action": "resend"}, name="two-factor-login-resend"),
    path("api/auth/two-factor/login/cancel/", LoginChallengeView.as_view(), {"action": "cancel"}, name="two-factor-login-cancel"),
    path("api/auth/two-factor/login/status/", LoginChallengeView.as_view(), {"action": "status"}, name="two-factor-login-status"),
    path("api/auth/two-factor/request/", SettingsChallengeView.as_view(), {"action": "request"}, name="two-factor-request"),
    path("api/auth/two-factor/confirm/", SettingsChallengeView.as_view(), {"action": "confirm"}, name="two-factor-confirm"),

    # Authentication
    path("api/auth/register/verify/", RegistrationChallengeView.as_view(), {"action": "verify"}, name="registration-verify"),
    path("api/auth/register/resend/", RegistrationChallengeView.as_view(), {"action": "resend"}, name="registration-resend"),
    path("api/auth/register/cancel/", RegistrationChallengeView.as_view(), {"action": "cancel"}, name="registration-cancel"),
    path("api/auth/register/status/", RegistrationChallengeView.as_view(), {"action": "status"}, name="registration-status"),
    path(
        "api/auth/register/",
        RegisterView.as_view(),
        name="register",
    ),

    path(
        "api/auth/login/",
        LoginView.as_view(),
        name="login",
    ),

    path(
        "api/auth/me/",
        MeView.as_view(),
        name="me",
    ),

    path(
        "api/token/refresh/",
        TokenRefreshView.as_view(serializer_class=SessionTokenRefreshSerializer),
        name="token_refresh",
    ),

    path(
        "api/auth/logout/",
        LogoutView.as_view(),
        name="logout",
    ),

    # Events
    path(
        "api/templates/",
        CardTemplateGlobalListCreateView.as_view(),
        name="template-list-create",
    ),

    path(
        "api/events/",
        EventListCreateView.as_view(),
        name="event-list-create",
    ),

    path(
        "api/events/<int:pk>/",
        EventDetailView.as_view(),
        name="event-detail",
    ),

    path(
        "api/events/<int:event_pk>/guests/",
        GuestListCreateView.as_view(),
        name="event-guest-list-create",
    ),

    path(
        "api/events/<int:event_pk>/guests/<int:pk>/",
        GuestDetailView.as_view(),
        name="event-guest-detail",
    ),
    path(
        "api/events/<int:event_pk>/guests/<int:pk>/rsvp/",
        GuestRSVPView.as_view(),
        name="event-guest-rsvp",
    ),

    path(
        "api/events/<int:event_pk>/templates/",
        CardTemplateListCreateView.as_view(),
        name="event-template-list-create",
    ),

    path(
        "api/events/<int:event_pk>/invitations/",
        InvitationListCreateView.as_view(),
        name="event-invitation-list-create",
    ),

    path(
        "api/events/<int:event_pk>/invitations/generate/",
        InvitationGenerateView.as_view(),
        name="event-invitation-generate",
    ),

    path(
        "api/events/<int:event_pk>/invitations/<int:pk>/",
        InvitationDetailView.as_view(),
        name="event-invitation-detail",
    ),

    path(
        "api/events/<int:event_pk>/invitations/dispatch/",
        InvitationDispatchView.as_view(),
        name="event-invitation-dispatch",
    ),

    path(
        "api/events/<int:event_pk>/contributions/",
        ContributionListCreateView.as_view(),
        name="event-contribution-list-create",
    ),

    path(
        "api/events/<int:event_pk>/ushers/",
        UsherListCreateView.as_view(),
        name="event-usher-list-create",
    ),
    path("api/events/<int:event_pk>/ushers/<int:usher_pk>/invite/", UsherInviteView.as_view(), name="event-usher-invite"),
    path("api/events/<int:event_pk>/ushers/<int:usher_pk>/revoke/", UsherRevokeView.as_view(), name="event-usher-revoke"),
    path("api/usher/invitations/activate/", UsherInviteActivateView.as_view(), name="usher-invitation-activate"),

    path(
        "api/events/<int:event_pk>/checkins/",
        CheckInListCreateView.as_view(),
        name="event-checkin-list-create",
    ),

    path(
        "api/events/<int:event_pk>/notifications/",
        NotificationLogListView.as_view(),
        name="event-notification-list",
    ),

    path(
        "api/wallet/transactions/",
        WalletTransactionListCreateView.as_view(),
        name="wallet-transaction-list",
    ),

    path(
        "api/audit-logs/",
        AuditLogListCreateView.as_view(),
        name="audit-log-list-create",
    ),
]
