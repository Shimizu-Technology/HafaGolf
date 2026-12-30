// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, type Tournament } from '../services/api';
import { OrgTournamentPage } from './OrgTournamentPage';
import { HOMEPAGE_SECTION_KEYS } from '../utils/homepageConfig';

const mocks = vi.hoisted(() => ({ homepageConfig: {} as { artwork_display?: 'full_bleed_bg' } }));
vi.mock('../components/OrganizationProvider', () => ({
  useOrganization: () => ({
    organization: {
      name: 'Highland Golf Club',
      slug: 'highland',
      settings: { homepage_mission: 'A community day in support of local families.' },
      homepage_config: mocks.homepageConfig,
      banner_url: '/images/org-banner.jpg',
      logo_url: '/images/organizer.png',
      reversed_logo_url: '/images/reversed.png',
    },
    isLoading: false,
  }),
}));
vi.mock('../components/SignedInAdminBar', () => ({ SignedInAdminBar: () => null }));

const tournament = {
  id: 13,
  slug: 'spring-open',
  name: 'Spring Open',
  edition: '5th',
  status: 'open',
  event_date: '2027-04-15',
  registration_open: true,
  can_register: true,
  max_capacity: 20,
  confirmed_count: 8,
  capacity_unit: 'teams',
  team_size: 4,
  use_org_branding: true,
  banner_url_override: '/images/event.jpg',
  signature_image_url_override: '/images/emblem.png',
  commemorative_banner_url: '/images/anniversary.png',
  tribute_title: 'A tournament in remembrance',
  tribute_subtitle: 'Celebrating those who brought us together',
  story_photos: [
    { url: '/images/first.jpg', caption: 'First story' },
    { url: '/images/second.jpg' },
    { url: '/images/third.jpg', caption: 'Third story' },
  ],
  raffle_enabled: true,
  features: { sponsor_checkout: true, donations: true },
  sponsors: [{ id: 1, name: 'Fairway Supplies', tier: 'gold', major: true }],
  sponsor_wall_title: 'Community Partners',
} as Tournament;

describe('public theme pack layouts', () => {
  let mount: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    mount = document.createElement('div');
    document.body.append(mount);
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    mount.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function renderTournament(theme: Tournament['theme_preset'], overrides?: Partial<Tournament>, sponsorTiers: unknown[] = []) {
    vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue({ ...tournament, theme_preset: theme, ...overrides });
    vi.spyOn(api, 'getSponsorTiers').mockResolvedValue({ sponsor_tiers: sponsorTiers } as unknown as Awaited<ReturnType<typeof api.getSponsorTiers>>);
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/spring-open']}>
          <Routes>
            <Route path="/:tournamentSlug" element={<OrgTournamentPage />} />
          </Routes>
        </MemoryRouter>
      );
    });
  }

  it('opens the memorial program with the supplied lockup, the tribute and the event photo', async () => {
    await renderTournament('memorial-formal');

    const header = mount.querySelector('[data-hero-variant="program"]')!;
    // The committee's own lockup carries the name, so it is not set a second time.
    expect(header.querySelector('h1 img')?.getAttribute('src')).toBe('/images/anniversary.png');
    expect(header.querySelector('h1 img')?.getAttribute('alt')).toBe('Spring Open');
    expect(header.querySelector('[data-status-pill]')?.textContent).toContain('Registration open');
    expect(header.textContent).toContain('5th annual');
    const day = mount.querySelector('#the-day')!;
    expect(day.textContent).toContain(tournament.tribute_title);
    expect(day.textContent).toContain(tournament.tribute_subtitle);
    expect(mount.querySelector('#photos img[src="/images/event.jpg"]')).toBeTruthy();
  });

  it('opens the charity template on the flag, with every way to help, the mission and safe sponsor links', async () => {
    await renderTournament('charity-bright', {
      event_schedule: '7:00 am — Check-in\n8:00 am — Shotgun start',
      sponsors: [
        { ...tournament.sponsors![0], website_url: 'javascript:alert(1)' },
        { id: 2, name: 'Island Golf', tier: 'gold', tier_display: 'Gold', major: true, website_url: 'https://island-golf.example/' },
      ],
    });

    const page = mount.querySelector('[data-line-skin="charity-bright"]')!;
    const header = page.querySelector('[data-hero-variant="flag"]')!;
    expect(header.querySelector('.sc-flag-cloth')?.textContent).toBe('Apr15');
    expect(header.textContent).toContain('Illustration, not the actual course');
    expect(page.querySelector('#mission')?.textContent).toContain('A community day in support of local families.');
    expect(Array.from(page.querySelectorAll('#ways h3'), (heading) => heading.textContent)).toEqual(['Give', 'Raffle']);
    expect(page.querySelector('#the-day')?.textContent).toContain('Shotgun start');
    expect(page.querySelector('#partners')?.textContent).toContain('Community Partners');
    const sponsorLinks = Array.from(page.querySelectorAll('#partners a'), (link) => link.getAttribute('href'));
    expect(sponsorLinks).toEqual(['https://island-golf.example/']);
    expect(page.querySelector('#photos')?.textContent).toContain('First story');
  });

  it.each(['default-clean', 'charity-bright', 'memorial-formal', 'crest-classic'] as const)('says a date and price are tentative, and offers no sign-up (%s)', async (theme) => {
    const closed = { status: 'closed', registration_open: false, can_register: false, confirmed_count: 0, event_date: '2099-05-15', entry_fee: 15000, capacity_unit: 'players' } as const;
    await renderTournament(theme, { ...closed, tentative_date: true, tentative_price: true });

    const header = mount.querySelector('[data-hero-variant]')!;
    expect(header.textContent).toContain('May 15, 2099 (tentative)');
    expect(header.textContent).toContain('$150 per player (tentative)');
    expect(mount.querySelector('#not-yet')?.textContent).toContain('The date is tentative and may change.');
    const flag = mount.querySelector('.sc-flag-cloth');
    if (theme === 'charity-bright') expect(flag?.textContent).toBe('Golf day');
    expect(mount.querySelector('a[href*="/register"]')).toBeNull();
  });

  it.each(['default-clean', 'charity-bright', 'memorial-formal', 'crest-classic'] as const)('says nothing about it once they are confirmed (%s)', async (theme) => {
    await renderTournament(theme, { status: 'closed', registration_open: false, can_register: false, confirmed_count: 0, event_date: '2099-05-15', entry_fee: 15000, tentative_date: false, tentative_price: false });
    expect(mount.textContent).toContain('May 15, 2099');
    if (theme === 'charity-bright') expect(mount.querySelector('.sc-flag-cloth')?.textContent).toBe('May15');
    expect(mount.textContent).not.toMatch(/tentative/i);
  });

  it.each(['default-clean', 'charity-bright', 'memorial-formal', 'crest-classic'] as const)('says the field is full beside a hole level that brings players (%s)', async (theme) => {
    const hole = { id: 3, key: 'hole', label: 'Hole Sponsor', price_cents: 50000, benefits: [], included_player_slots: 2, max_quantity: 18, remaining_quantity: 9, sold_out: false };
    await renderTournament(theme, { at_capacity: true }, [hole]);
    await act(async () => { await Promise.resolve(); });
    const notes = Array.from(mount.querySelectorAll('.st-tiers-note'));
    expect(notes).toHaveLength(1);
    expect(notes[0].closest('section')?.id).toBe(theme === 'crest-classic' ? 'holes' : 'sponsor');
  });

  it('still offers the day for a calendar once registration closes', async () => {
    await renderTournament('crest-classic', { status: 'closed', can_register: false, registration_open: false });
    expect(mount.querySelector('#not-yet')?.textContent).toContain('Registration closed.');
    expect(mount.querySelector('#not-yet a[href^="https://calendar.google.com"]')).toBeTruthy();
  });

  it.each(['default-clean', 'charity-bright', 'memorial-formal', 'crest-classic'] as const)('lets a golfer keep the date on %s before sign-ups open', async (theme) => {
    await renderTournament(theme, { status: 'closed', can_register: false, registration_open: false, registration_opens_at: '2099-02-01', event_date: '2099-05-15', confirmed_count: 0 });
    expect([...mount.querySelectorAll('header .sc-actions a')].map((link) => link.textContent)).toEqual(['Become a sponsor', 'Save the date']);
    expect(mount.querySelector('#not-yet')?.textContent).toContain('Add to Google Calendar');
  });

  it('leads with the day, not the raffle, when nothing else can be done yet', async () => {
    await renderTournament('default-clean', { status: 'closed', can_register: false, registration_open: false, raffle_enabled: true, features: { ...tournament.features!, sponsor_checkout: false, donations: false } });
    expect([...mount.querySelectorAll('header .sc-actions a')].map((link) => link.textContent)).toEqual(['Save the date', 'Raffle board']);
  });

  it('does not say how to pay once nobody can enter', async () => {
    await renderTournament('default-clean', { status: 'in_progress', can_register: false, registration_open: false });
    expect(mount.textContent).not.toContain('How do I pay?');
  });

  it('marks the sponsored holes on the opening while holes are for sale', async () => {
    await renderTournament('crest-classic', { total_holes: 18, sponsors: [{ id: 1, name: 'Sample Bakery', tier: 'hole', tier_display: 'Hole', major: false, hole_number: 4 }] },
      [{ id: 1, key: 'hole', label: 'Hole Sponsor', price_cents: 50000, benefits: [], included_player_slots: 0, max_quantity: 18, remaining_quantity: 17, sold_out: false }]);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
    expect([...mount.querySelectorAll('.sc-routing-flags i:not([data-open])')].map((flag) => flag.textContent)).toEqual(['4']);
    expect(mount.querySelector('.sc-flag-key')?.textContent).toBe('SponsoredOpen to sponsor');
  });

  it('has no date to save after the event', async () => {
    await renderTournament('crest-classic', { status: 'completed', can_register: false, registration_open: false });
    expect(mount.querySelector('#not-yet')).toBeNull();
  });

  it('flies "Today" on the flag during the event', async () => {
    await renderTournament('charity-bright', { status: 'in_progress', can_register: false, registration_open: false });
    expect(mount.querySelector('.sc-flag-cloth')?.textContent).toBe('Today');
    expect(mount.querySelector('header [data-status-pill]')?.textContent).toContain('Playing today');
    expect(mount.querySelector('a[href="/spring-open/register"]')).toBeNull();
  });

  it('keeps an enabled raffle easy to find after registration closes', async () => {
    await renderTournament('charity-bright', {
      status: 'completed',
      can_register: false,
      registration_open: false,
      features: { ...tournament.features!, sponsor_checkout: false, donations: false },
    });

    const header = mount.querySelector('[data-hero-variant="flag"]')!;
    expect(header.querySelector('a[href="/spring-open/raffle"]')).toBeTruthy();
    expect(header.textContent).toContain('Raffle board');
    expect(header.querySelector('a[href$="/sponsor"]')).toBeNull();
    expect(header.querySelector('a[href$="/donate"]')).toBeNull();
  });

  it.each(['default-clean', 'charity-bright', 'memorial-formal', 'crest-classic'] as const)(
    'puts a real course photo in the %s opening and drops the drawing with its label',
    async (theme) => {
      await renderTournament(theme, {
        homepage_config: { archetype: 'scenic-photo', hero_surface: 'photo_scrim', artwork_display: 'full_bleed_bg' },
      });

      const header = mount.querySelector<HTMLElement>('[data-hero-variant]')!;
      expect(header.dataset.photo).toBe('true');
      expect(header.style.getPropertyValue('--sc-photo')).toBe('url("/images/event.jpg")');
      expect(header.textContent).not.toContain('Illustration');
      expect(header.querySelector('.sc-flight, .sc-routing-flags')).toBeNull();
      expect(mount.querySelector('#photos img[src="/images/event.jpg"]')).toBeNull();
    }
  );

  it('honors disabled artwork and logo on the charity template', async () => {
    await renderTournament('charity-bright', {
      homepage_config: { archetype: 'charity-showcase', artwork_display: 'none', logo_display: 'none' },
    });

    const header = mount.querySelector('[data-hero-variant="flag"]')!;
    expect(header.querySelector('img, .sc-sea')).toBeNull();
    expect(header.textContent).not.toContain('Illustration');
    expect(mount.querySelector('img[src="/images/event.jpg"]')).toBeNull();
    expect(header.querySelector('a[href="/"]')?.textContent).toContain('Highland Golf Club');
  });

  it('shows the crest, eighteen flags, the facts once, progress and one main action on crest-classic', async () => {
    await renderTournament('crest-classic', {
      homepage_config: { sections: [{ key: 'story_strip', enabled: true }] },
    });

    const page = mount.querySelector('[data-line-page="event"]')!;
    const header = mount.querySelector('[data-hero-variant="board"]')!;
    expect(page.getAttribute('data-theme-pack')).toBe('crest-classic');
    // The tournament's own crest wins over the organization logo.
    expect(header.querySelector('.sc-crest')?.getAttribute('src')).toBe('/images/emblem.png');
    expect(header.querySelector('img[src="/images/organizer.png"]')).toBeNull();
    expect(header.querySelectorAll('.sc-routing-flags > span')).toHaveLength(18);
    expect(header.querySelector('figcaption')?.textContent).toBe('Illustration, not the actual course');
    expect(header.querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('40');
    expect(header.querySelector('.sc-actions a')?.getAttribute('href')).toBe('/spring-open/register');
    expect(header.querySelector('.sc-actions a')?.textContent).toContain('Register your team');
    expect(header.querySelector('[data-scorecard="facts"]')?.textContent).toContain('Apr 15');
    expect(page.textContent!.split('Apr 15').length - 1).toBe(1);
    expect(mount.querySelectorAll('#photos img').length).toBeGreaterThanOrEqual(3);
    expect(mount.querySelector('#support a[href="/highland/tournaments/spring-open/donate"]')).toBeTruthy();
  });

  it('announces pending tournament data', async () => {
    vi.spyOn(api, 'getOrganizationTournament').mockImplementation(() => new Promise(() => {}));
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/spring-open']}>
          <Routes>
            <Route path="/:tournamentSlug" element={<OrgTournamentPage />} />
          </Routes>
        </MemoryRouter>
      );
    });
    expect(mount.querySelector('[role="status"]')?.textContent).toContain('Loading tournament');
  });

  it('shows the event logo, not the organization logo, when the event has its own', async () => {
    await renderTournament('default-clean', { use_org_branding: false, signature_image_url_override: null, logo_url_override: '/images/event-logo.png' });
    expect(mount.querySelector('.st-bar img')?.getAttribute('src')).toBe('/images/event-logo.png');
    expect(mount.querySelector('img[src="/images/organizer.png"]')).toBeNull();
  });

  it('keeps the event logo when the event also has a second emblem', async () => {
    await renderTournament('default-clean', { use_org_branding: false, logo_url_override: '/images/event-logo.png' });
    expect(mount.querySelector('.st-bar img')?.getAttribute('src')).toBe('/images/event-logo.png');
  });

  it.each([
    ['charity-bright', 'org_logo', '/images/organizer.png'],
    ['charity-bright', 'reversed_logo', '/images/reversed.png'],
    ['default-clean', 'reversed_logo', '/images/organizer.png'],
  ] as const)('on %s, a logo set to %s shows %s', async (theme, logo_display, src) => {
    await renderTournament(theme, { use_org_branding: true, signature_image_url_override: null, homepage_config: { logo_display } });
    expect(mount.querySelector('.st-bar-home img')?.getAttribute('src')).toBe(src);
  });

  it('shows the organization logo when the organizer picked it by name', async () => {
    await renderTournament('default-clean', { use_org_branding: false, logo_url_override: '/images/event-logo.png', homepage_config: { logo_display: 'org_logo' } });
    expect(mount.querySelector('img[src="/images/event-logo.png"]')).toBeNull();
    expect(mount.querySelector('.st-bar-home img')?.getAttribute('src')).toBe('/images/organizer.png');
  });

  it('fills the opening with the organization banner when the organizer chose that', async () => {
    mocks.homepageConfig.artwork_display = 'full_bleed_bg';
    try {
      await renderTournament('default-clean', { banner_url_override: null });
      expect(mount.querySelector('header[data-photo]')?.getAttribute('style')).toContain('/images/org-banner.jpg');
      expect(mount.querySelector('#photos img[src="/images/org-banner.jpg"]')).toBeNull();
    } finally {
      delete mocks.homepageConfig.artwork_display;
    }
  });

  it('gives the address with the venue, and marks terms the figures repeat', async () => {
    const terms = { location_name: 'Example Links', location_address: '1 Fairway Road', format_name: '4-Person Scramble' };
    await renderTournament('default-clean', terms);
    expect(mount.querySelector('header .sc-when')?.textContent).toContain('1 Fairway Road');
    expect(mount.querySelector('header .sc-terms')?.hasAttribute('data-below')).toBe(true);
  });

  it('keeps the address in the opening when the details card is off', async () => {
    await renderTournament('default-clean', { location_name: 'Example Links', location_address: '1 Fairway Road', homepage_config: { sections: [{ key: 'event_details_card', enabled: false }] } });
    expect(mount.querySelector('header .sc-when')?.textContent).toContain('1 Fairway Road');
  });

  it('keeps the terms on every width when the figures are switched off', async () => {
    await renderTournament('default-clean', { format_name: '4-Person Scramble', homepage_config: { sections: [{ key: 'key_stats_bar', enabled: false }] } });
    expect(mount.querySelector('header .sc-callouts > div')).toBeNull();
    expect(mount.querySelector('header .sc-terms')?.textContent).toContain('4-Person Scramble');
    expect(mount.querySelector('header .sc-terms')?.hasAttribute('data-below')).toBe(false);
  });

  it('sets a photo credit apart from its caption', async () => {
    await renderTournament('charity-bright', { story_photos: [{ url: '/images/first.jpg', caption: 'The first tee, 2026. Photo: Sample Club' }, { url: '/images/second.jpg', caption: 'Photo: Sample Club' }] });
    const [first, second] = mount.querySelectorAll('#photos figure:not(.st-photo-wide)');
    expect(first.querySelector('img')?.alt).toBe('The first tee, 2026.');
    expect(first.querySelector('small')?.textContent).toBe('Photo: Sample Club');
    expect(second.querySelector('figcaption')?.textContent).toBe('Photo: Sample Club');
  });

  it.each([
    ['memorial-formal', 'closed', undefined],
    ['crest-classic', 'closed', '2099-03-15'],
  ] as const)('sends no opening link on %s to a section the page does not have', async (theme, status, opens) => {
    await renderTournament(theme, {
      status, registration_opens_at: opens, confirmed_count: 0, registration_open: false, can_register: false, raffle_enabled: false, sponsors: [], event_date: null, format_name: null, tournament_format: 'scramble', team_size: 2,
      tribute_title: null, tribute_subtitle: null, features: { ...tournament.features!, sponsor_checkout: false, donations: false },
    });
    expect(mount.querySelectorAll('header .sc-actions a[href="#the-day"]')).toHaveLength(theme === 'crest-classic' ? 1 : 0);
    for (const link of mount.querySelectorAll('header .sc-actions a[href^="#"]')) expect(mount.querySelector(link.getAttribute('href')!)).toBeTruthy();
  });

  it('honors all disabled sections in Crest homepage settings', async () => {
    await renderTournament('crest-classic', {
      event_schedule: '7:00 am Check-in',
      contact_name: 'Demo Organizer',
      homepage_config: { sections: HOMEPAGE_SECTION_KEYS.map((key) => ({ key, enabled: false })) },
    });

    expect(mount.querySelector('[data-scorecard]')).toBeNull();
    expect(mount.querySelector('#the-day')).toBeNull();
    expect(mount.querySelector('#play')).toBeNull();
    expect(mount.querySelector('#sponsor')).toBeNull();
    expect(mount.querySelector('#give')).toBeNull();
    expect(mount.textContent).not.toContain('First story');
    expect(mount.textContent).not.toContain('Community Partners');
    expect(mount.textContent).not.toContain('Demo Organizer');
    expect(mount.textContent).not.toContain('See the raffle prizes');
    expect(mount.querySelector('header a[href="/spring-open/register"]')).toBeTruthy();
  });

  // This style has no figures strip in its opening, so the key stats are printed in "Details of play".
  it('prints only the key stats under "Details of play" when just the details card is off', async () => {
    await renderTournament('memorial-formal', {
      checks_payable_to: 'Sample Club', event_schedule: null,
      homepage_config: { sections: [{ key: 'key_stats_bar', enabled: true }, { key: 'event_details_card', enabled: false }] },
    });
    const labels = [...mount.querySelectorAll('#play dt')].map((item) => item.textContent);
    expect(labels).toContain('Entry');
    expect(labels).not.toContain('Entry includes');
    expect(labels).not.toContain('Checks payable to');
  });

  it('keeps Register in the memorial opening when event_details_card is hidden', async () => {
    await renderTournament('memorial-formal', {
      homepage_config: {
        archetype: 'ceremonial-light',
        sections: [{ key: 'event_details_card', enabled: false }],
      },
    });

    const header = mount.querySelector('[data-hero-variant="program"]')!;
    expect(header.querySelector('a[href="/spring-open/register"]')).toBeTruthy();
    expect(mount.querySelector('#play')).toBeNull();
  });

  it.each(['none', 'org_logo'] as const)('sets the name in type when logo_display is %s', async (logo_display) => {
    await renderTournament('memorial-formal', { homepage_config: { logo_display } });
    expect(mount.querySelector('img[src="/images/anniversary.png"]')).toBeNull();
    expect(mount.querySelector('h1')?.textContent).toContain('Spring Open');
  });

  it('keeps the raffle when only its own switch is on, and uses a saved series label', async () => {
    await renderTournament('charity-bright', {
      homepage_config: { eyebrow_label: 'Island Series', sections: [{ key: 'action_cards', enabled: false }, { key: 'raffle_spotlight', enabled: true }] },
    });
    expect([...mount.querySelectorAll('[data-way]')].map((item) => item.getAttribute('data-way'))).toEqual(['raffle']);
    expect(mount.querySelector('header')?.textContent).toContain('Island Series');
  });

  it('uses the reversed wordmark on the charity template', async () => {
    await renderTournament('charity-bright', {
      homepage_config: {
        archetype: 'charity-showcase',
        artwork_display: 'showcase_split',
        logo_display: 'reversed_logo',
      },
    });

    const header = mount.querySelector('[data-hero-variant="flag"]')!;
    expect(header.querySelector('img[src="/images/reversed.png"]')).toBeTruthy();
  });

  it('shows the organization name when all crest, logo, and photo sources are absent', async () => {
    await renderTournament('crest-classic', {
      banner_url_override: null,
      signature_image_url_override: null,
      logo_url_override: null,
      homepage_config: { archetype: 'varsity-crest', logo_display: 'none', artwork_display: 'emblem_lockup' },
    });

    const header = mount.querySelector('[data-hero-variant="board"]')!;
    expect(header.querySelector('img')).toBeNull();
    expect(header.querySelector('a[href="/"]')?.textContent).toContain('Highland Golf Club');
  });

  it('opens the yardage book with the facts on the hole and honors a hidden sponsor wall', async () => {
    await renderTournament('default-clean', { show_public_sponsors: false, format_name: '4-Person Scramble', shotgun_start: true });

    const header = mount.querySelector('[data-hero-variant="yardage"]')!;
    expect(header.querySelector('h1')?.textContent).toBe('Spring Open');
    expect(header.querySelector('.sc-callouts')?.textContent).toContain('4-Person Scramble');
    expect(header.querySelector('figcaption')?.textContent).toBe('Illustration, not the actual course');
    expect(mount.textContent).not.toContain('Community Partners');
  });

  it('shows when registration opens, offers sponsor and donate, and hides an empty progress bar', async () => {
    await renderTournament('crest-classic', {
      status: 'closed',
      registration_open: false,
      registration_opens_at: '2027-03-15',
      can_register: false,
      confirmed_count: 0,
      max_capacity: 144,
      capacity_unit: 'players',
      team_size: 2,
      raffle_enabled: false,
      features: { sponsor_checkout: true, donations: true },
    });

    const header = mount.querySelector('[data-hero-variant="board"]')!;
    expect(header.querySelector('[data-status-pill]')?.textContent).toContain('Registration opens March 15');
    expect(header.textContent).not.toContain('Registration Closed');
    expect(header.querySelector('[role="meter"]')).toBeNull();
    expect(header.querySelector('a[href="/highland/tournaments/spring-open/sponsor"]')).toBeTruthy();
    expect(header.querySelector('a[href="/highland/tournaments/spring-open/donate"]')).toBeTruthy();

    expect(mount.textContent).not.toMatch(/\$0\b|0 supporters|0%/);
    expect(mount.querySelector('#questions')?.textContent).toContain('When can I register?');
  });

  it('leaves no way to pay when registration, sponsorships and donations are all still shut', async () => {
    await renderTournament('crest-classic', {
      status: 'closed', registration_open: false, registration_opens_at: '2099-03-15', event_date: '2099-05-15', can_register: false, confirmed_count: 0,
      raffle_enabled: false, sponsors: [], format_name: '2-Person Scramble', tournament_format: 'scramble', team_size: 2, features: { ...tournament.features!, sponsor_checkout: false, donations: false },
    });

    expect(mount.querySelector('header [data-status-pill]')?.textContent).toContain('Registration opens March 15, 2099');
    expect(mount.querySelector('a[href$="/register"], a[href$="/sponsor"], a[href$="/donate"]')).toBeNull();
    expect(mount.querySelector('#sponsor, #support, #holes')).toBeNull();
    const next = mount.querySelector<HTMLAnchorElement>('header .sc-actions a')!;
    expect(mount.querySelector(next.getAttribute('href')!)).toBeTruthy();
    expect(mount.querySelector('#not-yet')?.textContent).toContain('online sponsorships and online donations aren’t open yet');
  });
});
