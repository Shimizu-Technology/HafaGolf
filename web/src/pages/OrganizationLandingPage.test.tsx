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

it.each([true, false])('honors the Crest homepage sponsor wall setting (%s)', async (enabled) => {
  organization.show_homepage_sponsors = enabled;
  vi.spyOn(api, 'getOrganizationTournaments').mockResolvedValue([event]);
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
    expect(mount.querySelector('[data-crest-page="home"]')).toBeTruthy();
    expect(loadSponsors).toHaveBeenCalledTimes(enabled ? 1 : 0);
    expect(mount.textContent?.includes('Community Partners')).toBe(enabled);
    expect(mount.textContent?.includes('Fairway Supplies')).toBe(enabled);
  } finally {
    act(() => root.unmount());
  }
});
