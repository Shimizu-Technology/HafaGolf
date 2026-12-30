import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import type { Page } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const WEB_ROOT = path.resolve(__dirname, '../..');

export const E2E_ORIGIN = 'http://localhost:4173';
export const E2E_API_ORIGIN = 'http://api.e2e.test';

export const e2eDefines = {
  'import.meta.env.VITE_CLERK_PUBLISHABLE_KEY': JSON.stringify('pk_test_e2e_fixture'),
  'import.meta.env.VITE_API_URL': JSON.stringify(E2E_API_ORIGIN),
  'import.meta.env.VITE_WS_URL': JSON.stringify('ws://api.e2e.test/cable'),
  'import.meta.env.VITE_ADMIN_ORIGIN': JSON.stringify(E2E_ORIGIN),
  'import.meta.env.VITE_DEFAULT_ORG_SLUG': JSON.stringify('island-golf'),
};

/** Signs in a made-up organizer without loading Clerk. */
export const clerkFixture: Plugin = {
  name: 'e2e-clerk-fixture',
  enforce: 'pre',
  resolveId(id) {
    if (id === '@clerk/react') return '\0e2e-clerk-fixture';
    return undefined;
  },
  load(id) {
    if (id !== '\0e2e-clerk-fixture') return undefined;
    return `
      import React from 'react';
      const auth = { isLoaded: true, isSignedIn: true, getToken: async () => 'e2e-admin-token' };
      const userState = {
        isLoaded: true,
        isSignedIn: true,
        user: {
          id: 'user_e2e_admin',
          firstName: 'E2E',
          lastName: 'Organizer',
          fullName: 'E2E Organizer',
          primaryEmailAddress: { emailAddress: 'organizer@example.test' },
          emailAddresses: [{ emailAddress: 'organizer@example.test' }],
        },
      };
      const clerk = { signOut: async () => undefined };
      export const ClerkProvider = ({ children }) => React.createElement(React.Fragment, null, children);
      export const useAuth = () => auth;
      export const useUser = () => userState;
      export const useClerk = () => clerk;
      export const SignIn = () => React.createElement('div', { 'data-testid': 'clerk-sign-in' }, 'Sign In');
      export const UserButton = () => React.createElement('div', { 'data-testid': 'clerk-user-button' }, 'EO');
      export const SignedIn = ({ children }) => React.createElement(React.Fragment, null, children);
      export const SignedOut = () => null;
    `;
  },
};

export interface CompiledE2eApp {
  html: string;
  assets: Map<string, { contentType: string; body: string }>;
}

let cachedBuild: Promise<CompiledE2eApp> | null = null;

/**
 * Compiles the real HafaGolf React router + AdminRoutesApp with a Clerk test fixture
 * isolated strictly inside e2e/ so the shipped production bundle stays untouched.
 */
export function buildE2eApp(): Promise<CompiledE2eApp> {
  if (cachedBuild) return cachedBuild;

  cachedBuild = (async () => {
    const result = await build({
      root: WEB_ROOT,
      configFile: false,
      envFile: false,
      publicDir: false,
      logLevel: 'silent',
      define: e2eDefines,
      plugins: [
        react(),
        clerkFixture,
      ],
      build: {
        write: false,
        rollupOptions: {
          input: path.join(WEB_ROOT, 'src/main.tsx'),
        },
      },
    });

    const outputs = Array.isArray(result) ? result : [result];
    const first = outputs[0];
    if (!first || !('output' in first)) {
      throw new Error('Vite E2E build did not produce output chunks');
    }

    const assets = new Map<string, { contentType: string; body: string }>();
    const tags: string[] = [];

    for (const file of first.output) {
      const assetPath = `/${file.fileName}`;
      if (file.type === 'chunk') {
        assets.set(assetPath, { body: file.code, contentType: 'text/javascript; charset=utf-8' });
        if (file.isEntry) {
          tags.push(`<script type="module" src="${assetPath}"></script>`);
        }
      } else if (typeof file.source === 'string' && assetPath.endsWith('.css')) {
        assets.set(assetPath, { body: file.source, contentType: 'text/css; charset=utf-8' });
        tags.push(`<link rel="stylesheet" href="${assetPath}">`);
      }
    }

    const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>HafaGolf E2E</title>
    ${tags.join('\n    ')}
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

    return { html, assets };
  })();

  return cachedBuild;
}

export interface E2eState {
  registrations: Array<{
    id: number;
    tournament_id: number;
    team_name: string;
    display_team_name: string;
    contact_name: string;
    contact_email: string;
    contact_phone: string;
    payment_type: string;
    payment_status: string;
    registration_status: string;
    payment_token: string;
    waiver_accepted: boolean;
    team_members: Array<{
      id: number;
      position: number;
      is_captain: boolean;
      name: string;
      email: string;
      phone: string;
      checked_in: boolean;
      checked_in_at: string | null;
      waiver_accepted: boolean;
      waiver_accepted_at: string | null;
    }>;
  }>;
  golfers: Array<{
    id: number;
    tournament_id: number;
    name: string;
    email: string;
    phone: string;
    partner_name: string | null;
    team_name: string;
    payment_type: string;
    payment_status: string;
    registration_status: string;
    checked_in: boolean;
    checked_in_at: string | null;
    waiver_accepted: boolean;
    waiver_accepted_at: string | null;
    group_id: number | null;
    hole_position: string | null;
    payment_token: string;
  }>;
  scores: Record<number, number>;
  prizeDrawn: boolean;
  prizeWinnerName: string | null;
  prizeWinningTicket: string | null;
  lastCheckoutPayload: Record<string, unknown> | null;
  unmockedRequests: string[];
}

export function createInitialE2eState(): E2eState {
  return {
    registrations: [],
    golfers: [],
    scores: {},
    prizeDrawn: false,
    prizeWinnerName: null,
    prizeWinningTicket: null,
    lastCheckoutPayload: null,
    unmockedRequests: [],
  };
}

export async function installE2eHarness(page: Page, state: E2eState): Promise<void> {
  const app = await buildE2eApp();

  // Intercept app origin to serve compiled Vite bundle & SPA HTML
  await page.route(`${E2E_ORIGIN}/**`, async (route) => {
    const reqUrl = new URL(route.request().url());
    const asset = app.assets.get(reqUrl.pathname);
    if (asset) {
      await route.fulfill({ status: 200, contentType: asset.contentType, body: asset.body });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: app.html });
  });

  await installE2eApi(page, state);
}

/** Answers for the API only, for tests that serve the site themselves. */
export async function installE2eApi(page: Page, state: E2eState): Promise<void> {
  const org = {
    id: 'org-e2e-1',
    name: 'Island Golf Club',
    slug: 'island-golf',
    description: 'Annual island golf tournament',
    logo_url: null,
    reversed_logo_url: null,
    show_homepage_sponsors: false,
    primary_color: '#1b4332',
    banner_url: null,
    contact_email: 'events@example.test',
    contact_phone: '671-555-0100',
    website_url: 'https://island-golf.example.test',
    primary_host: 'localhost',
    payment_mode: 'platform_collect',
    processor_provider: 'stripe',
    offseason_enabled: false,
    settings: {
      accent_color: '#c5a059',
      secondary_color: '#0f291e',
      features: {
        raffle: true,
        live_scoring: true,
        sponsors: true,
        donations: true,
        sponsor_checkout: true,
        waitlist: true,
        walkin_registration: true,
        employee_pricing: true,
        checkin_alpha_lanes: false,
      },
    },
    homepage_config: {},
    features: {
      raffle: true,
      live_scoring: true,
      sponsors: true,
      donations: true,
      employee_pricing: true,
      checkin_alpha_lanes: false,
      walkin_registration: true,
      waitlist: true,
      sponsor_checkout: true,
      tax_receipts: false,
      offseason_mode: false,
    },
    tournament_count: 1,
  };

  const makeTournament = () => ({
    id: 42,
    name: 'Spring Classic 2027',
    slug: 'spring-classic',
    year: 2027,
    edition: '10th Annual',
    event_type: 'golf_tournament',
    status: 'open',
    event_date: '2027-05-15',
    registration_time: '06:00 AM',
    check_in_time: '06:00 AM',
    start_time: '07:00 AM',
    location_name: 'Lagoon Country Club',
    location_address: '100 Fairway Dr, Guam',
    max_capacity: 144,
    reserved_slots: 0,
    entry_fee: 15000,
    entry_fee_dollars: 150,
    current_fee: 15000,
    current_fee_dollars: 150,
    format_name: '2-Person Scramble',
    tournament_format: 'scramble',
    scoring_type: 'gross',
    team_size: 2,
    capacity_unit: 'players',
    allow_partial_teams: false,
    handicap_required: false,
    registration_open: true,
    registration_opens_at: null,
    can_register: true,
    confirmed_count: state.golfers.length * 2,
    public_confirmed_count: state.golfers.length * 2,
    sponsor_confirmed_count: 0,
    sponsor_reserved_teams: 0,
    waitlist_count: 0,
    capacity_remaining: Math.max(0, 144 - state.golfers.length * 2),
    at_capacity: false,
    public_capacity: 144,
    public_capacity_remaining: Math.max(0, 144 - state.golfers.length * 2),
    public_at_capacity: false,
    checked_in_count: state.golfers.filter((g) => g.checked_in).length,
    paid_count: state.golfers.filter((g) => g.payment_status === 'paid').length,
    pending_payment_count: state.golfers.filter((g) => g.payment_status !== 'paid').length,
    display_name: '10th Annual Spring Classic 2027',
    short_name: 'Spring Classic 2027',
    organization_id: org.id,
    organization_slug: org.slug,
    allow_card: true,
    allow_cash: true,
    allow_check: true,
    payment_mode: 'platform_collect',
    processor_provider: 'stripe',
    external_checkout_configured: false,
    waiver_enabled: true,
    waiver_text: null,
    show_public_sponsors: true,
    public_listed: true,
    directory_listed: true,
    raffle_enabled: true,
    raffle_ticket_price_cents: 500,
    raffle_hold_winner_on_screen: true,
    raffle_bundles: [{ quantity: 4, price_cents: 2000, label: '$20 for 4 tickets' }],
    total_holes: 18,
    total_par: 72,
    course_configs: [{ key: 'course-1', name: 'Hole', hole_count: 18 }],
    theme_preset: 'crest-classic',
    use_org_branding: true,
    homepage_config: {},
    story_photos: [],
    features: org.features,
    feature_overrides: {},
    sponsors: [],
    capacity_summary: {
      capacity_unit: 'players',
      team_size: 2,
      allow_partial_teams: false,
      max_capacity: 144,
      reserved_slots: 0,
      sponsor_reserved_slots: 0,
      sponsor_reserved: 0,
      effective_reserved: 0,
      public_capacity: 144,
      confirmed_units: state.golfers.length * 2,
      public_confirmed_units: state.golfers.length * 2,
      sponsor_confirmed_units: 0,
      waitlist_units: 0,
      confirmed_registrations_count: state.registrations.length,
      confirmed_players_count: state.golfers.length * 2,
      waitlist_registrations_count: 0,
      waitlist_players_count: 0,
      remaining: Math.max(0, 144 - state.golfers.length * 2),
      public_remaining: Math.max(0, 144 - state.golfers.length * 2),
      at_capacity: false,
      public_at_capacity: false,
    },
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
  });

  const adminUser = {
    id: 1,
    clerk_id: 'user_e2e_admin',
    name: 'E2E Organizer',
    email: 'organizer@example.test',
    role: 'super_admin',
    super_admin: true,
    is_super_admin: true,
    is_admin: true,
    is_volunteer: false,
    organization_role: 'org_admin',
    org_role_label: 'Organization Admin',
    station_mode: null,
    is_station_only: false,
    capabilities: [
      'manage_golfers',
      'manage_groups',
      'view_reports',
      'manage_settings',
      'manage_finances',
      'check_in',
      'verify_door_payment',
      'enter_scores',
      'send_broadcasts',
      'raffle_sell',
      'raffle_draw',
      'manage_raffle_prizes',
      'manage_sponsors',
      'manage_admins',
    ],
    accessible_organizations: [org],
    current_organization: org,
  };

  const makePrize = () => ({
    id: 501,
    tournament_id: 42,
    name: 'Island Resort Weekend',
    description: 'Two nights at Lagoon Resort',
    tier: 'grand',
    tier_display: 'Grand Prize',
    value_cents: 50000,
    value_dollars: 500,
    image_url: null,
    sponsor_name: 'Fairway Supplies',
    sponsor_logo_url: null,
    position: 1,
    status: state.prizeDrawn ? 'drawn' : 'pending',
    drawn: state.prizeDrawn,
    won: state.prizeDrawn,
    claimed: false,
    drawn_at: state.prizeDrawn ? '2027-05-15T08:00:00Z' : null,
    winner_name: state.prizeWinnerName,
    winning_ticket_number: state.prizeWinningTicket,
    winner_email: state.prizeDrawn ? 'avery@example.test' : null,
    winner_phone: state.prizeDrawn ? '+16715550123' : null,
    ...(state.prizeDrawn && state.prizeWinnerName
      ? {
          winner: {
            name: state.prizeWinnerName,
            won_at: '2027-05-15T08:00:00Z',
            ticket_number: state.prizeWinningTicket || '1001',
          },
        }
      : {}),
  });

  // Intercept API origin with stateful handler
  await page.route(`${E2E_API_ORIGIN}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    const method = req.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (pathname === '/health' || pathname === '/up') {
      return json({ status: 'ok' });
    }

    if (pathname === '/api/v1/tenant') {
      return json({ host: 'localhost', resolved_by: 'slug', organization: org });
    }

    if (pathname === '/api/v1/admins/me') {
      return json(adminUser);
    }

    if (pathname === '/api/v1/admins') {
      return json([adminUser]);
    }

    if (
      pathname === '/api/v1/organizations' ||
      pathname === '/api/v1/organizations/accessible' ||
      pathname === '/api/v1/admin/organizations'
    ) {
      return json([org]);
    }

    if (pathname === `/api/v1/organizations/${org.slug}` || pathname === `/api/v1/admin/organizations/${org.slug}`) {
      return json(org);
    }

    if (pathname === `/api/v1/organizations/${org.slug}/tournaments`) {
      return json([makeTournament()]);
    }

    if (pathname === `/api/v1/admin/organizations/${org.slug}/tournaments`) {
      return json({ tournaments: [makeTournament()] });
    }

    if (pathname === `/api/v1/organizations/${org.slug}/tournaments/spring-classic` || pathname === '/api/v1/tournaments/42') {
      return json(makeTournament());
    }

    if (pathname === `/api/v1/admin/organizations/${org.slug}/tournaments/spring-classic`) {
      return json({
        tournament: makeTournament(),
        golfers: state.golfers,
        stats: {
          total: state.golfers.length,
          confirmed: state.golfers.length,
          paid: state.golfers.filter((g) => g.payment_status === 'paid').length,
          checked_in: state.golfers.filter((g) => g.checked_in).length,
          revenue: state.golfers.filter((g) => g.payment_status === 'paid').length * 150,
        },
      });
    }

    if (pathname === '/api/v1/tournaments') {
      return json([makeTournament()]);
    }

    if (pathname === '/api/v1/directory/tournaments') {
      return json({ upcoming: [], past: [], updated_at: new Date().toISOString() });
    }

    // Registration creation
    if (method === 'POST' && pathname === '/api/v1/tournaments/42/registrations') {
      const payload = JSON.parse(req.postData() || '{}');
      const regInput = payload.registration || {};
      const members = Array.isArray(regInput.team_members) ? regInput.team_members : [];
      const regId = 201 + state.registrations.length;
      const paymentToken = `tok_test_${regId}`;
      const teamMembers = members.map((m: Record<string, unknown>, idx: number) => ({
        id: 300 + idx,
        position: idx + 1,
        is_captain: idx === 0,
        name: String(m.name || `Player ${idx + 1}`),
        email: String(m.email || ''),
        phone: String(m.phone || ''),
        checked_in: false,
        checked_in_at: null,
        waiver_accepted: true,
        waiver_accepted_at: new Date().toISOString(),
      }));
      const reg = {
        id: regId,
        tournament_id: 42,
        team_name: String(regInput.team_name || `${teamMembers[0]?.name || 'Captain'} & ${teamMembers[1]?.name || 'Partner'}`),
        display_team_name: String(regInput.team_name || `${teamMembers[0]?.name || 'Captain'} & ${teamMembers[1]?.name || 'Partner'}`),
        contact_name: String(regInput.contact_name || teamMembers[0]?.name || 'Captain'),
        contact_email: String(regInput.contact_email || teamMembers[0]?.email || 'captain@example.test'),
        contact_phone: String(regInput.contact_phone || teamMembers[0]?.phone || '+16715550123'),
        payment_type: String(regInput.payment_type || 'stripe'),
        payment_status: 'unpaid',
        registration_status: 'confirmed',
        payment_token: paymentToken,
        waiver_accepted: true,
        team_members: teamMembers,
      };
      state.registrations.push(reg);
      state.golfers.push({
        id: 401 + state.golfers.length,
        tournament_id: 42,
        name: reg.contact_name,
        email: reg.contact_email,
        phone: reg.contact_phone,
        partner_name: teamMembers[1]?.name || null,
        team_name: reg.display_team_name,
        payment_type: reg.payment_type,
        payment_status: 'unpaid',
        registration_status: 'confirmed',
        checked_in: false,
        checked_in_at: null,
        waiver_accepted: true,
        waiver_accepted_at: new Date().toISOString(),
        group_id: 101,
        hole_position: '1A',
        payment_token: paymentToken,
      });
      return json({ registration: reg }, 201);
    }

    // Mocked test-mode checkout session (validates payment_token and marks matching record paid)
    if (method === 'POST' && pathname === '/api/v1/checkout') {
      const payload = JSON.parse(req.postData() || '{}') as Record<string, unknown>;
      state.lastCheckoutPayload = payload;
      const token = typeof payload.payment_token === 'string' ? payload.payment_token : '';
      const matchedReg = state.registrations.find((r) => r.payment_token === token);
      const matchedGolfer = state.golfers.find((g) => g.payment_token === token);
      if (!token || (!matchedReg && !matchedGolfer)) {
        return json({ error: 'Unknown or missing payment_token' }, 400);
      }
      if (matchedReg) matchedReg.payment_status = 'paid';
      if (matchedGolfer) matchedGolfer.payment_status = 'paid';
      return json({
        checkout_url: `${E2E_ORIGIN}/payment/success?session_id=cs_test_e2e_1`,
        session_id: 'cs_test_e2e_1',
      });
    }

    if (pathname.startsWith('/api/v1/checkout/') || pathname === '/api/v1/payments/verify') {
      return json({
        paid: true,
        payment_status: 'paid',
        tournament_slug: 'spring-classic',
        golfer: state.golfers[0] || null,
        registration: state.registrations[0] || null,
        tournament: makeTournament(),
      });
    }

    if (pathname.endsWith('/payment_attempts') && method === 'GET') {
      return json({ payments: [] });
    }

    // Check-in & golfer lists
    if (pathname.endsWith('/registrations') && method === 'GET') {
      return json({ registrations: state.registrations, meta: { total: state.registrations.length } });
    }

    if (pathname.endsWith('/golfers') && method === 'GET') {
      return json({ golfers: state.golfers, stats: { total: state.golfers.length, confirmed: state.golfers.length, paid: state.golfers.filter((g) => g.payment_status === 'paid').length, checked_in: state.golfers.filter((g) => g.checked_in).length } });
    }

    const golferCheckInMatch = /^\/api\/v1\/golfers\/(\d+)\/(check_in|undo_check_in)$/.exec(pathname);
    if (method === 'POST' && golferCheckInMatch) {
      const golferId = Number(golferCheckInMatch[1]);
      const checkingIn = golferCheckInMatch[2] === 'check_in';
      const golfer = state.golfers.find((g) => g.id === golferId);
      if (golfer) {
        golfer.checked_in = checkingIn;
        golfer.checked_in_at = checkingIn ? new Date().toISOString() : null;
      }
      return json({ golfer });
    }

    const memberCheckInMatch = /^\/api\/v1\/team_members\/(\d+)\/(check_in|undo_check_in)$/.exec(pathname);
    if (method === 'POST' && memberCheckInMatch) {
      const memberId = Number(memberCheckInMatch[1]);
      const checkingIn = memberCheckInMatch[2] === 'check_in';
      let updatedMember = null;
      for (const reg of state.registrations) {
        const found = reg.team_members.find((m) => m.id === memberId);
        if (found) {
          found.checked_in = checkingIn;
          found.checked_in_at = checkingIn ? new Date().toISOString() : null;
          updatedMember = found;
        }
      }
      if (state.golfers[0]) {
        state.golfers[0].checked_in = checkingIn;
        state.golfers[0].checked_in_at = checkingIn ? new Date().toISOString() : null;
      }
      return json({ team_member: updatedMember });
    }

    if (pathname === '/api/v1/golfers/stats' && method === 'GET') {
      return json({
        total: state.golfers.length,
        confirmed: state.golfers.length,
        waitlist: 0,
        cancelled: 0,
        paid: state.golfers.filter((g) => g.payment_status === 'paid').length,
        unpaid: state.golfers.filter((g) => g.payment_status !== 'paid').length,
        checked_in: state.golfers.filter((g) => g.checked_in).length,
        not_checked_in: state.golfers.filter((g) => !g.checked_in).length,
      });
    }

    if (pathname === '/api/v1/tournaments/42/payment_report' && method === 'GET') {
      return json({
        tournament_id: 42,
        summary: {
          gross_revenue_cents: 0,
          registration_revenue_cents: 0,
          sponsor_revenue_cents: 0,
          raffle_revenue_cents: 0,
          refunded_cents: 0,
          net_revenue_cents: 0,
          paid_registration_count: state.golfers.filter((g) => g.payment_status === 'paid').length,
          unpaid_registration_count: state.golfers.filter((g) => g.payment_status !== 'paid').length,
          raffle_paid_ticket_count: 0,
          raffle_purchased_ticket_count: 0,
          raffle_complimentary_ticket_count: 0,
          raffle_pending_ticket_count: 0,
          raffle_voided_ticket_count: 0,
          raffle_winner_count: 0,
          raffle_pending_revenue_cents: 0,
        },
        registrations: [],
        sponsored_registrations: [],
        sponsors: [],
        raffle_sale_groups: [],
        raffle_sales: [],
        combined_ledger: [],
      });
    }

    // Groups & Scorecard
    if (pathname === '/api/v1/groups' && method === 'GET') {
      const golfers = state.golfers.length
        ? state.golfers.map((g) => ({ id: g.id, name: g.name }))
        : [{ id: 401, name: 'Avery Lindqvist' }];
      return json([
        {
          id: 101,
          group_number: 1,
          hole_number: 1,
          hole_position: '1A',
          hole_position_label: '1A',
          starting_hole_description: 'Hole 1',
          golfers,
        },
      ]);
    }

    if (pathname === '/api/v1/tournaments/42/scores/scorecard' && method === 'GET') {
      const golfers = state.golfers.length
        ? state.golfers.map((g) => ({ id: g.id, name: g.name }))
        : [{ id: 401, name: 'Avery Lindqvist' }];
      const holes = Array.from({ length: 18 }, (_, i) => {
        const holeNum = i + 1;
        const strokes = state.scores[holeNum] ?? null;
        return {
          hole: holeNum,
          par: 4,
          scores: golfers.map((g) => ({ golfer_id: g.id, golfer_name: g.name, strokes, relative: strokes != null ? strokes - 4 : null })),
          team_score: strokes != null ? { strokes, relative: strokes - 4 } : null,
        };
      });
      const completed = Object.keys(state.scores).length;
      const totalStrokes = Object.values(state.scores).reduce((sum, v) => sum + v, 0);
      return json({
        group: { id: 101, group_number: 1, hole_position: '1A', starting_hole_description: 'Hole 1' },
        golfers,
        holes,
        is_team_scoring: true,
        team_totals: {
          team_name: golfers.map((g) => g.name).join(' & '),
          total_strokes: totalStrokes,
          total_relative: totalStrokes - completed * 4,
          holes_completed: completed,
        },
        totals: golfers.map((g) => ({
          golfer_id: g.id,
          golfer_name: g.name,
          total_strokes: totalStrokes,
          total_relative: totalStrokes - completed * 4,
          holes_completed: completed,
        })),
      });
    }

    if (pathname === '/api/v1/tournaments/42/scores/batch' && method === 'POST') {
      const body = JSON.parse(req.postData() || '{}');
      for (const entry of body.scores || []) {
        state.scores[Number(entry.hole)] = Number(entry.strokes);
      }
      return json({ saved: (body.scores || []).length });
    }

    // Raffle endpoints
    if (pathname === '/api/v1/tournaments/42/raffle/prizes' && method === 'GET') {
      return json({ prizes: [makePrize()] });
    }

    if (pathname === '/api/v1/tournaments/42/raffle/admin/tickets' && method === 'GET') {
      const buyerName = state.golfers[0]?.name || 'Avery Lindqvist';
      return json({
        tickets: [
          {
            id: 601,
            ticket_number: '1001',
            purchaser_name: buyerName,
            purchaser_email: 'avery@example.test',
            purchaser_phone: '+16715550123',
            status: 'active',
            payment_status: 'paid',
            payment_method: 'cash',
            price_cents: 500,
            delivery_status: 'delivered',
            created_at: '2027-05-15T06:30:00Z',
          },
        ],
        stats: { total_tickets: 1, active_tickets: 1, total_revenue_cents: 500, pending_count: 0, voided_count: 0 },
        meta: { page: 1, per_page: 50, total: 1, total_pages: 1 },
      });
    }

    if (pathname === '/api/v1/tournaments/42/raffle/draw_readiness' && method === 'GET') {
      return json({
        ready: true,
        eligible_ticket_count: 1,
        paid_buyer_batch_count: 1,
        confirmed_delivered_count: 1,
        unconfirmed_delivery_count: 0,
        failed_delivery_count: 0,
        missing_name_count: 0,
        remaining_prize_count: state.prizeDrawn ? 0 : 1,
        registration_tickets_included: false,
        unsynced_registration_count: 0,
        issues_total_count: 0,
        issues_truncated: false,
        issues: [],
        checked_at: new Date().toISOString(),
      });
    }

    if (pathname === '/api/v1/tournaments/42/raffle/prizes/501/draw' && method === 'POST') {
      state.prizeDrawn = true;
      state.prizeWinnerName = state.golfers[0]?.name || 'Avery Lindqvist';
      state.prizeWinningTicket = '1001';
      return json({
        message: `Winner drawn: ${state.prizeWinnerName} (#1001)`,
        prize: makePrize(),
        winner_name: state.prizeWinnerName,
        ticket_number: '1001',
      });
    }

    if (pathname === '/api/v1/tournaments/42/raffle/board' && method === 'GET') {
      const prize = makePrize();
      return json({
        tournament: {
          id: '42',
          name: 'Spring Classic 2027',
          slug: 'spring-classic',
          raffle_enabled: true,
          raffle_draw_time: null,
          raffle_hold_winner_on_screen: true,
          raffle_description: 'Support our tournament raffle!',
        },
        prizes: [prize],
        stats: {
          total_prizes: 1,
          prizes_won: state.prizeDrawn ? 1 : 0,
          prizes_remaining: state.prizeDrawn ? 0 : 1,
          total_tickets_sold: 1,
        },
        last_updated: new Date().toISOString(),
      });
    }

    // Platform & remaining admin routes
    if (pathname === '/api/v1/platform/overview' || pathname === '/api/v1/admin/platform/overview') {
      return json({
        summary: {
          total_orgs: 1,
          active_orgs: 1,
          offseason_orgs: 0,
          archived_orgs: 0,
          active_tournaments: 1,
          total_confirmed_golfers: state.golfers.length * 2,
          pending_payouts_cents: 0,
          estimated_pending_payouts_cents: 0,
          platform_collect_org_count: 1,
        },
        feature_catalog: [],
        organizations: [
          {
            ...org,
            status: 'active',
            subscription_status: 'active',
            domains: [{ id: 'dom-1', hostname: 'localhost', is_primary: true, verified_at: '2026-12-01T00:00:00Z' }],
            platform_fee_per_registrant_cents: 400,
            active_tournament_count: 1,
            confirmed_golfers_count: state.golfers.length * 2,
            latest_tournament_slug: 'spring-classic',
            admins: [{ id: 1, user_id: 1, email: 'organizer@example.test', name: 'E2E Organizer', role: 'org_admin' }],
          },
        ],
        settlements: [],
      });
    }

    if (pathname.includes('/payment_config')) {
      return json({
        payment_mode: 'platform_collect',
        processor_provider: 'stripe',
        test_mode: true,
        platform_fee_flat_cents: 0,
        platform_fee_per_registrant_cents: 0,
        has_secret_key: false,
        has_webhook_secret: false,
      });
    }

    if (pathname.includes('/features')) {
      return json({
        organization: { id: org.id, name: org.name, slug: org.slug },
        features: org.features,
        organization_overrides: {},
        overrides: { organization: {}, tournament: {} },
        catalog: [],
        tournaments: [
          {
            id: 42,
            name: 'Spring Classic 2027',
            slug: 'spring-classic',
            status: 'open',
            event_date: '2027-05-15',
            effective_features: org.features,
            feature_overrides: {},
          },
        ],
      });
    }

    if (pathname.includes('/reports')) {
      return json({ summary: {}, payments: [], golfers: state.golfers, sponsors: [], raffle: {} });
    }

    if (pathname.includes('/sponsors') || pathname.includes('/sponsor_tiers')) {
      return json({ sponsors: [], sponsor_tiers: [], tiers: [] });
    }

    if (pathname.includes('/broadcasts') || pathname.includes('/announcements')) {
      return json({ broadcasts: [], announcements: [], recipient_counts: { all: 0, captains: 0, unpaid: 0, checked_in: 0 } });
    }

    if (pathname.includes('/employee_numbers')) {
      return json({ employee_numbers: [], stats: { total: 0, used: 0, available: 0 } });
    }

    if (pathname.includes('/activity_logs') || pathname.includes('/activity')) {
      return json({ activity_logs: [], logs: [], meta: { total: 0, page: 1, total_pages: 1 } });
    }

    if (pathname.includes('/add_ons')) {
      return json({ add_ons: [] });
    }

    if (pathname.includes('/settlements') || pathname.includes('/payouts')) {
      return json({ settlements: [], payouts: [] });
    }

    if (pathname.includes('/members') || pathname.includes('/users')) {
      return json({
        members: [{ id: 1, user_id: 1, email: 'organizer@example.test', name: 'E2E Organizer', role: 'org_admin' }],
        memberships: [],
        users: [adminUser],
      });
    }

    if (pathname.includes('/domains')) {
      return json({ domains: [{ id: 'dom-1', hostname: 'localhost', is_primary: true, verified_at: '2026-12-01T00:00:00Z' }] });
    }

    if (pathname.includes('/settlement')) {
      return json({ settlement: null, payouts: [], summary: null });
    }

    if (pathname.includes('/donations')) {
      return json({ donations: [], total_raised_cents: 0, donor_count: 0, recent_donations: [] });
    }

    if (pathname.includes('/raffle/activity')) {
      return json({ logs: [], activity_logs: [] });
    }

    // Fail loudly on any unmocked endpoint so wrong API URLs cannot silently pass
    state.unmockedRequests.push(`${method} ${pathname}`);
    return json({ error: `Unmocked E2E API endpoint: ${method} ${pathname}` }, 501);
  });
}
