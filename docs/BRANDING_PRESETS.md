# Pacific Golf — Branding Presets

Use these presets as a fast starting point so every client site feels intentional and distinct.

---

## 1) Commemorative Preset (Airport / Legacy / Honor)
**Best for:** Government orgs, memorial tournaments, anniversary events.

### Visual Direction
- Primary: deep navy (`#1e3a5f`)
- Secondary: steel blue (`#2c5282`)
- Accent: ceremonial gold (`#c9a227`)
- Background: light gradient with subtle texture
- Typography: strong sans for titles + elegant serif accent line (optional)

### Layout Priorities
1. Official logo lockup at top
2. Event + edition hierarchy (e.g., "5th Annual")
3. Honoree/memorial marker (silhouette/badge)
4. Clean event details card
5. Strong single CTA

### Signature Modules
- Hero with logo + annual title stack
- Memorial/Honoree visual lockup
- Formal contact section

### Tone
Formal, respectful, official.

---

## 2) Mission/Charity Preset (Make-A-Wish / Cause-Based)
**Best for:** Nonprofits, fundraising events, community impact tournaments.

### Visual Direction
- Primary: charity brand blue (org-specific)
- Secondary: white/neutral with high readability
- Accent: hopeful/energetic accent (optional yellow/teal)
- Background: clean, airy, approachable
- Typography: highly readable sans-serif

### Layout Priorities
1. Mission-led hero copy
2. Event details + easy registration CTA
3. Sponsor trust signals
4. Impact storytelling modules

### Signature Modules
- Mission statement block
- Impact module (wishes granted / families served)
- Sponsor wall by tier
- Optional testimonials/story cards

### Tone
Warm, trustworthy, community-focused.

---

## 3) Competitive/Sport Preset (Tournament / Performance)
**Best for:** Sports-first events where live action + leaderboard are core.

### Visual Direction
- Primary: strong contrast palette (dark + accent)
- Secondary: neutral slate background layers
- Accent: high-visibility action color
- Background: modern, high-contrast sections
- Typography: bold headings, compact stat text

### Layout Priorities
1. Event state/status (open/live/final)
2. Fast access to registration and leaderboard
3. Live score/raffle visibility
4. Mobile-first information density

### Signature Modules
- Live status ribbon
- Leaderboard teaser block
- Scoring CTA / golfer access module
- Raffle panel and sponsor highlights

### Tone
Energetic, direct, action-oriented.

---

## Implementation Notes (for all presets)
- Keep platform behavior consistent; customize **presentation + content modules**.
- Every preset should still pass:
  - `docs/ROLE_BASED_QA_CHECKLIST.md`
  - `docs/RELEASE_GATE.md`
- Before build, complete:
  - `docs/CLIENT_BRANDING_SPEC_TEMPLATE.md`

## Quick Workflow
1. Choose preset
2. Fill branding spec template
3. Collect assets/copy approvals
4. Implement org branding
5. Run role-based QA + release gate

## Adding a pack to the line system

The line layout is opt-in. Add a descriptor to a pack in `web/src/utils/themePacks.ts`, for example:

```ts
line: { skin: 'crest-classic', signature: 'shotgun-line' },
```

The public home, event, sponsorship, giving and registration entry use the line layout when the resolved pack has this descriptor. The other routes keep their existing pack behavior. Use `signature: 'none'` for a still page. The shotgun signature already has a complete reduced-motion state.

Define the skin in its own stylesheet scoped to `[data-line-skin="<skin>"]`, and import it alongside the existing skin in `LinePrimitives.tsx`. Start from the Crest skin. Provide the paper and alternate paper, ink and muted ink, brand ground and deeper grounds, accent, subtle rules, and action foreground pairs. Provide display and body font stacks, case and tracking, rule width, emblem-frame border style, and optional marker prefix. The line primitives consume these roles. Colors can reference the tenant's existing Brand Kit variables. Check text and focus contrast on both dark and light surfaces. Keep self-hosted font faces and their metric-matched fallbacks in the skin.

Put the tenant assets and text in Brand Kit or tournament data. Keep actions and availability on their existing feature flags. Prefer `hole` or the admin-derived `hole_sponsor` key for hole tiers. The lookup accepts historical hole labels as a fallback and skips hole-in-one labels. Verify the five public routes on both viewports, slow and failed loads, and screenshot parity for tenants whose packs did not opt in.
