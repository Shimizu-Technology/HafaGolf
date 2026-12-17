// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, type Tournament } from '../services/api';
import { OrgTournamentPage } from './OrgTournamentPage';
import { HOMEPAGE_SECTION_KEYS } from '../utils/homepageConfig';

vi.mock('../components/OrganizationProvider', () => ({
  useOrganization: () => ({
    organization: {
      name: 'Highland Golf Club',
      slug: 'highland',
      settings: { homepage_mission: 'A community day in support of local families.' },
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

  async function renderTournament(theme: Tournament['theme_preset'], overrides?: Partial<Tournament>) {
    vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue({ ...tournament, theme_preset: theme, ...overrides });
    vi.spyOn(api, 'getSponsorTiers').mockResolvedValue({ sponsor_tiers: [] } as unknown as Awaited<ReturnType<typeof api.getSponsorTiers>>);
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

  it('uses ceremonial-light with single deduplicated commemorative logo, tribute silhouette, and structured Event Details card', async () => {
    await renderTournament('memorial-formal');

    const header = mount.querySelector('[data-hero-variant="ceremonial"]')!;
    // Single-logo deduplication: commemorative banner wins without duplicating the org logo
    expect(header.querySelector('img[alt="Commemorative banner"]')?.getAttribute('src')).toBe('/images/anniversary.png');
    expect(header.querySelector('img[alt="Highland Golf Club"]')).toBeNull();
    expect(header.querySelector('img[alt="Tribute emblem"]')?.getAttribute('src')).toBe('/images/emblem.png');
    expect(header.querySelector('[data-status-pill="open"]')).toBeTruthy();
    expect(header.textContent).toContain('5th Annual');
    expect(header.textContent).toContain(tournament.tribute_title);
    expect(header.textContent).toContain(tournament.tribute_subtitle);
    expect(mount.textContent).toContain('Event Details');
    expect(mount.textContent).not.toContain('Story & Impact');
  });

  it('uses the mission line opening with a scorecard, published artwork and support actions', async () => {
    await renderTournament('charity-bright', {
      event_schedule: '7:00 am — Check-in\n8:00 am — Shotgun start',
      sponsors: [
        { ...tournament.sponsors![0], website_url: 'javascript:alert(1)' },
        { id: 2, name: 'Island Golf', tier: 'gold', tier_display: 'Gold', major: true, website_url: 'https://island-golf.example/' },
      ],
    });

    const page = mount.querySelector('[data-line-skin="charity-bright"]')!;
    const header = page.querySelector('[data-hero-variant="line"]')!;
    expect(header.textContent).toContain('A community day in support of local families.');
    expect(header.querySelector('[data-photo-slot="event-photo"] img')?.getAttribute('src')).toBe('/images/event.jpg');
    expect(header.querySelector('[data-scorecard="facts"]')?.textContent).toContain('Apr 15');
    expect(page.querySelector('[data-signature="shotgun-line"]')).toBeNull();
    expect(page.querySelector('.line-mission-trail')).toBeTruthy();
    expect(page.querySelectorAll('.line-mission-trail-stop')).toHaveLength(2);
    expect(page.querySelectorAll('#partners li')).toHaveLength(2);
    expect(page.querySelector('#partners li:first-child a')).toBeNull();
    expect(page.querySelector('#partners li:last-child a')?.getAttribute('href')).toBe('https://island-golf.example/');
    expect(page.querySelectorAll('[data-photo-slot="story-photos"] figure')).toHaveLength(3);
    expect(page.querySelector('#give')?.textContent).toContain('See the raffle prizes');
    expect(page.querySelector('#give')?.textContent).toContain('Donate');
    expect(page.textContent).toContain('Community Partners');
  });

  it('keeps an enabled raffle easy to find after registration closes', async () => {
    await renderTournament('charity-bright', {
      status: 'completed',
      can_register: false,
      registration_open: false,
      features: { ...tournament.features!, sponsor_checkout: false, donations: false },
    });

    const header = mount.querySelector('[data-hero-variant="line"]')!;
    expect(header.querySelector('a[href="/spring-open/raffle"]')?.textContent).toContain('View raffle');
    expect(header.querySelector('a[href$="/sponsor"]')).toBeNull();
    expect(header.querySelector('a[href$="/donate"]')).toBeNull();
  });

  it('honors scenic-photo full-bleed artwork and the reversed wordmark on the line layout', async () => {
    await renderTournament('charity-bright', {
      homepage_config: { archetype: 'scenic-photo', hero_surface: 'photo_scrim', artwork_display: 'full_bleed_bg' },
    });

    const header = mount.querySelector('[data-hero-variant="line"]')!;
    expect(header.getAttribute('data-artwork-display')).toBe('full_bleed_bg');
    expect(header.querySelector('img[src="/images/event.jpg"]')?.classList).toContain('object-cover');
    expect(header.querySelector('img[src="/images/reversed.png"]')).toBeTruthy();
    expect(header.querySelector('[data-photo-slot="event-photo"]')).toBeNull();
  });

  it('honors disabled artwork and logo on the charity line opening', async () => {
    await renderTournament('charity-bright', {
      homepage_config: { archetype: 'charity-showcase', artwork_display: 'none', logo_display: 'none' },
    });

    const header = mount.querySelector('[data-hero-variant="line"]')!;
    expect(header.getAttribute('data-artwork-display')).toBe('none');
    expect(header.querySelector('img')).toBeNull();
    expect(header.querySelector('a[href="/"]')?.textContent).toContain('Highland Golf Club');
  });

  it('shows the crest, the scorecard facts once, registration progress, and one primary action on crest-classic', async () => {
    await renderTournament('crest-classic', {
      homepage_config: { sections: [{ key: 'story_strip', enabled: true }] },
    });

    const page = mount.querySelector('[data-line-page="event"]')!;
    const header = mount.querySelector('[data-hero-variant="crest"]')!;
    expect(page.getAttribute('data-theme-pack')).toBe('crest-classic');
    // Tournament crest (signature image) wins over the organization logo.
    expect(header.querySelector('img[src="/images/emblem.png"]')).toBeTruthy();
    expect(header.querySelector('img[src="/images/organizer.png"]')).toBeNull();
    expect(header.querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('40');
    expect(header.querySelector('a[href="/spring-open/register"]')?.textContent).toContain('Register your team');
    // Event photo slot carries the banner when one is set.
    expect(header.querySelector('[data-photo-slot="event-photo"] img')?.getAttribute('src')).toBe('/images/event.jpg');
    // The date shows once in the scorecard, not in repeated cards.
    const facts = header.querySelector('[data-scorecard="facts"]')!;
    expect(facts.textContent).toContain('Apr 15');
    expect(page.textContent!.split('Apr 15').length - 1).toBe(1);
    expect(mount.querySelector('[data-action-card="true"]')).toBeNull();
    // Hole card with the signature shotgun line, plus the story photos.
    expect(mount.querySelector('[data-signature="shotgun-line"]')).toBeTruthy();
    expect(mount.querySelectorAll('[data-photo-slot="story-photos"] figure')).toHaveLength(3);
    expect(mount.querySelector('#sponsor')).toBeTruthy();
    expect(mount.querySelector('#give a[href="/highland/tournaments/spring-open/donate"]')).toBeTruthy();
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

  it('keeps a hero Register CTA on ceremonial-light when event_details_card is hidden', async () => {
    await renderTournament('memorial-formal', {
      homepage_config: {
        archetype: 'ceremonial-light',
        sections: [{ key: 'event_details_card', enabled: false }],
      },
    });

    const header = mount.querySelector('[data-hero-variant="ceremonial"]')!;
    expect(header.querySelector('a[href="/spring-open/register"]')).toBeTruthy();
  });

  it('uses the reversed wordmark in the charity showcase when selected', async () => {
    await renderTournament('charity-bright', {
      homepage_config: {
        archetype: 'charity-showcase',
        artwork_display: 'showcase_split',
        logo_display: 'reversed_logo',
      },
    });

    const header = mount.querySelector('[data-hero-variant="line"]')!;
    expect(header.querySelector('img[src="/images/reversed.png"]')).toBeTruthy();
  });

  it('collapses crest-classic visual frame when all crest, logo, and photo sources are absent', async () => {
    await renderTournament('crest-classic', {
      banner_url_override: null,
      signature_image_url_override: null,
      logo_url_override: null,
      homepage_config: { archetype: 'varsity-crest', logo_display: 'none', artwork_display: 'emblem_lockup' },
    });

    const header = mount.querySelector('[data-hero-variant="crest"]')!;
    expect(header.querySelector('img')).toBeNull();
    expect(header.querySelector('svg.lucide-shield')).toBeNull();
    // A ruled monogram stands in for the crest.
    expect(header.querySelector('[aria-label="Highland Golf Club monogram"]')?.textContent).toBe('HG');
  });

  it('uses the editorial layout without a tribute, story strip, or meter and honors a hidden sponsor wall', async () => {
    await renderTournament('default-clean', { show_public_sponsors: false });

    const header = mount.querySelector('[data-hero-variant="editorial"]')!;
    expect(header.querySelector('h1')?.textContent).toBe('Spring Open');
    expect(header.querySelector('img[src="/images/event.jpg"]')?.classList).toContain('object-contain');
    expect(header.querySelector('[role="meter"], .memorial-hairline')).toBeNull();
    expect(mount.querySelector('figure')).toBeNull();
    expect(mount.textContent).not.toContain('Community Partners');
  });

  it('shows pre-open status with Sponsor & Donate hero CTAs, hides 0% progress bar, and sizes action grid to card count', async () => {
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

    const header = mount.querySelector('[data-hero-variant="crest"]')!;
    expect(header.querySelector('[data-status-pill="coming_soon"]')?.textContent).toContain('Registration opens March 15');
    expect(header.textContent).not.toContain('Registration Closed');
    expect(header.querySelector('[role="meter"]')).toBeNull();
    expect(header.querySelector('a[href="/highland/tournaments/spring-open/sponsor"]')).toBeTruthy();
    expect(header.querySelector('a[href="/highland/tournaments/spring-open/donate"]')).toBeTruthy();

    // Sponsor and donate each appear once in the opening; no zero totals are shown.
    expect(header.querySelectorAll('a[href="/highland/tournaments/spring-open/sponsor"]').length).toBeLessThanOrEqual(2);
    expect(mount.textContent).not.toMatch(/\$0\b|0 supporters|0%/);
    expect(mount.querySelector('#questions')?.textContent).toContain('When can I register?');
  });
});
