# NextSMS invitation SMS

Uses NextSMS v2 single-destination API, based on the supplied Messaging Service API V2
documentation: https://documenter.getpostman.com/view/1679195/2sAYkDP1XN.
Bearer authentication is preferred; username/password Basic Auth is also supported.
Test mode returns dummy data only: it is free and does not deliver SMS to the phone.

Set backend environment variables (root `.env` for development, `.env.production`
for production):

```
NEXTSMS_BASE_URL=https://messaging-service.co.tz
NEXTSMS_ACCESS_TOKEN=your-api-token
# Optional fallback if no token is set:
NEXTSMS_USERNAME=
NEXTSMS_PASSWORD=
NEXTSMS_SENDER_ID=your-approved-sender
NEXTSMS_TEST_MODE=true
```

Never commit real credentials. Apply migrations and recreate the backend container:

```
docker compose exec backend python manage.py migrate
docker compose up -d --force-recreate backend
```

Production uses `docker compose --env-file .env.production -f docker-compose.production.yml`
instead. Run migrations with that configuration before sending.

Set the event RSVP reply phone, generate invitations, then choose SMS in Send Invites.
Missing, null or whitespace-only venue/RSVP values are rejected before sending.
Messages follow the requested multiline invitation format: heading with event type,
event title and host, date, time (24-hour), venue, RSVP number/deadline, Card ID
(`invitation_code`, a four-digit number unique within the event, preserving leading
zeros), optional dress-code colour names (`dress_code_text`, up to 120
characters), the instruction to bring the SMS for verification, and "Karibu sana!".
Optional fields are omitted when absent. Each field's internal whitespace is
collapsed; line breaks between labels are retained. SMS does not support bold,
so Markdown asterisks are not sent. Hex colour codes and card attachments are excluded.
The earlier single-line trial reached the phone; delivery of this new multiline
format has not yet been verified. The cause of earlier non-delivery is unconfirmed.
No links are generated; explicit HTTP/www links in free text are rejected.
Before dispatch, GSM-7 messages are estimated at 160 units for a single segment,
153 per concatenated segment; extension characters consume two units. Unicode
messages use UTF-16 unit counts (70 single / 67 concatenated), with supplementary
characters such as emoji consuming two units. Pairs are not split across segments.
These are standard estimates; provider routing/billing may differ.

`NEXTSMS_MAX_SEGMENTS=3` is the default per-message ceiling. Messages exceeding it
are rejected before claiming the invitation or calling NextSMS, with an error
showing encoding and estimated segments. Set a positive integer in the backend
environment to change the ceiling. Content is never silently truncated or stripped.
Unicode itself does not prove why an earlier SMS failed to reach a phone.
See https://www.twilio.com/docs/glossary/what-sms-character-limit for standard limits.

The browser sends sequential batches of five. The authenticated dispatch endpoint
accepts up to five integer invitation IDs belonging to the event owner.
SMS, WhatsApp, Email, SMS + WhatsApp and All are supported. All means all three
transports, with independent per-channel delivery records. WhatsApp sends the
generated card image with two RSVP buttons using its approved template and connected account; see
[WHATSAPP-RSVP.md](WHATSAPP-RSVP.md) for template, callback and deployment setup.
The browser dispatches WhatsApp, email and combined modes one card at a time.
Email attaches the generated PNG through the configured SMTP service. A retry
only sends missing/failed/tested channels; sent/sending/unknown channels stay
blocked to avoid duplicates. Unsupported modes return 400.

`tested` means test API acceptance; it does not mark the guest sent. After account
verification, set `NEXTSMS_TEST_MODE=false` and recreate the backend for live sending.
When `DJANGO_PRODUCTION=true`, test mode is blocked: dispatch returns HTTP 503
before contacting NextSMS or updating invitation/log records. Development test
requests remain `tested`, with `sent_count=0`, and never mark the guest sent.
`sent` means provider acceptance, not confirmed handset delivery. Provider message IDs,
text, recipient and safe errors are stored in notification logs. Delivery-report syncing
and background queue processing are not implemented in this initial integration.

Sent/sending/unknown invitations are skipped to prevent duplicate charges. A timeout,
malformed response or server error is treated as unknown with no automatic retry.
HTTP protocol errors, including bad status lines and incomplete response bodies,
are also treated as unknown, so a second dispatch cannot accidentally resend them.
Check the NextSMS dashboard before manually resolving unknown or stuck sending states;
a request may have succeeded remotely even if the application could not record it.
