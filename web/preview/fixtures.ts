/**
 * Sample data for the public page preview (never bundled into the product).
 *
 * The template tenants are made up. The three client tenants carry only what
 * their public pages already say; any state they have not been in yet is filled
 * with obvious sample values and labelled as sample on screen.
 */
import samplePhoto from '../src/assets/course/horizon-wide.webp';
import type { PricedSponsorTier, Sponsor, Tournament } from '../src/services/api';
import type { Organization } from '../src/stores/organizationStore';

export const STATES = ['pre-open', 'open', 'nearly-full', 'one-place', 'waitlist', 'full', 'closed', 'event-day', 'finished', 'support-closed', 'paused', 'course-photo', 'words-only', 'long-names', 'bare', 'error'] as const;
export type State = (typeof STATES)[number];

export interface Tenant {
  key: string;
  label: string;
  /** The state this tenant is really in. Everything else on it is sample. */
  real?: State;
  organization: Organization;
  tournament: Tournament;
  tiers: PricedSponsorTier[];
  addOns?: unknown[];
}

const features = {
  raffle: true, live_scoring: true, sponsors: true, donations: true, employee_pricing: false,
  checkin_alpha_lanes: false, walkin_registration: true, waitlist: true, sponsor_checkout: true,
  tax_receipts: false, offseason_mode: false,
};

function tournament(over: Record<string, unknown>): Tournament {
  return {
    id: 1, year: 2027, edition: null, event_type: 'golf_tournament', status: 'open',
    registration_time: null, start_time: null, check_in_time: null, location_name: null, location_address: null,
    max_capacity: 144, reserved_slots: 0, entry_fee: 15000, entry_fee_dollars: 150, current_fee: 15000, current_fee_dollars: 150,
    fee_includes: null, tournament_info: null, checks_payable_to: null, contact_name: null, contact_phone: null, contact_email: null,
    registration_open: true, can_register: true, tournament_format: 'scramble', scoring_type: 'gross', team_size: 2, capacity_unit: 'players',
    team_categories: [], allow_partial_teams: false, handicap_required: false, handicap_max: null, use_flights: false, flights_config: {},
    early_bird_fee: null, early_bird_deadline: null, early_bird_active: false, registration_opens_at: null, registration_deadline: null,
    waitlist_enabled: true, waitlist_max: null, payment_instructions: null, allow_cash: true, allow_check: true, allow_card: true,
    payment_mode: 'platform_collect', processor_provider: 'stripe', external_checkout_configured: false, entry_fee_display: null,
    use_org_branding: true, homepage_config: {}, commemorative_banner_url: null, tribute_title: null, tribute_subtitle: null, story_photos: [],
    waiver_enabled: true, waiver_text: null, show_public_sponsors: true, sponsor_wall_title: null, public_listed: true, directory_listed: true,
    raffle_enabled: true, raffle_ticket_price_cents: 500, raffle_draw_time: null, raffle_description: null, raffle_bundles: [],
    raffle_hold_winner_on_screen: true, sponsor_tiers: [], shotgun_start: true, tee_times_enabled: false, event_schedule: null,
    total_holes: 18, course_configs: [{ key: 'course-1', name: 'Hole', hole_count: 18 }], features, sponsors: [],
    ...over,
  } as unknown as Tournament;
}

const tier = (id: number, key: string, label: string, dollars: number, max: number | null, left: number | null, slots: number, benefits: string[]): PricedSponsorTier => ({
  id, organization_id: 'sample', tournament_id: 1, key, label, description: null, price_cents: dollars * 100, included_player_slots: slots,
  max_quantity: max, claimed_count: 0, sold_count: 0, remaining_quantity: left, sold_out: left === 0, benefits, online_checkout_enabled: true, sort_order: id,
});

const sponsor = (id: number, name: string, key: Sponsor['tier'], display: string, hole?: number): Sponsor => ({
  id, name, tier: key, tier_display: display, hole_number: hole, major: key === 'title',
});

const HOLE_NAMES = ['Sample Hardware', 'Example Dental', 'Placeholder Print', 'Demo Roofing', 'Sample Bakery', 'Example Realty', 'Demo Tire', 'Sample Pharmacy', 'Placeholder Travel', 'Example Cafe', 'Demo Marine'];
const sampleSponsors = (): Sponsor[] => [
  sponsor(1, 'Sample Island Bank', 'title', 'Title sponsor'),
  sponsor(2, 'Example Motors', 'gold', 'Gold sponsor'),
  sponsor(3, 'Demo Insurance', 'gold', 'Gold sponsor'),
  sponsor(4, 'Placeholder Foods', 'silver', 'Silver sponsor'),
  sponsor(5, 'Sample Electric', 'silver', 'Silver sponsor'),
  sponsor(6, 'Example Shipping', 'silver', 'Silver sponsor'),
  ...HOLE_NAMES.map((name, index) => sponsor(10 + index, name, 'hole', 'Hole sponsor', [1, 2, 4, 5, 7, 8, 9, 11, 14, 16, 18][index])),
];
const sampleTiers = (): PricedSponsorTier[] => [
  tier(1, 'title', 'Title Sponsor', 5000, 1, 0, 8, ['Name on the event', 'Banner at the first tee']),
  tier(2, 'gold', 'Gold Sponsor', 2500, 4, 2, 4, ['Course signs', 'Logo on the event page']),
  tier(3, 'silver', 'Silver Sponsor', 1500, 8, 5, 2, ['Logo on the event page']),
  tier(4, 'hole', 'Hole Sponsor', 500, 18, 7, 0, ['Your sign at the tee box']),
];
const SAMPLE_TIER_LABELS = [
  { key: 'title', label: 'Title sponsor', sort_order: 0 }, { key: 'gold', label: 'Gold sponsors', sort_order: 1 },
  { key: 'silver', label: 'Silver sponsors', sort_order: 2 }, { key: 'hole', label: 'Hole sponsors', sort_order: 3 },
];
const SCHEDULE = '7:00 AM - Check-in and breakfast\n8:30 AM - Shotgun start\n1:30 PM - Lunch and scores\n2:30 PM - Raffle and awards';
const sampleDay = {
  start_time: '8:30 AM', check_in_time: '7:00 AM', event_schedule: SCHEDULE, sponsors: sampleSponsors(), sponsor_tiers: SAMPLE_TIER_LABELS,
};

function org(over: Partial<Organization> & Record<string, unknown>): Organization {
  return {
    id: 'sample', slug: 'sample', name: 'Sample', offseason_enabled: false, show_homepage_sponsors: true, payment_mode: 'platform_collect',
    processor_provider: 'stripe', homepage_config: {}, features, primary_host: null, tournament_count: 1, ...over,
  } as Organization;
}

const template = (key: string, label: string, theme: string, organization: Partial<Organization>, event: Record<string, unknown>): Tenant => ({
  key, label,
  organization: org({ slug: key, contact_phone: '671-555-0142', contact_email: 'hello@example.com', ...organization }),
  tournament: tournament({ ...sampleDay, theme_preset: theme, organization_slug: key, ...event }),
  tiers: sampleTiers(),
});

/**
 * Tournament pictures the owner has cleared. They are never in this public repo: a preview built with
 * VITE_PREVIEW_PHOTOS=1 expects them beside it under /photos, and on the real site they are uploaded to the event.
 */
const withPhotos = (photos: { url: string; caption: string }[]) => (import.meta.env.VITE_PREVIEW_PHOTOS
  ? { story_photos: photos, homepage_config: { sections: [{ key: 'story_strip', enabled: true }] } } : {});

const CLIENT_FEATURES = { ...features, donations: false, sponsor_checkout: false, live_scoring: false };

export const TENANTS: Tenant[] = [
  template('clean', 'Yardage book (Default Clean)', 'default-clean',
    { name: 'Banyan Cup', primary_color: '#14614A', accent_color: '#D9A441', settings: { homepage_tagline: 'One day, eighteen holes, every spring', homepage_stats: [{ value: '12', label: 'years played' }, { value: '36', label: 'teams in the field' }] } },
    { name: 'Banyan Cup', slug: 'banyan-cup', edition: '12th year', event_date: '2027-04-10', location_name: 'Sample Hills Golf Club', location_address: '12 Sample Road', format_name: '4-Person Scramble', team_size: 4, entry_fee: 60000, entry_fee_dollars: 600, current_fee: 60000, current_fee_dollars: 600, entry_fee_display: '$600/team', formatted_entry_fee_display: '$600/team', capacity_unit: 'teams', max_capacity: 36, fee_includes: 'Green fee, cart, breakfast, lunch' }),
  template('charity', 'The flag (Charity Bright)', 'charity-bright',
    { name: 'Sample Swim Fund', primary_color: '#0A6FA8', accent_color: '#FFC533', description: 'Sample Swim Fund pays for swim lessons and boat safety for island kids.', settings: { homepage_tagline: 'Every kid should know how to swim', homepage_mission: 'Sample Swim Fund pays for swim lessons and boat safety for island kids.' } },
    { name: 'Swing for Swim Lessons', slug: 'swing-for-swim', edition: '3rd Annual', event_date: '2027-04-24', location_name: 'Sample Bay Resort', format_name: '2-Person Scramble', formatted_entry_fee_display: '$300/team', entry_fee_display: '$300/team', entry_fee: 30000, entry_fee_dollars: 300, current_fee: 30000, current_fee_dollars: 300, capacity_unit: 'teams', max_capacity: 72, fee_includes: 'Green fee, cart, breakfast, lunch, one raffle ticket', raffle_description: '$5 a ticket, drawn at 2:30 PM' }),
  template('memorial', 'The program (Memorial Formal)', 'memorial-formal',
    { name: 'Fairhollow Memorial Committee', primary_color: '#233A52', accent_color: '#B99A5B', settings: { homepage_tagline: 'Played each May in his memory' } },
    { name: 'Orrin V. Fairhollow Memorial Golf Tournament', slug: 'fairhollow-memorial', edition: 'Ninth annual', event_date: '2027-05-29', location_name: 'Sample Coast Country Club', format_name: 'Individual Callaway', tournament_format: 'custom', team_size: 1, formatted_entry_fee_display: '$125/player', entry_fee_display: '$125/player', entry_fee: 12500, entry_fee_dollars: 125, current_fee: 12500, current_fee_dollars: 125, max_capacity: 120, fee_includes: 'Green fee, cart, breakfast, lunch', sponsor_wall_title: 'With thanks to' }),
  template('alumni', 'The shotgun start (Crest Classic)', 'crest-classic',
    { name: 'Samplewood Alumni', primary_color: '#1F3F8F', accent_color: '#E3B23C', settings: { homepage_tagline: 'Samplewood Academy alumni golf' } },
    { name: 'Samplewood Alumni Classic', slug: 'alumni-classic', edition: 'Hosted by the Class of 2007', event_date: '2027-05-22', location_name: 'Sample Valley Golf Links', format_name: '2-Person Scramble', formatted_entry_fee_display: '$150/player', fee_includes: 'Green fee, cart, breakfast, lunch' }),
  {
    key: 'fd', label: 'FD Alumni Golf', real: 'pre-open',
    organization: org({
      slug: 'fd-alumni-golf', name: 'FD Alumni Golf', description: 'Father Duenas Memorial School Alumni Golf Tournament hosted by Class of 2017',
      logo_url: '/images/fd-crest.png', primary_color: '#6B1D2F', website_url: 'https://fd-golf.shimizu-technology.com', primary_host: 'fd-golf.shimizu-technology.com', show_homepage_sponsors: false,
      settings: { accent_color: '#C5A059', secondary_color: '#4A1220' }, features: { ...features, raffle: false, live_scoring: false },
    }),
    tournament: tournament({
      name: 'FD Alumni Golf Tournament 2027', slug: 'fd-alumni-golf-2027', edition: '2027 Alumni Classic', status: 'closed', event_date: '2027-05-15',
      format_name: '2-Person Scramble', checks_payable_to: 'FDAA Class of 2017', registration_open: false, can_register: false,
      formatted_entry_fee_display: '$150/player', theme_preset: 'crest-classic', organization_slug: 'fd-alumni-golf', raffle_enabled: false,
      features: { ...features, raffle: false, live_scoring: false }, confirmed_count: 0,
    }),
    tiers: [
      tier(1, 'title', 'Title Sponsor', 5000, 1, 1, 8, ['Event naming recognition', '4 Two-Person Teams (8 players)', 'Banner & digital spotlight']),
      tier(2, 'gold', 'Gold Sponsor', 2500, 4, 4, 4, ['2 Two-Person Teams (4 players)', 'Course signage', 'Sponsor wall highlight']),
      tier(3, 'silver', 'Silver Sponsor', 1500, 8, 8, 4, ['2 Two-Person Teams (4 players)', 'Sponsor wall listing']),
      tier(4, 'hole', 'Hole Sponsor', 500, 18, 18, 0, ['Dedicated tee box sign', 'Digital sponsor recognition']),
    ],
  },
  {
    key: 'wishes', label: 'Golf for Wishes', real: 'finished',
    organization: org({
      slug: 'make-a-wish-guam', name: 'Make-A-Wish Guam & CNMI', logo_url: '/images/maw-logo.png', reversed_logo_url: '/images/maw-logo-rev.png',
      description: 'Together, we create life-changing wishes for children with critical illnesses.', primary_color: '#0057B8',
      contact_email: 'info@guam.wish.org', contact_phone: '671-649-9474', website_url: 'https://wish.org/guamcnmi', payment_mode: 'offline', processor_provider: 'none', show_homepage_sponsors: false,
      settings: { accent_color: '#F5A623', secondary_color: '#003D82', homepage_mission: 'Together we create life-changing wishes for children with critical illnesses', homepage_tagline: 'Granting wishes since 1988' },
      features: CLIENT_FEATURES,
    }),
    tournament: tournament({
      name: 'Golf for Wishes 2026', slug: 'golf-for-wishes-2026', year: 2026, edition: '1st Annual', status: 'completed', event_date: '2026-05-02',
      location_name: 'LeoPalace Resort Country Club', format_name: 'Two-Person Scramble', formatted_entry_fee_display: '$300/team', entry_fee_display: '$300/team',
      capacity_unit: 'teams', max_capacity: 72, theme_preset: 'charity-bright', organization_slug: 'make-a-wish-guam', payment_mode: 'offline', features: CLIENT_FEATURES,
      ...withPhotos([
        { url: '/photos/maw/2026-pfc-team.jpg', caption: 'The PFC Finance team at Golf for Wishes, 2026. Photo: PFC Finance' },
        { url: '/photos/maw/2024-hole-sign.jpg', caption: 'At the PFC Finance hole, Golf for Wishes 2024. Photo: PFC Finance' },
        { url: '/photos/maw/2025-sponsorship.jpg', caption: 'A Golf for Wishes sponsorship from Guam Premier Outlets, 2025. Photo: Guam Premier Outlets' },
      ]),
    }),
    tiers: [],
  },
  {
    key: 'muna', label: 'Edward A.P. Muna II Memorial', real: 'finished',
    organization: org({
      slug: 'giaa', name: 'GIAA Memorial Golf Tournament', logo_url: '/images/giaa-logo.png', description: 'Annual Memorial Golf Classic', primary_color: '#1B365D',
      contact_phone: '671.689.8677', website_url: 'https://giaa-tournament.com', payment_mode: 'offline', processor_provider: 'none', show_homepage_sponsors: false,
      settings: { accent_color: '#C5A059', secondary_color: '#0F223D' }, features: { ...CLIENT_FEATURES, raffle: false, employee_pricing: true },
    }),
    tournament: tournament({
      name: 'Edward A.P. Muna II Memorial Golf Tournament', slug: 'giaa-2026-1', year: 2026, edition: '5th', status: 'completed', event_date: 'January 9, 2026',
      location_name: 'Country Club of the Pacific', format_name: 'Individual Callaway', tournament_format: 'custom', team_size: 1, formatted_entry_fee_display: '$125/player', entry_fee_display: '$125/player',
      theme_preset: 'memorial-formal', organization_slug: 'giaa', payment_mode: 'offline', raffle_enabled: false, features: { ...CLIENT_FEATURES, raffle: false, employee_pricing: true },
      ...withPhotos([
        { url: '/photos/giaa/2026-between-carts.jpg', caption: 'The fifth annual tournament, January 2026. Photo: GIAA' },
        { url: '/photos/giaa/2025-at-the-flag.jpg', caption: 'The fourth annual, January 2025. Photo: GIAA' },
        { url: '/photos/giaa/2023-banner.jpg', caption: 'The second annual, January 2023. Photo: GIAA' },
      ]),
    }),
    tiers: [],
  },
];

function withField(base: Tournament, confirmed: number, more: Record<string, unknown>): Tournament {
  const max = base.max_capacity || 144;
  const remaining = Math.max(0, max - confirmed);
  const full = remaining === 0;
  return {
    ...base, status: 'open', registration_open: true, can_register: !full, confirmed_count: confirmed, public_confirmed_count: confirmed,
    at_capacity: full, public_at_capacity: full, public_capacity: max, public_capacity_remaining: remaining, capacity_remaining: remaining,
    capacity_summary: {
      capacity_unit: base.capacity_unit, team_size: base.team_size, allow_partial_teams: false, max_capacity: max, reserved_slots: 0, sponsor_reserved_slots: 0,
      sponsor_reserved: 0, effective_reserved: 0, public_capacity: max, confirmed_units: confirmed, public_confirmed_units: confirmed, sponsor_confirmed_units: 0,
      waitlist_units: 0, confirmed_registrations_count: confirmed, confirmed_players_count: confirmed, waitlist_registrations_count: 0, waitlist_players_count: 0,
      remaining, public_remaining: remaining, at_capacity: full, public_at_capacity: full,
    },
    ...more,
  } as unknown as Tournament;
}

export interface Scene {
  tenant: Tenant;
  state: State;
  sample: boolean;
  organization: Organization;
  tournaments: Tournament[];
  tiers: PricedSponsorTier[];
}

const LONG = 'The Forty-Seventh Annual Inter-Island Intercollegiate Alumni & Friends Championship Invitational';

export function buildScene(tenant: Tenant, state: State): Scene {
  const max = tenant.tournament.max_capacity || 144;
  const next = tenant.real && tenant.real === 'finished' && state !== 'finished'
    ? { ...tenant.tournament, name: tenant.tournament.name.replace('2026', '2027'), year: 2027, edition: null, event_date: '2027-06-12', ...sampleDay, raffle_enabled: tenant.key === 'wishes' } as unknown as Tournament
    : tenant.real && state !== tenant.real
      ? { ...tenant.tournament, ...sampleDay } as unknown as Tournament
      : tenant.tournament;
  let event = next;
  let organization = tenant.organization;
  let tiers = tenant.tiers;
  const closed = { registration_open: false, can_register: false };
  switch (state) {
    case 'pre-open':
      if (tenant.real !== 'pre-open') event = withField(next, 0, { ...closed, status: 'closed', registration_opens_at: '2027-02-01', sponsors: [] });
      if (!tenant.real) tiers = tiers.map((item) => ({ ...item, remaining_quantity: item.max_quantity, sold_out: false }));
      break;
    case 'open': event = withField(next, Math.round(max * 0.45), {}); break;
    case 'nearly-full': event = withField(next, max - 6, {}); break;
    case 'one-place': event = withField(next, max - 1, { waitlist_enabled: false, allow_partial_teams: true }); break;
    case 'waitlist': event = withField(next, max, { can_register: true }); break;
    case 'full': event = withField(next, max, { waitlist_enabled: false }); break;
    case 'closed': event = withField(next, max - 9, { ...closed, status: 'closed', registration_deadline: '2026-12-01' }); break;
    // The published event with online sponsorships and donations switched off. No date is added.
    case 'paused':
      event = withField(tenant.real ? tenant.tournament : next, 0, { ...closed, status: 'closed', registration_opens_at: null, sponsors: [], features: { ...next.features, sponsor_checkout: false, donations: false } });
      break;
    // Registration, sponsorships and donations all still shut, with a sample opening date.
    case 'support-closed':
      event = withField(next, 0, { ...closed, status: 'closed', registration_opens_at: '2027-03-15', sponsors: [], ...(tenant.key === 'fd' ? { event_schedule: null, start_time: null, check_in_time: null } : {}), features: { ...next.features, sponsor_checkout: false, donations: false } });
      break;
    // Stands in for a client's own course photo.
    case 'course-photo': event = withField(next, Math.round(max * 0.45), { banner_url_override: samplePhoto, homepage_config: { artwork_display: 'full_bleed_bg' } }); break;
    case 'words-only': event = withField(next, Math.round(max * 0.45), { homepage_config: { artwork_display: 'none' } }); break;
    case 'event-day': event = withField(next, max, { ...closed, status: 'in_progress' }); break;
    case 'finished': event = tenant.real === 'finished' ? { ...next, ...closed } : withField(next, max, { ...closed, status: 'completed' }); break;
    case 'long-names':
      organization = { ...organization, name: 'Inter-Island Intercollegiate Alumni & Friends Association' };
      event = withField(next, Math.round(max * 0.45), { name: tenant.tournament.theme_preset === 'memorial-formal' ? 'Captain Maximiliano Christopherson-Villagomez III Memorial Golf Tournament' : LONG, location_name: 'The Resort and Country Club at Northernmost Point' });
      break;
    case 'bare':
      event = withField({ ...next, sponsors: [], event_schedule: null, start_time: null, check_in_time: null, fee_includes: null, location_name: null, edition: null, event_date: null, raffle_enabled: false, features: { ...features, donations: false, sponsor_checkout: false, raffle: false, live_scoring: false } } as unknown as Tournament, 0, {});
      organization = { ...organization, settings: {}, description: undefined, contact_phone: undefined, contact_email: undefined };
      tiers = [];
      break;
    case 'error': break;
  }
  return { tenant, state, sample: !tenant.real || (tenant.real !== state && state !== 'paused'), organization, tournaments: [event], tiers };
}

const FIRST = ['Ana', 'Ben', 'Carla', 'Dee', 'Eli', 'Faye', 'Gus', 'Hana', 'Ike', 'June', 'Kai', 'Lena', 'Max', 'Nora', 'Otis', 'Pia'];
const LAST = ['Sample', 'Example', 'Demo', 'Placeholder'];
const person = (index: number) => `${FIRST[index % FIRST.length]} ${LAST[Math.floor(index / 4) % LAST.length]}`;

export function leaderboard(scene: Scene) {
  const event = scene.tournaments[0];
  // The same rule the API uses.
  const team = event.tournament_format === 'scramble';
  const done = event.status === 'completed';
  const started = done || event.status === 'in_progress';
  const scores = [-11, -9, -9, -8, -6, -6, -5, -3, -1, 0, 2, 4];
  return {
    tournament: { id: String(event.id), name: event.name, format: event.tournament_format, total_holes: 18, total_par: 72 },
    scoring_type: team ? 'team' : 'individual',
    last_updated: '2027-05-22T01:00:00Z',
    leaderboard: started ? scores.map((relative, index) => {
      const thru = done ? 18 : [16, 15, 17, 14, 16, 15, 13, 14, 12, 13, 11, 12][index];
      return {
        position: scores.indexOf(relative) + 1, golfer_id: team ? undefined : index + 1, group_id: team ? index + 1 : undefined, group_number: undefined,
        name: person(index), team_name: `Team ${LAST[index % 4]} ${index + 1}`, golfers: Array.from({ length: team ? event.team_size ?? 2 : 1 }, (_, member) => ({ id: index * 4 + member, name: person(index * 3 + member * 5) })),
        total_relative: relative, total_strokes: thru * 4 + relative, thru, holes_completed: thru, display_score: relative === 0 ? 'E' : relative > 0 ? `+${relative}` : String(relative),
      };
    }) : [],
  };
}

const PRIZES: [string, string, number, string | null][] = [
  ['Weekend for two at a sample hotel', 'grand', 80000, 'Example Resort'], ['Sample putter and a fitting', 'platinum', 45000, 'Demo Golf Shop'],
  ['Dinner for four', 'gold', 30000, 'Sample Kitchen'], ['A round for four', 'gold', 28000, null], ['Cooler and tumblers', 'silver', 15000, 'Placeholder Outfitters'],
  ['Car wash, ten visits', 'silver', 12000, 'Example Motors'], ['Coffee for a month', 'standard', 6000, 'Example Cafe'], ['Golf towel and balls', 'standard', 4000, null],
];

/** Prizes, winners and scores are always made up here, so those pages say so on real tenants too. */
export function showsSample(scene: Pick<Scene, 'sample'>, path: string): boolean {
  return scene.sample || /\/(raffle|leaderboard)\/?$/.test(path);
}

export function raffleBoard(scene: Scene) {
  const event = scene.tournaments[0];
  const won = event.status === 'completed' ? PRIZES.length : event.status === 'in_progress' ? 2 : 0;
  return {
    tournament: { id: String(event.id), name: event.name, raffle_enabled: event.raffle_enabled, raffle_draw_time: null, raffle_description: event.raffle_description, raffle_hold_winner_on_screen: true },
    prizes: PRIZES.map(([name, key, cents, sponsorName], index) => ({
      id: index + 1, name, description: null, value_cents: cents, value_dollars: cents / 100, tier: key, tier_display: key === 'standard' ? 'Prize' : key[0].toUpperCase() + key.slice(1),
      image_url: null, sponsor_name: sponsorName, sponsor_logo_url: null, position: index + 1, won: index >= PRIZES.length - won, claimed: false,
      winner: index >= PRIZES.length - won ? { name: person(index), won_at: '2027-05-22T04:30:00Z', ticket_number: `S-01${20 + index}` } : undefined,
    })),
    stats: { total_prizes: PRIZES.length, prizes_won: won, prizes_remaining: PRIZES.length - won, total_tickets_sold: event.status === 'open' ? 0 : 412 },
    last_updated: new Date().toISOString(),
  };
}
