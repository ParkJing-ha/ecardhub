import hashlib
import hmac
import json
import logging
import secrets
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import Count, IntegerField, OuterRef, Q, Subquery, Value, prefetch_related_objects
from django.db.models.functions import Coalesce
from django.utils import timezone
from django.http import HttpResponse, JsonResponse
from django.views.decorators.csrf import csrf_exempt

from rest_framework import generics
from rest_framework.permissions import SAFE_METHODS
from rest_framework.exceptions import PermissionDenied
from accounts_app.permissions import EventRolePermission, is_system_admin, is_usher
from rest_framework.response import Response
from rest_framework import status
from rest_framework.views import APIView
from rest_framework.exceptions import ValidationError

from .card_generation import (
    CardNumberCapacityError,
    allocate_card_numbers,
    bulk_create_invitations,
    new_card_code,
)
from .limits import MAX_EVENT_CARDS

from .models import (
    AuditLog,
    CardGenerationSnapshot,
    CardTemplate,
    CheckIn,
    Contribution,
    Event,
    Guest,
    Invitation,
    NotificationLog,
    RSVPChangeLog,
    Usher,
    WalletTransaction,
)
from .lifecycle import (
    EVENT_TIMEZONE,
    activate_event_for_card,
    event_lifecycle_error,
    refresh_event_lifecycle,
)
from .serializers import (
    AuditLogSerializer,
    CardGenerationSerializer,
    CardTemplateSerializer,
    CheckInSerializer,
    ContributionSerializer,
    EventSerializer,
    GuestSerializer,
    InvitationSerializer,
    NotificationLogSerializer,
    UsherSerializer,
    WalletTransactionSerializer,
)

logger = logging.getLogger(__name__)


@csrf_exempt  # Meta webhook authentication is provided by X-Hub-Signature-256.
def whatsapp_webhook(request):
    if request.method == "GET":
        mode = request.GET.get("hub.mode")
        token = request.GET.get("hub.verify_token")
        challenge = request.GET.get("hub.challenge")
        if mode == "subscribe" and token and hmac.compare_digest(token, settings.WHATSAPP_WEBHOOK_VERIFY_TOKEN):
            return HttpResponse(challenge or "", content_type="text/plain")
        return HttpResponse("Forbidden", status=403)

    if request.method != "POST":
        return HttpResponse("Method not allowed", status=405)

    app_secret = settings.WHATSAPP_APP_SECRET
    signature = request.headers.get("X-Hub-Signature-256", "")
    if not app_secret or not signature.startswith("sha256="):
        return HttpResponse("Forbidden", status=403)
    expected = "sha256=" + hmac.new(app_secret.encode(), request.body, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(signature, expected):
        return HttpResponse("Forbidden", status=403)

    try:
        payload = json.loads(request.body)
    except (TypeError, ValueError):
        logger.warning("WhatsApp webhook ignored malformed JSON")
        return JsonResponse({"received": True})

    for entry in payload.get("entry", []) if isinstance(payload, dict) else []:
        for change in entry.get("changes", []) if isinstance(entry, dict) else []:
            value = change.get("value", {}) if isinstance(change, dict) else {}
            for message in value.get("messages", []) if isinstance(value, dict) else []:
                if not isinstance(message, dict):
                    continue
                sender = str(message.get("from", ""))
                masked_sender = f"***{sender[-4:]}" if sender else "unknown"
                button = message.get("button") if message.get("type") == "button" else None
                reply = button.get("payload") if isinstance(button, dict) else None
                parsed = None
                from .whatsapp import parse_quick_reply, send_rsvp_confirmation
                parsed = parse_quick_reply(reply)
                if not parsed:
                    logger.warning("WhatsApp RSVP ignored for sender %s: unsupported message", masked_sender)
                    continue
                next_status, invitation_id = parsed
                message_id = str(message.get("id") or "")
                if not message_id:
                    logger.warning("WhatsApp RSVP ignored for sender %s: missing message id", masked_sender)
                    continue
                invitation_scope = Invitation.objects.filter(pk=invitation_id).values("event_id", "guest_id").first()
                if not invitation_scope:
                    continue
                try:
                    with transaction.atomic():
                        if RSVPChangeLog.objects.filter(external_event_id=message_id).exists():
                            continue
                        # Match dispatch and NextSMS callbacks: event, guest,
                        # invitation, then the recorded outbound message.
                        event = Event.objects.select_for_update().filter(pk=invitation_scope["event_id"]).first()
                        if not event:
                            continue
                        event = refresh_event_lifecycle(event, locked=True)
                        lifecycle_error = event_lifecycle_error(event, active_required=True)
                        if lifecycle_error:
                            return JsonResponse(lifecycle_error, status=400)
                        today = timezone.now().astimezone(EVENT_TIMEZONE).date()
                        if event.event_date < today or (event.rsvp_deadline and event.rsvp_deadline < today):
                            logger.warning("WhatsApp RSVP ignored for sender %s: response window closed", masked_sender)
                            continue
                        guest = Guest.objects.select_for_update().filter(pk=invitation_scope["guest_id"], event=event).first()
                        if not guest:
                            continue
                        invitation = Invitation.objects.select_for_update(of=("self",)).filter(
                            pk=invitation_id, event=event, guest=guest,
                        ).first()
                        if not invitation:
                            continue
                        from .sms import SMSError, normalize_phone
                        try:
                            canonical_sender = normalize_phone(sender)
                            expected_sender = normalize_phone(invitation.guest_phone or guest.phone)
                        except SMSError:
                            continue
                        if canonical_sender != expected_sender:
                            continue
                        notifications = NotificationLog.objects.select_for_update(of=("self",)).filter(
                            invitation=invitation, event=event, guest=guest, channel="whatsapp",
                        ).order_by("-created_at", "-pk")
                        context = message.get("context")
                        if isinstance(context, dict) and context.get("id") is not None:
                            context_id = context["id"]
                            if (
                                not isinstance(context_id, str) or not context_id
                                or len(context_id) > 255 or not context_id.isascii() or not context_id.isprintable()
                            ):
                                continue
                            notifications = notifications.filter(provider_message_id=context_id)
                        matching_send = False
                        for notification in notifications:
                            try:
                                matching_send = normalize_phone(notification.recipient) == canonical_sender
                            except SMSError:
                                continue
                            if matching_send:
                                break
                        if not matching_send:
                            logger.warning("WhatsApp RSVP ignored for sender %s: matching send unavailable", masked_sender)
                            continue
                        if guest.rsvp_status == next_status:
                            continue
                        old_status = guest.rsvp_status
                        now = timezone.now()
                        Guest.objects.filter(pk=guest.pk).update(
                            rsvp_status=next_status,
                            rsvp_source=Guest.RSVPSource.WHATSAPP,
                            rsvp_updated_at=now,
                            rsvp_date=now,
                        )
                        Invitation.objects.filter(pk=invitation.pk).update(
                            rsvp_status=next_status,
                            rsvp_source=Guest.RSVPSource.WHATSAPP,
                            rsvp_updated_at=now,
                        )
                        RSVPChangeLog.objects.create(
                            guest=guest,
                            invitation=invitation,
                            old_status=old_status,
                            new_status=next_status,
                            source=Guest.RSVPSource.WHATSAPP,
                            external_event_id=message_id,
                        )
                    if settings.WHATSAPP_SEND_RSVP_CONFIRMATION:
                        try:
                            send_rsvp_confirmation(sender)
                        except Exception:
                            logger.warning("WhatsApp RSVP confirmation failed for sender %s", masked_sender)
                except IntegrityError:
                    # A concurrent retry with the same Meta message ID is already recorded.
                    continue
    return JsonResponse({"received": True})


def event_capacity_response(kind, current_count, requested_count):
    limit = MAX_EVENT_CARDS
    remaining_count = max(limit - current_count, 0)
    return Response({
        "detail": (f"An event can have at most {limit} {kind}s. "
                   f"This event has {current_count}; {remaining_count} slots remain."),
        "code": f"event_{kind}_limit_exceeded",
        "limit": limit,
        "current_count": current_count,
        "requested_count": requested_count,
        "remaining_count": remaining_count,
    }, status=status.HTTP_409_CONFLICT)


def event_scope(user, allow_usher=False):
    if is_system_admin(user):
        return Event.objects.all()
    if is_usher(user):
        return Event.objects.filter(ushers__user=user, ushers__status=Usher.Status.ACTIVE).distinct() if allow_usher else Event.objects.none()
    return Event.objects.filter(owner=user)


def with_event_statistics(queryset):
    def count_for(records, field="pk"):
        total = records.filter(event_id=OuterRef("pk")).order_by().values(
            "event_id",
        ).annotate(total=Count(field, distinct=True)).values("total")
        return Coalesce(Subquery(total, output_field=IntegerField()), Value(0))

    # Separate subqueries avoid multiplying guests, invitations and checkpoint
    # scans through joins, while keeping an event list to a single DB query.
    return queryset.select_related("aggregate_stats").annotate(
        guest_count=count_for(Guest.objects.all()),
        invitation_count=count_for(Invitation.objects.all()),
        sent_count=count_for(Invitation.objects.filter(status__in=["sent", "delivered"])),
        tested_count=count_for(Invitation.objects.filter(status="tested")),
        rsvp_count=count_for(Guest.objects.filter(rsvp_status=Guest.RSVPStatus.ACCEPTED)),
        checked_in_count=count_for(
            CheckIn.objects.filter(status=CheckIn.Status.CHECKED_IN), "guest_id",
        ),
        lifecycle_invited=count_for(Invitation.objects.filter(status__in=["sent", "delivered"])),
        lifecycle_accepted=count_for(Guest.objects.filter(rsvp_status=Guest.RSVPStatus.ACCEPTED)),
        lifecycle_declined=count_for(Guest.objects.filter(rsvp_status=Guest.RSVPStatus.DECLINED)),
        lifecycle_pending=count_for(Guest.objects.filter(rsvp_status=Guest.RSVPStatus.PENDING)),
        lifecycle_checked_in=count_for(
            CheckIn.objects.filter(status=CheckIn.Status.CHECKED_IN), "guest_id",
        ),
        lifecycle_no_show=count_for(
            Guest.objects.filter(rsvp_status=Guest.RSVPStatus.ACCEPTED).exclude(
                checkins__status=CheckIn.Status.CHECKED_IN,
            ),
        ),
    )


class EventListCreateView(generics.ListCreateAPIView):
    allow_usher_read = True
    serializer_class = EventSerializer
    permission_classes = [EventRolePermission]

    def get_queryset(self):
        queryset = event_scope(
            self.request.user, allow_usher=self.request.method in SAFE_METHODS,
        )
        event_status = self.request.query_params.get("status")
        if event_status:
            if event_status not in Event.Status.values:
                return queryset.none()
            queryset = queryset.filter(status=event_status)
        return with_event_statistics(queryset)

    def perform_create(self, serializer):
        serializer.save(
            owner=self.request.user
        )


class EventDetailView(generics.RetrieveUpdateDestroyAPIView):
    allow_usher_read = True
    serializer_class = EventSerializer
    permission_classes = [EventRolePermission]

    def get_queryset(self):
        return with_event_statistics(event_scope(
            self.request.user, allow_usher=self.request.method in SAFE_METHODS,
        ))

    def update(self, request, *args, **kwargs):
        event = refresh_event_lifecycle(self.get_object())
        error = event_lifecycle_error(event)
        if error:
            return Response(error, status=status.HTTP_400_BAD_REQUEST)
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        event = refresh_event_lifecycle(self.get_object())
        error = event_lifecycle_error(event)
        if error:
            return Response(error, status=status.HTTP_400_BAD_REQUEST)
        return super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        event = refresh_event_lifecycle(self.get_object())
        error = event_lifecycle_error(event)
        if error:
            return Response(error, status=status.HTTP_400_BAD_REQUEST)
        return super().destroy(request, *args, **kwargs)


class EventOwnedMixin:
    event_kwarg = "event_pk"

    def get_event(self):
        return generics.get_object_or_404(
            event_scope(self.request.user, allow_usher=(
                (self.request.method in SAFE_METHODS and getattr(self, "allow_usher_read", False)) or
                getattr(self, "allow_usher_checkin", False)
            )),
            pk=self.kwargs[self.event_kwarg],
        )


class GuestListCreateView(EventOwnedMixin, generics.ListCreateAPIView):
    allow_usher_read = True
    serializer_class = GuestSerializer
    permission_classes = [EventRolePermission]

    def get_queryset(self):
        return Guest.objects.filter(event=self.get_event())

    def perform_create(self, serializer):
        serializer.save(event=self.get_event())

    def create(self, request, *args, **kwargs):
        is_bulk = isinstance(request.data, list)
        if is_bulk and not request.data:
            self.get_event()
            return Response({"detail": "Select at least one guest to import.",
                             "code": "empty_guest_list"}, status=status.HTTP_400_BAD_REQUEST)
        requested_count = len(request.data) if is_bulk else 1
        with transaction.atomic():
            # Serialize concurrent imports/additions for duplicate detection.
            event = generics.get_object_or_404(
                event_scope(request.user).select_for_update(),
                pk=self.kwargs["event_pk"],
            )
            event = refresh_event_lifecycle(event, locked=True)
            lifecycle_error = event_lifecycle_error(event)
            if lifecycle_error:
                return Response(lifecycle_error, status=status.HTTP_400_BAD_REQUEST)
            serializer = self.get_serializer(data=request.data, many=is_bulk)
            if not serializer.is_valid():
                if not is_bulk:
                    raise ValidationError(serializer.errors)
                errors = serializer.errors
                # DRF 3.18 keys ListSerializer errors by record index; older
                # versions return an aligned list. Preserve row numbers in both.
                indexed_errors = errors.items() if isinstance(errors, dict) else enumerate(errors)
                row_errors = [{"row": int(index) + 1, "fields": fields}
                              for index, fields in indexed_errors if fields and str(index).isdigit()]
                return Response({
                    "detail": "Some guest rows are invalid. Nothing was imported.",
                    "code": "invalid_guest_rows",
                    "errors": row_errors or [{"row": None, "fields": errors}],
                }, status=status.HTTP_400_BAD_REQUEST)
            rows = serializer.validated_data if is_bulk else [serializer.validated_data]
            existing = set(Guest.objects.filter(
                event=event, full_name__in=[row["full_name"] for row in rows],
            ).values_list("full_name", "phone"))
            seen = {}
            duplicates = []
            for index, row in enumerate(rows):
                key = (row["full_name"], row.get("phone", ""))
                if key in existing or key in seen:
                    message = ("This guest already exists in this event." if key in existing else
                               f"This guest duplicates record {seen[key]} (same name and phone).")
                    duplicates.append({"row": index + 1,
                                       "fields": {"non_field_errors": [message]}})
                seen.setdefault(key, index + 1)
            if duplicates:
                return Response({
                    "detail": "Some guest rows are duplicates. Nothing was imported.",
                    "code": "invalid_guest_rows" if is_bulk else "duplicate_guest",
                    "errors": duplicates,
                }, status=status.HTTP_400_BAD_REQUEST if is_bulk else status.HTTP_409_CONFLICT)
            try:
                with transaction.atomic():
                    if is_bulk:
                        serializer.instance = Guest.objects.bulk_create([
                            Guest(event=event, **row) for row in rows
                        ])
                    else:
                        serializer.save(event=event)
            except IntegrityError:
                return Response({
                    "detail": "A guest with the same name and phone already exists. Nothing was imported.",
                    "code": "duplicate_guest",
                }, status=status.HTTP_409_CONFLICT)
            return Response(serializer.data, status=status.HTTP_201_CREATED)


class GuestDetailView(EventOwnedMixin, generics.RetrieveUpdateDestroyAPIView):
    allow_usher_read = True
    serializer_class = GuestSerializer
    permission_classes = [EventRolePermission]

    def get_queryset(self):
        return Guest.objects.filter(event=self.get_event())

    def update(self, request, *args, **kwargs):
        lifecycle_error = event_lifecycle_error(refresh_event_lifecycle(self.get_event()))
        if lifecycle_error:
            return Response(lifecycle_error, status=status.HTTP_400_BAD_REQUEST)
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        return self.update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        lifecycle_error = event_lifecycle_error(refresh_event_lifecycle(self.get_event()))
        if lifecycle_error:
            return Response(lifecycle_error, status=status.HTTP_400_BAD_REQUEST)
        return super().destroy(request, *args, **kwargs)


class GuestRSVPView(EventOwnedMixin, APIView):
    """Manual RSVP updates are owner-only; ushers cannot change guest answers."""
    permission_classes = [EventRolePermission]

    def patch(self, request, *args, **kwargs):
        event = refresh_event_lifecycle(self.get_event())
        lifecycle_error = event_lifecycle_error(event, active_required=True)
        if lifecycle_error:
            return Response(lifecycle_error, status=status.HTTP_400_BAD_REQUEST)
        if event.owner_id != request.user.id:
            raise PermissionDenied("Ni mmiliki wa tukio pekee anayeweza kubadilisha RSVP.")
        new_status = request.data.get("rsvp_status")
        allowed = {choice for choice, _label in Guest.RSVPStatus.choices}
        if new_status not in allowed:
            return Response({"rsvp_status": ["Choose Pending, Accepted, or Declined."]}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            guest = generics.get_object_or_404(
                Guest.objects.select_for_update().filter(event=event),
                pk=self.kwargs["pk"],
            )
            old_status = guest.rsvp_status
            now = timezone.now()
            guest.rsvp_status = new_status
            guest.rsvp_source = Guest.RSVPSource.MANUAL
            guest.rsvp_updated_at = now
            guest.rsvp_date = now if new_status != Guest.RSVPStatus.PENDING else None
            guest.save(update_fields=["rsvp_status", "rsvp_source", "rsvp_updated_at", "rsvp_date", "updated_at"])
            Invitation.objects.filter(event=event, guest=guest).update(
                rsvp_status=new_status,
                rsvp_source=Guest.RSVPSource.MANUAL,
                rsvp_updated_at=now,
            )
            if old_status != new_status:
                RSVPChangeLog.objects.create(
                    guest=guest,
                    invitation=Invitation.objects.filter(event=event, guest=guest).first(),
                    old_status=old_status,
                    new_status=new_status,
                    source=Guest.RSVPSource.MANUAL,
                    actor=request.user,
                )
        return Response(GuestSerializer(guest, context={"request": request}).data)


class CardTemplateGlobalListCreateView(generics.ListCreateAPIView):
    serializer_class = CardTemplateSerializer
    permission_classes = [EventRolePermission]

    def get_queryset(self):
        return CardTemplate.objects.all() if is_system_admin(self.request.user) else CardTemplate.objects.filter(owner=self.request.user)

    def perform_create(self, serializer):
        serializer.save(
            owner=self.request.user,
            event=None,
            is_custom=True,
        )


class CardTemplateListCreateView(EventOwnedMixin, generics.ListCreateAPIView):
    serializer_class = CardTemplateSerializer
    permission_classes = [EventRolePermission]

    def get_queryset(self):
        event = self.get_event()
        return CardTemplate.objects.filter(
            Q(event=event) | Q(event__isnull=True),
            owner=event.owner,
        )

    def perform_create(self, serializer):
        event = self.get_event()
        serializer.save(
            owner=event.owner,
            event=event,
            is_custom=True,
        )


class InvitationListCreateView(EventOwnedMixin, generics.ListCreateAPIView):
    allow_usher_read = True
    serializer_class = InvitationSerializer
    permission_classes = [EventRolePermission]

    def get_queryset(self):
        return Invitation.objects.filter(event=self.get_event()).prefetch_related("card_generation", "deliveries")

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["include_card_artifact"] = self.request.method != "GET"
        return context

    def get_serializer(self, *args, **kwargs):
        serializer = super().get_serializer(*args, **kwargs)
        event = self.get_event()
        serializer.context["event"] = event
        fields = serializer.child.fields if hasattr(serializer, "child") else serializer.fields
        fields["guest_id"].queryset = Guest.objects.filter(
            event=event,
        )
        return serializer

    def perform_create(self, serializer):
        serializer.save(event=self.get_event())

    def create(self, request, *args, **kwargs):
        records = request.data if isinstance(request.data, list) else [request.data]
        with transaction.atomic():
            event = generics.get_object_or_404(
                event_scope(request.user).select_for_update(),
                pk=self.kwargs["event_pk"],
            )
            event = refresh_event_lifecycle(event, locked=True)
            lifecycle_error = event_lifecycle_error(event)
            if lifecycle_error:
                return Response(lifecycle_error, status=status.HTTP_400_BAD_REQUEST)
            existing_guests = set(str(guest_id) for guest_id in
                                  Invitation.objects.filter(event=event).values_list("guest_id", flat=True))
            candidates = [record for record in records if not isinstance(record, dict)
                          or str(record.get("guest_id")) not in existing_guests]
            serializer = self.get_serializer(data=candidates, many=True)
            serializer.is_valid(raise_exception=True)
            rows = []
            seen_guests, seen_codes = set(), set()
            for row in serializer.validated_data:
                guest_id = row["guest"].pk
                if str(guest_id) in existing_guests or guest_id in seen_guests:
                    continue
                code = row["invitation_code"]
                if code in seen_codes:
                    raise ValidationError({"invitation_code": "Each card must have a unique card ID."})
                seen_guests.add(guest_id)
                seen_codes.add(code)
                rows.append(row)
            current_count = Invitation.objects.filter(event=event).count()
            if rows and current_count + len(rows) > MAX_EVENT_CARDS:
                return event_capacity_response("card", current_count, len(rows))
            try:
                with transaction.atomic():
                    created = bulk_create_invitations([
                        Invitation(event=event, **row) for row in rows
                    ])
                    if created:
                        event = activate_event_for_card(event, locked=True)
            except IntegrityError:
                return Response({
                    "detail": "A card with this guest or card ID already exists. Nothing was created.",
                    "code": "duplicate_card",
                }, status=status.HTTP_409_CONFLICT)
            prefetch_related_objects(created, "deliveries")
            output = self.get_serializer(created, many=True)
            return Response(output.data, status=status.HTTP_201_CREATED)


class InvitationGenerateView(EventOwnedMixin, APIView):
    permission_classes = [EventRolePermission]

    def post(self, request, *args, **kwargs):
        self.get_event()  # Return the same 404 for missing and unowned events.
        payload = CardGenerationSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        selection = payload.validated_data
        with transaction.atomic():
            # Serialize competing requests for this event, preserving one stable
            # card ID per guest even when users repeat or retry generation.
            event = event_scope(request.user).select_for_update().get(pk=self.kwargs["event_pk"])
            event = refresh_event_lifecycle(event, locked=True)
            lifecycle_error = event_lifecycle_error(event)
            if lifecycle_error:
                return Response(lifecycle_error, status=status.HTTP_400_BAD_REQUEST)
            templates = CardTemplate.objects.filter(event=event, owner=event.owner)
            if selection.get("template_id"):
                templates = templates.filter(pk=selection["template_id"])
            template = templates.first()
            if template is None:
                raise ValidationError({"template_id": "Save a design for this event before generating cards."})
            guests = Guest.objects.filter(event=event)
            if selection.get("all_guests"):
                guests = list(guests[:101])
                if len(guests) > 100:
                    raise ValidationError({"all_guests": "Generate at most 100 guests per request using guest_ids."})
            else:
                requested_ids = selection["guest_ids"]
                guests = list(guests.filter(pk__in=requested_ids))
                if len(guests) != len(requested_ids):
                    raise ValidationError({"guest_ids": "Every selected guest must belong to this event."})
            if not guests:
                raise ValidationError({"guest_ids": "Add and select guests before generating cards."})
            existing = {
                card.guest_id: card for card in Invitation.objects.filter(
                    event=event, guest_id__in=[guest.pk for guest in guests],
                ).prefetch_related("card_generation")
            }
            new_guests = [guest for guest in guests if guest.pk not in existing]
            current_count = Invitation.objects.filter(event=event).count()
            if new_guests and current_count + len(new_guests) > MAX_EVENT_CARDS:
                return event_capacity_response("card", current_count, len(new_guests))
            try:
                card_numbers = allocate_card_numbers(event, len(new_guests))
            except CardNumberCapacityError as exc:
                return Response({
                    "detail": str(exc),
                    "code": "event_card_number_limit_exceeded",
                }, status=status.HTTP_409_CONFLICT)
            if new_guests:
                event = activate_event_for_card(event, locked=True)
            generation = None
            if new_guests:
                event_data = dict(EventSerializer(event, context={"include_lifecycle_stats": False}).data)
                template_data = dict(CardTemplateSerializer(template).data)
                latest = CardGenerationSnapshot.objects.filter(
                    event=event, template=template,
                ).order_by("-pk").first()
                if latest and latest.event_data == event_data and latest.template_data == template_data:
                    generation = latest
                else:
                    generation = CardGenerationSnapshot.objects.create(
                        event=event, template=template,
                        event_data=event_data, template_data=template_data,
                    )
            pending_cards = []
            for guest, code in zip(new_guests, card_numbers):
                pending_cards.append(Invitation(
                    event=event, guest=guest,
                    guest_name=guest.full_name, guest_phone=guest.phone,
                    invitation_code=code, qr_data=new_card_code(),
                    template_id=str(template.pk),
                    channel="whatsapp", package="standard", status="draft",
                    rsvp_status=guest.rsvp_status,
                    rsvp_source=guest.rsvp_source,
                    rsvp_updated_at=guest.rsvp_updated_at,
                    customized_text=event.card_message,
                    card_generation=generation,
                    guest_snapshot={"id": guest.pk, "full_name": guest.full_name,
                                    "phone": guest.phone, "category": guest.category},
                ))
            created = {card.guest_id: card for card in bulk_create_invitations(pending_cards)}
            cards = [existing[guest.pk] if guest.pk in existing else created[guest.pk]
                     for guest in guests]
            # Generation prepares drafts without contacting or notifying guests.
            Guest.objects.filter(pk__in=[guest.pk for guest in new_guests]).update(
                invitation_status=Guest.InvitationStatus.DRAFT,
            )
        prefetch_related_objects(cards, "deliveries")
        return Response({
            "invitations": InvitationSerializer(
                cards, many=True, context={"include_card_artifact": False},
            ).data,
            "created_count": len(new_guests),
            "existing_count": len(existing),
        }, status=status.HTTP_201_CREATED if new_guests else status.HTTP_200_OK)


class InvitationDetailView(EventOwnedMixin, generics.RetrieveAPIView):
    allow_usher_read = True
    serializer_class = InvitationSerializer
    permission_classes = [EventRolePermission]

    def get_queryset(self):
        return Invitation.objects.filter(event=self.get_event()).select_related("card_generation").prefetch_related("deliveries")


class InvitationDispatchView(EventOwnedMixin, APIView):
    permission_classes = [EventRolePermission]

    def post(self, request, *args, **kwargs):
        event = refresh_event_lifecycle(self.get_event())
        lifecycle_error = event_lifecycle_error(event, active_required=True)
        if lifecycle_error:
            return Response(lifecycle_error, status=status.HTTP_400_BAD_REQUEST)
        from .dispatch import CHANNEL_GROUPS, dispatch_result
        from .invitation_email import validate_email_config
        from .sms import SMSError, validate_config, validate_sms_event
        from .whatsapp import validate_whatsapp_config

        ids = request.data.get("invitation_ids", [])
        channel = request.data.get("channel", "sms")
        if not isinstance(channel, str) or channel not in CHANNEL_GROUPS:
            return Response({"detail": "Choose SMS, WhatsApp, Email, SMS + WhatsApp, or All."}, status=400)
        if channel == "sms_whatsapp_email":
            channel = "all"
        if not isinstance(ids, list) or not ids or len(ids) > 5 or any(type(i) is not int for i in ids):
            return Response({"detail": "Chagua invitation_ids 1 hadi 5 kwa ombi."}, status=400)
        if channel != "sms" and len(set(ids)) > 1:
            return Response({"detail": "Send one card per request for WhatsApp, Email and combined channels."}, status=400)
        configuration_errors = {}
        for transport in CHANNEL_GROUPS[channel]:
            try:
                if transport == "sms":
                    validate_sms_event(event)
                    validate_config()
                elif transport == "whatsapp":
                    validate_whatsapp_config()
                else:
                    validate_email_config()
            except SMSError as exc:
                configuration_errors[transport] = str(exc)
        if len(CHANNEL_GROUPS[channel]) == 1 and configuration_errors:
            detail = configuration_errors[channel]
            return Response({"detail": detail}, status=400 if channel == "sms" and "NEXTSMS" not in detail else 503)
        invitations = list(Invitation.objects.filter(event=event, id__in=ids).select_related("guest", "card_generation"))
        if len(invitations) != len(set(ids)):
            return Response({"detail": "Baadhi ya mialiko haipo kwenye tukio hili."}, status=400)
        results = [dispatch_result(invitation, channel, configuration_errors) for invitation in invitations]
        return Response({"sent_count": sum(r["status"] == "sent" for r in results),
                         "partial_count": sum(r["status"] == "partial" for r in results),
                         "channel": channel, "results": results})


class ContributionListCreateView(EventOwnedMixin, generics.ListCreateAPIView):
    serializer_class = ContributionSerializer
    permission_classes = [EventRolePermission]

    def get_queryset(self):
        return Contribution.objects.filter(event=self.get_event())

    def get_serializer(self, *args, **kwargs):
        serializer = super().get_serializer(*args, **kwargs)
        event = self.get_event()
        fields = serializer.child.fields if hasattr(serializer, "child") else serializer.fields
        fields["guest_id"].queryset = Guest.objects.filter(event=event)
        return serializer

    def perform_create(self, serializer):
        serializer.save(event=self.get_event())


class UsherListCreateView(EventOwnedMixin, generics.ListCreateAPIView):
    serializer_class = UsherSerializer
    permission_classes = [EventRolePermission]

    def get_queryset(self):
        return Usher.objects.filter(event=self.get_event())

    def perform_create(self, serializer):
        event = self.get_event()
        serializer.save(event=event, host=event.owner)


class UsherInviteView(APIView):
    """Issue a short-lived, single-use link for an existing usher account."""
    permission_classes = [EventRolePermission]

    def post(self, request, event_pk, usher_pk):
        event = generics.get_object_or_404(event_scope(request.user), pk=event_pk)
        if is_usher(request.user):
            raise PermissionDenied("Only the event organizer can manage usher invitations.")
        with transaction.atomic():
            usher = generics.get_object_or_404(
                Usher.objects.select_for_update(), pk=usher_pk, event=event,
            )
            if usher.status != Usher.Status.ACTIVE or usher.revoked_at:
                return Response({"detail": "This usher assignment is inactive."}, status=status.HTTP_400_BAD_REQUEST)
            raw_token = secrets.token_urlsafe(32)
            usher.invitation_token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
            usher.invitation_expires_at = timezone.now() + timedelta(days=7)
            usher.invitation_used_at = None
            usher.save(update_fields=["invitation_token_hash", "invitation_expires_at", "invitation_used_at", "updated_at"])
        return Response({
            "invite_url": f"{settings.FRONTEND_BASE_URL}/usher/invite/{raw_token}",
            "expires_at": usher.invitation_expires_at,
        }, status=status.HTTP_201_CREATED)


class UsherInviteActivateView(APIView):
    permission_classes = []

    def post(self, request):
        token = request.data.get("token", "")
        if not isinstance(token, str) or len(token) > 128:
            return Response({"detail": "Invalid or expired usher invitation."}, status=status.HTTP_400_BAD_REQUEST)
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        with transaction.atomic():
            usher = Usher.objects.select_for_update().filter(invitation_token_hash=token_hash).first()
            if (not usher or usher.invitation_used_at or usher.revoked_at or
                    usher.status != Usher.Status.ACTIVE or not usher.invitation_expires_at or
                    usher.invitation_expires_at <= timezone.now()):
                return Response({"detail": "Invalid or expired usher invitation."}, status=status.HTTP_400_BAD_REQUEST)
            user = usher.user
            if user is None:
                from accounts_app.models import User
                identity = secrets.token_hex(12)
                user = User.objects.create_user(
                    email=f"usher-{usher.pk}-{identity}@usher.apexkadi.invalid",
                    full_name=usher.usher_name,
                    phone_number=f"u{identity[:18]}",
                    password=secrets.token_urlsafe(32),
                )
                user.role = User.Role.USHER
                user.email_verified_at = timezone.now()
                user.phone_verified_at = timezone.now()
                user.save(update_fields=["role", "email_verified_at", "phone_verified_at"])
                usher.user = user
            usher.invitation_used_at = timezone.now()
            usher.invitation_token_hash = ""
            usher.save(update_fields=["user", "invitation_used_at", "invitation_token_hash", "updated_at"])
            from accounts_app.authentication import session_tokens
            tokens = session_tokens(user)
        return Response({
            **tokens,
            "event_id": usher.event_id,
            "event_title": usher.event.title,
            "usher_name": usher.usher_name,
        })


class UsherRevokeView(APIView):
    permission_classes = [EventRolePermission]

    def post(self, request, event_pk, usher_pk):
        event = generics.get_object_or_404(event_scope(request.user), pk=event_pk)
        if is_usher(request.user):
            raise PermissionDenied("Only the event organizer can manage ushers.")
        usher = generics.get_object_or_404(Usher, pk=usher_pk, event=event)
        usher.status = Usher.Status.DISABLED
        usher.revoked_at = timezone.now()
        usher.invitation_token_hash = ""
        usher.save(update_fields=["status", "revoked_at", "invitation_token_hash", "updated_at"])
        return Response({"status": usher.status})


class CheckInListCreateView(EventOwnedMixin, generics.ListCreateAPIView):
    allow_usher_checkin = True
    allow_usher_read = True
    serializer_class = CheckInSerializer
    permission_classes = [EventRolePermission]

    def get_queryset(self):
        return CheckIn.objects.filter(event=self.get_event())

    def get_serializer(self, *args, **kwargs):
        serializer = super().get_serializer(*args, **kwargs)
        event = self.get_event()
        fields = serializer.child.fields if hasattr(serializer, "child") else serializer.fields
        fields["invitation_id"].queryset = Invitation.objects.filter(
            event=event,
        )
        fields["guest_id"].queryset = Guest.objects.filter(event=event)
        ushers = Usher.objects.filter(event=event)
        if is_usher(self.request.user):
            ushers = ushers.filter(user=self.request.user, status=Usher.Status.ACTIVE)
        fields["usher_id"].queryset = ushers
        return serializer

    def perform_create(self, serializer):
        event = self.get_event()
        invitation = serializer.validated_data["invitation"]
        values = {"event": event, "guest": invitation.guest}
        if is_usher(self.request.user):
            assignments = Usher.objects.select_for_update().filter(event=event, user=self.request.user, status=Usher.Status.ACTIVE)
            selected = serializer.validated_data.get("usher")
            if selected:
                assignments = assignments.filter(pk=selected.pk)
            checkpoint = serializer.validated_data["checkpoint"]
            assignment = next((item for item in assignments if isinstance(item.checkpoints, list) and checkpoint in item.checkpoints), None)
            if assignment is None:
                raise PermissionDenied("You are not assigned to this checkpoint.")
            values["usher"] = assignment
        serializer.save(**values)

    def create(self, request, *args, **kwargs):
        event = refresh_event_lifecycle(self.get_event())
        lifecycle_error = event_lifecycle_error(event, active_required=True)
        if lifecycle_error:
            return Response(lifecycle_error, status=status.HTTP_400_BAD_REQUEST)
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            with transaction.atomic():
                event = Event.objects.select_for_update().get(pk=event.pk)
                event = refresh_event_lifecycle(event, locked=True)
                lifecycle_error = event_lifecycle_error(event, active_required=True)
                if lifecycle_error:
                    return Response(lifecycle_error, status=status.HTTP_400_BAD_REQUEST)
                self.perform_create(serializer)
        except IntegrityError:
            return Response(
                {
                    "detail": (
                        "This invitation has already been checked in at this checkpoint."
                    )
                },
                status=status.HTTP_409_CONFLICT,
            )

        return Response(serializer.data, status=status.HTTP_201_CREATED)


class NotificationLogListView(EventOwnedMixin, generics.ListAPIView):
    serializer_class = NotificationLogSerializer
    permission_classes = [EventRolePermission]

    def get_queryset(self):
        return NotificationLog.objects.filter(event=self.get_event())


class WalletTransactionListCreateView(generics.ListCreateAPIView):
    serializer_class = WalletTransactionSerializer
    permission_classes = [EventRolePermission]

    def get_queryset(self):
        return WalletTransaction.objects.all() if is_system_admin(self.request.user) else WalletTransaction.objects.filter(owner=self.request.user)

    def get_serializer(self, *args, **kwargs):
        serializer = super().get_serializer(*args, **kwargs)
        fields = serializer.child.fields if hasattr(serializer, "child") else serializer.fields
        fields["event"].queryset = event_scope(self.request.user)
        return serializer

    def perform_create(self, serializer):
        event = serializer.validated_data.get("event")
        serializer.save(owner=event.owner if event else self.request.user)


class AuditLogListCreateView(generics.ListCreateAPIView):
    serializer_class = AuditLogSerializer
    permission_classes = [EventRolePermission]

    def get_queryset(self):
        return AuditLog.objects.all() if is_system_admin(self.request.user) else AuditLog.objects.filter(actor=self.request.user)

    def perform_create(self, serializer):
        serializer.save(
            actor=self.request.user,
            ip_address=self.request.META.get("REMOTE_ADDR"),
            user_agent=self.request.META.get("HTTP_USER_AGENT", ""),
        )
