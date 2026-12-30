// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OrgRegistrationPage } from './OrgRegistrationPage';
import { api, ApiError } from '../services/api';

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
  // Unless a test says otherwise, the API is the older one, which has no way to open a saved entry.
  vi.spyOn(api, 'resumeRegistration').mockRejectedValue(new ApiError('Not Found', 404, { status: 404, error: 'Not Found' }));
});

afterEach(async () => {
  await act(async () => root.unmount());
  mount.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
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
const savedEntry = (status: string, names: string[], amount?: number) => ({
  ...(amount == null ? {} : { amount_due_cents: amount }),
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

const TOKEN_KEY = 'hafagolf:entry:island-club:classic-2027';
const resumed = (state: string, over: object = {}) => ({ state, registration: { ...savedEntry('confirmed', ['Sam Sample', 'Alex Example']).registration, ...over } });
const conflict = (code: string, total: number, open: number) => new ApiError('Not saved', 409, {
  code, quote: { entry_fee_cents: total, add_ons_total_cents: 0, total_cents: total }, capacity_summary: field(open),
});

async function open(over: object = {}) {
  vi.spyOn(api, 'getOrganizationTournament').mockResolvedValue(event(over) as never);
  vi.spyOn(api, 'getTournamentAddOns').mockResolvedValue({ add_ons: [] } as never);
  await act(async () => {
    root.render(<MemoryRouter initialEntries={['/classic-2027/register']}><Routes><Route path="/:tournamentSlug/register" element={<OrgRegistrationPage />} /></Routes></MemoryRouter>);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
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
  expect(saved.textContent).toContain('To change them, or to give up the spot, ask the organizer before you pay.');
  expect(saved.querySelector('a[href="mailto:hello@example.com"]')).toBeTruthy();
  for (const label of ['Back', 'Next', 'Add Player', 'Join Waitlist', 'Register & Pay']) expect(button(label)).toBeUndefined();
  expect(mount.querySelector('#content input')).toBeNull();
  checkout.mockRejectedValue(new Error('Registration has already been paid'));
  await press('Pay $150');
  expect(create).toHaveBeenCalledTimes(1);
  expect(checkout).toHaveBeenLastCalledWith('token-9', undefined);
  // The server knows better: nothing more is offered.
  expect(mount.textContent).toContain('This entry is already paid');
  expect(button('Pay')).toBeUndefined();
});

it('sends a team the server waitlisted to the waitlist page, never to payment', async () => {
  await review({ waitlist_enabled: true }, 'Alex Example');
  vi.spyOn(api, 'createRegistration').mockResolvedValue(savedEntry('waitlist', ['Sam Sample', 'Alex Example']) as never);
  const checkout = vi.spyOn(api, 'createCheckoutSession');
  await press('Join Waitlist');
  expect(mount.querySelector('[data-testid="success"]')?.textContent).toContain('"waitlisted":true');
  expect(sessionStorage.getItem(TOKEN_KEY)).toBeNull();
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

it.each(['tentative_price', 'tentative_date'])('shows the closed page, with no plain price, once registration has closed and something is tentative: %s', async (flag) => {
  const load = await review({ capacity_summary: field(8) }, 'Alex Example');
  expect(mount.textContent).toContain('$150');
  vi.spyOn(api, 'createRegistration').mockRejectedValue(new Error('Registration is currently closed.'));
  load.mockResolvedValue(event({ status: 'closed', registration_open: false, can_register: false, capacity_summary: field(8), event_date: '2099-05-15', tentative_price: true, [flag]: true }) as never);
  await press('Register & Pay');
  expect(mount.querySelector('h1')?.textContent).toContain('Registration');
  expect(mount.textContent).toContain('Registration closed before this was sent. Nothing was saved or charged.');
  expect(button('Register & Pay')).toBeUndefined();
  expect(mount.textContent).toMatch(/\$150\s?per player \(tentative\)/);
  expect(mount.textContent).not.toMatch(/\$150(?!\s?per player \(tentative\))/);
});

it('shows the closed page when checking again finds the event closed and tentative', async () => {
  const load = await review({ capacity_summary: field(2) }, 'Alex Example');
  vi.spyOn(api, 'createRegistration').mockRejectedValue(new Error('Tournament is at capacity.'));
  load.mockRejectedValue(new Error('Failed to fetch'));
  await press('Register & Pay');
  load.mockResolvedValue(event({ status: 'closed', registration_open: false, can_register: false, capacity_summary: field(2), tentative_price: true }) as never);
  await press('Check again');
  expect(mount.querySelector('[data-testid="registration-no-fit"]')).toBeNull();
  expect(mount.textContent).toContain('Nothing was saved or charged.');
});

it('keeps a saved entry on the page when the event closes and its price turns tentative', async () => {
  sessionStorage.setItem(TOKEN_KEY, 'token-9');
  vi.spyOn(api, 'resumeRegistration').mockResolvedValue(resumed('unpaid') as never);
  await open({ status: 'closed', registration_open: false, can_register: false, tentative_price: true });
  expect(mount.textContent).toContain('Sam Sample');
});

it('shows the saved price of an entry with add-ons, which is what it will be charged', async () => {
  const addOn = { id: 3, name: 'Mulligan', price_cents: 1000, active: true, sold_out: false, max_quantity_per_order: 5, remaining_quantity: null };
  await review({}, undefined, [addOn]);
  await act(async () => mount.querySelector<HTMLButtonElement>('[aria-label="Add Mulligan"]')!.click());
  const saved = savedEntry('confirmed', ['Sam Sample']);
  const create = vi.spyOn(api, 'createRegistration').mockResolvedValue({ amount_due_cents: 16000, registration: { ...saved.registration, payment_amount_cents: 16000, add_ons_summary: '1x Mulligan' } } as never);
  vi.spyOn(api, 'resumeRegistration').mockResolvedValue(resumed('unpaid', { payment_amount_cents: 16000, add_ons_summary: '1x Mulligan' }) as never);
  const checkout = vi.spyOn(api, 'createCheckoutSession').mockRejectedValue(new Error('Payment processing error'));
  await press('Register & Pay');
  expect(create.mock.calls[0][1]).toMatchObject({ entry_for: 'field', expected_total_cents: 16000 });
  const page = mount.querySelector('#content')!;
  expect(page.textContent).toContain('1x Mulligan');
  expect(page.textContent).not.toContain('143 / 144');
  await press('Pay $160');
  expect(checkout).toHaveBeenLastCalledWith('token-9', 16000);
  expect(mount.querySelector('[role="alert"]')?.textContent).toBe('Payment processing error');
  expect(button('Pay $160')).toBeTruthy();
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
  'asks again when a spot opened for a team that chose the waitlist: %s', async (_case, over, next) => {
    const load = await review({ waitlist_enabled: true, ...over }, 'Alex Example');
    expect(mount.textContent).toContain('Nothing to pay now.');
    const create = vi.spyOn(api, 'createRegistration').mockRejectedValue(conflict('spot_available', 30000, 2));
    const checkout = vi.spyOn(api, 'createCheckoutSession').mockRejectedValue(new Error('not reached'));
    // Full when the page looked again, open by the time the API had the entry.
    load.mockResolvedValue(event({ waitlist_enabled: true, ...over }) as never);
    await press('Join Waitlist');
    expect(create.mock.calls[0][1]).toMatchObject({ entry_for: 'waitlist' });
    expect(checkout).not.toHaveBeenCalled();
    expect(mount.textContent).toContain('A spot has opened, so this is no longer a waitlist entry. Nothing is saved or charged yet.');
    expect(mount.textContent).toContain('Alex Example');
    expect(button('Join Waitlist')).toBeUndefined();
    await press(next);
    expect(create.mock.calls[1][1]).toMatchObject({ entry_for: 'field', expected_total_cents: 30000 });
  });

it('offers the waitlist, and sends nothing to payment, when the last places have just gone', async () => {
  const load = await review({ waitlist_enabled: true, capacity_summary: field(2) }, 'Alex Example');
  const create = vi.spyOn(api, 'createRegistration').mockRejectedValue(conflict('waitlist_only', 30000, 0));
  load.mockResolvedValue(event({ waitlist_enabled: true, capacity_summary: field(0) }) as never);
  const checkout = vi.spyOn(api, 'createCheckoutSession');
  await press('Register & Pay');
  expect(mount.textContent).toContain('The open places have just been taken. Nothing is saved or charged. You can join the waitlist instead.');
  expect(button('Register & Pay')).toBeUndefined();
  await press('Join Waitlist');
  expect(create.mock.calls[1][1]).toMatchObject({ entry_for: 'waitlist' });
  expect(checkout).not.toHaveBeenCalled();
});

it('shows a changed total before anything is saved, then sends that total', async () => {
  const load = await review({});
  const create = vi.spyOn(api, 'createRegistration').mockRejectedValue(conflict('total_changed', 18000, 1));
  const checkout = vi.spyOn(api, 'createCheckoutSession');
  load.mockResolvedValue(event({ entry_fee: 18000 }) as never);
  await press('Register & Pay');
  expect(mount.textContent).toContain('The price changed while this page was open. The total is now $180. Nothing is saved or charged yet. Send it again if you agree.');
  expect(mount.querySelector('[data-testid="registration-saved"]')).toBeNull();
  expect(checkout).not.toHaveBeenCalled();
  await press('Register & Pay');
  expect(create.mock.calls[1][1]).toMatchObject({ entry_for: 'field', expected_total_cents: 18000 });
});

it('remembers an unpaid entry in this tab', async () => {
  await review({});
  vi.spyOn(api, 'createRegistration').mockResolvedValue(savedEntry('confirmed', ['Sam Sample']) as never);
  vi.spyOn(api, 'createCheckoutSession').mockRejectedValue(new Error('Payment processing error'));
  await press('Register & Pay');
  expect(sessionStorage.getItem(TOKEN_KEY)).toBe('token-9');
});

it.each([['open', {}], ['full or closed', { can_register: false, capacity_summary: field(0) }]])('opens the saved entry again after a reload: %s', async (_case, over) => {
  sessionStorage.setItem(TOKEN_KEY, 'token-9');
  const resume = vi.spyOn(api, 'resumeRegistration').mockResolvedValue(resumed('unpaid') as never);
  const create = vi.spyOn(api, 'createRegistration');
  const checkout = vi.spyOn(api, 'createCheckoutSession').mockRejectedValue(new Error('Payment processing error'));
  await open(over);
  expect(resume).toHaveBeenCalledWith(78, 'token-9', 'island-club');
  expect(mount.querySelector('[data-testid="registration-saved"]')?.textContent).toContain('Alex Example');
  await press('Pay $300');
  expect(checkout).toHaveBeenCalledWith('token-9', 30000);
  expect(create).not.toHaveBeenCalled();
});

it.each([
  ['paid', 'This entry is already paid', true],
  ['waitlist', 'There is nothing to pay now.', true],
  ['closed', 'This entry can’t be paid here', true],
  ['checking', 'We’re checking this payment', false],
])('offers no payment for a saved entry that is %s', async (state, words, another) => {
  sessionStorage.setItem(TOKEN_KEY, 'token-9');
  const resume = vi.spyOn(api, 'resumeRegistration').mockResolvedValue(resumed(state) as never);
  await open();
  expect(mount.querySelector('[data-testid="registration-saved"]')?.textContent).toContain(words);
  expect(button('Pay')).toBeUndefined();
  expect(mount.querySelector('#content input')).toBeNull();
  expect(sessionStorage.getItem(TOKEN_KEY)).toBe('token-9');
  expect(Boolean(button('Sign up another team'))).toBe(another);
  if (state !== 'checking') return;
  expect(mount.textContent).toContain('Don’t pay again.');
  resume.mockResolvedValue(resumed('unpaid') as never);
  await press('Check again');
  expect(button('Pay $300')).toBeTruthy();
});

it('checks a started payment again when the browser brings the page back as it was left', async () => {
  sessionStorage.setItem(TOKEN_KEY, 'token-9');
  const resume = vi.spyOn(api, 'resumeRegistration').mockResolvedValue(resumed('unpaid') as never);
  await open();
  expect(button('Pay $300')).toBeTruthy();
  resume.mockResolvedValue(resumed('checking') as never);
  await act(async () => {
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(mount.textContent).toContain('We’re checking this payment');
  expect(button('Pay')).toBeUndefined();
});

it('shows a changed amount, and pays it only when asked again', async () => {
  sessionStorage.setItem(TOKEN_KEY, 'token-9');
  const resume = vi.spyOn(api, 'resumeRegistration').mockResolvedValue(resumed('unpaid') as never);
  await open();
  const checkout = vi.spyOn(api, 'createCheckoutSession').mockRejectedValue(new ApiError('changed', 409, { code: 'total_changed', amount_due_cents: 36000 }));
  resume.mockResolvedValue(resumed('unpaid', { payment_amount_cents: 36000 }) as never);
  await press('Pay $300');
  expect(checkout).toHaveBeenLastCalledWith('token-9', 30000);
  expect(mount.querySelector('[role="alert"]')?.textContent).toContain('nothing was charged. The amount below is the new one.');
  await press('Pay $360');
  expect(checkout).toHaveBeenLastCalledWith('token-9', 36000);
});

it('says a saved entry was cancelled and gives the form back', async () => {
  sessionStorage.setItem(TOKEN_KEY, 'token-9');
  vi.spyOn(api, 'resumeRegistration').mockResolvedValue(resumed('cancelled') as never);
  await open();
  expect(mount.querySelector('[role="status"]')?.textContent).toContain('The entry you saved here was cancelled.');
  expect(mount.querySelector('#captain-name')).toBeTruthy();
});

it('forgets a saved entry only when the API says it does not exist', async () => {
  sessionStorage.setItem(TOKEN_KEY, 'token-9');
  // An older API answers 404 because it has no such address.
  await open();
  expect(mount.querySelector('[data-testid="registration-unread"]')).toBeTruthy();
  expect(sessionStorage.getItem(TOKEN_KEY)).toBe('token-9');
  vi.spyOn(api, 'resumeRegistration').mockRejectedValue(new ApiError('Entry not found', 404, { code: 'entry_not_found' }));
  await press('Check again');
  expect(mount.querySelector('#captain-name')).toBeTruthy();
  expect(sessionStorage.getItem(TOKEN_KEY)).toBeNull();
});

const older = (names: string[]) => savedEntry('confirmed', names);
it.each([['online', {}, 'Register & Pay'], ['offline', { payment_mode: 'offline' }, 'Complete Registration']])(
  'looks for an open spot itself before joining the waitlist, for an older API: %s', async (_case, over, next) => {
    const load = await review({ waitlist_enabled: true, ...over }, 'Alex Example');
    const create = vi.spyOn(api, 'createRegistration');
    load.mockRejectedValue(new Error('Failed to fetch'));
    await press('Join Waitlist');
    expect(mount.textContent).toContain('so nothing was sent. Your answers are still here.');
    load.mockResolvedValue(event({ waitlist_enabled: true, capacity_summary: field(2), ...over }) as never);
    await press('Join Waitlist');
    expect(create).not.toHaveBeenCalled();
    expect(mount.textContent).toContain('A spot has opened, so this is no longer a waitlist entry.');
    expect(button(next)).toBeTruthy();
  });

it('asks before paying when an older API gave a waitlist team a spot', async () => {
  await review({ waitlist_enabled: true }, 'Alex Example');
  vi.spyOn(api, 'createRegistration').mockResolvedValue(older(['Sam Sample', 'Alex Example']) as never);
  const checkout = vi.spyOn(api, 'createCheckoutSession').mockRejectedValue(new Error('not reached'));
  await press('Join Waitlist');
  expect(checkout).not.toHaveBeenCalled();
  expect(mount.querySelector('[data-testid="registration-saved"]')?.textContent).toContain('A spot opened, so your team is in');
  expect(mount.querySelector('[data-testid="registration-saved"]')?.textContent).toContain('Nothing has been charged.');
  await press('Pay $300');
  expect(checkout).toHaveBeenCalledTimes(1);
});

it('asks before paying when an older API saved another price than the one shown', async () => {
  await review({ entry_fee: 10000 });
  vi.spyOn(api, 'createRegistration').mockResolvedValue(older(['Sam Sample']) as never);
  const checkout = vi.spyOn(api, 'createCheckoutSession');
  await press('Register & Pay');
  expect(checkout).not.toHaveBeenCalled();
  expect(mount.textContent).toContain('Your entry is saved at a new price');
  expect(button('Pay $150')).toBeTruthy();
});

it('gives no figure for an entry with add-ons when an older API may work it out again', async () => {
  const addOn = { id: 3, name: 'Mulligan', price_cents: 1000, active: true, sold_out: false, max_quantity_per_order: 5, remaining_quantity: null };
  await review({}, undefined, [addOn]);
  await act(async () => mount.querySelector<HTMLButtonElement>('[aria-label="Add Mulligan"]')!.click());
  const saved = older(['Sam Sample']);
  vi.spyOn(api, 'createRegistration').mockResolvedValue({ registration: { ...saved.registration, payment_amount_cents: 16000 } } as never);
  vi.spyOn(api, 'createCheckoutSession').mockRejectedValue(new Error('Payment processing error'));
  await press('Register & Pay');
  expect(mount.querySelector('#content')!.textContent).toContain('You’ll see the exact total before you pay.');
  expect(mount.querySelector('#content')!.textContent).not.toContain('$');
  expect(button('Pay for this entry')).toBeTruthy();
});

it('hides single prices it could not read again after the total changed', async () => {
  const addOn = { id: 3, name: 'Mulligan', price_cents: 1000, active: true, sold_out: false, max_quantity_per_order: 5, remaining_quantity: null };
  await review({}, undefined, [addOn]);
  await act(async () => mount.querySelector<HTMLButtonElement>('[aria-label="Add Mulligan"]')!.click());
  const answer = new ApiError('Not saved', 409, { code: 'total_changed', quote: { entry_fee_cents: 15000, add_ons_total_cents: 2500, total_cents: 17500 }, capacity_summary: field(1) });
  const create = vi.spyOn(api, 'createRegistration').mockRejectedValue(answer);
  vi.spyOn(api, 'getTournamentAddOns').mockRejectedValue(new Error('Failed to fetch'));
  await press('Register & Pay');
  const page = mount.querySelector('#content')!;
  expect(page.textContent).toContain('The total is now $175.');
  expect(page.textContent).not.toMatch(/\$10(?!\d)/);
  expect(mount.querySelector('[data-testid="registration-grand-total"]')?.textContent).toBe('$175');

  // Another choice has no known price, so none is shown and none is agreed to.
  await act(async () => mount.querySelector<HTMLButtonElement>('[aria-label="Add Mulligan"]')!.click());
  expect(mount.querySelector('[data-testid="registration-grand-total"]')?.textContent).toBe('Shown before anything is saved');
  expect(page.textContent).not.toMatch(/\$1[67]0/);
  await press('Register & Pay');
  expect(create.mock.calls[1][1]).toMatchObject({ expected_total_cents: -1 });
});

it('offers neither payment nor a second form while the saved entry cannot be read', async () => {
  sessionStorage.setItem(TOKEN_KEY, 'token-9');
  const resume = vi.spyOn(api, 'resumeRegistration').mockRejectedValue(new Error('Failed to fetch'));
  await open({ can_register: false });
  expect(mount.querySelector('[data-testid="registration-unread"]')?.textContent).toContain('Check again before you pay or sign up again.');
  expect(button('Pay')).toBeUndefined();
  expect(mount.querySelector('#content input')).toBeNull();
  expect(sessionStorage.getItem(TOKEN_KEY)).toBe('token-9');
  resume.mockResolvedValue(resumed('unpaid') as never);
  await press('Check again');
  expect(button('Pay $300')).toBeTruthy();
});

it('never shows one event’s saved entry on another event’s page', async () => {
  sessionStorage.setItem(TOKEN_KEY, 'token-9');
  let answer: (value: unknown) => void = () => undefined;
  vi.spyOn(api, 'resumeRegistration').mockReturnValue(new Promise((resolve) => { answer = resolve; }) as never);
  vi.spyOn(api, 'getOrganizationTournament').mockImplementation(async (_org, slug) => event({ slug, name: slug }) as never);
  vi.spyOn(api, 'getTournamentAddOns').mockResolvedValue({ add_ons: [] } as never);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  await act(async () => {
    root.render(<MemoryRouter initialEntries={['/classic-2027/register']}><Link to="/spring-2027/register">Other</Link><Routes><Route path="/:tournamentSlug/register" element={<OrgRegistrationPage />} /></Routes></MemoryRouter>);
    await settle();
  });
  await act(async () => { mount.querySelector<HTMLAnchorElement>('a[href="/spring-2027/register"]')!.click(); await settle(); });
  await act(async () => { answer(resumed('unpaid')); await settle(); });
  expect(mount.querySelector('[data-testid="registration-saved"]')).toBeNull();
  expect(mount.querySelector('#captain-name')).toBeTruthy();
});
