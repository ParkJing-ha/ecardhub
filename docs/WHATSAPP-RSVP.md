# WhatsApp invitation RSVP setup

The backend posts approved invitation templates to WhatsApp Cloud API. Configure
the values below in the private backend environment and register
`https://<public-host>/api/whatsapp/webhook/` in Meta with the same verify token.

- `WHATSAPP_ACCESS_TOKEN`: Meta system-user access token.
- `WHATSAPP_PHONE_NUMBER_ID`: WhatsApp Business phone number ID.
- `WHATSAPP_API_VERSION`: Graph API version, for example `v22.0`.
- `WHATSAPP_TEMPLATE_NAME` and `WHATSAPP_TEMPLATE_LANGUAGE`: approved template
  name and language code.
- `WHATSAPP_WEBHOOK_VERIFY_TOKEN`: secret used for the GET verification
  challenge.
- `WHATSAPP_APP_SECRET`: Meta app secret used to verify POST signatures.
- `WHATSAPP_SEND_RSVP_CONFIRMATION`: optional confirmation text, disabled by
  default.

The configured approved template must accept ten body text parameters in this
order: guest name, event title, host/family, event date, event time, venue,
RSVP phone, RSVP deadline, card ID, and dress code. It must define exactly two
quick-reply buttons in this order: **Nitahudhuria** and **Sitaweza kuhudhuria**.
The backend supplies the button payloads `RSVP_YES|<invitation_id>` and
`RSVP_NO|<invitation_id>` when it sends the template.

The manual RSVP API is `PATCH /api/events/<event_id>/guests/<guest_id>/rsvp/`
with `{"rsvp_status":"pending|accepted|declined"}`. Only the event owner can
use it. Webhook updates are signature-verified and stored with an RSVP audit
entry; deleting a guest cascades its RSVP history for the existing privacy
cleanup policy.
