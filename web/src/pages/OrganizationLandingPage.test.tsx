// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, type Tournament } from '../services/api';
import { OrganizationLandingPage } from './OrganizationLandingPage';

const organization = vi.hoisted(() => ({
  name: 'Highland Golf Club',
  slug: 'highland',
  show_homepage_sponsors: false,
  banner_url: '/fixture-banner.jpg',
  homepage_config: {} as { artwork_display?: 'showcase_split' },
  settings: { homepage_mission: 'Supporting local families.', homepage_stats: [{ value: '14', label: 'Events hosted' }, { value: '', label: '' }] },
}));
vi.mock('../components/OrganizationProvider', () => ({
  useOrganization: () => ({ organization, isLoading: false }),
}));
vi.mock('../components/SignedInAdminBar', () => ({ SignedInAdminBar: () => null }));

const event = {
  id: 13,
  name: 'Spring Open',
  slug: 'spring-open',
  organization_slug: 'highland',
  theme_preset: 'crest-classic',
  status: 'closed',
} as Tournament;

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ['crest-classic', true],
  ['crest-classic', false],
  ['charity-bright', true],
  ['charity-bright', false],
] as const)('honors the %s homepage sponsor wall setting (%s)', async (theme, enabled) => {
  organization.show_homepage_sponsors = enabled;
  organization.homepage_config = enabled ? { artwork_display: 'showcase_split' } : {};
  vi.spyOn(api, 'getOrganizationTournaments').mockResolvedValue([{ ...event, theme_preset: theme }]);
  const loadSponsors = vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue({
    ...event,
    sponsors: [{ id: 1, name: 'Fairway Supplies', tier: 'gold', tier_display: 'Gold', major: true }],
    sponsor_wall_title: 'Community Partners',
  });
  const mount = document.createElement('div');
  const root = createRoot(mount);
  try {
    await act(async () => {
      root.render(<MemoryRouter><OrganizationLandingPage /></MemoryRouter>);
    });
    expect(mount.querySelector(`[data-line-page="home"][data-line-skin="${theme}"]`)).toBeTruthy();
    if (theme === 'charity-bright') {
      // The banner shows only once the organizer has chosen how to show artwork.
      expect(mount.querySelector('#photos img')?.getAttribute('src')).toBe(enabled ? '/fixture-banner.jpg' : undefined);
      expect(mount.querySelector('#mission')?.textContent).toContain('Supporting local families.');
    }
    expect(mount.querySelector('header [data-status-pill]')?.textContent).not.toContain('Spring Open');
    expect(loadSponsors).toHaveBeenCalledTimes(enabled ? 1 : 0);
    expect(mount.textContent?.includes('Community Partners')).toBe(enabled);
    expect(mount.textContent?.includes('Fairway Supplies')).toBe(enabled);
  } finally {
    act(() => root.unmount());
  }
});

it.each([['default-clean', true], ['memorial-formal', true], ['charity-bright', false]] as const)('shows saved homepage highlights on %s (%s)', async (theme, shown) => {
  vi.spyOn(api, 'getOrganizationTournaments').mockResolvedValue([{ ...event, theme_preset: theme }]);
  const mount = document.createElement('div');
  const root = createRoot(mount);
  try {
    await act(async () => root.render(<MemoryRouter><OrganizationLandingPage /></MemoryRouter>));
    expect([...mount.querySelectorAll('#highlights dl > div')].map((item) => item.textContent)).toEqual(shown ? ['Events hosted14'] : []);
  } finally {
    act(() => root.unmount());
  }
});

it.each(['default-clean', 'charity-bright', 'memorial-formal', 'crest-classic'] as const)('gives the course address in the %s home opening', async (theme) => {
  vi.spyOn(api, 'getOrganizationTournaments').mockResolvedValue([{ ...event, theme_preset: theme, location_name: 'Example Links', location_address: '1 Fairway Road' }]);
  const mount = document.createElement('div');
  const root = createRoot(mount);
  try {
    await act(async () => root.render(<MemoryRouter><OrganizationLandingPage /></MemoryRouter>));
    expect(mount.querySelector('header')?.textContent).toContain('1 Fairway Road');
  } finally {
    act(() => root.unmount());
  }
});

it.each([
  ['open', { status: 'open', can_register: true, registration_open: true, raffle_enabled: true, features: { sponsor_checkout: true, donations: true } }, ['Register your team', 'About the event'], ['Sponsor', 'Give', 'Raffle']],
  ['paused', { status: 'closed', can_register: false, registration_open: false, event_date: '2099-05-15', max_capacity: 144, features: { sponsor_checkout: false, donations: false } }, ['Save the date', 'About the event'], []],
  ['pre-open', { status: 'closed', can_register: false, registration_open: false, registration_opens_at: '2099-03-15', event_date: '2099-05-15', raffle_enabled: true, features: { sponsor_checkout: true, donations: true } }, ['Become a sponsor', 'Save the date'], ['Give', 'Raffle']],
  ['raffle-only', { status: 'closed', can_register: false, registration_open: false, registration_opens_at: '2099-03-15', event_date: '2099-05-15', raffle_enabled: true, features: { sponsor_checkout: false, donations: false } }, ['Save the date', 'About the event'], ['Raffle']],
])('opens an %s event with one thing to do and one place to read more', async (state, fields, opening, more) => {
  vi.spyOn(api, 'getOrganizationTournaments').mockResolvedValue([{ ...event, team_size: 2, ...fields } as Tournament]);
  const mount = document.createElement('div');
  const root = createRoot(mount);
  try {
    await act(async () => { root.render(<MemoryRouter><OrganizationLandingPage /></MemoryRouter>); });
    expect([...mount.querySelectorAll('header .sc-actions a')].map((link) => link.textContent)).toEqual(opening);
    expect([...mount.querySelectorAll('#ways h3')].map((title) => title.textContent)).toEqual(more);
    // While there is nothing to do but wait, the usual questions are answered on the front page.
    expect(Boolean(mount.querySelector('#questions'))).toBe(state === 'paused');
    expect(Boolean(mount.querySelector('#save-the-date'))).toBe(state !== 'open');
    expect(mount.querySelector('a[href="/spring-open"]')?.textContent).toBeTruthy();
  } finally {
    act(() => root.unmount());
  }
});
