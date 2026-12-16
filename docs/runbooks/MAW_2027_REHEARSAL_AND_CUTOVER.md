# Make-A-Wish Guam & CNMI (MAW 2027) — Staging Rehearsal, Domain Cutover & Feb 22 Go/No-Go Runbook

> **Standing Safety Rule:** Original `Shimizu-Technology/make-a-wish-guam` stays strictly untouched (its sole approved `wish.org/guamcnmi` link fix is live on `golfforwishes.com`). Every step that touches MAW production data, sends live messages to real phones, or changes DNS requires Leon's explicit OK at the time.

## 1. Current Status & Dec 9 Decisions

- **Platform target:** MAW 2027 runs on HafaGolf (`hafagolf` Netlify site + `hafagolf-api` Render service), gated by the **Feb 22, 2027 hard Go/No-Go**.
- **Two-step `golfforwishes.com` move (Leon, Dec 9):**
  1. *(Done)* Fixed the 404 link on the original `make-a-wish-guam` off-season page (`wish.org/guam` → `wish.org/guamcnmi`).
  2. *(Ready as soon as HafaGolf's MAW tenant passes acceptance)* Move `golfforwishes.com` to HafaGolf's MAW tenant. Do **not** wait for Feb 22 just to move the public off-season page once the tenant passes acceptance; keep the Feb 22 Go/No-Go for full 2027 event & raffle readiness.
- **MAW tenant URL check:** HafaGolf's MAW tenant already has `website_url: "https://wish.org/guamcnmi"`.

---

## 2. Phase 1 — Authorized Staging Import (Requires Leon Gate B OK)

Do **not** connect to MAW production directly from HafaGolf migration tasks.

1. **Export read-only snapshot** (off-peak Guam window, after Leon approves Gate B):
   ```bash
   pg_dump --format=custom --no-owner --no-privileges "$MAW_READONLY_SNAPSHOT_URL" -f maw_staging_snapshot.dump
   pg_restore --clean --if-exists --no-owner --no-privileges -d "$STAGING_MAW_SOURCE_DB_URL" maw_staging_snapshot.dump
   ```
2. **Run idempotent MAW importer twice on staging** (`DATABASE_URL` explicitly targets staging and `EXPECTED_DB_NAME` blocks accidental dev/prod writes):
   ```bash
   RAILS_ENV=production \
   DATABASE_URL="$STAGING_HAFAGOLF_DATABASE_URL" \
   DATABASE_APP_URL="" \
   EXPECTED_DB_NAME="hafagolf_staging" \
   SOURCE_DATABASE_URL="$STAGING_MAW_SOURCE_DB_URL" \
   bundle exec rails hafagolf:migrate:maw
   ```
   - Run a **second time** on the exact same snapshot and confirm zero duplicates and identical JSON verification counts.
3. **100% parity verification:**
   - Row counts match across tournaments, groups (with `starting_course_key`), golfers, `team_members`, sponsors, sponsor slots, raffle prizes, raffle sale batches, raffle tickets, message deliveries, and activity logs.
   - Cent-exact financial sums match (`payment_amount_cents`, `refund_amount_cents`, raffle `price_cents`).
   - Zero orphaned foreign keys (`group_id`, `sponsor_id`, `winning_ticket_id`).
4. **Legacy Stripe read-only check:**
   - Query the isolated staging snapshot for any non-null `stripe_payment_intent_id` in `golfers` or `raffle_tickets`. Keep `legacy_maw` automated refunds blocked by default unless account IDs are confirmed identical.
5. **S3 media copy (HafaGolf-scoped IAM user only — never `rails-dentist-uploader`):**
   - Copy org logo, banner, sponsor logos, and prize images into HafaGolf's bucket/prefix and verify `HTTP 200` + matching checksums on every attachment.
6. **2026 → 2027 clone check:**
   - Run `Tournaments::CloneService` on the imported 2026 event; confirm 2027 starts in `draft`, clears stale deadlines/external links, and generates year-prefixed raffle tickets (`MAWG27-0001`) with zero collision against 2026 tickets.

---

## 3. Phase 2 — ClickSend SMS & Resend Email Delivery Tests (Real Phones)

Never send test messages to real donors or past buyers. Coordinate real test phone numbers across Guam carriers with Leon and the program lead first.

| Carrier / Channel | Test Recipient (Authorized Only) | Expected Result | Evidence Recorded |
|---|---|---|---|
| **ClickSend SMS — IT&E** | Leon / approved IT&E test line | SMS received cleanly; ClickSend webhook updates `message_deliveries.status` to `delivered` | Delivery log ID + timestamp |
| **ClickSend SMS — Docomo Pacific** | Approved Docomo test line | SMS received cleanly; webhook transitions to `delivered` | Delivery log ID + timestamp |
| **ClickSend SMS — GTA** | Approved GTA test line | SMS received cleanly; webhook transitions to `delivered` | Delivery log ID + timestamp |
| **Resend Email** | Approved test inbox | Receipt and raffle ticket numbers arrive. Verify the genuine provider callback in the approved pre-sales test under gate 5. | Resend message ID + webhook log |
| **Bad-number recovery** | Intentional invalid test number | Batch surfaces under **Needs Attention**; one-tap **Edit Contact & Resend** fixes and delivers | Admin screenshot / log |

Use the provider-assigned shared Australian long-code route for Guam. The Dec 15 test forced a US toll-free sender and failed on both approved lines. The Dec 16 retest used `Make-A-Wish`, which ClickSend replaced with its shared sender. See gate 4 for the carrier results and the approval required for any further sends.

---

## 4. Phase 3 — Draw Rehearsal Plan with Mr. Eric's Team

**Scheduling:** Program lead coordinates attendees and date with Mr. Eric's team (target: early–mid February 2027 on HafaGolf staging, before the Feb 22 Go/No-Go).  
**Duration:** ~45 minutes (1 laptop on projector/TV + 2 volunteer phones).

### Rehearsal Agenda

1. **Setup (5 min):**
   - Open `golf.shimizu-technology.com/admin/events/<maw-2027-slug>/raffle?org=make-a-wish-guam` on operator laptop.
   - Click **Open TV Screen** from the signed-in raffle admin page. Confirm the board fits `1600×900` and `1440×900` with zero scroll. The operator can exit TV mode to adjust the display with event draw access. A signed-out or unauthorized viewer opening an operator link sees the public TV board.
2. **POS Ticket Sales & Double-Entry Phone Check (10 min):**
   - Sell quick-bundle and custom-quantity raffle tickets on a volunteer phone.
   - Confirm buyer name is required, mismatched phone confirmation blocks submission, bare `+1671` prefixes are rejected, and read-back formatting is clear.
3. **Delivery Verification & Needs Attention Recovery (10 min):**
   - Confirm test buyers receive SMS/email ticket numbers and badges flip to `Delivered`.
   - Trigger one simulated failed/unconfirmed contact, filter by **Needs Attention**, and run **Edit Contact & Resend** end to end.
4. **Pre-Draw Readiness Gate (10 min):**
   - Click **Draw** to open `RafflePreDrawModal` (`GET /raffle/draw_readiness`).
   - Verify eligible ticket count, zero missing-name blockers, zero failed/unconfirmed warnings, and demonstrate the audited override log when warnings exist.
5. **Live Projector Draw & Banquet Hold Mode (10 min):**
   - Draw 2 test prizes live while watching the projector screen.
   - Confirm ActionCable streams `draw_started` → `prize_won`, the **winner's name** and ticket number dominate the screen, **Banquet Hold Mode** holds the winner until dismissed, and **Resend** winner notification works from the Prizes tab.
   - Confirm **sign-off** from Mr. Eric's team (or list any blocking gap immediately).

---

## 5. Phase 4 — Exact Cutover Steps & Square DNS Instructions for Leon (`golfforwishes.com`)

> **Early Off-Season Move:** Once HafaGolf's MAW tenant passes acceptance (off-season page copy, `https://wish.org/guamcnmi` link, branding, and edge link preview), Leon can execute the Square DNS switch below **without waiting for Feb 22**. For the full 2027 event launch, complete Phases 1–3 and the Feb 22 Go/No-Go first.

### Pre-Flight (Before Changing DNS)

1. Confirm `golfforwishes.com` and `www.golfforwishes.com` are registered in HafaGolf `organization_domains` for `make-a-wish-guam` (with `golfforwishes.com` primary) and verified.
2. Confirm HafaGolf's MAW tenant off-season page renders cleanly and its CTA points to `https://wish.org/guamcnmi` (`HTTP 200`).
3. **Inspect Square DNS email records first:** Screenshot/record every existing `MX`, `TXT` (`SPF`/`DKIM`/`DMARC`), and verification record on `golfforwishes.com`. **Never alter or delete any email record.**
4. Check whether HSTS is currently active on `golfforwishes.com`.

### Leon's Exact Square DNS Steps

1. **T-48h (Leon-only, optional for fast cutover):** In Square Dashboard → Domains → `golfforwishes.com` → DNS Settings, lower TTL on `@` and `www` to `300s` (5 minutes).
2. **Netlify Domain Aliases (`hafagolf` site — Leon-only when touching the legacy site):**
   - In Netlify Dashboard → `hafagolf` (site ID `631eaa03-8310-44ea-9d20-9a5fa2af9c68`) → Domain management → Add domain alias:
     - `golfforwishes.com`
     - `www.golfforwishes.com`
   - *(Leon-only action: remove `golfforwishes.com` / `www.golfforwishes.com` from the legacy `make-a-wish-guam` Netlify site only during the cutover window when ready for Netlify to attach them to `hafagolf`, or verify alias transfer order in Netlify UI so downtime is under 2 minutes.)*
3. **Update Square DNS records (Leon-only, web records only — leave MX/TXT untouched):**
   - Apex (`@`): `A` record → `75.2.60.5` (Netlify load balancer)
   - `www`: `CNAME` record → `hafagolf.netlify.app`
4. **Wait for TLS & verify live (typically 2–15 minutes):**
   - Confirm Let's Encrypt HTTPS certificate is issued and valid for both `https://golfforwishes.com` and `https://www.golfforwishes.com`.
   - Verify first-byte HTML via Netlify Edge Function (`tenant-meta`):
     ```bash
     curl -sS https://golfforwishes.com/ | grep -E "<title>|og:title|theme-color"
     ```
     Confirm `<title>` and `og:title` show **Make-A-Wish Guam & CNMI** (not HafaGolf) and the off-season link points to `https://wish.org/guamcnmi`.
   - Verify Resend (Svix) and ClickSend webhooks point to `https://hafagolf-api.onrender.com` before opening 2027 ticket sales.
5. **T+24h (Leon-only):** Restore `@` and `www` DNS TTLs in Square back to `3600s` (or Square default).

### Fast Rollback (Pre-Registration Only)

If an issue occurs **before** any live 2027 registration or raffle ticket is sold on HafaGolf:
1. Re-point Square DNS `@` and `www` back to the legacy `make-a-wish-guam` Netlify target and re-attach the domain alias there.
2. Never split live writes across both databases once 2027 sales open.

---

## 6. Phase 5 — Feb 22, 2027 Hard Go/No-Go Checklist

Every **Critical** row must be `PASS` by **Feb 22, 2027** to run MAW 2027 on HafaGolf.

On Dec 15, Leon removed Sentry from gate 8. The RLS verification and live $1 Stripe charge and refund are still required.

| # | Gate | Critical | Owner | Status |
|---|---|---|---|---|
| 1 | Fresh MAW read-only snapshot imported to staging twice with 100% row-count & cent-exact financial match | Yes | HafaGolf Lead | `[ ]` |
| 2 | S3 media copied with HafaGolf-scoped IAM user; all logos/prize images return `HTTP 200` | Yes | HafaGolf Lead | `[ ]` |
| 3 | 2026 → 2027 clone verified (`draft`, clean deadlines, `MAWG27-` ticket prefix) | Yes | HafaGolf Lead | `[ ]` |
| 4 | ClickSend shared-route SMS delivered and webhook-confirmed on IT&E, Docomo Pacific, and GTA | Yes | Leon + Lead | Open. GTA and Docomo Pacific passed the shared-route handset test. IT&E has no approved line. |
| 5 | Pre-sales production receipt reached the approved test inbox and its genuine Resend webhook passed Svix verification | Yes | Leon + Lead | `[ ]` |
| 6 | Draw rehearsal completed & signed off by Mr. Eric's team (POS, double-entry phone, Needs Attention resend, readiness modal, single-screen TV winner hold) | Yes | Program Lead + Mr. Eric | `[ ]` |
| 7 | `golfforwishes.com` + `www` live over HTTPS on HafaGolf with correct edge OG tags & `wish.org/guamcnmi` link | Yes | Leon | `[ ]` |
| 8 | HafaGolf production RLS verified (`hafagolf_app`), $1 live Stripe charge + refund verified | Yes | Leon + Lead | `[ ]` |
| 9 | Printed Alpha Check-In Backup Sheet + manual paper raffle fallback kit ready | Yes | Event Ops | `[ ]` |

### Gate 4 — Guam SMS on the shared route

| Carrier | Dec 16 handset result |
|---|---|
| GTA | Passed. ClickSend receipt code `201`, matching hosted callback, and Leon confirmed receipt. |
| Docomo Pacific | Passed. Leon confirmed receipt on his handset on Dec 16. ClickSend History and the matching callback showed code `200` for network handoff when checked. |
| IT&E | Not tested, no approved line. |

For a Guam destination, HafaGolf uses the organization's explicit SMS sender if present, then `CLICKSEND_GUAM_SENDER_ID` if set. With both blank, HafaGolf omits `from` so ClickSend can assign the shared route. The shared sender selection and receipt status mapping went live on `hafagolf-api` at `41261e7` on Dec 16 at 14:11 ChST. `CLICKSEND_GUAM_SENDER_ID` is unset. Before opening sales, confirm the MAW organization leaves its sender blank or uses the tested `Make-A-Wish` value. Use ClickSend's price endpoint to confirm the selected route without sending a text.

The program lead must approve any additional live sends and their test lines. Record the matching delivery callback and handset result. Gate 4 stays open until IT&E coverage is verified or Leon accepts the gap at the Feb 22 go/no-go.

**Feb 22 recommendation.** Use email-first receipts and treat SMS as best effort, subject to gate 5 passing and Leon accepting the open IT&E gap. Email the ticket numbers to buyers, including those on IT&E. Have staff provide the numbers at the point of sale for buyers without email.

### Gate 5 — Production receipt check before sales open

1. Get Leon’s approval for the production test window, the isolated synthetic event, and cleanup of the exact test records. Keep live MAW sales closed. Use the existing production HafaGolf Resend sender and webhook. In Resend, confirm the existing callback points to `/api/v1/webhooks/resend` on the approved production API and subscribes to `email.delivered`. In HafaGolf, confirm `RESEND_WEBHOOK_SECRET` is configured by checking presence only. Stop if either preflight fails and send the configuration gap to Leon.
2. Use a clearly marked synthetic draft event with raffle enabled and public registration closed. A production-authorized operator confirms the exact organization ID, event ID, database and host before writing. Read the approved receipts destination from the private QA record. Create one synthetic raffle ticket in that draft event with a demo buyer name, no phone, `price_cents: 0`, `payment_status: "paid"` and `payment_method: "comp"`. Keep its ID. From the scoped HafaGolf API console, call `RaffleMailer.purchase_confirmation_email(tickets: [ticket], buyer_email: approved_inbox, buyer_name: ticket.purchaser_name, tournament: event)` once. This uses the raffle receipt template and records a delivery without creating a sale batch or charging anyone.
3. Record the `MessageDelivery` ID and Resend message ID from that ticket’s `raffle_ticket_confirmation` row. Check the approved inbox read-only for the exact receipt and ticket number. In Resend’s webhook attempt history, find `email.delivered` for that same message ID. Verify an HTTP 200 from HafaGolf and confirm the response refers to the local delivery ID. Read that exact production row and check `status = delivered`, `provider_status_text = email.delivered`, and a non-null `delivered_at`. Record those results and timestamps. A receipt alone leaves this gate open.
4. In the approved production window, clean up in one transaction scoped to the synthetic tenant and event. Match the exact delivery ID to that ticket, its Resend message ID and purpose. Delete that one delivery row and its one synthetic ticket. Verify both are absent and the event has zero paid raffle tickets. If the draft event was created just for this check, delete the empty draft under the same approval. Stop on any mismatch and report it to the program lead. Preserve the sanitized evidence of the send, callback and cleanup.

### Fallback Decision (If Any Critical Gate Fails on Feb 22)

- **No-Go decision:** Run MAW 2027 on the untouched original `make-a-wish-guam` deployment using **paper raffle tickets at the event**. Do **not** modify or backport digital raffle code into `make-a-wish-guam`.
