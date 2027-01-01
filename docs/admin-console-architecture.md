# Admin Console implementation notes

## Current architecture

- Frontend: Next.js App Router, TypeScript, CSS Modules, Lucide React, and the existing `AppPreferencesProvider` for EN/SW and light/dark preferences.
- Backend: Django REST Framework with the existing custom `accounts_app.User`, JWT session authentication, and the existing email two-factor login challenge.
- Existing roles: `super_admin`, `event_host`, and `usher`. There are no current finance/support/content administrator roles or granular admin permission records.
- Existing platform records used by the console: users, events, guests, templates, invitations, invitation delivery state, wallet transactions, contributions, notification logs, check-ins, and audit logs.

## Admin API access rule

Every `/api/admin-console/` view uses `AdminConsolePermission`. The request must have an active account with the existing Super Admin role (or Django superuser flag), two-step verification enabled, and an access token carrying the verified `mfa: true` claim. List endpoints are read-only, paginated, search-filtered, and throttled. Phone/email recipients in delivery logs are masked. Audit log details, IP addresses, provider payloads, and authentication secrets are not returned.

Provision administrators through the existing trusted Django `createsuperuser`/admin provisioning process, then enable the existing two-step verification flow in the ApexKadi account settings. The console has no public administrator-registration flow and cannot promote accounts.

## Implemented data views

- Overview metrics and recent existing audit activity.
- Users, events, templates, invitations, wallet transaction ledger, wallet balances from completed ledger entries, event contributions, delivery logs, analytics aggregates, existing role/MFA state, audit logs, and safe system health checks.
- Super Admin account suspension/reactivation with a required reason, audit entry, immediate access-token revocation on suspension, and protection against self-suspension or removing the final active Super Admin.
- Payments are labelled as wallet ledger data because the repository has no separate payment-provider transaction model.
- System health reports the Django request and database connection checks; external providers are `unknown` because no safe health integration exists.

## Backend capabilities not present yet

The repository has no support ticket model/service, subscription or plan-price store, announcement workflow, administrative settings store, provider health endpoints, granular admin role assignment, or provider reconciliation service. Those console sections show an explicit unavailable state. No invented sample data or fake controls are shown. Adding those capabilities requires separate product and backend work; this UI change does not create or migrate those data models.

## Existing workflows

The console has a dedicated route and dedicated admin API paths. It does not alter Event Host or Usher routes, event ownership scopes, invitation generation/dispatch, RSVP, QR verification, check-in, wallet writes, or contribution writes. Existing Django Admin remains a separate technical interface.
