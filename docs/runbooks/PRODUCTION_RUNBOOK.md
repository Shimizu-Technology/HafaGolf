# Production Runbook

## Scope

Operational guide for Pacific Golf production incidents and day-to-day checks.

## Daily Health Checks

- API health endpoint: `GET /health` returns `status: ok` (Render health check uses boot-only `GET /up`).
- Verify webhook processing log entries for Stripe events.
- Verify ActionCable traffic is present for active scoring windows.
- Confirm outbound email delivery has no spike in failures.

## Tournament-Day Check-In & Printed Backup Sheet

Prepare the paper backup **the evening before** tournament day so check-in never stops during a course Wi-Fi or cellular drop:

1. Open **Admin Console → Event → Printables** (`/admin/events/<slug>/printables`) and print **two copies** of the **Alpha Check-In Backup Sheet** (sorted alphabetically with payment status, waiver status, team/partner, and starting hole). Because **Registrations → Export CSV** currently exports legacy golfer rows only, if the event also has standalone multi-player team registrations, open **Check-In Station** (`/admin/events/<slug>/checkin`) and print/save the registrations list (browser Print / Save as PDF) so both rosters are in the binder.
2. Keep one binder at the check-in table (with highlighters and a cash/check receipt log) and one with the tournament director.
3. For volunteer phones/tablets, assign station-scoped `checkin_volunteer` accounts so volunteers land directly in Check-In Station mode without admin navigation distractions.
4. **If Wi-Fi/cellular drops during check-in:**
   - Check players in on the printed Alpha Check-In Backup Sheet, log door payments with exact **amount, payment method (cash/check/card), and receipt/check number**, collect paper waivers, and direct players to their assigned starting hole.
   - As soon as connectivity returns (or right after shotgun start), replay check-ins in **Check-In Station** and record door payments with their exact method and amount (use the golfer payment details / **Registrations** or **Payments** panel for cash/check door payments rather than quick-confirming standalone registrations as SwipeSimple) so counts, waivers, and reconciliation reports stay 100% accurate.

## Incident Severity

- **SEV-1:** Client-facing outage, payment failures, or data integrity risk.
- **SEV-2:** Degraded behavior with workaround available.
- **SEV-3:** Non-critical bug or cosmetic issue.

## Immediate Triage (First 10 Minutes)

1. Confirm impact scope (single org vs platform-wide).
2. Check API health and recent deploy time.
3. Check error logs around impacted endpoint/controller.
4. If payments are affected, verify Stripe dashboard event delivery.
5. If realtime is affected, validate websocket auth and channel subscription logs.

## Common Recovery Steps

### API instability

- Roll back to previous deploy in Render.
- Re-run health checks after rollback.
- Re-validate login, registration, and payment-link endpoints.

### Stripe webhook failures

- Verify `STRIPE_WEBHOOK_SECRET` is present in env.
- Verify signature failures in logs.
- Replay failed events from Stripe dashboard once secret/config is corrected.

### Cross-tenant access concern

- Immediately disable affected endpoint route if needed.
- Capture request IDs and affected resource IDs.
- Verify authorization filters for tournament/org scope.
- Ship hotfix and re-run access-control integration tests.

## Rollback Checklist

1. Roll back API service to last known good deploy.
2. Smoke test:
   - admin login
   - org tournament page
   - registration submit
   - payment link access
   - scorecard load
3. Confirm no new migration was partially applied; if needed, run forward fix migration.
4. Post incident summary and action items.

## Required Environment Variables (Production)

- `RAILS_ENV=production`
- `RAILS_MASTER_KEY`
- `DATABASE_URL`
- `CLERK_JWKS_URL`
- `FRONTEND_URL`
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `RESEND_API_KEY`
- `ASSUME_SSL=true`
- `FORCE_SSL=true`
- `ENABLE_RATE_LIMITING=true`

## Release Gate Commands

Run before production deploy:

- API: `bundle exec rails test`
- Web: `npm run typecheck`
- Web: `npm run test`
- Web: `npm run build`

