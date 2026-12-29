import re

from rest_framework import serializers

from .card_generation import card_snapshot, qr_svg, render_card_svg, svg_data_url
from .models import (
    AuditLog,
    CardTemplate,
    CheckIn,
    Contribution,
    Event,
    Guest,
    Invitation,
    NotificationLog,
    Usher,
    WalletTransaction,
)


HEX_COLOR_PATTERN = re.compile(r"^#[0-9A-Fa-f]{6}$")


class EventSerializer(serializers.ModelSerializer):
    # These are annotated by the event endpoints. Defaults also allow this
    # serializer to build immutable card snapshots from an ordinary Event.
    guest_count = serializers.IntegerField(read_only=True, default=0)
    invitation_count = serializers.IntegerField(read_only=True, default=0)
    sent_count = serializers.IntegerField(read_only=True, default=0)
    tested_count = serializers.IntegerField(read_only=True, default=0)
    rsvp_count = serializers.IntegerField(read_only=True, default=0)
    checked_in_count = serializers.IntegerField(read_only=True, default=0)
    completed_at = serializers.DateTimeField(read_only=True, allow_null=True)
    invited = serializers.SerializerMethodField()
    accepted = serializers.SerializerMethodField()
    declined = serializers.SerializerMethodField()
    pending = serializers.SerializerMethodField()
    checked_in = serializers.SerializerMethodField()
    no_show = serializers.SerializerMethodField()

    class Meta:
        model = Event
        fields = [
            "id",
            "title",
            "event_type",
            "host_family_name",
            "event_date",
            "event_time",
            "venue",
            "rsvp_deadline",
            "rsvp_reply_phone",
            "card_message",
            "dress_code_colors",
            "dress_code_text",
            "description",
            "status",
            "completed_at",
            "invited",
            "accepted",
            "declined",
            "pending",
            "checked_in",
            "no_show",
            "guest_count",
            "invitation_count",
            "sent_count",
            "tested_count",
            "rsvp_count",
            "checked_in_count",
            "created_at",
            "updated_at",
        ]

        read_only_fields = [
            "id",
            "status",
            "completed_at",
            "created_at",
            "updated_at",
        ]

    def _lifecycle_count(self, obj, name):
        if self.context.get("include_lifecycle_stats") is False:
            return 0
        if name == "no_show" and obj.status != Event.Status.COMPLETED:
            return 0
        try:
            aggregate = obj.aggregate_stats
        except AttributeError:
            aggregate = None
        if aggregate is not None:
            return getattr(aggregate, name)
        return getattr(obj, f"lifecycle_{name}", 0)

    def get_invited(self, obj):
        return self._lifecycle_count(obj, "invited")

    def get_accepted(self, obj):
        return self._lifecycle_count(obj, "accepted")

    def get_declined(self, obj):
        return self._lifecycle_count(obj, "declined")

    def get_pending(self, obj):
        return self._lifecycle_count(obj, "pending")

    def get_checked_in(self, obj):
        return self._lifecycle_count(obj, "checked_in")

    def get_no_show(self, obj):
        return self._lifecycle_count(obj, "no_show")

    def validate_dress_code_colors(self, value):
        if not isinstance(value, list):
            raise serializers.ValidationError(
                "Dress code colors must be a list of Hex colors."
            )

        for color in value:
            if not isinstance(color, str):
                raise serializers.ValidationError(
                    "Each dress code color must be a Hex color string."
                )

            if not HEX_COLOR_PATTERN.fullmatch(color):
                raise serializers.ValidationError(
                    f"Invalid Hex color: {color}. "
                    "Use the format #RRGGBB."
                )

        return value

    def validate(self, attrs):
        event_date = attrs.get("event_date")
        rsvp_deadline = attrs.get("rsvp_deadline")

        if event_date and rsvp_deadline:
            if rsvp_deadline > event_date:
                raise serializers.ValidationError({
                    "rsvp_deadline": (
                        "RSVP deadline cannot be after the event date."
                    )
                })

        return attrs


class GuestSerializer(serializers.ModelSerializer):
    # The name/phone uniqueness constraint makes DRF infer phone as required.
    # Guests may legitimately omit it; the stored empty string still participates
    # in the existing per-event duplicate constraint.
    phone = serializers.CharField(max_length=30, allow_blank=True, required=False, default="")
    invitation_channel = serializers.SerializerMethodField()

    def get_invitation_channel(self, guest):
        return guest.invitations.order_by("-created_at").values_list("channel", flat=True).first()

    def get_fields(self):
        fields = super().get_fields()
        from accounts_app.permissions import is_usher
        request = self.context.get("request")
        if request and is_usher(request.user):
            for name in ("phone", "email", "contribution_status", "notes"):
                fields.pop(name, None)
        return fields

    class Meta:
        model = Guest
        fields = [
            "id",
            "event",
            "full_name",
            "phone",
            "email",
            "category",
            "invitation_status",
            "rsvp_status",
            "rsvp_source",
            "rsvp_updated_at",
            "invitation_channel",
            "rsvp_date",
            "contribution_status",
            "notes",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "event",
            "created_at",
            "updated_at",
            "rsvp_status",
            "rsvp_source",
            "rsvp_updated_at",
            "invitation_channel",
        ]


class CardTemplateSerializer(serializers.ModelSerializer):

    class Meta:
        model = CardTemplate
        fields = [
            "id",
            "event",
            "name",
            "category",
            "style",
            "primary_color",
            "accent_color",
            "background_color",
            "text_color",
            "font_family",
            "layout",
            "image_data_url",
            "is_premium",
            "is_custom",
            "description",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "event",
            "is_premium",
            "is_custom",
            "created_at",
            "updated_at",
        ]

    def validate_image_data_url(self, value):
        if not value:
            return value

        allowed_prefixes = (
            "data:image/png;base64,",
            "data:image/jpeg;base64,",
            "data:image/webp;base64,",
        )

        if not value.startswith(allowed_prefixes):
            raise serializers.ValidationError(
                "Upload a PNG, JPG, or WEBP image."
            )

        if len(value) > 2_800_000:
            raise serializers.ValidationError(
                "Template image must be 2 MB or smaller."
            )

        return value


class InvitationSerializer(serializers.ModelSerializer):
    delivery_statuses = serializers.SerializerMethodField()
    invitation_code = serializers.RegexField(
        regex=r"\A[0-9]{4}\Z", min_length=4, max_length=4,
        error_messages={"invalid": "Card number must contain exactly four digits."},
    )
    card_snapshot = serializers.SerializerMethodField()
    qr_svg = serializers.SerializerMethodField()
    qr_image_data_url = serializers.SerializerMethodField()
    card_svg = serializers.SerializerMethodField()
    has_card_artifact = serializers.SerializerMethodField()
    guest_id = serializers.PrimaryKeyRelatedField(
        source="guest",
        queryset=Guest.objects.all(),
    )

    def get_fields(self):
        fields = super().get_fields()
        from accounts_app.permissions import is_usher
        request = self.context.get("request")
        if request and is_usher(request.user):
            for name in ("guest_phone", "package", "customized_text", "card_snapshot", "card_svg", "qr_svg", "qr_image_data_url"):
                fields.pop(name, None)
        return fields

    class Meta:
        model = Invitation
        fields = [
            "id",
            "event",
            "guest_id",
            "guest_name",
            "guest_phone",
            "invitation_code",
            "qr_data",
            "template_id",
            "channel",
            "package",
            "status",
            "delivery_statuses",
            "rsvp_status",
            "rsvp_source",
            "rsvp_updated_at",
            "customized_text",
            "card_snapshot",
            "qr_svg",
            "qr_image_data_url",
            "card_svg",
            "has_card_artifact",
            "created_at",
            "updated_at",
        ]

        read_only_fields = ["id", "event", "created_at", "updated_at", "rsvp_status", "rsvp_source", "rsvp_updated_at"]

    def validate_invitation_code(self, value):
        event = self.context.get("event")
        if event is not None:
            duplicates = Invitation.objects.filter(event=event, invitation_code=value)
            if self.instance is not None:
                duplicates = duplicates.exclude(pk=self.instance.pk)
            if duplicates.exists():
                raise serializers.ValidationError("This card number already exists in this event.")
        return value

    def get_card_snapshot(self, obj):
        snapshot = card_snapshot(obj)
        if snapshot and not self.context.get("include_card_artifact", True):
            design = snapshot["template"]
            snapshot = {**snapshot, "template": {
                **design, "image_data_url": "",
                "image_data_url_available": bool(design.get("image_data_url")),
            }}
        return snapshot

    def get_qr_svg(self, obj):
        return qr_svg(obj.qr_data) if self.context.get("include_card_artifact", True) else ""

    def get_qr_image_data_url(self, obj):
        return svg_data_url(qr_svg(obj.qr_data)) if obj.qr_data and self.context.get("include_card_artifact", True) else ""

    def get_card_svg(self, obj):
        return render_card_svg(obj) if self.context.get("include_card_artifact", True) else ""

    def get_has_card_artifact(self, obj):
        return bool(obj.card_generation_id)

    def get_delivery_statuses(self, obj):
        return {delivery.channel: delivery.status for delivery in obj.deliveries.all()}


class CardGenerationSerializer(serializers.Serializer):
    guest_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        min_length=1, max_length=100, required=False,
    )
    all_guests = serializers.BooleanField(default=False)
    template_id = serializers.IntegerField(min_value=1, required=False)

    def validate(self, attrs):
        if bool(attrs.get("guest_ids")) == attrs.get("all_guests", False):
            raise serializers.ValidationError(
                "Provide guest_ids or all_guests=true, but not both."
            )
        guest_ids = attrs.get("guest_ids", [])
        if len(set(guest_ids)) != len(guest_ids):
            raise serializers.ValidationError({"guest_ids": "Select each guest only once."})
        return attrs


class ContributionSerializer(serializers.ModelSerializer):
    guest_id = serializers.PrimaryKeyRelatedField(
        source="guest",
        queryset=Guest.objects.all(),
        allow_null=True,
        required=False,
    )

    class Meta:
        model = Contribution
        fields = [
            "id",
            "event",
            "guest_id",
            "guest_name",
            "amount",
            "contribution_type",
            "card_type",
            "status",
            "reference",
            "received_date",
            "notes",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "event", "created_at", "updated_at"]


class UsherSerializer(serializers.ModelSerializer):
    from accounts_app.models import User
    user_id = serializers.PrimaryKeyRelatedField(source="user", queryset=User.objects.filter(role="usher", is_active=True), required=False, allow_null=True)

    def validate_checkpoints(self, value):
        if not isinstance(value, list) or len(value) > 20:
            raise serializers.ValidationError("Select a list of at most 20 checkpoints.")
        if any(not isinstance(item, str) or not item.strip() or len(item.strip()) > 80 for item in value):
            raise serializers.ValidationError("Each checkpoint must be a non-empty name of at most 80 characters.")
        return list(dict.fromkeys(item.strip() for item in value))

    def validate(self, attrs):
        from accounts_app.models import User
        from django.db.models import Q
        from .sms import normalize_phone, SMSError
        matches = Q(pk__in=[])
        if attrs.get("usher_email"):
            matches |= Q(email__iexact=attrs["usher_email"])
        if attrs.get("usher_phone"):
            try:
                phone = normalize_phone(attrs["usher_phone"])
                matches |= Q(phone_number__in=[phone, "+" + phone, "00" + phone, "0" + phone[3:]])
            except SMSError:
                pass
        candidates = list(User.objects.filter(matches, role=User.Role.USHER, is_active=True)[:2])
        selected = attrs.get("user")
        if len(candidates) > 1 or (selected and candidates and selected != candidates[0]):
            raise serializers.ValidationError("Usher contacts must identify one registered usher account.")
        if not selected and candidates:
            attrs["user"] = candidates[0]
        return attrs

    class Meta:
        model = Usher
        fields = [
            "id",
            "user_id",
            "event",
            "usher_name",
            "usher_email",
            "usher_phone",
            "checkpoints",
            "access_code",
            "status",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "event",
            "access_code",
            "created_at",
            "updated_at",
        ]


class CheckInSerializer(serializers.ModelSerializer):
    invitation_id = serializers.PrimaryKeyRelatedField(
        source="invitation",
        queryset=Invitation.objects.all(),
    )
    guest_id = serializers.PrimaryKeyRelatedField(
        source="guest",
        queryset=Guest.objects.all(),
        required=False,
    )
    usher_id = serializers.PrimaryKeyRelatedField(
        source="usher",
        queryset=Usher.objects.all(),
        allow_null=True,
        required=False,
    )

    class Meta:
        model = CheckIn
        fields = [
            "id",
            "event",
            "invitation_id",
            "guest_id",
            "usher_id",
            "guest_name",
            "usher_name",
            "checkpoint",
            "status",
            "timestamp",
            "device_id",
            "synced_at",
        ]
        read_only_fields = [
            "id",
            "event",
            "guest_name",
            "usher_name",
            "timestamp",
        ]


class NotificationLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = NotificationLog
        fields = [
            "id",
            "invitation",
            "event",
            "guest",
            "channel",
            "status",
            "recipient",
            "message",
            "provider_message_id",
            "error",
            "created_at",
        ]
        read_only_fields = ["id", "event", "created_at"]


class WalletTransactionSerializer(serializers.ModelSerializer):
    class Meta:
        model = WalletTransaction
        fields = [
            "id",
            "event",
            "direction",
            "amount",
            "provider",
            "gateway_reference",
            "status",
            "description",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]


class AuditLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = AuditLog
        fields = [
            "id",
            "action",
            "entity_type",
            "entity_id",
            "details",
            "severity",
            "ip_address",
            "user_agent",
            "created_at",
        ]
        read_only_fields = [
            "id",
            "ip_address",
            "user_agent",
            "created_at",
        ]
