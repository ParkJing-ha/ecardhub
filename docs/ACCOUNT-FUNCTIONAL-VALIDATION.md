# Account functional requirements validation

Validated on 6 November 2026 (Africa/Dar_es_Salaam).

Final result: **129 tests passed** on PostgreSQL, including the existing concurrent
card-generation/import tests. Django system checks, migration drift checks,
TypeScript, targeted ESLint and `git diff --check` passed. The additive usher-user
migration was applied locally; frontend was refreshed. No live users were updated
and no real email/SMS was sent by this validation.

| Requirement | Validated behavior |
| --- | --- |
| FR-01 Registration | Required identity fields, secure password rules and confirmation, stored password hash, contact normalization/uniqueness, no public privilege escalation, uniqueness-race handling. |
| FR-02 Authentication | Valid login, case-insensitive email lookup, exact password whitespace preservation, rejected invalid/inactive accounts, signed/expired token checks, refresh rotation and logout blacklisting, failed-login throttling by account/IP without coupling unrelated accounts behind the frontend proxy. |
| FR-19 Recovery | Saved email/SMS possession, expiry, hashed one-use codes, attempt/cooldown limits, inactive/unknown/ambiguous accounts, delivery failure, invalidating old tokens, account-bound authenticated password changes. |
| FR-20 Profile | Read/update only self, validation and duplicate detection, current password for contact changes, no privilege/password edits via profile, clearing stale verification/codes. |
| FR-21 Roles | Agreed role matrix, host isolation, active user-linked usher assignments and checkpoint limits, no usher finance/management, admin access across event owners, DB roles take precedence over stale tokens. |

## Agreed role matrix

| Operation | Event Host | Usher | Super Admin |
| --- | --- | --- | --- |
| Profile / password change | Self | Self | Self |
| Manage events, guests, cards and templates | Own events | Denied | All events |
| Read event/guest/invitation check-in data | Own events | Actively assigned events only; private fields omitted | All events |
| Check in guests | Own events | Assigned event and checkpoint only | All events |
| Assign ushers, dispatch invitations | Own events | Denied | All events |
| Wallet, contributions and audit access | Own records/events | Denied | All records/events |

Role/assignment checks run on the backend, independently of hidden UI controls.
Usher dashboard navigation is limited to QR verification, profile and settings;
manager event pages redirect ushers to QR verification. Disabled assignments revoke
access immediately. No checkpoint assignments means no usher check-in permission.

Usher assignments now have an optional `user` foreign key. Only active registered
users with role `usher` can be linked. The host's assignment API accepts `user_id`
or links an existing usher by matching the supplied email/phone. It does not create
or elevate user accounts. An administrator must assign the registered user's role
in Django admin before linking it. Legacy assignments are deliberately not granted
account access by migration; link them explicitly before use. Newly created Django
superusers receive role `super_admin`; legacy `is_superuser` accounts remain recognized.

## Failures found and corrected

- Usher could create events/access wallet because views only checked login.
- System admin could not manage events belonging to another host.
- `create_superuser` left the application role at `event_host`.
- Login did not normalize email case; registration/login stripped password whitespace.
- Wallet create accepted foreign event references; scoped serializer now rejects them.
- Adding scope validation exposed a ListSerializer issue; both list/create are covered.
- Profile update previously returned HTTP 405 (fixed in FR-20 implementation).

## Repeatable validation

```bash
docker compose exec backend python manage.py test accounts_app events_app --settings=config.settings_functional_test --noinput
```

The functional settings create a separate PostgreSQL database named
`test_ecardhub_fr_<process id>` and delete it after the run. No production/development
user records are used or edited. Outgoing email uses an in-memory backend, live SMS
credentials are disabled, and delivery adapters are mocked where tested. Test hashing
uses MD5 only to speed synthetic fixtures; normal application password hashing remains
Argon2/PBKDF2 as configured in the main settings.

PostgreSQL is necessary for the pre-existing row-lock/concurrent card-generation and
bulk-import tests, plus the load-fixture safety guard. Running those under SQLite
produces backend-specific failures and does not validate PostgreSQL locking.

Frontend validation: TypeScript (`tsc --noEmit --incremental false`) and ESLint for
changed role-navigation/QR components and the protected events layout.

## Limits of the result

Passing tests verifies the application logic under the conditions above; it does not
prove real Gmail/SMS delivery, production throughput, or every possible browser flow.
SMS recovery was accepted by the configured provider during the previous live test.
Gmail authentication previously disconnected and has not been verified successfully;
configure a valid Gmail App Password and verify SMTP before claiming email recovery
works live. No real messages are sent by this validation run.

Login/recovery/profile throttles use Django's default process-local cache. Production
needs a shared cache and ingress limits for consistent per-IP/per-user throttling
across workers; recovery's database account quotas are already shared. Configure HTTPS
and proxy settings before public deployment.
