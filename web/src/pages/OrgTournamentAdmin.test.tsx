// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import toast from 'react-hot-toast';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OrganizationProvider } from '../components/OrganizationProvider';
import { api } from '../services/api';
import { useOrganizationStore } from '../stores/organizationStore';
import { OrgTournamentAdmin } from './OrgTournamentAdmin';

const mocks = vi.hoisted(() => ({ getToken: async () => 'test-session' }));
const admin = vi.hoisted(() => ({ isOrgAdmin: true, may: [] as string[] }));
vi.mock('../contexts', () => ({ useAdmin: () => ({ isOrgAdmin: admin.isOrgAdmin, can: (capability: string) => admin.may.includes(capability) }) }));
vi.mock('../hooks/useAuthToken', () => ({ useAuthToken: () => mocks }));
vi.mock('../components/AddGolferModal', () => ({ AddGolferModal: () => null }));
const edit = vi.hoisted(() => ({ saved: null as object | null }));
vi.mock('../components/EditGolferModal', () => ({
  EditGolferModal: ({ isOpen, onSuccess, onClose }: { isOpen: boolean; onSuccess: (saved: object | null) => void; onClose: () => void }) => (
    isOpen && edit.saved ? <button onClick={() => { onSuccess(edit.saved); onClose(); }}>Save edit</button> : null
  ),
}));

const org = { id: '1', name: 'Organization A', slug: 'org-a' };
const golfer = {
  id: 7, name: 'Player One', email: 'one@example.test', phone: '671-555-0100', registration_status: 'confirmed', payment_status: 'unpaid',
  payment_type: 'pay_on_day', created_at: '2027-01-02T03:04:05.678Z', updated_at: '2027-01-02T03:04:05.678Z',
};

describe('payments on the event page', () => {
  let root: ReturnType<typeof createRoot>;
  let mount: HTMLDivElement;

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    Object.assign(admin, { isOrgAdmin: true, may: ['verify_door_payment', 'check_in', 'manage_golfers'] });
    localStorage.setItem('hafagolf-organization', JSON.stringify({ version: 0, state: { organization: org } }));
    await useOrganizationStore.persist.rehydrate();
    vi.spyOn(api, 'getAdminOrganizations').mockResolvedValue([org]);
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();
    mount = document.createElement('div');
    document.body.append(mount);
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    mount.remove();
    useOrganizationStore.getState().clearOrganization();
    localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function open(row: object | object[], answer: (nth: number) => Response | Promise<Response>, teams: object[] = []) {
    const sent: Array<[string, Record<string, unknown>]> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        sent.push([url.replace(/^.*\/api\/v1/, ''), JSON.parse(String(init.body))]);
        return answer(sent.length);
      }
      return Response.json(url.includes('/golfers/') || url.includes('activity')
        ? { activity_logs: [] }
        : { tournament: { id: 21, name: 'Spring Open', entry_fee: 15_000 }, golfers: [row].flat(), teams, stats: {} });
    }));
    const router = createMemoryRouter([{
      path: '/admin/events/:tournamentSlug',
      element: <OrganizationProvider mode="admin"><OrgTournamentAdmin /></OrganizationProvider>,
    }], { initialEntries: ['/admin/events/spring-open?org=org-a'] });
    await act(async () => root.render(<RouterProvider router={router} />));
    return sent;
  }

  const press = (label: RegExp) => act(async () => [...document.body.querySelectorAll('button')].reverse().find((b) => label.test(b.textContent ?? ''))!.click());

  it('shows what is owed before a payment is verified, and asks for the amount when that isn’t known', async () => {
    const failed = vi.spyOn(toast, 'error').mockReturnValue('');
    const sent = await open({ ...golfer, amount_due_cents: 8_000 }, (nth) => (nth === 1
      ? Response.json({ error: 'Check the amount', code: 'amount_to_check' }, { status: 422 })
      : Response.json({})));
    await act(async () => mount.querySelector<HTMLElement>('tbody tr')!.click());
    await press(/^\s*verify payment/i);
    const box = () => [...mount.querySelectorAll('label')].find((l) => l.textContent?.startsWith('Amount paid'))!.querySelector('input')!;
    expect(box().value).toBe('80.00');
    await press(/confirm payment/i);
    expect(sent[0]).toEqual(['/golfers/7/verify_payment', { payment_method: 'swipe_simple_confirmed', notes: '', shown_amount_cents: 8_000 }]);
    expect(failed).toHaveBeenLastCalledWith('Check the amount');
    expect(box().value).toBe('');
    await press(/confirm payment/i);
    expect(sent).toHaveLength(1);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box(), '200');
      box().dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press(/confirm payment/i);
    expect(sent[1][1]).toMatchObject({ payment_amount_cents: 20_000, amount_typed: true });
  });

  it('tells whoever verifies second what is on record', async () => {
    const failed = vi.spyOn(toast, 'error').mockReturnValue('');
    const verified = vi.spyOn(toast, 'success').mockReturnValue('');
    await open({ ...golfer, amount_due_cents: 8_000 }, () => Response.json({ name: 'Player New', already_paid: true, booked_amount_cents: 10_000, payment_method: 'cash' }));
    await act(async () => mount.querySelector<HTMLElement>('tbody tr')!.click());
    await press(/^\s*verify payment/i);
    await press(/confirm payment/i);
    expect(failed).toHaveBeenCalledWith('Already paid: $100 cash is recorded for Player New. Check before taking more.', expect.anything());
    expect(verified).not.toHaveBeenCalled();
  });

  it.each([
    ['refused', () => Response.json({ error: 'The amount is now $90.00', code: 'amount_changed', amount_due_cents: 9_000 }, { status: 409 }), 'Player One', '90.00'],
    ['saved', () => Response.json({}), undefined, undefined],
  ])('keeps its window while a payment is being saved: %s', async (_, late, openAfter, shown) => {
    vi.spyOn(toast, 'error').mockReturnValue('');
    vi.spyOn(toast, 'success').mockReturnValue('');
    let arrive: (answer: Response) => void = () => {};
    await open([{ ...golfer, amount_due_cents: 8_000 }, { ...golfer, id: 8, name: 'Player Two', amount_due_cents: 7_000 }], () => new Promise<Response>((resolve) => { arrive = resolve; }));
    const said = () => [...mount.querySelectorAll('p')].find((p) => p.textContent?.startsWith('Confirming payment for'));
    const box = () => [...mount.querySelectorAll('label')].find((l) => l.textContent?.startsWith('Amount paid'))?.querySelector('input');
    const openedFor = () => said()?.textContent?.replace('Confirming payment for ', '');
    const row = (name: string) => [...mount.querySelectorAll<HTMLElement>('tbody tr')].find((tr) => tr.textContent?.includes(name))!;
    const verifyIn = (tr: HTMLElement) => [...tr.querySelectorAll('button')].find((b) => /verify payment/i.test(b.textContent ?? ''))!;
    await act(async () => verifyIn(row('Player One')).click());
    await press(/confirm payment/i);
    await act(async () => said()!.closest<HTMLElement>('.fixed')!.click());
    await act(async () => said()!.parentElement!.querySelector('button')!.click());
    await press(/^\s*cancel\s*$/i);
    await act(async () => verifyIn(row('Player Two')).click());
    expect(openedFor()).toBe('Player One');
    await act(async () => arrive(late()));
    expect(openedFor()).toBe(openAfter);
    expect(box()?.value).toBe(shown);
  });

  it('shows the saved payment and stays usable, however long the list takes to load again', async () => {
    vi.spyOn(toast, 'success').mockReturnValue('');
    await open([{ ...golfer, amount_due_cents: 8_000 }, { ...golfer, id: 8, name: 'Player Two', amount_due_cents: 7_000 }], () => Response.json({ id: 7, payment_status: 'paid' }));
    const normally = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((url, init) => (init?.method === 'POST' ? normally(url, init) : new Promise<Response>(() => {})));
    const verifyIn = (name: string) => [...[...mount.querySelectorAll<HTMLElement>('tbody tr')].find((tr) => tr.textContent?.includes(name))!.querySelectorAll('button')]
      .find((b) => /verify payment/i.test(b.textContent ?? ''));
    await act(async () => verifyIn('Player One')!.click());
    await press(/confirm payment/i);
    expect(verifyIn('Player One')).toBeUndefined();
    await act(async () => verifyIn('Player Two')!.click());
    expect(mount.textContent).toContain('Confirming payment for Player Two');
    expect([...mount.querySelectorAll('button')].find((b) => /confirm payment/i.test(b.textContent ?? ''))!.disabled).toBe(false);
  });

  it('refunds only the payment that was on the screen', async () => {
    const sent = await open({ ...golfer, payment_status: 'paid', payment_method: 'cash', booked_amount_cents: 15_000 }, () => Response.json({}));
    await act(async () => mount.querySelector<HTMLElement>('tbody tr')!.click());
    await press(/^\s*refund\s*$/i);
    await press(/refund registration/i);
    expect(sent).toEqual([[expect.stringMatching(/golfers\/7\/refund$/), { seen_updated_at: golfer.updated_at }]]);
  });

  it('cancels a paid team and then refunds it, each time as the page showed it', async () => {
    vi.spyOn(toast, 'success').mockReturnValue('');
    const team = { id: 7, name: 'Sample Team', players: [], contact_email: null, registration_status: 'confirmed', payment_status: 'paid', booked_amount_cents: 20_000, card_charged: false, updated_at: golfer.updated_at };
    const later = '2027-01-02T04:00:00.000Z';
    const sent = await open([], (nth) => Response.json({ registration: { id: 7, registration_status: 'cancelled', payment_status: nth === 1 ? 'paid' : 'refunded', updated_at: later } }), [team]);
    // The list never loads again here, so what the page shows is what the server answered.
    const normally = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((url, init) => (init?.method === 'POST' ? normally(url, init) : new Promise<Response>(() => {})));
    const list = () => mount.querySelector('[aria-labelledby="sign-up-teams"]')!;
    const pressTeam = (label: string) => act(async () => list().querySelector<HTMLElement>(`[aria-label="${label}: Sample Team"]`)!.click());

    await pressTeam('Cancel registration');
    await press(/^cancel registration$/i);
    expect(list().textContent).toContain('Not refunded');
    await pressTeam('Refund');
    expect(document.body.textContent).toContain('The registration stays cancelled.');
    await press(/refund registration/i);
    expect(sent).toEqual([['/registrations/7/cancel', { seen_updated_at: golfer.updated_at }], ['/registrations/7/refund', { by_hand: true, seen_updated_at: later }]]);
    expect(list().textContent).toContain('Refunded');
    expect(list().querySelectorAll('button')).toHaveLength(0);
  });

  it.each([
    ['team', 'The registration stays cancelled.', 'cancelled'],
    ['team', 'cancel the registration', 'confirmed'],
    ['golfer', 'The registration stays cancelled.', 'cancelled'],
  ])('names what is still to give back after a part refund: %s, %s', async (kind, ending, registration_status) => {
    const paid = { registration_status, payment_status: 'paid', booked_amount_cents: 20_000, refund_amount_cents: 5_000, card_charged: false, updated_at: golfer.updated_at };
    if (kind === 'team') {
      await open([], () => Response.json({}), [{ id: 7, name: 'Sample Team', players: [], contact_email: null, ...paid }]);
      await act(async () => mount.querySelector<HTMLElement>('[aria-label="Refund: Sample Team"]')!.click());
    } else {
      await open({ ...golfer, ...paid }, () => Response.json({}));
      await act(async () => mount.querySelector<HTMLElement>('tbody tr')!.click());
      await press(/^\s*refund\s*$/i);
    }
    expect(document.body.textContent).toContain('$50 of $200 was already given back.');
    expect(document.body.textContent).toContain('remaining $150 as refunded');
    expect(document.body.textContent).toContain(ending);
  });

  it('says to reload when the entry changed, and keeps its buttons', async () => {
    const failed = vi.spyOn(toast, 'error').mockReturnValue('');
    await open({ ...golfer, payment_status: 'paid', booked_amount_cents: 15_000 }, () => Response.json({ error: 'This entry changed. Reload the page.', code: 'page_outdated' }, { status: 409 }));
    await act(async () => mount.querySelector<HTMLElement>('tbody tr')!.click());
    await press(/^cancel registration$/i);
    await press(/^cancel registration$/i);
    expect(failed).toHaveBeenCalledWith('This entry changed. Reload the page.');
    expect([...mount.querySelectorAll('button')].some((b) => b.textContent === 'Refund' && !b.disabled)).toBe(true);
  });

  it.each([
    ['its own card, which the server can refund', { card_charged: true, card_refundable: true }, true],
    ['only its team’s card, which it can’t', { card_charged: true, card_refundable: false }, false],
    ['cash', { card_charged: false, card_refundable: false }, true],
  ])('a golfer still in the event, paid with %s', async (_, card, canRefund) => {
    await open({ ...golfer, payment_status: 'paid', booked_amount_cents: 15_000, ...card }, () => Response.json({}));
    await act(async () => mount.querySelector<HTMLElement>('tbody tr')!.click());
    const buttons = [...mount.querySelectorAll('button')].map((b) => b.textContent);
    expect(buttons.includes('Refund')).toBe(canRefund);
    expect(buttons).toContain('Cancel Registration');
    expect(mount.textContent?.includes('Refund it in Stripe')).toBe(!canRefund);
  });

  it.each([
    ['an organization admin', { isOrgAdmin: true, may: ['verify_door_payment', 'check_in', 'manage_golfers', 'manage_finances'] },
      { unpaid: ['Edit', 'Verify Payment', 'Send Payment Link to one@example.test', 'Move to Waitlist', 'Cancel Registration'], paid: ['Edit', 'Check In', 'Refund', 'Cancel Registration'], waiting: ['Edit', 'Verify Payment', 'Promote to Confirmed', 'Cancel Registration'] }],
    ['a coordinator', { isOrgAdmin: false, may: ['verify_door_payment', 'check_in', 'manage_golfers'] },
      { unpaid: ['Verify Payment', 'Move to Waitlist'], paid: ['Check In'], waiting: ['Verify Payment', 'Promote to Confirmed'] }],
    ['someone who only sees reports', { isOrgAdmin: false, may: ['view_reports'] }, { unpaid: [], paid: [], waiting: [] }],
  ])('shows %s only the buttons the server accepts from them', async (_, who, expected) => {
    Object.assign(admin, who);
    const team = { id: 9, name: 'Sample Team', players: [], contact_email: null, registration_status: 'confirmed', payment_status: 'paid', booked_amount_cents: 20_000, card_charged: false, updated_at: golfer.updated_at };
    const states = {
      unpaid: { ...golfer, can_send_payment_link: true },
      paid: { ...golfer, id: 8, name: 'Paid Player', payment_status: 'paid', booked_amount_cents: 15_000, card_charged: false },
      waiting: { ...golfer, id: 10, name: 'Waiting Player', registration_status: 'waitlist', can_send_payment_link: false },
    };
    await open(Object.values(states), () => Response.json({}), [team]);
    expect(mount.querySelectorAll('[aria-label$=": Sample Team"]')).toHaveLength(who.isOrgAdmin ? 2 : 0);
    expect([...mount.querySelectorAll('button')].some((b) => b.textContent === 'Add Team')).toBe(who.isOrgAdmin);
    for (const [state, row] of Object.entries(states)) {
      await act(async () => [...mount.querySelectorAll<HTMLElement>('tbody tr')].find((tr) => tr.textContent?.includes(row.name))!.click());
      const shown = [...mount.querySelectorAll('.fixed button')].map((b) => b.textContent?.trim());
      expect(shown, state).toEqual(['Close', ...expected[state as keyof typeof expected]]);
      await act(async () => [...mount.querySelectorAll<HTMLElement>('.fixed button')].find((b) => b.textContent === 'Close')!.click());
      const inRow = [...mount.querySelectorAll('tbody tr')].find((tr) => tr.textContent?.includes(row.name))!.querySelectorAll('button');
      expect(inRow, `${state}, in the list`).toHaveLength(state !== 'waiting' && who.may.includes(state === 'paid' ? 'check_in' : 'verify_door_payment') ? 1 : 0);
    }
  });

  it.each([
    ['cash', false, true],
    ['card', true, false],
  ])('a cancelled golfer whose %s payment is on record', async (_, card_charged, canRefund) => {
    await open({ ...golfer, registration_status: 'cancelled', payment_status: 'paid', booked_amount_cents: 15_000, card_charged }, () => Response.json({}));
    await act(async () => mount.querySelector<HTMLElement>('tbody tr')!.click());
    const buttons = [...mount.querySelectorAll('button')].map((b) => b.textContent);
    expect(buttons.includes('Refund')).toBe(canRefund);
    expect(buttons).not.toContain('Cancel Registration');
    expect(mount.textContent?.includes('Refund it in Stripe')).toBe(!canRefund);
  });

  it.each([
    ['someone who can pay with it', { can_send_payment_link: true }, true],
    ['someone on the waitlist', { registration_status: 'waitlist', can_send_payment_link: false }, false],
  ])('offers a payment link to %s only when the server would send it', async (_, details, offered) => {
    admin.may.push('manage_finances');
    await open({ ...golfer, ...details }, () => Response.json({}));
    await act(async () => mount.querySelector<HTMLElement>('tbody tr')!.click());
    expect([...mount.querySelectorAll('button')].some((b) => /send payment link/i.test(b.textContent ?? ''))).toBe(offered);
  });

  it.each([['unpaid', true], ['paid', false]])('offers the payment link by what an edit to %s saved, when the list then fails to load', async (payment_status, offered) => {
    admin.may.push('manage_finances');
    await open({ ...golfer, payment_status: offered ? 'paid' : 'unpaid', can_send_payment_link: !offered }, () => Response.json({}));
    vi.mocked(fetch).mockImplementation(async () => Response.json({}, { status: 500 }));
    edit.saved = { id: 7, payment_status, can_send_payment_link: offered };
    await act(async () => mount.querySelector<HTMLElement>('tbody tr')!.click());
    await press(/^\s*edit\s*$/i);
    await press(/save edit/i);
    await act(async () => mount.querySelector<HTMLElement>('tbody tr')!.click());
    expect([...mount.querySelectorAll('button')].some((b) => /send payment link/i.test(b.textContent ?? ''))).toBe(offered);
    edit.saved = null;
  });
});
