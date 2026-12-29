// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DonationsPage } from './DonationsPage';
import { OrgRegistrationPage } from './OrgRegistrationPage';
import { SponsorCheckoutPage } from './SponsorCheckoutPage';
import { ScrollToTop } from '../components/ScrollToTop';
import { api } from '../services/api';

const mockOrg = {
  id: 'org-1',
  slug: 'island-club',
  name: 'Island Golf Club',
  primary_color: '#1b3a4b',
  features: { sponsors: true, sponsor_checkout: true },
};

vi.mock('../components/OrganizationProvider', () => ({
  useOrganization: () => ({
    organization: mockOrg,
    isLoading: false,
  }),
}));

let mount: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mount = document.createElement('div');
  document.body.appendChild(mount);
  root = createRoot(mount);
});

afterEach(async () => {
  await act(async () => root.unmount());
  mount.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function setNativeValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('SponsorCheckoutPage — Reserve & Pay by Check', () => {
  it.each([undefined, 'charity-bright'])('renders a printable sponsor check invoice for theme %s', async (theme) => {
    vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue({
      id: 77,
      name: 'Island Charity Classic 2027',
      slug: 'classic-2027',
      year: 2027,
      status: 'open',
      theme_preset: theme,
      event_date: '2027-06-15',
      location_name: 'Country Club of the Pacific',
      features: { sponsors: true, sponsor_checkout: true },
    } as never);

    vi.spyOn(api, 'getSponsorTiers').mockResolvedValue({
      sponsor_tiers: [
        {
          id: 9,
          organization_id: 'org-1',
          tournament_id: 77,
          key: 'gold',
          label: 'Gold Sponsor',
          description: 'Includes 4-player team and banner recognition',
          price_cents: 150000,
          included_player_slots: 4,
          max_quantity: 5,
          claimed_count: 1,
          sold_count: 1,
          remaining_quantity: 4,
          sold_out: false,
          benefits: ['4 player entries', 'Tee box signage'],
          online_checkout_enabled: true,
          sort_order: 1,
        },
      ],
      payment_mode: 'platform_collect',
      external_checkout_url: null,
      allow_sponsor_check_invoice: true,
      checks_payable_to: 'Island Golf Foundation',
      tax_receipt_enabled: false,
      fmv_per_player_cents: 0,
      tax_org_name: null,
      tax_org_ein: null,
    });

    const reserveSpy = vi.spyOn(api, 'reserveSponsorTierByCheck').mockResolvedValue({
      sponsor: {
        id: 501,
        name: 'Pacific Coral Builders',
        tier: 'gold',
        tier_display: 'Gold Sponsor',
        sponsor_tier_id: 9,
        login_email: 'billing@pacificcoral.example',
        slot_count: 4,
        payment_type: 'check',
        payment_status: 'pending_check',
        payment_amount_cents: 150000,
        invoice_number: 'INV-2027-77-A1B2C3',
        invoiced_at: '2027-05-01T10:00:00Z',
        logo_url: null,
      },
      invoice: {
        invoice_number: 'INV-2027-77-A1B2C3',
        invoiced_at: '2027-05-01T10:00:00Z',
        status: 'pending_check',
        organization_name: 'Island Golf Club',
        tournament_name: 'Island Charity Classic 2027',
        event_date: '2027-06-15',
        location_name: 'Country Club of the Pacific',
        checks_payable_to: 'Island Golf Foundation',
        contact_name: 'Tournament Chair',
        contact_email: 'chair@islandgolf.example',
        contact_phone: '671-555-0199',
        sponsor_name: 'Pacific Coral Builders',
        sponsor_email: 'billing@pacificcoral.example',
        sponsor_website_url: null,
        sponsor_logo_url: null,
        tier_label: 'Gold Sponsor',
        tier_description: 'Includes 4-player team and banner recognition',
        included_player_slots: 4,
        benefits: ['4 player entries', 'Tee box signage'],
        amount_cents: 150000,
        tax_receipt: null,
      },
      message: 'Sponsorship reserved.',
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/island-club/tournaments/classic-2027/sponsor']}>
          <Routes>
            <Route path="/:orgSlug/tournaments/:tournamentSlug/sponsor" element={<SponsorCheckoutPage />} />
          </Routes>
        </MemoryRouter>
      );
    });
    await flush();

    expect(mount.querySelector('[data-line-page="sponsor"]')?.getAttribute('data-line-skin')).toBe(theme ?? 'default-clean');
    const sponsorBtn = Array.from(mount.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Sponsor This Tier')
    );
    expect(sponsorBtn).toBeTruthy();

    await act(async () => {
      sponsorBtn!.click();
    });

    // The panel is a named dialog with labelled fields, and Escape closes it.
    const dialog = mount.querySelector('[role="dialog"]')!;
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toContain('$');
    for (const field of dialog.querySelectorAll('input[id], textarea[id]')) expect(mount.querySelector(`label[for="${field.id}"]`)).toBeTruthy();
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(mount.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => { sponsorBtn!.click(); });

    const checkRadio = Array.from(mount.querySelectorAll('button[role="radio"]')).find((b) =>
      b.textContent?.includes('Reserve & Pay by Check')
    ) as HTMLButtonElement;
    expect(checkRadio).toBeTruthy();
    await act(async () => {
      checkRadio.click();
    });

    const companyInput = mount.querySelector('input[placeholder="Acme Island Builders"]') as HTMLInputElement;
    const emailInput = mount.querySelector('input[placeholder="sponsor@company.com"]') as HTMLInputElement;
    await act(async () => {
      setNativeValue(companyInput, 'Pacific Coral Builders');
      setNativeValue(emailInput, 'billing@pacificcoral.example');
    });

    const form = mount.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(reserveSpy).toHaveBeenCalledWith(
      77,
      9,
      expect.objectContaining({
        name: 'Pacific Coral Builders',
        email: 'billing@pacificcoral.example',
      })
    );

    const invoiceEl = mount.querySelector('[data-testid="sponsor-check-invoice"]');
    expect(invoiceEl).toBeTruthy();
    expect(invoiceEl!.textContent).toContain('INV-2027-77-A1B2C3');
    expect(invoiceEl!.textContent).toContain('Island Golf Foundation');
    expect(invoiceEl!.textContent).toContain('Pacific Coral Builders');
    expect(invoiceEl!.textContent).toContain('Print / Save Invoice PDF');
  });
});

it.each([
  ['/island-club/tournaments/classic-2027/sponsor', 'sponsor', "Online sponsorships aren’t open yet", SponsorCheckoutPage],
  ['/island-club/tournaments/classic-2027/donate', 'donate', "Online donations aren’t open yet", DonationsPage],
] as const)('styles the charity closed state for %s without loading a disabled flow', async (url, page, heading, Page) => {
  vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue({
    id: 77, slug: 'classic-2027', name: 'Island Charity Classic', theme_preset: 'charity-bright', status: 'open', registration_open: true, can_register: true,
    features: { sponsor_checkout: false, donations: false },
  } as never);
  const sponsorTiers = vi.spyOn(api, 'getSponsorTiers');
  const donations = vi.spyOn(api, 'getDonationsSummary');

  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path={`/:orgSlug/tournaments/:tournamentSlug/${page}`} element={<Page />} />
        </Routes>
      </MemoryRouter>
    );
  });

  const screen = mount.querySelector(`[data-line-page="${page}"][data-line-skin="charity-bright"]`);
  expect(screen?.querySelector('h1')?.textContent).toBe(heading);
  expect(screen?.querySelector('form')).toBeNull();
  expect(sponsorTiers).not.toHaveBeenCalled();
  expect(donations).not.toHaveBeenCalled();
});

it('reads as not open yet when checkout is on but no level can be chosen', async () => {
  vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue({
    id: 77, slug: 'classic-2027', name: 'Island Charity Classic', theme_preset: 'charity-bright', status: 'open', registration_open: true, can_register: true,
    contact_email: 'golf@example.com', features: { sponsor_checkout: true },
  } as never);
  vi.spyOn(api, 'getSponsorTiers').mockResolvedValue({ sponsor_tiers: [] } as never);

  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/island-club/tournaments/classic-2027/sponsor']}>
        <Routes>
          <Route path="/:orgSlug/tournaments/:tournamentSlug/sponsor" element={<SponsorCheckoutPage />} />
        </Routes>
      </MemoryRouter>
    );
  });

  expect(mount.querySelector('h1')?.textContent).toBe('Online sponsorships aren’t open yet');
  expect(mount.querySelector('main a[href="mailto:golf@example.com"]')).toBeTruthy();
  expect([...mount.querySelectorAll('main button')].map((item) => item.textContent)).toEqual(['Share the event']);
});

it.each(['in_progress', 'completed'])('sells nothing once play has started (%s), even with checkout left on', async (status) => {
  vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue({
    id: 77, slug: 'classic-2027', name: 'Island Charity Classic', theme_preset: 'charity-bright', status, features: { sponsor_checkout: true },
  } as never);
  vi.spyOn(api, 'getSponsorTiers').mockResolvedValue({
    sponsor_tiers: [{ id: 1, key: 'gold', label: 'Gold', price_cents: 250000, benefits: [], included_player_slots: 4, sold_out: false }],
  } as never);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/island-club/tournaments/classic-2027/sponsor']}>
        <Routes><Route path="/:orgSlug/tournaments/:tournamentSlug/sponsor" element={<SponsorCheckoutPage />} /></Routes>
      </MemoryRouter>
    );
  });
  expect(mount.querySelector('h1')?.textContent).toBe('Online sponsorships are closed');
  expect(mount.querySelector('main button')).toBeNull();
});

it.each(['success', 'cancelled'])('claims nothing about a %s return to a finished event, and sells nothing', async (result) => {
  vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue({
    id: 77, slug: 'classic-2027', name: 'Island Charity Classic', theme_preset: 'charity-bright', status: 'completed', features: { sponsor_checkout: true },
  } as never);
  vi.spyOn(api, 'getSponsorTiers').mockResolvedValue({
    sponsor_tiers: [{ id: 1, key: 'gold', label: 'Gold', price_cents: 250000, benefits: [], included_player_slots: 4, sold_out: false }],
  } as never);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[`/island-club/tournaments/classic-2027/sponsor?checkout=${result}`]}>
        <Routes><Route path="/:orgSlug/tournaments/:tournamentSlug/sponsor" element={<SponsorCheckoutPage />} /></Routes>
      </MemoryRouter>
    );
  });
  expect(mount.querySelector('main')?.textContent).toContain('can’t tell whether a payment went through');
  expect(mount.textContent).not.toMatch(/thank you|no charge/i);
  expect(mount.querySelector('h1')?.textContent).toBe('Online sponsorships are closed');
  expect(mount.querySelector('main button, [data-tier-key]')).toBeNull();
});

it('lands on the level in the address once the levels have loaded', async () => {
  const scrolled: string[] = [];
  Element.prototype.scrollIntoView = function scrollIntoView() { scrolled.push(this.id); };
  window.history.replaceState(null, '', '#level-gold');
  vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue({
    id: 77, slug: 'classic-2027', name: 'Island Charity Classic', theme_preset: 'charity-bright', status: 'open', features: { sponsor_checkout: true },
  } as never);
  vi.spyOn(api, 'getSponsorTiers').mockResolvedValue({
    sponsor_tiers: [{ id: 1, key: 'gold', label: 'Gold', price_cents: 250000, benefits: [], included_player_slots: 4, sold_out: false }],
  } as never);
  try {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/island-club/tournaments/classic-2027/sponsor#level-gold']}>
          <Routes><Route path="/:orgSlug/tournaments/:tournamentSlug/sponsor" element={<SponsorCheckoutPage />} /></Routes>
        </MemoryRouter>
      );
    });
    expect(scrolled).toEqual(['level-gold']);
  } finally {
    window.history.replaceState(null, '', '/');
  }
});

it('ends at the chosen level, not at the top, when "Sponsor a hole" opens the page', async () => {
  const moves: string[] = [];
  vi.stubGlobal('scrollTo', () => moves.push('top'));
  Element.prototype.scrollIntoView = function scrollIntoView() { moves.push(this.id); };
  vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue({
    id: 77, slug: 'classic-2027', name: 'Island Charity Classic', theme_preset: 'crest-classic', status: 'open', features: { sponsor_checkout: true },
  } as never);
  let levels: (value: unknown) => void = () => undefined;
  vi.spyOn(api, 'getSponsorTiers').mockReturnValue(new Promise((resolve) => { levels = resolve; }) as never);
  const page = '/island-club/tournaments/classic-2027/sponsor#level-hole';
  try {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/event']}>
          <ScrollToTop />
          <Routes>
            <Route path="/event" element={<Link to={page}>Sponsor a hole</Link>} />
            <Route path="/:orgSlug/tournaments/:tournamentSlug/sponsor" element={<SponsorCheckoutPage />} />
          </Routes>
        </MemoryRouter>
      );
    });
    window.history.replaceState(null, '', '#level-hole');
    await act(async () => { mount.querySelector('a')!.click(); });
    expect(moves).toEqual(['top']);
    await act(async () => levels({ sponsor_tiers: [{ id: 1, key: 'hole', label: 'Hole Sponsor', price_cents: 50000, benefits: [], included_player_slots: 0, sold_out: false }] }));
    expect(moves).toEqual(['top', 'level-hole']);
  } finally {
    window.history.replaceState(null, '', '/');
    vi.unstubAllGlobals();
  }
});

it('gives the skip link a target on the open registration form', async () => {
  vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue({
    id: 77, slug: 'classic-2027', name: 'Island Charity Classic', theme_preset: 'charity-bright', status: 'open', registration_open: true, can_register: true, team_size: 2, features: {},
  } as never);
  vi.spyOn(api, 'getTournamentAddOns').mockResolvedValue([] as never);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/classic-2027/register?org=island-club']}>
        <Routes><Route path="/:tournamentSlug/register" element={<OrgRegistrationPage />} /></Routes>
      </MemoryRouter>
    );
  });
  expect(mount.querySelector('a[href="#content"]')).toBeTruthy();
  expect(mount.querySelector('#content')?.textContent).toContain('Team Captain');

  const next = [...mount.querySelectorAll<HTMLButtonElement>('#content button')].find((button) => button.textContent?.startsWith('Next'))!;
  await act(async () => { next.click(); await new Promise((resolve) => setTimeout(resolve, 30)); });
  // Pressing Next with something missing takes the keyboard to the first field that needs an answer.
  expect(document.activeElement?.tagName).toBe('INPUT');
  expect(document.activeElement?.parentElement?.textContent).toMatch(/required/i);
});

it('renders an enabled donation form on the charity line', async () => {
  vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue({
    id: 77, slug: 'classic-2027', name: 'Island Charity Classic', theme_preset: 'charity-bright',
    features: { donations: true },
  } as never);
  vi.spyOn(api, 'getDonationsSummary').mockResolvedValue({
    total_raised_cents: 0, donor_count: 0, recent_donations: [], payment_mode: 'platform_collect',
    external_donation_url: null, tax_receipt_enabled: false, tax_org_name: null, tax_org_ein: null,
  });

  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/island-club/tournaments/classic-2027/donate']}>
        <Routes>
          <Route path="/:orgSlug/tournaments/:tournamentSlug/donate" element={<DonationsPage />} />
        </Routes>
      </MemoryRouter>
    );
  });

  expect(mount.querySelector('[data-line-page="donate"][data-line-skin="charity-bright"] form')).toBeTruthy();
});

it('offers the raffle from closed charity registration and preserves the local tenant query', async () => {
  vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue({
    id: 77, slug: 'classic-2027', name: 'Island Charity Classic', theme_preset: 'charity-bright',
    status: 'completed', can_register: false, team_size: 4, raffle_enabled: true,
    features: { sponsor_checkout: false, donations: false },
  } as never);
  vi.spyOn(api, 'getTournamentAddOns').mockResolvedValue({ add_ons: [] });

  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/classic-2027/register?org=island-club']}>
        <Routes>
          <Route path="/:tournamentSlug/register" element={<OrgRegistrationPage />} />
        </Routes>
      </MemoryRouter>
    );
  });

  const main = mount.querySelector('[data-line-page="register"][data-line-skin="charity-bright"] main');
  expect(main?.querySelector('a[href="/classic-2027/raffle?org=island-club"]')?.textContent).toBe('View raffle');
  expect(main?.querySelector('form')).toBeNull();
  // The board leads on a finished event, so the figures stay on the event page.
  expect(mount.querySelector('header dl')).toBeNull();
});

it.each([
  ['a full field', { at_capacity: true, team_size: 1 }],
  ['a team that needs more spots than are open', { team_size: 4, capacity_summary: { capacity_unit: 'players', max_capacity: 144, remaining: 2, public_remaining: 2, at_capacity: false, public_at_capacity: false } }],
])('tells a waitlisted team there is nothing to pay on the last step: %s', async (_case, field) => {
  vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue({
    id: 78, slug: 'classic-2027', name: 'Island Charity Classic', status: 'open', registration_open: true, can_register: true, waitlist_enabled: true, ...field,
    payment_mode: 'platform_collect', entry_fee: 15000, waiver_enabled: false, features: {},
  } as never);
  vi.spyOn(api, 'getTournamentAddOns').mockResolvedValue([] as never);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/classic-2027/register?org=island-club']}>
        <Routes><Route path="/:tournamentSlug/register" element={<OrgRegistrationPage />} /></Routes>
      </MemoryRouter>
    );
  });
  const button = (label: string) => [...mount.querySelectorAll<HTMLButtonElement>('#content button')].find((item) => item.textContent?.includes(label));
  const value = (type: string, index: number, step: number) => ({ email: `sam${step}${index}@example.com`, tel: `671555014${index}`, text: `Sam Sample ${index}` })[type];
  for (let step = 0; step < 6 && !button('Join Waitlist'); step += 1) {
    await act(async () => {
      mount.querySelectorAll<HTMLInputElement>('#content input').forEach((input, index) => {
        const text = value(input.type, index % 10, step);
        if (input.type === 'checkbox') { if (!input.checked) input.click(); } else if (text && input.value.length < 8) setNativeValue(input, text);
      });
    });
    await act(async () => { button('Next')!.click(); await new Promise((resolve) => setTimeout(resolve, 30)); });
  }
  expect(button('Join Waitlist')).toBeTruthy();
  expect(mount.textContent).toContain('Nothing to pay now. You pay only if a spot opens for you.');
  expect(mount.textContent).toContain('Total if a spot opens');
  expect(mount.textContent).not.toContain('redirected to complete payment');
});

it('puts the organizer beside the full-field note, on the page and in the window', async () => {
  vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue({
    id: 79, slug: 'classic-2027', name: 'Island Charity Classic', status: 'open', at_capacity: true, contact_email: 'hello@example.com', contact_phone: '671-555-0142',
    payment_mode: 'platform_collect', features: { sponsors: true, sponsor_checkout: true },
  } as never);
  vi.spyOn(api, 'getSponsorTiers').mockResolvedValue({
    sponsor_tiers: [{ id: 5, key: 'gold', label: 'Gold', price_cents: 250000, benefits: [], included_player_slots: 4, max_quantity: 4, remaining_quantity: 2, sold_out: false }],
  } as never);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/island-club/tournaments/classic-2027/sponsor']}>
        <Routes><Route path="/:orgSlug/tournaments/:tournamentSlug/sponsor" element={<SponsorCheckoutPage />} /></Routes>
      </MemoryRouter>
    );
  });
  await flush();
  const notes = () => [...mount.querySelectorAll('p')].filter((item) => item.textContent?.startsWith('The field is full right now'));
  expect(notes()).toHaveLength(1);
  await act(async () => { mount.querySelector<HTMLButtonElement>('button[aria-label^="Sponsor This Tier: Gold"]')!.click(); });
  expect(notes()).toHaveLength(2);
  notes().forEach((note) => {
    expect(note.querySelector('a[href="mailto:hello@example.com"]')).toBeTruthy();
    expect(note.querySelector('a[href="tel:6715550142"]')).toBeTruthy();
  });
});

it.each([
  ['sponsor', 'success', false, SponsorCheckoutPage],
  ['sponsor', 'cancelled', false, SponsorCheckoutPage],
  ['donate', 'success', false, DonationsPage],
  ['donate', 'cancelled', false, DonationsPage],
  ['sponsor', 'success', true, SponsorCheckoutPage],
  ['sponsor', 'cancelled', true, SponsorCheckoutPage],
  ['donate', 'success', true, DonationsPage],
  ['donate', 'cancelled', true, DonationsPage],
] as const)('never takes the address as proof of a payment: %s, %s, page on: %s', async (page, result, open, Page) => {
  vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue({
    id: 77, slug: 'classic-2027', name: 'Island Charity Classic', status: 'open', payment_mode: 'platform_collect', contact_email: 'hello@example.com', features: { sponsor_checkout: open, donations: open },
  } as never);
  vi.spyOn(api, 'getSponsorTiers').mockResolvedValue({
    sponsor_tiers: [{ id: 1, key: 'gold', label: 'Gold', price_cents: 250000, benefits: [], included_player_slots: 4, sold_out: false }],
  } as never);
  vi.spyOn(api, 'getDonationsSummary').mockResolvedValue({ payment_mode: 'platform_collect', total_raised_cents: 0, donor_count: 0, recent_donations: [] } as never);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[`/island-club/tournaments/classic-2027/${page}?checkout=${result}`]}>
        <Routes><Route path={`/:orgSlug/tournaments/:tournamentSlug/${page}`} element={<Page />} /></Routes>
      </MemoryRouter>
    );
  });
  await flush();
  const note = mount.querySelector('main [role="status"]');
  expect(note?.textContent).toContain('Back from paying?');
  expect(note?.textContent).toContain('ask the organizer before you pay again');
  expect(note?.querySelector('a[href="mailto:hello@example.com"]')).toBeTruthy();
  expect(mount.textContent).not.toMatch(/thank you|no charge|being confirmed|nothing to pay/i);
  expect(note?.textContent).not.toContain('receipt');
  if (!open) expect(mount.querySelector('main form, [data-tier-key]')).toBeNull();
});
