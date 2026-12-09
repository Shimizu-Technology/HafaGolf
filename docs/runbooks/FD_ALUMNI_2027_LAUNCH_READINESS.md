# FD Alumni Golf 2027 — Pre-Open, Board Content Drop-In & Event-Day Readiness Runbook

This runbook tracks everything ready today on `https://fd-golf.shimizu-technology.com` (tenant `fd-alumni-golf`, tournament `fd-alumni-golf-2027`) and the exact drop-in steps once the CO2017 board finalizes event details.

---

## 1. Verified Ready Today (Zero Board Input Needed)

- **Public pre-open state live:** `https://fd-golf.shimizu-technology.com/fd-alumni-golf-2027` renders the pre-open state (`availability: coming_soon`, Sponsor & Donate CTAs, no empty 0% progress bars).
- **Per-tenant WhatsApp / iMessage previews live:** Netlify Edge Function (`tenant-meta`) serves `<title>FD Alumni Golf</title>`, `og:title="FD Alumni Golf"`, description, and FD maroon `#6B1D2F` `theme-color` on first byte.
- **Directory & feature flags clean:** `live_scoring` resolves `false` via legacy-key aliasing without mutating production data; zero stray Scores link in `/api/v1/directory/tournaments`; `"Hole N"` fallback active (`course_configs: [{"key":"course-1","name":"Hole","hole_count":18}]`).
- **Phone-first registration ready:** 16px inputs (no iOS zoom), `autoComplete`/`inputMode`, local Guam phone normalization (`671-555-0123` → `+16715550123`), labeled steps at 390px, summary folded after Step 1.
- **Day-of tools ready:** Compact mobile Check-In Station (`>= 44px` buttons, 16px names, station mode hides `"Back to Admin"`), Admin Scoring crash fixed (`ScorecardPage` works without `GolferAuthProvider`), and printed **Alpha Check-In Backup Sheet** documented in `docs/runbooks/PRODUCTION_RUNBOOK.md`.
- **Payment posture ready:** `platform_collect` (Shimizu Technology Stripe, $0 in-kind platform fee), `donations: true`, `sponsors: true`, `sponsor_checkout: true`, `tax_receipt_enabled: false` (suppresses IRS >$75 FMV wording until FDAA treasurer/CPA approves exact text).

---

## 2. Board Content Drop-In Map (Complete by Mar 12, 2027)

Open **Admin Console → FD Alumni Golf → Event Settings**:  
`https://golf.shimizu-technology.com/admin/events/fd-alumni-golf-2027/settings?org=fd-alumni-golf`

| Board Answer (Chased by Program Lead) | Exact Setting / Tab in HafaGolf Admin | Target Value / Notes |
|---|---|---|
| **Confirmed event date** | Settings → **Event Info** → Event Date | Currently placeholder `2027-05-15`; update when board confirms |
| **Registration open date** | Settings → **Registration & Waiver** → Online registration opens on | Set `2027-03-15` so pre-open banner reads *"Registration opens March 15"* |
| **Course / Venue & Address** | Settings → **Event Info** → **Venue name** / **Venue address** | Replace blank live venue once course contract is signed |
| **Check-in & Shotgun Start Time** | Settings → **Event Info** → **Check-in time** / **Start time** | e.g. `06:00 AM` check-in / `07:00 AM` shotgun |
| **Entry fee, format & capacity** | Settings → **Registration & Waiver** → **Entry fee per team/player ($)**, **Team size**, **Count capacity by**, **Maximum capacity** | Confirm per-player vs per-team fee, 2-person vs 4-person format, and player/team cap |
| **FDAA / CO2017 Crest & Hero Photo** | Settings → **Look & Photos** → **Branding & Photos** (**Organization Logo**, **Reversed Logo**, **Event Hero Photo or Banner**) + **Homepage Studio** (**Hero Surface**, **Logo Rule**) | Upload crisp PNG/SVG crest + landscape course/alumni hero photo and confirm preview |
| **Sponsor Tiers & Pricing** | Event → **Sponsors** → Sponsor Tiers | Set confirmed Title / Gold / Silver / Hole prices, perks, and included player slots |
| **Liability Waiver Text** | Settings → **Registration & Waiver** → **Liability waiver** (check **Require a waiver for every player**, then fill **Custom waiver text**) | Load board-approved waiver wording before opening registration |
| **IRS >$75 FMV Tax Receipt Wording** | Settings → **Payments & Payouts** → **Include tax receipt information** | Keep unchecked (`tax_receipt_enabled: false`) until FDAA treasurer/CPA signs off on exact EIN & FMV deduction language |

---

## 3. Pre-Open Acceptance Checklist (Mar 8 Go/No-Go → Mar 15 Launch)

- [ ] **Content check (390px + 1440px):** Crest, hero banner, venue, times, entry fee, and sponsor tiers look crisp on `https://fd-golf.shimizu-technology.com`; WhatsApp link preview shows updated crest/banner + `"FD Alumni Golf"`.
- [ ] **Registration smoke (Stripe test/staging + $1 live check):**
  - Register a full team and (if enabled) a partial team with local Guam phone numbers (`671-555-xxxx`).
  - Confirm capacity math (`capacity_unit` matches players vs teams), confirmation email, and receipt copy.
- [ ] **Sponsor checkout & portal smoke:**
  - Purchase a sponsor tier online; verify webhook provisions included `SponsorSlot`s and Sponsor Portal magic link edits `team_members` idempotently.
- [ ] **Donation & FMV copy check:**
  - Confirm `$1` live Stripe charge + immediate refund completed and logged (`net_cents == 0`), and verify receipt copy matches the approved `tax_receipt_enabled` setting.
- [ ] **Flip registration open on Mar 15:** In **Admin → Events** (`/admin/events?org=fd-alumni-golf`), click **Open** on the event lifecycle row so status moves from `draft` to `open`; then in **Settings → Registration & Waiver → Who can register**, select **Online registration is open** and click **Save changes**. Verify `"Register Now"` replaces `"Registration opens March 15"` immediately.

---

## 4. Tournament-Week Rehearsal (~May 8, 2027) & Hub Ledger Handoff

### May 8 Real-Phone Rehearsal
- [ ] **Check-In Station drill (2 volunteer phones, `checkin_volunteer` station role):** Search by name/team, check in paid team members, record one door payment, verify `"Back to Admin"` is hidden in station mode.
- [ ] **Scoring Marshal drill (if `live_scoring` enabled):** Open `/admin/events/fd-alumni-golf-2027/scoring`, pick a group, enter & save hole scores offline and online.
- [ ] **Raffle drill (if `raffle` enabled):** Open **TV Screen** (`?display=tv&operator=1`), verify single-screen fit and live winner display.
- [ ] **Evening before event (May 14):** Print **two copies** of the **Alpha Check-In Backup Sheet** from **Admin → Event → Printables** (`/admin/events/fd-alumni-golf-2027/printables`). If any standalone multi-player registrations exist outside legacy golfer rows, also print/save the registrations list directly from **Check-In Station** (`/admin/events/fd-alumni-golf-2027/checkin`, via browser Print / Save as PDF) so check-in survives any course Wi-Fi drop.

### Post-Event Financial Reconciliation → FD Alumni Hub Ledger
1. Open **Admin → FD Alumni Golf → Reports → Payout Statement** (`/admin/events/fd-alumni-golf-2027/reports`).
2. Verify gross registrations + sponsorships + donations − Stripe processing fees − refunds reconcile to the cent (with `$0` Shimizu platform fee).
3. Record any door cash/check collections with exact payment method and amount, finalize the payout statement, and export the CSV ledger.
4. Hand the finalized statement & CSV to the CO2017 treasurer for entry into the **FD Alumni Hub** treasurer ledger alongside the Bank of Guam deposit record.
