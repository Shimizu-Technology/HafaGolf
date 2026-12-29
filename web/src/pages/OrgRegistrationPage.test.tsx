// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OrgRegistrationPage } from './OrgRegistrationPage';
import { api } from '../services/api';

vi.mock('../components/OrganizationProvider', () => ({
  useOrganization: () => ({ organization: { id: 'org-1', slug: 'island-club', name: 'Island Golf Club', primary_color: '#1b3a4b' }, isLoading: false }),
}));

let mount: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('scrollTo', () => undefined);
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

/** A field of 144 counted by players, with this many places open. */
const field = (open: number, waiting = 0) => ({
  capacity_unit: 'players', max_capacity: 144, remaining: open, public_remaining: open, at_capacity: open === 0, public_at_capacity: open === 0, waitlist_units: waiting,
});
const event = (over: object = {}) => ({
  id: 78, slug: 'classic-2027', name: 'Island Charity Classic', status: 'open', registration_open: true, can_register: true, waitlist_enabled: false,
  capacity_unit: 'players', capacity_summary: field(1), team_size: 2, allow_partial_teams: true, payment_mode: 'platform_collect', entry_fee: 15000,
  waiver_enabled: false, contact_email: 'hello@example.com', features: {}, ...over,
});
const savedEntry = (status: string, names: string[]) => ({
  registration: {
    id: 9, registration_status: status, payment_token: 'token-9', payment_amount_cents: names.length * 15000,
    team_members: names.map((name, index) => ({ id: index + 1, name, position: index + 1 })),
  },
});

const button = (label: string) => [...mount.querySelectorAll<HTMLButtonElement>('#content button')].find((item) => item.textContent?.includes(label));
const press = async (label: string) => act(async () => { button(label)!.click(); await new Promise((resolve) => setTimeout(resolve, 20)); });

async function type(id: string, value: string) {
  const input = mount.querySelector<HTMLInputElement>(`#${id}`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function Success() {
  return <p data-testid="success">{JSON.stringify(useLocation().state)}</p>;
}

/** Opens the page and goes to the last step with the captain and, if asked, one more player. */
async function review(over: object, partner?: string, addOns: object[] = []) {
  const load = vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue(event(over) as never);
  vi.spyOn(api, 'getTournamentAddOns').mockResolvedValue({ add_ons: addOns } as never);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/classic-2027/register']}>
        <Routes>
          <Route path="/:tournamentSlug/register" element={<OrgRegistrationPage />} />
          <Route path="/:tournamentSlug/success" element={<Success />} />
        </Routes>
      </MemoryRouter>
    );
  });
  await type('captain-name', 'Sam Sample');
  await type('captain-email', 'sam@example.com');
  await type('captain-phone', '6715550142');
  await press('Next');
  if (partner) {
    if (!mount.querySelector('#player-1-name')) await press('Add Player');
    await type('player-1-name', partner);
  } else if (mount.querySelector('#player-1-name')) {
    await press('Remove');
  }
  await press('Next');
  return load;
}

it.each([
  ['waitlist off', { waitlist_enabled: false }, 'Only 1 place is open, and your team has 2 players.'],
  ['a waitlist with one place', { waitlist_enabled: true, waitlist_max: 5, capacity_summary: field(1, 4) }, 'The waitlist has room for 1 more.'],
  ['a full waitlist', { waitlist_enabled: true, waitlist_max: 5, capacity_summary: field(1, 5) }, 'The waitlist is full.'],
])('offers nothing to a team that cannot fit: %s', async (_case, over, reason) => {
  const create = vi.spyOn(api, 'createRegistration');
  await review(over, 'Alex Example');
  const note = mount.querySelector('[data-testid="registration-no-fit"]');
  expect(note?.textContent).toContain(reason);
  expect(note?.textContent).toContain('You can sign up 1 player instead. Or ask the organizer.');
  expect(note?.querySelector('a[href="mailto:hello@example.com"]')).toBeTruthy();
  expect(button('Register & Pay')).toBeUndefined();
  expect(button('Join Waitlist')).toBeUndefined();
  expect(mount.textContent).not.toContain('redirected to complete payment');
  // Taking the second player off makes room.
  await press('Back');
  await press('Remove');
  await press('Next');
  expect(mount.querySelector('[data-testid="registration-no-fit"]')).toBeNull();
  expect(button('Register & Pay')).toBeTruthy();
  expect(create).not.toHaveBeenCalled();
});

it('does not ask a full-size team to fill in a form it cannot send', async () => {
  vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue(event({ team_size: 4, allow_partial_teams: false }) as never);
  vi.spyOn(api, 'getTournamentAddOns').mockResolvedValue({ add_ons: [] } as never);
  await act(async () => {
    root.render(<MemoryRouter initialEntries={['/classic-2027/register']}><Routes><Route path="/:tournamentSlug/register" element={<OrgRegistrationPage />} /></Routes></MemoryRouter>);
  });
  expect(mount.querySelector('[data-testid="registration-no-fit"]')?.textContent).toContain('Only 1 place is open, and your team has 4 players.');
  expect(mount.querySelector('#content input')).toBeNull();
  expect(button('Next')).toBeUndefined();
});

it('says the refusal in plain words, reads the places again and keeps every answer', async () => {
  const load = await review({ capacity_summary: field(2) }, 'Alex Example');
  vi.spyOn(api, 'createRegistration').mockRejectedValue(new Error('Tournament is at capacity.'));
  load.mockResolvedValue(event({ capacity_summary: field(0), can_register: false }) as never);
  await press('Register & Pay');
  expect(mount.querySelector('[role="alert"]')?.textContent).toBe('There isn’t room for this entry right now. Nothing was saved or charged, and your answers are still here.');
  expect(mount.querySelector('[data-testid="registration-no-fit"]')?.textContent).toContain('No places are open.');
  expect(button('Register & Pay')).toBeUndefined();
  expect(mount.textContent).toContain('Alex Example');
  await press('Back');
  expect(mount.querySelector<HTMLInputElement>('#player-1-name')?.value).toBe('Alex Example');
});

it('locks the players once the entry is saved, and only offers to pay for that entry', async () => {
  await review({ waitlist_enabled: true });
  const create = vi.spyOn(api, 'createRegistration').mockResolvedValue(savedEntry('confirmed', ['Sam Sample']) as never);
  const checkout = vi.spyOn(api, 'createCheckoutSession').mockRejectedValue(new Error('Stripe is not configured. Please contact the administrator.'));
  await press('Register & Pay');
  const saved = mount.querySelector('[data-testid="registration-saved"]')!;
  expect(saved.textContent).toContain('Your entry is saved');
  expect(saved.textContent).toContain('Sam Sample');
  expect(saved.textContent).toContain('To change them, ask the organizer before you pay.');
  expect(saved.querySelector('a[href="mailto:hello@example.com"]')).toBeTruthy();
  for (const label of ['Back', 'Next', 'Add Player', 'Join Waitlist', 'Register & Pay']) expect(button(label)).toBeUndefined();
  expect(mount.querySelector('#content input')).toBeNull();
  checkout.mockRejectedValue(new Error('Registration has already been paid'));
  await press('Pay $150');
  expect(create).toHaveBeenCalledTimes(1);
  expect(checkout).toHaveBeenLastCalledWith('token-9');
  // The server knows better: nothing more is offered.
  expect(mount.textContent).toContain('This entry is already paid');
  expect(button('Pay')).toBeUndefined();
});

it('asks before paying when a spot opened for a team that joined the waitlist', async () => {
  await review({ waitlist_enabled: true }, 'Alex Example');
  expect(mount.textContent).toContain('Nothing to pay now.');
  vi.spyOn(api, 'createRegistration').mockResolvedValue(savedEntry('confirmed', ['Sam Sample', 'Alex Example']) as never);
  const checkout = vi.spyOn(api, 'createCheckoutSession').mockRejectedValue(new Error('not reached'));
  await press('Join Waitlist');
  expect(checkout).not.toHaveBeenCalled();
  expect(mount.querySelector('[data-testid="registration-saved"]')?.textContent).toContain('A spot opened, so your team is in');
  expect(mount.querySelector('[data-testid="registration-saved"]')?.textContent).toContain('Nothing has been charged.');
  await press('Pay $300');
  expect(checkout).toHaveBeenCalledWith('token-9');
});

it('sends a team the server waitlisted to the waitlist page, never to payment', async () => {
  await review({ waitlist_enabled: true }, 'Alex Example');
  vi.spyOn(api, 'createRegistration').mockResolvedValue(savedEntry('waitlist', ['Sam Sample', 'Alex Example']) as never);
  const checkout = vi.spyOn(api, 'createCheckoutSession');
  await press('Join Waitlist');
  expect(mount.querySelector('[data-testid="success"]')?.textContent).toContain('"waitlisted":true');
  expect(checkout).not.toHaveBeenCalled();
});

it('keeps a refused team from sending again until the places have been read', async () => {
  const load = await review({ capacity_summary: field(2) }, 'Alex Example');
  const create = vi.spyOn(api, 'createRegistration').mockRejectedValue(new Error('Tournament is at capacity.'));
  load.mockRejectedValue(new Error('Failed to fetch'));
  await press('Register & Pay');
  const note = () => mount.querySelector('[data-testid="registration-no-fit"]')?.textContent;
  expect(note()).toContain('We couldn’t check how many places are open.');
  expect(button('Register & Pay')).toBeUndefined();
  expect(mount.textContent).toContain('Alex Example');
  expect(mount.querySelector('[data-testid="registration-summary-body"]')?.textContent).not.toContain('Capacity');

  // Still no answer: still nothing to send.
  await press('Check again');
  expect(mount.textContent).toContain('We still couldn’t check.');
  expect(button('Register & Pay')).toBeUndefined();

  // The server's own answer, never the service worker's saved copy.
  expect(load).toHaveBeenLastCalledWith('island-club', 'classic-2027', { fresh: true });
  load.mockResolvedValue(event({ capacity_summary: field(0), can_register: false }) as never);
  await press('Check again');
  expect(note()).toContain('No places are open.');
  expect(button('Register & Pay')).toBeUndefined();

  load.mockResolvedValue(event({ capacity_summary: field(2) }) as never);
  await press('Check again');
  expect(note()).toBeUndefined();
  expect(mount.querySelector('[role="alert"]')).toBeNull();
  expect(mount.textContent).toContain('There is room for your team now.');
  expect(button('Register & Pay')).toBeTruthy();
  expect(create).toHaveBeenCalledTimes(1);
  await press('Back');
  expect(mount.querySelector<HTMLInputElement>('#player-1-name')?.value).toBe('Alex Example');
});

it('says registration has closed when the check finds places but the event no longer takes entries', async () => {
  const load = await review({ capacity_summary: field(2) }, 'Alex Example');
  vi.spyOn(api, 'createRegistration').mockRejectedValue(new Error('Tournament is at capacity.'));
  load.mockRejectedValue(new Error('Failed to fetch'));
  await press('Register & Pay');
  load.mockResolvedValue(event({ capacity_summary: field(2), can_register: false }) as never);
  await press('Check again');
  expect(mount.querySelector('[data-testid="registration-no-fit"]')?.textContent).toContain('Registration is closed.');
  expect(button('Register & Pay')).toBeUndefined();
});

it('gives no figure for a saved card entry with add-ons, and none that has gone out of date', async () => {
  const addOn = { id: 3, name: 'Mulligan', price_cents: 1000, active: true, sold_out: false, max_quantity_per_order: 5, remaining_quantity: null };
  await review({}, undefined, [addOn]);
  await act(async () => mount.querySelector<HTMLButtonElement>('[aria-label="Add Mulligan"]')!.click());
  expect(mount.textContent).toContain('$160');
  vi.spyOn(api, 'createRegistration').mockResolvedValue(savedEntry('confirmed', ['Sam Sample']) as never);
  const checkout = vi.spyOn(api, 'createCheckoutSession').mockRejectedValue(new Error('Payment processing error'));
  await press('Register & Pay');
  const page = mount.querySelector('#content')!;
  expect(page.textContent).toContain('You’ll see the exact total before you pay.');
  expect(page.textContent).toContain('1× Mulligan');
  expect(page.textContent).not.toContain('$');
  expect(page.textContent).not.toContain('143 / 144');
  expect(page.textContent).toContain('If you close or reload it, you’ll have to ask the organizer how to pay.');
  await press('Pay for this entry');
  expect(checkout).toHaveBeenLastCalledWith('token-9');
});

it('hides the count of places once the entry is saved', async () => {
  await review({});
  const summary = () => mount.querySelector('[data-testid="registration-summary-body"]')!.textContent;
  expect(summary()).toContain('Capacity');
  vi.spyOn(api, 'createRegistration').mockResolvedValue(savedEntry('confirmed', ['Sam Sample']) as never);
  vi.spyOn(api, 'createCheckoutSession').mockRejectedValue(new Error('Payment processing error'));
  await press('Register & Pay');
  expect(summary()).not.toContain('Capacity');
  expect(button('Pay $150')).toBeTruthy();
});

it.each([['online', {}, 'Register & Pay'], ['offline', { payment_mode: 'offline' }, 'Complete Registration']])(
  'sends no waitlist entry once a spot is open, so none is booked unasked: %s', async (_case, over, next) => {
    const load = await review({ waitlist_enabled: true, ...over }, 'Alex Example');
    const create = vi.spyOn(api, 'createRegistration');
    // No answer about the places: nothing is sent, and the same button tries again.
    load.mockRejectedValue(new Error('Failed to fetch'));
    await press('Join Waitlist');
    expect(create).not.toHaveBeenCalled();
    expect(mount.textContent).toContain('so nothing was sent. Your answers are still here.');
    expect(mount.textContent).toContain('Alex Example');
    load.mockResolvedValue(event({ waitlist_enabled: true, capacity_summary: field(2), ...over }) as never);
    await press('Join Waitlist');
    expect(create).not.toHaveBeenCalled();
    expect(mount.textContent).toContain('A spot has opened, so this is no longer a waitlist entry. Nothing is saved or charged yet.');
    expect(button(next)).toBeTruthy();
    expect(button('Join Waitlist')).toBeUndefined();
  });
