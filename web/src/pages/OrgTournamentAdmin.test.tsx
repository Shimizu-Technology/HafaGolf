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
vi.mock('../hooks/useAuthToken', () => ({ useAuthToken: () => mocks }));
vi.mock('../components/AddGolferModal', () => ({ AddGolferModal: () => null }));
vi.mock('../components/EditGolferModal', () => ({ EditGolferModal: () => null }));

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

  async function open(row: object | object[], answer: (nth: number) => Response | Promise<Response>) {
    const sent: Array<[string, Record<string, unknown>]> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        sent.push([url.replace(/^.*\/api\/v1/, ''), JSON.parse(String(init.body))]);
        return answer(sent.length);
      }
      return Response.json(url.includes('/golfers/') || url.includes('activity')
        ? { activity_logs: [] }
        : { tournament: { id: 21, name: 'Spring Open', entry_fee: 15_000 }, golfers: [row].flat(), stats: {} });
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
    const sent = await open({ ...golfer, payment_status: 'paid', payment_method: 'cash' }, () => Response.json({}));
    await act(async () => mount.querySelector<HTMLElement>('tbody tr')!.click());
    await press(/^\s*refund\s*$/i);
    await press(/refund registration/i);
    expect(sent).toEqual([[expect.stringMatching(/golfers\/7\/refund$/), { seen_updated_at: golfer.updated_at }]]);
  });

  it.each([
    ['someone who can pay with it', { can_send_payment_link: true }, true],
    ['someone on the waitlist', { registration_status: 'waitlist', can_send_payment_link: false }, false],
  ])('offers a payment link to %s only when the server would send it', async (_, details, offered) => {
    await open({ ...golfer, ...details }, () => Response.json({}));
    await act(async () => mount.querySelector<HTMLElement>('tbody tr')!.click());
    expect([...mount.querySelectorAll('button')].some((b) => /send payment link/i.test(b.textContent ?? ''))).toBe(offered);
  });
});
