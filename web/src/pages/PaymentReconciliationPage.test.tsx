// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OrganizationProvider } from '../components/OrganizationProvider';
import { PaymentReconciliationPage } from './PaymentReconciliationPage';
import { api } from '../services/api';
import toast from 'react-hot-toast';
import { useOrganizationStore } from '../stores/organizationStore';
// Has exactly the fields the server sends. An API test (paid_amount_table_test.rb) fails when they differ.
import eventPage from '../test/eventPage.json';

const mocks = vi.hoisted(() => ({ getToken: async () => 'test-session' }));
const admin = vi.hoisted(() => ({ seesFinances: false }));
vi.mock('../contexts', async (original) => ({ ...await original<object>(), useAdmin: () => ({ can: () => admin.seesFinances }) }));
vi.mock('../hooks/useAuthToken', () => ({ useAuthToken: () => mocks }));

const org = { id: '1', name: 'Organization A', slug: 'org-a' };
const golfer = {
  id: 7, name: 'Player One', partner_name: null, email: '', phone: '', created_at: '2027-01-01T00:00:00Z',
  registration_status: 'confirmed', payment_status: 'unpaid', payment_amount_cents: 10_000,
};

describe('marking an entry paid by hand', () => {
  let root: ReturnType<typeof createRoot>;
  let mount: HTMLDivElement;

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    localStorage.setItem('hafagolf-organization', JSON.stringify({ version: 0, state: { organization: org } }));
    await useOrganizationStore.persist.rehydrate();
    vi.spyOn(api, 'getAdminOrganizations').mockResolvedValue([org]);
    mount = document.createElement('div');
    document.body.append(mount);
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    mount.remove();
    useOrganizationStore.getState().clearOrganization();
    localStorage.clear();
    admin.seesFinances = false;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function open(rows: object[], answer: (body: Record<string, unknown>) => Response | Promise<Response> = () => Response.json({ booked_amount_cents: 8_000 }), teams?: object[]) {
    const sent: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (/\/(mark_paid|registrations\/\d+\/verify_payment|update_payment_status)$/.test(url)) {
        sent.push(JSON.parse(String(init?.body)));
        return answer(sent[sent.length - 1]);
      }
      return Response.json({ tournament: { id: 21, name: 'Spring Open', entry_fee: 15_000 }, golfers: rows, teams });
    }));
    const router = createMemoryRouter([{
      path: '/admin/events/:tournamentSlug/payments',
      element: <OrganizationProvider mode="admin"><PaymentReconciliationPage /></OrganizationProvider>,
    }], { initialEntries: ['/admin/events/spring-open/payments?org=org-a'] });
    await act(async () => root.render(<RouterProvider router={router} />));
    return sent;
  }

  async function press(label: RegExp) {
    const button = [...mount.querySelectorAll('button')].reverse().find((b) => label.test(b.textContent ?? ''));
    await act(async () => button!.click());
  }

  async function type(field: HTMLInputElement | HTMLSelectElement, value: string) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
      field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    });
  }

  const amountBox = () => mount.querySelector<HTMLInputElement>('#mark-paid-amount')!;

  it.each(['swipesimple', 'cash', 'check'])('shows the agreed total and sends it as shown, not as typed: %s', async (method) => {
    const said = vi.spyOn(toast, 'success').mockReturnValue('');
    const sent = await open([{ ...golfer, amount_due_cents: 8_000 }]);
    await press(/mark as paid/i);
    expect(amountBox().value).toBe('80.00');
    await type(mount.querySelector('.fixed select')!, method);
    await press(/confirm payment/i);
    expect(sent).toHaveLength(1);
    expect(sent[0].payment_method).toBe(method);
    expect(sent[0].shown_amount_cents).toBe(8_000);
    expect(sent[0]).not.toHaveProperty('payment_amount_cents');
    expect(said).toHaveBeenCalledWith('Player One marked as paid: $80');
  });

  it('takes no amount for a comp, says so, and counts it on its own line and not in the money', async () => {
    const said = vi.spyOn(toast, 'success').mockReturnValue('');
    const paid = { ...golfer, payment_status: 'paid' };
    const sent = await open([
      { ...golfer, amount_due_cents: null },
      { ...paid, id: 2, name: 'Player Two', payment_method: 'cash', payment_amount_cents: 8_000, booked_amount_cents: 8_000 },
      { ...paid, id: 3, name: 'Older Comp', payment_method: 'comp', payment_amount_cents: 15_000, booked_amount_cents: 15_000 }, // As an older API counts it.
    ], () => Response.json({ id: golfer.id, payment_status: 'paid', payment_method: 'comp', payment_amount_cents: 0, booked_amount_cents: 0 }));
    expect(mount.textContent).toContain('+ 1 comp, no money');
    expect(mount.textContent).toContain('Revenue$80.00');
    await press(/mark as paid/i);
    await type(mount.querySelector('.fixed select')!, 'comp');
    expect(amountBox()).toBeNull();
    expect(mount.querySelector('.fixed')!.textContent).toContain('A comp counts as an entry, not as money.');
    await press(/confirm comp/i);
    expect(sent[0]).toMatchObject({ payment_method: 'comp', payment_amount_cents: 0 });
    expect(said).toHaveBeenCalledWith('Player One marked as a comp');
    // The mocked list still has the entry unpaid, so look before it is read again: the saved answer decides.
    await press(/paid teams/i);
    expect([...mount.querySelectorAll('tbody tr')].map((row) => row.children[2].textContent)).toEqual(['$80.00', 'No money']);
    await press(/summary/i);
    expect(mount.textContent).toContain('Comps (no money)1 teams');
  });

  it('keeps showing the page when the list can’t be read again after a payment', async () => {
    vi.spyOn(toast, 'success').mockReturnValue('');
    await open([{ ...golfer, amount_due_cents: 8_000 }], () => Response.json({ id: golfer.id, payment_status: 'paid', payment_method: 'cash', booked_amount_cents: 8_000 }));
    const normally = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => (String(url).endsWith('/mark_paid') ? normally(url, init) : new Response(null, { status: 503 })));
    await press(/mark as paid/i);
    await press(/confirm payment/i);
    expect(mount.textContent).toContain('This page couldn’t be refreshed');
    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => !init?.body).every(([url, init]) => /[?&]fresh=\d+/.test(String(url)) && init?.cache === 'no-store')).toBe(true);
    expect(mount.textContent).toContain('Revenue$80.00');
    vi.mocked(fetch).mockImplementation(normally);
    await press(/try again/i);
    expect(mount.textContent).not.toContain('couldn’t be refreshed');
  });

  it.each([['0', 0], ['65.50', 6_550]])('sends an amount the organizer typed: %s', async (typed, cents) => {
    const sent = await open([{ ...golfer, amount_due_cents: 8_000 }]);
    await press(/mark as paid/i);
    await type(amountBox(), typed);
    await press(/confirm payment/i);
    expect(sent[0]).toMatchObject({ payment_amount_cents: cents, amount_typed: true });
    expect(sent[0]).not.toHaveProperty('shown_amount_cents');
  });

  it('shows a saved team payment on the team, not on the golfer with the same id', async () => {
    vi.spyOn(toast, 'success').mockReturnValue('');
    const team = { id: golfer.id, name: 'Sample Team', players: ['Player Two'], contact_email: null, contact_phone: null, created_at: '2027-01-01T00:00:00Z', registration_status: 'confirmed', payment_status: 'unpaid', amount_due_cents: 20_000 };
    await open([{ ...golfer, payment_status: 'paid', payment_method: 'cash', booked_amount_cents: 8_000 }],
      () => Response.json({ registration: { id: golfer.id, display_team_name: 'Sample Team', payment_status: 'paid', payment_method: 'comp', booked_amount_cents: 0 } }), [team]);
    const normally = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((url, init) => (String(url).endsWith('/verify_payment') ? normally(url, init) : new Promise<Response>(() => {})));
    await press(/mark as paid/i);
    await type(mount.querySelector('.fixed select')!, 'comp');
    await press(/confirm comp/i);
    await press(/paid teams/i);
    const rows = [...mount.querySelectorAll('tbody tr')].map((row) => [row.children[0].textContent, row.children[2].textContent]);
    expect(rows).toEqual([[expect.stringContaining('Player One'), '$80.00'], [expect.stringContaining('Sample Team'), 'No money']]);
  });

  it('counts a team from the sign-up form and marks it paid as a team', async () => {
    const said = vi.spyOn(toast, 'success').mockReturnValue('');
    const team = { id: 7, name: 'Sample Team', players: ['Player Two', 'Player Three'], contact_email: 'team@example.test', contact_phone: null, created_at: '2027-01-01T00:00:00Z', registration_status: 'confirmed', payment_status: 'unpaid', amount_due_cents: 20_000 };
    const sent = await open(
      [{ ...golfer, payment_status: 'paid', booked_amount_cents: 8_000 }],
      () => Response.json({ registration: { booked_amount_cents: 20_000 }, already_paid: false }),
      [team, { ...team, id: 8, name: 'Gone', registration_status: 'cancelled' }],
    );
    expect(mount.textContent).toContain('Player Two, Player Three');
    expect(mount.textContent).not.toContain('Gone');
    await press(/mark as paid/i);
    expect(amountBox().value).toBe('200.00');
    await press(/confirm payment/i);
    expect(sent).toEqual([expect.objectContaining({ shown_amount_cents: 20_000 })]);
    expect(vi.mocked(fetch).mock.calls.some(([url, init]) => String(url).endsWith('/api/v1/registrations/7/verify_payment') && init?.method === 'POST')).toBe(true);
    expect(said).toHaveBeenCalledWith('Sample Team marked as paid: $200');
    await press(/^summary/i);
    expect(mount.textContent).toContain('2 teams (3 players)');
    expect(mount.textContent).toMatch(/Expected \(All\)\$280\.00/);
    expect(mount.textContent).toMatch(/Outstanding\$200\.00/);
  });

  it('shows the new amount and asks again when the price changed while the window was open', async () => {
    const failed = vi.spyOn(toast, 'error').mockReturnValue('');
    const said = vi.spyOn(toast, 'success').mockReturnValue('');
    const sent = await open([{ ...golfer, amount_due_cents: 8_000 }], (body) => (body.shown_amount_cents === 10_000
      ? Response.json({ booked_amount_cents: 10_000 })
      : Response.json({ error: 'The amount is now $100.00', code: 'amount_changed', amount_due_cents: 10_000 }, { status: 409 })));
    await press(/mark as paid/i);
    await press(/confirm payment/i);
    expect(failed).toHaveBeenCalledWith('The amount is now $100.00');
    expect(said).not.toHaveBeenCalled();
    expect(amountBox().value).toBe('100.00');
    await press(/confirm payment/i);
    expect(sent.map((body) => body.shown_amount_cents)).toEqual([8_000, 10_000]);
    expect(said).toHaveBeenCalledWith('Player One marked as paid: $100');
  });

  it('asks for the amount when an older API answered without a total', async () => {
    const said = vi.spyOn(toast, 'error').mockReturnValue('');
    const sent = await open([golfer]);
    await press(/mark as paid/i);
    expect(amountBox().value).toBe('');
    await press(/confirm payment/i);
    expect(sent).toHaveLength(0);
    expect(said).toHaveBeenCalledWith('Type the amount paid. If nothing was paid, type 0.');
    await type(amountBox(), '90');
    await press(/confirm payment/i);
    expect(sent[0]).toMatchObject({ payment_amount_cents: 9_000 });
  });

  it.each(['swipesimple', 'cash', 'check'])('refuses a negative amount before it is sent: %s', async (method) => {
    vi.spyOn(toast, 'error').mockReturnValue('');
    const sent = await open([{ ...golfer, amount_due_cents: 8_000 }]);
    await press(/mark as paid/i);
    await type(mount.querySelector('.fixed select')!, method);
    await type(amountBox(), '-20');
    await press(/confirm payment/i);
    expect(sent).toHaveLength(0);
    expect(amountBox()).not.toBeNull();
  });

  it('says why the server refused, and that an entry was already paid', async () => {
    const failed = vi.spyOn(toast, 'error').mockReturnValue('');
    let calls = 0;
    await open([{ ...golfer, amount_due_cents: 8_000 }], () => (calls++ === 0
      ? Response.json({ error: 'This amount is not accepted' }, { status: 422 })
      : Response.json({ already_paid: true, booked_amount_cents: 5_000 })));
    await press(/mark as paid/i);
    await press(/confirm payment/i);
    expect(failed).toHaveBeenCalledWith('This amount is not accepted');
    await press(/confirm payment/i);
    expect(failed).toHaveBeenLastCalledWith('Already paid: $50 is recorded for Player One. Check before taking more.', expect.anything());
  });

  it('keeps its window while a payment is being saved', async () => {
    let arrive: (answer: Response) => void = () => {};
    await open([{ ...golfer, amount_due_cents: 8_000 }], () => new Promise<Response>((resolve) => { arrive = resolve; }));
    await press(/mark as paid/i);
    await press(/confirm payment/i);
    for (const button of amountBox().closest('.fixed')!.querySelectorAll('button')) await act(async () => button.click());
    expect(amountBox()).not.toBeNull();
    await act(async () => arrive(Response.json({ booked_amount_cents: 8_000 })));
    expect(amountBox()).toBeNull();
  });

  it('shows what was saved, however long the list takes to load again', async () => {
    vi.spyOn(toast, 'success').mockReturnValue('');
    await open([
      { ...golfer, amount_due_cents: 8_000 },
      { ...golfer, id: 8, name: 'Player Two', payment_status: 'paid', payment_method: 'cash', payment_amount_cents: 30_000, booked_amount_cents: 15_000, amount_to_confirm_cents: 30_000 },
    ], (body) => Response.json(body.correction
      ? { id: 8, payment_amount_cents: 15_000, booked_amount_cents: 15_000, amount_to_confirm_cents: null }
      : { id: golfer.id, payment_status: 'paid', payment_method: 'swipesimple', booked_amount_cents: 8_000 }));
    const normally = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((url, init) => (String(url).endsWith('/mark_paid') ? normally(url, init) : new Promise<Response>(() => {})));
    const list = () => mount.querySelector('[aria-labelledby="amounts-to-check"]');
    await type(list()!.querySelector('input')!, '150');
    await act(async () => list()!.querySelector('form')!.requestSubmit());
    expect(list()).toBeNull();
    await press(/mark as paid/i);
    await press(/confirm payment/i);
    expect(amountBox()).toBeNull();
    expect([...mount.querySelectorAll('button')].some((b) => /mark as paid/i.test(b.textContent ?? ''))).toBe(false);
    expect(mount.textContent).toContain('Revenue$230.00');
  });

  it('counts the same booked amounts in Paid Teams, the total and the CSV, zero included', async () => {
    const paid = { ...golfer, payment_status: 'paid', payment_method: 'cash' };
    let csv = '';
    vi.stubGlobal('Blob', class { constructor(parts: string[]) { csv = parts.join(''); } });
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:csv', revokeObjectURL: () => undefined }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await open([
      { ...paid, id: 1, name: 'Zero', payment_amount_cents: 0, booked_amount_cents: 0 },
      { ...paid, id: 2, name: 'Older', payment_amount_cents: null, booked_amount_cents: 15_000 },
      { ...paid, id: 3, name: 'Ordinary', payment_amount_cents: 8_000, booked_amount_cents: 8_000 },
      { ...golfer, id: 4, name: 'Owing', payment_amount_cents: 7_000, booked_amount_cents: 7_000 },
    ]);
    expect(mount.textContent).toContain('Revenue$230.00');
    await press(/paid teams/i);
    expect([...mount.querySelectorAll('tbody tr')].map((row) => row.children[2].textContent)).toEqual(['$0.00', '$150.00', '$80.00']);
    await press(/summary/i);
    await press(/export csv/i);
    expect(csv.split('\n').slice(1).map((line) => line.split('","')[6])).toEqual(['0.00', '150.00', '80.00', '70.00']);
  });

  it('keeps a cancelled entry’s payment until it is refunded, at any amount, without counting it as an entry', async () => {
    const cancelled = { ...golfer, registration_status: 'cancelled', payment_status: 'paid', payment_method: 'cash', payment_amount_cents: 6_500, booked_amount_cents: 6_500 };
    const comp = { payment_method: 'comp', payment_amount_cents: 0, booked_amount_cents: 0 };
    let csv = '';
    vi.stubGlobal('Blob', class { constructor(parts: string[]) { csv = parts.join(''); } });
    Object.assign(URL, { createObjectURL: () => 'blob:csv', revokeObjectURL: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await open([
      { ...golfer, id: 1, name: 'Playing', payment_status: 'paid', payment_method: 'cash', booked_amount_cents: 20_000 },
      { ...cancelled, id: 2, name: 'Cancelled Paid' },
      { ...cancelled, id: 3, name: 'Cancelled Refunded', payment_status: 'refunded' },
      { ...cancelled, id: 4, name: 'Cancelled Unpaid', payment_status: 'unpaid' },
      { ...cancelled, id: 5, name: 'Cancelled Comp', ...comp },
      { ...cancelled, id: 6, name: 'Cancelled Sponsored', payment_type: 'sponsor', booked_amount_cents: 0 },
      { ...cancelled, id: 8, name: 'Cancelled Zero', payment_amount_cents: 0, booked_amount_cents: 0 },
      { ...cancelled, id: 9, name: 'Cancelled Part', refund_amount_cents: 1_500 },
    ]);
    expect(mount.textContent).toContain('Registered1');
    expect(mount.textContent).toContain('Paid1+ 3 cancelled, still marked paid');
    expect(mount.textContent).toContain('Pending0');
    expect(mount.textContent).toContain('Revenue$330.00');
    await press(/paid teams/i);
    const rows = [...mount.querySelectorAll('tbody tr')].map((row) => row.textContent);
    expect(rows).toHaveLength(4);
    expect(rows[3]).toMatch(/Cancelled Part.*Cancelled, partly refunded: \$15 of \$65.*\$65\.00/);
    expect(rows[0]).not.toContain('Cancelled');
    expect(rows[1]).toMatch(/Cancelled Paid.*Cancelled, not refunded.*\$65\.00/);
    expect(rows[2]).toMatch(/Cancelled Zero.*Change.*\$0\.00/);
    expect(rows[2]).not.toContain('not refunded');
    await press(/summary/i);
    expect(mount.textContent).toContain('Total Registered1 teams');
    expect(mount.textContent).toContain('Total Paid1 teams');
    await press(/export csv/i);
    expect(csv.split('\n').slice(1).map((line) => line.slice(1, -1).split('","')).map((cells) => [cells[0], cells[6], cells[9]]))
      .toEqual([['Playing', '200.00', ''], ['Cancelled Paid', '65.00', 'Yes'], ['Cancelled Zero', '0.00', 'Yes'], ['Cancelled Part', '65.00', 'Yes']]);
  });

  it('says to check the amount when nothing says what is owed, and asks the person to type it', async () => {
    const said = vi.spyOn(toast, 'error').mockReturnValue('');
    const sent = await open([{ ...golfer, payment_amount_cents: 1_000, amount_due_cents: null }]);
    expect(mount.textContent).toContain('Check the amount');
    await press(/mark as paid/i);
    expect(amountBox().value).toBe('');
    await press(/confirm payment/i);
    expect(sent).toHaveLength(0);
    expect(said).toHaveBeenCalledWith('Type the amount paid. If nothing was paid, type 0.');
  });

  it('lists the $300 an older page saved by itself, and saves what was really paid', async () => {
    const said = vi.spyOn(toast, 'success').mockReturnValue('');
    const failed = vi.spyOn(toast, 'error').mockReturnValue('');
    const paid = { ...golfer, payment_status: 'paid', payment_method: 'cash', payment_amount_cents: 30_000, updated_at: '2027-01-02T03:04:05.678Z' };
    const sent = await open([
      { ...paid, booked_amount_cents: 15_000, amount_to_confirm_cents: 30_000 },
      { ...paid, id: 8, name: 'Player Two', booked_amount_cents: 30_000 },
    ]);
    const list = mount.querySelector('[aria-labelledby="amounts-to-check"]')!;
    expect(list.textContent).toContain('Check this amount');
    expect(list.textContent).toContain('$300.00 saved, Cash');
    expect(list.querySelectorAll('li')).toHaveLength(1);
    expect(mount.textContent).toContain('Revenue$450.00');
    const save = () => act(async () => list.querySelector('form')!.requestSubmit());
    await save();
    expect(sent).toHaveLength(0);
    expect(failed).toHaveBeenCalled();
    await type(list.querySelector('input')!, '150');
    await save();
    expect(sent).toEqual([{ correction: true, payment_amount_cents: 15_000, amount_typed: true, seen_updated_at: '2027-01-02T03:04:05.678Z' }]);
    expect(said).toHaveBeenCalledWith('Player One: $150.00 saved');
  });

  it('says to reload, and nothing else, when the payment changed since the list was opened', async () => {
    const said = vi.spyOn(toast, 'success').mockReturnValue('');
    const failed = vi.spyOn(toast, 'error').mockReturnValue('');
    await open([{ ...golfer, payment_status: 'paid', payment_method: 'cash', payment_amount_cents: 30_000, booked_amount_cents: 15_000, amount_to_confirm_cents: 30_000 }],
      () => Response.json({ error: 'This entry changed. Reload the page.', code: 'page_outdated' }, { status: 409 }));
    const list = mount.querySelector('[aria-labelledby="amounts-to-check"]')!;
    await type(list.querySelector('input')!, '150');
    await act(async () => list.querySelector('form')!.requestSubmit());
    expect(failed).toHaveBeenCalledWith('This entry changed. Reload the page.');
    expect(said).not.toHaveBeenCalled();
  });

  describe('changing a payment that is on record', () => {
    const [paid] = eventPage.golfers;
    const [team] = eventPage.teams;
    const lastCall = () => { const [url, init] = vi.mocked(fetch).mock.calls.filter(([, i]) => i?.body).pop()!; return [init!.method, String(url).replace(/.*\/api\/v1/, ''), JSON.parse(String(init!.body))]; };

    it.each([['golfer', 'PATCH', '/golfers/7/mark_paid'], ['team', 'POST', '/registrations/7/verify_payment']])('corrects the amount of a %s', async (kind, method, path) => {
      const said = vi.spyOn(toast, 'success').mockReturnValue('');
      const saved = { id: 7, payment_status: 'paid', payment_amount_cents: 6_500, booked_amount_cents: 6_500 };
      await open(kind === 'golfer' ? [paid] : [], () => Response.json(kind === 'golfer' ? saved : { registration: saved }), kind === 'team' ? [team] : []);
      await press(/paid teams/i);
      await press(/^change$/i);
      await type(mount.querySelector<HTMLInputElement>('#change-payment-amount')!, '65');
      await press(/save amount/i);
      expect(lastCall()).toEqual([method, path, { correction: true, payment_amount_cents: 6_500, amount_typed: true, seen_updated_at: '2027-01-02T03:04:05.678+10:00' }]);
      expect(said).toHaveBeenCalledWith(expect.stringContaining('$65.00 saved'));
      expect(mount.querySelector('[role="dialog"]')).toBeNull();
    });

    it.each([['golfer', '/golfers/7/update_payment_status'], ['team', '/registrations/7/update_payment_status']])('sets a %s back to unpaid, where it can be marked paid again', async (kind, path) => {
      vi.spyOn(toast, 'success').mockReturnValue('');
      const saved = { id: 7, payment_status: 'unpaid', payment_method: null, booked_amount_cents: 0, amount_due_cents: 20_000 };
      await open(kind === 'golfer' ? [paid] : [], () => Response.json(kind === 'golfer' ? saved : { registration: saved }), kind === 'team' ? [team] : []);
      const normally = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation((url, init) => (init?.body ? normally(url, init) : new Promise<Response>(() => {})));
      await press(/paid teams/i);
      await press(/^change$/i);
      await press(/set to unpaid/i);
      expect(lastCall()).toEqual(['POST', path, { payment_status: 'unpaid', seen_updated_at: '2027-01-02T03:04:05.678+10:00' }]);
      expect(mount.textContent).toContain('No payments recorded yet');
      await press(/pending payments/i);
      await press(/mark as paid/i);
      expect(amountBox().value).toBe('200.00');
    });

    it('says a cancelled entry set to unpaid stays cancelled and leaves the page', async () => {
      const said = vi.spyOn(toast, 'success').mockReturnValue('');
      await open([{ ...paid, registration_status: 'cancelled' }], () => Response.json({ id: 7, payment_status: 'unpaid', registration_status: 'cancelled' }));
      await press(/paid teams/i);
      await press(/^change$/i);
      expect(mount.querySelector('[role="dialog"]')!.textContent).toContain('stays cancelled and leaves this page');
      expect(mount.querySelector('[role="dialog"]')!.textContent).not.toContain('Pending Payments');
      await press(/set to unpaid/i);
      expect(said).toHaveBeenCalledWith(expect.stringContaining('stays cancelled'));
    });

    it('reads the payments to check again only when the list is read again', async () => {
      admin.seesFinances = true;
      const read = vi.spyOn(api, 'getPaymentsToCheck').mockResolvedValue({ payments: [] });
      await open([paid]);
      const before = read.mock.calls.length;
      expect(before).toBeGreaterThan(0);
      await press(/paid teams/i);
      await press(/^change$/i);
      expect(read).toHaveBeenCalledTimes(before);
      await act(async () => mount.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());
      await press(/refresh/i);
      expect(read.mock.calls.length).toBeGreaterThan(before);
    });

    it('keeps the window and says why when the payment changed meanwhile', async () => {
      const failed = vi.spyOn(toast, 'error').mockReturnValue('');
      await open([paid], () => Response.json({ error: 'This entry changed. Reload the page.', code: 'page_outdated' }, { status: 409 }));
      await press(/paid teams/i);
      await press(/^change$/i);
      await press(/set to unpaid/i);
      expect(failed).toHaveBeenCalledWith('This entry changed. Reload the page.');
      expect(mount.querySelector('[role="dialog"]')).not.toBeNull();
    });

    it('asks a comp for no amount, and offers no change for a card payment or a sponsored entry', async () => {
      await open([{ ...paid, payment_method: 'comp', booked_amount_cents: 0 }, { ...paid, id: 8, payment_method: 'stripe' }, { ...paid, id: 9, payment_type: 'sponsor' }]);
      await press(/paid teams/i);
      expect([...mount.querySelectorAll('button')].filter((b) => b.textContent === 'Change')).toHaveLength(1);
      await press(/^change$/i);
      expect(mount.querySelector('#change-payment-amount')).toBeNull();
      expect(mount.querySelector('[role="dialog"]')!.textContent).toContain('Set to unpaid');
    });
  });

  it('makes up no price for an entry nobody knows the price of', async () => {
    await open([{ ...golfer, amount_due_cents: null }, { ...golfer, id: 8, amount_due_cents: 8_000 }]);
    await press(/^summary/i);
    expect(mount.textContent).toMatch(/Outstanding\$80\.00/);
    expect(mount.textContent).toContain('1 entry has no known price');
  });
});
