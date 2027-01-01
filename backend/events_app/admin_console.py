"""Read-only, MFA-gated administration APIs over existing ApexKadi records."""
from datetime import timedelta
from decimal import Decimal
import json

from django.contrib.auth import get_user_model
from django.core.paginator import Paginator
from django.db import connection, transaction
from django.db.models import Count, DecimalField, Q, Sum, Value
from django.db.models.functions import Coalesce, TruncDate
from django.utils import timezone
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework import serializers, status
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from .models import (
    AuditLog,
    CardTemplate,
    CheckIn,
    Contribution,
    Event,
    Guest,
    Invitation,
    InvitationDelivery,
    NotificationLog,
    WalletTransaction,
)

User = get_user_model()


class AdminConsolePermission(BasePermission):
    """Super Admin only, and only in a session that proved the MFA challenge."""

    message = "Administrator access with two-step verification is required."

    def has_permission(self, request, view):
        user = request.user
        token = getattr(request.auth, "payload", {}) or {}
        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and (user.is_superuser or user.role == User.Role.SUPER_ADMIN)
            and user.two_factor_enabled
            and token.get("mfa") is True
            and token.get("admin_console") is True
        )


class AdminConsoleThrottle(UserRateThrottle):
    rate = "120/min"


def _mask_contact(value):
    value = str(value or "")
    if "@" in value:
        name, domain = value.split("@", 1)
        return f"{name[:1]}***@{domain}"
    if value:
        return f"***{value[-4:]}"
    return ""


class AdminReadOnlyView(APIView):
    permission_classes = [AdminConsolePermission]
    throttle_classes = [AdminConsoleThrottle]
    page_size = 20
    max_page_size = 100

    def page(self, request, queryset, serialize, extra=None):
        try:
            page_size = min(max(int(request.query_params.get("page_size", self.page_size)), 1), self.max_page_size)
        except (TypeError, ValueError):
            page_size = self.page_size
        paginator = Paginator(queryset, page_size)
        page = paginator.get_page(request.query_params.get("page", 1))
        payload = {
            "count": paginator.count,
            "page": page.number,
            "page_size": page_size,
            "total_pages": paginator.num_pages,
            "results": [serialize(item) for item in page.object_list],
        }
        if extra:
            payload.update(extra)
        return Response(payload)

    @staticmethod
    def search(queryset, request, fields):
        term = str(request.query_params.get("search", "")).strip()[:120]
        if not term:
            return queryset
        predicate = Q()
        for field in fields:
            predicate |= Q(**{f"{field}__icontains": term})
        return queryset.filter(predicate)


class AdminOverviewView(AdminReadOnlyView):
    def get(self, request):
        users = User.objects.all()
        events = Event.objects.all()
        deliveries = InvitationDelivery.objects.all()
        completed_wallet = WalletTransaction.objects.filter(status="completed")
        recent = AuditLog.objects.select_related("actor").all()[:8]
        recent_transactions = WalletTransaction.objects.select_related("owner").order_by("-created_at", "-pk")[:5]
        return Response({
            "metrics": {
                "users_total": users.count(),
                "users_active": users.filter(is_active=True).count(),
                "users_verified": users.filter(Q(email_verified_at__isnull=False) | Q(phone_verified_at__isnull=False)).distinct().count(),
                "events_total": events.count(),
                "events_active": events.filter(status=Event.Status.ACTIVE).count(),
                "invitations_generated": Invitation.objects.count(),
                "deliveries_sent": deliveries.filter(status=InvitationDelivery.Status.SENT).count(),
                "deliveries_failed": deliveries.filter(status=InvitationDelivery.Status.FAILED).count(),
                "rsvp_responses": Guest.objects.exclude(rsvp_status=Guest.RSVPStatus.PENDING).count(),
                "guest_checkins": CheckIn.objects.filter(status=CheckIn.Status.CHECKED_IN).count(),
                "completed_wallet_transactions": completed_wallet.count(),
                "completed_wallet_ledger_amount": str(completed_wallet.aggregate(total=Sum("amount"))["total"] or Decimal("0.00")),
            },
            "recent_activity": [{
                "id": log.pk,
                "action": log.action,
                "entity_type": log.entity_type,
                "entity_id": log.entity_id,
                "severity": log.severity,
                "actor": log.actor.full_name if log.actor else "System",
                "created_at": log.created_at,
            } for log in recent],
            "recent_transactions": [{
                "id": item.pk,
                "reference": item.gateway_reference or f"LEDGER-{item.pk}",
                "owner": item.owner.full_name,
                "direction": item.direction,
                "amount": str(item.amount),
                "currency": "TZS",
                "provider": item.provider or "—",
                "status": item.status,
                "created_at": item.created_at,
            } for item in recent_transactions],
        })


class AdminUsersView(AdminReadOnlyView):
    def get(self, request):
        queryset = User.objects.annotate(event_count=Count("events", distinct=True)).order_by("-date_joined", "-pk")
        queryset = self.search(queryset, request, ("full_name", "email", "phone_number"))
        role = request.query_params.get("role")
        if role in User.Role.values:
            queryset = queryset.filter(role=role)
        status = request.query_params.get("status")
        if status == "active":
            queryset = queryset.filter(is_active=True)
        elif status == "suspended":
            queryset = queryset.filter(is_active=False)
        elif status == "verified":
            queryset = queryset.filter(is_active=True).filter(Q(email_verified_at__isnull=False) | Q(phone_verified_at__isnull=False))
        elif status == "pending":
            queryset = queryset.filter(is_active=True, email_verified_at__isnull=True, phone_verified_at__isnull=True)
        verification = request.query_params.get("verification")
        if verification == "verified":
            queryset = queryset.filter(Q(email_verified_at__isnull=False) | Q(phone_verified_at__isnull=False))
        elif verification == "unverified":
            queryset = queryset.filter(email_verified_at__isnull=True, phone_verified_at__isnull=True)

        summary = {
            "total": User.objects.count(),
            "verified": User.objects.filter(Q(email_verified_at__isnull=False) | Q(phone_verified_at__isnull=False)).distinct().count(),
            "new_this_month": User.objects.filter(date_joined__year=timezone.localdate().year, date_joined__month=timezone.localdate().month).count(),
            "suspended": User.objects.filter(is_active=False).count(),
        }

        def serialize(user):
            is_verified = bool(user.email_verified_at or user.phone_verified_at)
            return {
                "id": user.pk,
                "name": user.full_name,
                "email": user.email,
                "role": user.role,
                "active": user.is_active,
                "verified": is_verified,
                "status": "suspended" if not user.is_active else "verified" if is_verified else "pending",
                "mfa_enabled": user.two_factor_enabled,
                "event_count": user.event_count,
                "joined_at": user.date_joined,
                "last_login": user.last_login,
            }
        return self.page(request, queryset, serialize, {"summary": summary})


class AdminUserStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=("active", "suspended"))
    reason = serializers.CharField(min_length=10, max_length=500, trim_whitespace=True)


class AdminUserStatusView(AdminReadOnlyView):
    """Audited account suspension/reactivation with session revocation."""

    def post(self, request, user_id):
        serializer = AdminUserStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        next_active = serializer.validated_data["status"] == "active"
        reason = serializer.validated_data["reason"]

        with transaction.atomic():
            locked_active_admin_ids = list(User.objects.select_for_update().filter(is_active=True).filter(
                Q(is_superuser=True) | Q(role=User.Role.SUPER_ADMIN)
            ).order_by("pk").values_list("pk", flat=True))
            target = User.objects.select_for_update().filter(pk=user_id).first()
            if not target:
                return Response({"detail": "User not found."}, status=status.HTTP_404_NOT_FOUND)
            if not next_active and target.pk == request.user.pk:
                return Response({"detail": "You cannot suspend your own administrator account."}, status=status.HTTP_400_BAD_REQUEST)
            if target.is_active == next_active:
                return Response({"status": "active" if target.is_active else "suspended", "changed": False})

            target_is_admin = target.is_superuser or target.role == User.Role.SUPER_ADMIN
            if target_is_admin and not next_active:
                if len(locked_active_admin_ids) <= 1:
                    return Response({"detail": "The final active Super Admin cannot be suspended."}, status=status.HTTP_409_CONFLICT)

            was_active = target.is_active
            target.is_active = next_active
            if not next_active:
                # Existing access and refresh tokens become invalid immediately.
                target.auth_version += 1
            target.save(update_fields=["is_active", "auth_version"])

            AuditLog.objects.create(
                actor=request.user,
                action="admin.user.reactivate" if next_active else "admin.user.suspend",
                entity_type="user",
                entity_id=str(target.pk),
                details=json.dumps({"reason": reason, "from": "active" if was_active else "suspended", "to": "active" if next_active else "suspended"}),
                severity="info" if next_active else "warning",
                ip_address=request.META.get("REMOTE_ADDR"),
                user_agent=request.META.get("HTTP_USER_AGENT", "")[:500],
            )

        return Response({"status": "active" if next_active else "suspended", "changed": True})


class AdminEventsView(AdminReadOnlyView):
    def get(self, request):
        queryset = Event.objects.select_related("owner").annotate(
            guest_count=Count("guests", distinct=True),
            invitation_count=Count("invitations", distinct=True),
            checkin_count=Count("checkins", filter=Q(checkins__status=CheckIn.Status.CHECKED_IN), distinct=True),
            rsvp_count=Count("guests", filter=~Q(guests__rsvp_status=Guest.RSVPStatus.PENDING), distinct=True),
        ).order_by("-created_at", "-pk")
        queryset = self.search(queryset, request, ("title", "owner__full_name", "owner__email", "venue"))
        status = request.query_params.get("status")
        if status in Event.Status.values:
            queryset = queryset.filter(status=status)
        category = request.query_params.get("category")
        if category in Event.EventType.values:
            queryset = queryset.filter(event_type=category)

        summary = {
            "total": Event.objects.count(),
            "active": Event.objects.filter(status=Event.Status.ACTIVE).count(),
            "upcoming": Event.objects.filter(event_date__gte=timezone.localdate()).exclude(status=Event.Status.EXPIRED).count(),
            "completed": Event.objects.filter(status=Event.Status.COMPLETED).count(),
        }
        return self.page(request, queryset, lambda event: {
            "id": event.pk,
            "title": event.title,
            "category": event.event_type,
            "owner": event.owner.full_name,
            "owner_email": event.owner.email,
            "event_date": event.event_date,
            "status": event.status,
            "guest_count": event.guest_count,
            "invitation_count": event.invitation_count,
            "rsvp_count": event.rsvp_count,
            "checkin_count": event.checkin_count,
            "created_at": event.created_at,
        }, {"summary": summary})


class AdminTemplatesView(AdminReadOnlyView):
    def get(self, request):
        queryset = CardTemplate.objects.select_related("owner", "event").order_by("-created_at", "-pk")
        queryset = self.search(queryset, request, ("name", "category", "style", "owner__full_name", "owner__email"))
        category = str(request.query_params.get("category", ""))[:40]
        if category:
            queryset = queryset.filter(category__iexact=category)
        return self.page(request, queryset, lambda item: {
            "id": item.pk,
            "name": item.name,
            "category": item.category,
            "style": item.style,
            "owner": item.owner.full_name,
            "event": item.event.title if item.event else None,
            "premium": item.is_premium,
            "custom": item.is_custom,
            "has_preview": bool(item.image_data_url),
            "preview_image": item.image_data_url if item.image_data_url and len(item.image_data_url) <= 400_000 else None,
            "primary_color": item.primary_color,
            "accent_color": item.accent_color,
            "background_color": item.background_color,
            "text_color": item.text_color,
            "created_at": item.created_at,
            "updated_at": item.updated_at,
        }, {"summary": {
            "total": CardTemplate.objects.count(),
            "premium": CardTemplate.objects.filter(is_premium=True).count(),
            "custom": CardTemplate.objects.filter(is_custom=True).count(),
            "previews": CardTemplate.objects.exclude(image_data_url="").count(),
        }, "categories": list(CardTemplate.objects.order_by().values_list("category", flat=True).distinct())})


class AdminInvitationsView(AdminReadOnlyView):
    def get(self, request):
        queryset = Invitation.objects.select_related("event", "event__owner", "guest").prefetch_related("deliveries").order_by("-created_at", "-pk")
        queryset = self.search(queryset, request, ("guest_name", "event__title", "event__owner__email", "invitation_code"))
        status = str(request.query_params.get("status", ""))[:20]
        if status:
            queryset = queryset.filter(status=status)
        channel = str(request.query_params.get("channel", ""))[:20]
        if channel:
            queryset = queryset.filter(channel=channel)
        return self.page(request, queryset, lambda item: {
            "id": item.pk,
            "code": item.invitation_code,
            "guest": item.guest_name,
            "masked_phone": _mask_contact(item.guest_phone or item.guest.phone),
            "event": item.event.title,
            "owner": item.event.owner.full_name,
            "channel": item.channel,
            "status": item.status,
            "deliveries": [{"channel": delivery.channel, "status": delivery.status, "updated_at": delivery.updated_at} for delivery in item.deliveries.all()],
            "created_at": item.created_at,
        }, {"summary": {
            "total": Invitation.objects.count(),
            "sent": InvitationDelivery.objects.filter(status=InvitationDelivery.Status.SENT).count(),
            "failed": InvitationDelivery.objects.filter(status=InvitationDelivery.Status.FAILED).count(),
            "draft": InvitationDelivery.objects.filter(status=InvitationDelivery.Status.DRAFT).count(),
        }})


class AdminPaymentsView(AdminReadOnlyView):
    """A read-only view of the existing wallet ledger, not a provider payment table."""

    def get(self, request):
        queryset = WalletTransaction.objects.select_related("owner", "event").order_by("-created_at", "-pk")
        queryset = self.search(queryset, request, ("owner__full_name", "owner__email", "gateway_reference", "description"))
        status = str(request.query_params.get("status", ""))[:30]
        if status:
            queryset = queryset.filter(status=status)
        wallet_all = WalletTransaction.objects.all()
        completed = wallet_all.filter(status="completed")
        return self.page(request, queryset, lambda item: {
            "id": item.pk,
            "owner": item.owner.full_name,
            "owner_email": item.owner.email,
            "event": item.event.title if item.event else None,
            "direction": item.direction,
            "amount": str(item.amount),
            "currency": "TZS",
            "provider": item.provider or "—",
            "reference": item.gateway_reference,
            "status": item.status,
            "description": item.description,
            "created_at": item.created_at,
        }, {"summary": {
            "total": wallet_all.count(),
            "completed": completed.count(),
            "pending": wallet_all.filter(status="pending").count(),
            "failed": wallet_all.filter(status="failed").count(),
            "completed_amount": str(completed.aggregate(total=Sum("amount"))["total"] or Decimal("0.00")),
        }})


class AdminWalletsView(AdminReadOnlyView):
    def get(self, request):
        amount_field = DecimalField(max_digits=14, decimal_places=2)
        zero = Value(Decimal("0.00"), output_field=amount_field)
        queryset = User.objects.annotate(
            credits=Coalesce(Sum("wallet_transactions__amount", filter=Q(wallet_transactions__status="completed", wallet_transactions__direction=WalletTransaction.Direction.CREDIT)), zero, output_field=amount_field),
            debits=Coalesce(Sum("wallet_transactions__amount", filter=Q(wallet_transactions__status="completed", wallet_transactions__direction=WalletTransaction.Direction.DEBIT)), zero, output_field=amount_field),
            transactions=Count("wallet_transactions", filter=Q(wallet_transactions__status="completed"), distinct=True),
        ).filter(transactions__gt=0).order_by("full_name", "pk")
        queryset = self.search(queryset, request, ("full_name", "email"))
        completed_transactions = WalletTransaction.objects.filter(status="completed")
        credits = completed_transactions.filter(direction=WalletTransaction.Direction.CREDIT).aggregate(total=Sum("amount"))["total"] or Decimal("0.00")
        debits = completed_transactions.filter(direction=WalletTransaction.Direction.DEBIT).aggregate(total=Sum("amount"))["total"] or Decimal("0.00")
        return self.page(request, queryset, lambda user: {
            "owner": user.full_name,
            "email": user.email,
            "credits": str(user.credits),
            "debits": str(user.debits),
            "balance": str(user.credits - user.debits),
            "completed_transactions": user.transactions,
            "currency": "TZS",
        }, {"summary": {
            "total": User.objects.filter(wallet_transactions__status="completed").distinct().count(),
            "credits": str(credits),
            "debits": str(debits),
            "balance": str(credits - debits),
        }})


class AdminContributionsView(AdminReadOnlyView):
    def get(self, request):
        queryset = Contribution.objects.select_related("event", "event__owner").order_by("-received_date", "-pk")
        queryset = self.search(queryset, request, ("reference", "guest_name", "event__title", "event__owner__email"))
        status = str(request.query_params.get("status", ""))[:20]
        if status:
            queryset = queryset.filter(status=status)
        return self.page(request, queryset, lambda item: {
            "id": item.pk,
            "reference": item.reference,
            "event": item.event.title,
            "owner": item.event.owner.full_name,
            "guest": item.guest_name,
            "amount": str(item.amount),
            "currency": "TZS",
            "status": item.status,
            "type": item.contribution_type,
            "card_type": item.card_type,
            "received_at": item.received_date,
        }, {"summary": {
            "total": Contribution.objects.count(),
            "received": Contribution.objects.filter(status="received").count(),
            "pending": Contribution.objects.filter(status="pending").count(),
            "received_amount": str(Contribution.objects.filter(status="received").aggregate(total=Sum("amount"))["total"] or Decimal("0.00")),
        }})


class AdminNotificationsView(AdminReadOnlyView):
    """Existing provider notification logs only; announcements are not modeled."""

    def get(self, request):
        queryset = NotificationLog.objects.select_related("event", "guest").order_by("-created_at", "-pk")
        queryset = self.search(queryset, request, ("event__title", "guest__full_name", "channel", "status"))
        status = str(request.query_params.get("status", ""))[:20]
        if status:
            queryset = queryset.filter(status=status)
        channel = str(request.query_params.get("channel", ""))[:20]
        if channel:
            queryset = queryset.filter(channel=channel)
        return self.page(request, queryset, lambda item: {
            "id": item.pk,
            "event": item.event.title,
            "guest": item.guest.full_name,
            "recipient": _mask_contact(item.recipient),
            "channel": item.channel,
            "status": item.status,
            "created_at": item.created_at,
        }, {"summary": {
            "total": NotificationLog.objects.count(),
            "sent": NotificationLog.objects.filter(status__in=("sent", "delivered", "successful")).count(),
            "failed": NotificationLog.objects.filter(status="failed").count(),
            "channels": NotificationLog.objects.order_by().values("channel").distinct().count(),
        }})


class AdminAuditLogsView(AdminReadOnlyView):
    def get(self, request):
        queryset = AuditLog.objects.select_related("actor").order_by("-created_at", "-pk")
        queryset = self.search(queryset, request, ("action", "entity_type", "entity_id", "actor__full_name", "actor__email"))
        severity = str(request.query_params.get("severity", ""))[:20]
        if severity:
            queryset = queryset.filter(severity=severity)
        return self.page(request, queryset, lambda item: {
            "id": item.pk,
            "actor": item.actor.full_name if item.actor else "System",
            "action": item.action,
            "entity_type": item.entity_type,
            "entity_id": item.entity_id,
            "severity": item.severity,
            "created_at": item.created_at,
        }, {"summary": {
            "total": AuditLog.objects.count(),
            "warnings": AuditLog.objects.filter(severity="warning").count(),
            "errors": AuditLog.objects.filter(severity="error").count(),
            "today": AuditLog.objects.filter(created_at__date=timezone.localdate()).count(),
        }})


class AdminAnalyticsView(AdminReadOnlyView):
    def get(self, request):
        try:
            period_days = int(request.query_params.get("period_days", "30"))
        except (TypeError, ValueError):
            period_days = 30
        if period_days not in (7, 30, 90):
            period_days = 30
        now = timezone.now()
        since = now - timedelta(days=period_days)
        previous_since = since - timedelta(days=period_days)
        by_channel = list(InvitationDelivery.objects.filter(updated_at__gte=since).values("channel").annotate(
            total=Count("id"),
            sent=Count("id", filter=Q(status=InvitationDelivery.Status.SENT)),
            failed=Count("id", filter=Q(status=InvitationDelivery.Status.FAILED)),
        ).order_by("channel"))
        daily_users = list(User.objects.filter(date_joined__gte=since).annotate(day=TruncDate("date_joined")).values("day").annotate(count=Count("id")).order_by("day"))
        daily_events = list(Event.objects.filter(created_at__gte=since).annotate(day=TruncDate("created_at")).values("day").annotate(count=Count("id")).order_by("day"))
        daily_deliveries = list(InvitationDelivery.objects.filter(updated_at__gte=since).annotate(day=TruncDate("updated_at")).values("day").annotate(count=Count("id")).order_by("day"))
        previous_daily_users = list(User.objects.filter(date_joined__gte=previous_since, date_joined__lt=since).annotate(day=TruncDate("date_joined")).values("day").annotate(count=Count("id")).order_by("day"))
        previous_daily_events = list(Event.objects.filter(created_at__gte=previous_since, created_at__lt=since).annotate(day=TruncDate("created_at")).values("day").annotate(count=Count("id")).order_by("day"))
        previous_daily_deliveries = list(InvitationDelivery.objects.filter(updated_at__gte=previous_since, updated_at__lt=since).annotate(day=TruncDate("updated_at")).values("day").annotate(count=Count("id")).order_by("day"))
        return Response({
            "period_days": period_days,
            "range_start": timezone.localtime(since).date(),
            "previous_start_date": timezone.localtime(previous_since).date(),
            "summary": {
                "new_users": User.objects.filter(date_joined__gte=since).count(),
                "new_events": Event.objects.filter(created_at__gte=since).count(),
                "delivery_records": InvitationDelivery.objects.filter(updated_at__gte=since).count(),
                "rsvp_responses": Guest.objects.filter(rsvp_updated_at__gte=since).exclude(rsvp_status=Guest.RSVPStatus.PENDING).count(),
                "checkins": CheckIn.objects.filter(timestamp__gte=since, status=CheckIn.Status.CHECKED_IN).count(),
            },
            "delivery_by_channel": by_channel,
            "daily": {
                "users": [{"date": row["day"], "count": row["count"]} for row in daily_users],
                "events": [{"date": row["day"], "count": row["count"]} for row in daily_events],
                "deliveries": [{"date": row["day"], "count": row["count"]} for row in daily_deliveries],
            },
            "previous_daily": {
                "users": [{"date": row["day"], "count": row["count"]} for row in previous_daily_users],
                "events": [{"date": row["day"], "count": row["count"]} for row in previous_daily_events],
                "deliveries": [{"date": row["day"], "count": row["count"]} for row in previous_daily_deliveries],
            },
        })


class AdminSecurityView(AdminReadOnlyView):
    def get(self, request):
        role_counts = list(User.objects.values("role").annotate(count=Count("id")).order_by("role"))
        return Response({
            "roles": role_counts,
            "mfa_enabled": User.objects.filter(two_factor_enabled=True).count(),
            "mfa_required_for_admin_console": True,
            "available_roles": [{"value": value, "label": label} for value, label in User.Role.choices],
            "role_management_supported": False,
        })


class AdminSystemHealthView(AdminReadOnlyView):
    def get(self, request):
        checked_at = timezone.now()
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
            database = {"status": "operational", "summary": "Database connection check succeeded."}
        except Exception:
            database = {"status": "unavailable", "summary": "Database connection check failed."}
        return Response({
            "checked_at": checked_at,
            "services": [
                {"name": "Django API", "status": "operational", "summary": "This authenticated health request completed."},
                {"name": "Database", **database},
                {"name": "WhatsApp Business", "status": "unknown", "summary": "No safe provider health-check integration is configured."},
                {"name": "NextSMS", "status": "unknown", "summary": "No safe provider health-check integration is configured."},
                {"name": "Email delivery", "status": "unknown", "summary": "No safe provider health-check integration is configured."},
                {"name": "Payment provider", "status": "unknown", "summary": "No payment-provider health-check integration is configured."},
            ],
        })
