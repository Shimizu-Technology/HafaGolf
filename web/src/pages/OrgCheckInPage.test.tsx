// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import toast from 'react-hot-toast';
import { OrganizationProvider } from '../components/OrganizationProvider';
import { AdminProvider, useAdmin } from '../contexts';
import { OrgCheckInPage } from './OrgCheckInPage';
import { api, type Golfer, type TeamMember } from '../services/api';
import { useOrganizationStore } from '../stores/organizationStore';

const mocks = vi.hoisted(() => ({ getToken: async () => 'test-session' }));
vi.mock('../hooks/useAuthToken', () => ({ useAuthToken: () => mocks }));
vi.mock('../hooks/useGolferChannel', () => ({ useGolferChannel: () => ({ isConnected: false }) }));

const savedOrg = { id: '1', name: 'Organization A', slug: 'org-a' };
const linkedOrg = { id: '2', name: 'Organization B', slug: 'org-b' };
const eventPath = '/admin/events/spring-open/checkin';
const stamp = '2027-04-15T02:00:00Z';

const golfer = {
  id: 1, name: 'Player One', partner_name: 'Player Two', email: '', phone: '',
  tournament_id: 21, registration_status: 'confirmed', payment_status: 'paid',
  waiver_accepted_at: null, partner_waiver_accepted_at: null, waiver_signed: false,
} as Golfer;
const member = { id: 14, name: 'Player Three', position: 1, waiver_accepted_at: null, waiver_signed: false } as TeamMember;

function detail(name = 'Spring Open', golfers: Golfer[] = []) {
  return Response.json({ tournament: { id: 21, name, waiver_enabled: true }, golfers });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise; });
  return { promise, resolve };
}

describe('admin check-in organization and refresh', () => {
  let root: ReturnType<typeof createRoot>;
  let mount: HTMLDivElement;
  let router: ReturnType<typeof createMemoryRouter>;
  let toastError: ReturnType<typeof vi.fn<typeof toast.error>>;

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    localStorage.setItem('hafagolf-organization', JSON.stringify({ version: 0, state: { organization: savedOrg } }));
    await useOrganizationStore.persist.rehydrate();
    mount = document.createElement('div');
    document.body.append(mount);
    root = createRoot(mount);
    toastError = vi.spyOn(toast, 'error').mockReturnValue('toast-id');
  });

  afterEach(() => {
    act(() => root.unmount());
    router?.dispose();
    mount.remove();
    useOrganizationStore.getState().clearOrganization();
    localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function render(org = 'org-b') {
    router = createMemoryRouter([{
      path: '/admin/events/:tournamentSlug/checkin',
      element: <OrganizationProvider mode="admin"><OrgCheckInPage /></OrganizationProvider>,
    }], { initialEntries: [`${eventPath}?org=${org}`] });
    await act(async () => root.render(<RouterProvider router={router} />));
  }

  it('waits for the organization from the link, without requesting the saved organization or showing an error', async () => {
    const organizations = deferred<typeof savedOrg[]>();
    vi.spyOn(api, 'getAdminOrganizations').mockReturnValue(organizations.promise);
    const fetchMock = vi.fn(async (url: string) => url.includes('/registrations?')
      ? Response.json({ registrations: [] }) : detail('Linked event'));
    vi.stubGlobal('fetch', fetchMock);

    await render();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mount.textContent).toContain('Loading');
    await act(async () => organizations.resolve([savedOrg, linkedOrg]));

    expect(fetchMock.mock.calls[0][0]).toContain('/organizations/org-b/tournaments/spring-open');
    expect(fetchMock.mock.calls.some(([url]) => url.includes('/organizations/org-a/'))).toBe(false);
    expect(mount.textContent).toContain('Linked event');
    expect(toastError).not.toHaveBeenCalled();
  });

  it('ignores an old refresh failure after switching organizations', async () => {
    vi.spyOn(api, 'getAdminOrganizations').mockResolvedValue([savedOrg, linkedOrg]);
    const stale = deferred<Response>();
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/organizations/org-a/')) return stale.promise;
      return url.includes('/registrations?') ? Response.json({ registrations: [] }) : detail('Linked event');
    });
    vi.stubGlobal('fetch', fetchMock);

    await render('org-a');
    expect(fetchMock.mock.calls[0][0]).toContain('/organizations/org-a/');
    await act(async () => { await router.navigate(`${eventPath}?org=org-b`); });
    expect(mount.textContent).toContain('Linked event');
    await act(async () => stale.resolve(new Response(null, { status: 500 })));

    expect(mount.textContent).toContain('Linked event');
    expect(toastError).not.toHaveBeenCalled();
  });

  it('does not fall back to another organization when the linked one is inaccessible', async () => {
    vi.spyOn(api, 'getAdminOrganizations').mockResolvedValue([savedOrg]);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await render();

    expect(mount.textContent).toContain('You do not have access to the organization in this link');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();
  });

  it('preserves confirmed golfer, partner, and team member signatures when an older refresh finishes', async () => {
    vi.spyOn(api, 'getAdminOrganizations').mockResolvedValue([savedOrg, linkedOrg]);
    vi.spyOn(api, 'markGolferWaiverSigned').mockImplementation(async (_id, partner) => partner
      ? { ...golfer, partner_waiver_accepted_at: stamp }
      : { ...golfer, waiver_accepted_at: stamp, waiver_signed: true });
    vi.spyOn(api, 'markTeamMemberWaiverSigned').mockResolvedValue({
      team_member: { ...member, waiver_accepted_at: stamp, waiver_signed: true },
    });

    const staleGolfers = deferred<Response>();
    const staleTeam = deferred<Response>();
    const refreshRequests = { golfer: 0, registration: 0 };
    const teamSnapshot = () => Response.json({ registrations: [{
      id: 8, display_team_name: 'Morning Team', payment_status: 'paid', player_count: 1, team_members: [member],
    }] });
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/registrations?')) {
        return refreshRequests.registration++ ? staleTeam.promise : teamSnapshot();
      }
      return refreshRequests.golfer++ ? staleGolfers.promise : detail('Spring Open', [golfer]);
    });
    vi.stubGlobal('fetch', fetchMock);

    await render();
    const button = (name: string) => mount.querySelector<HTMLButtonElement>(`button[aria-label="Mark Waiver Signed for ${name}"]`);
    const refresh = [...mount.querySelectorAll('button')].find((item) => item.textContent?.trim() === 'Refresh')!;
    await act(async () => refresh.click());
    expect(refreshRequests.golfer).toBe(2);
    for (const name of ['Player One', 'Player Two', 'Player Three']) {
      expect(button(name)).toBeTruthy();
      await act(async () => button(name)!.click());
      expect(button(name)).toBeNull();
    }
    await act(async () => staleGolfers.resolve(detail('Spring Open', [golfer])));
    expect(refreshRequests.registration).toBe(2);
    await act(async () => staleTeam.resolve(teamSnapshot()));

    for (const name of ['Player One', 'Player Two', 'Player Three']) {
      expect(button(name)).toBeNull();
      expect(mount.textContent).toContain(`signed for ${name}`);
    }
    expect(toastError).not.toHaveBeenCalled();
  });

  it('shows comps on their own line even when no money came in', async () => {
    vi.spyOn(api, 'getAdminOrganizations').mockResolvedValue([savedOrg, linkedOrg]);
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.includes('/registrations?')
      ? Response.json({ registrations: [] })
      : Response.json({ tournament: { id: 21, name: 'Spring Open' }, golfers: [], stats: { revenue: 0, comp: 2 } }))));
    await render();
    const line = [...mount.querySelectorAll('p')].find((p) => p.textContent?.startsWith('Revenue'))!;
    expect(line.textContent).toContain('+ 2 comps, no money');
    expect(line.className).not.toContain('truncate');
  });

  it('hides Back to Admin link in station mode and keeps Check In action button visible on mobile', async () => {
    vi.spyOn(api, 'getAdminOrganizations').mockResolvedValue([savedOrg, linkedOrg]);
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.includes('/registrations?') ? Response.json({ registrations: [] }) : detail('Spring Open', [golfer])
    ));

    function StationHarness() {
      const { setCurrentAdmin } = useAdmin();
      return (
        <OrganizationProvider mode="admin">
          <button
            type="button"
            data-testid="seed-station"
            onClick={() => setCurrentAdmin({
              id: 7,
              clerk_id: 'clk_station',
              email: 'volunteer@example.test',
              name: 'Station Volunteer',
              role: 'volunteer',
              org_role: 'checkin_volunteer',
              station_mode: 'checkin',
            } as unknown as import('../services/api').Admin)}
          >
            Seed
          </button>
          <OrgCheckInPage />
        </OrganizationProvider>
      );
    }

    router = createMemoryRouter([{
      path: '/admin/events/:tournamentSlug/checkin',
      element: <AdminProvider><StationHarness /></AdminProvider>,
    }], { initialEntries: [`${eventPath}?org=org-b`] });
    await act(async () => root.render(<RouterProvider router={router} />));
    expect(mount.textContent).toContain('Back to Admin');

    const seedBtn = mount.querySelector<HTMLButtonElement>('[data-testid="seed-station"]')!;
    await act(async () => seedBtn.click());
    expect(mount.textContent).not.toContain('Back to Admin');

    const checkInBtn = [...mount.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Check In');
    expect(checkInBtn).toBeTruthy();
    expect(checkInBtn?.className).toContain('min-h-[44px]');
    expect(checkInBtn?.className).not.toContain('hidden');
  });

  it.each([
    ['sends what it showed when nobody typed an amount', 12_500, null, { shown_amount_cents: 12_500 }],
    ['sends a saved $0 as shown too', 0, null, { shown_amount_cents: 0 }],
    ['sends the amount the organizer typed', 12_500, '40', { payment_amount_cents: 4_000, amount_typed: true }],
    ['asks for the amount when an older API sent no total', undefined, null, null],
    ['refuses a negative amount', 12_500, '-1', null],
    ['shows the new amount and asks again when the price changed', 8_000, null, { shown_amount_cents: 8_000 }, 10_000],
  ] as Array<[string, number | undefined, string | null, object | null, number?]>)('taking someone off the waitlist %s', async (_, owed, typed, amount, changedTo) => {
    vi.spyOn(api, 'getAdminOrganizations').mockResolvedValue([savedOrg, linkedOrg]);
    vi.spyOn(toast, 'success').mockReturnValue('');
    const waiting = { ...golfer, registration_status: 'waitlist', payment_status: 'unpaid', expected_entry_fee_cents: 30_000, amount_due_cents: owed } as Golfer;
    const sent: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/registrations?')) return Response.json({ registrations: [] });
      if (url.endsWith('/promote_and_checkin')) {
        sent.push(JSON.parse(String(init?.body)));
        if (changedTo && sent.length === 1) return Response.json({ error: 'The amount changed', code: 'amount_changed', amount_due_cents: changedTo }, { status: 409 });
        return Response.json({ booked_amount_cents: 10_000 });
      }
      return detail('Spring Open', [waiting]);
    }));
    await render();
    const press = async (label: RegExp) => {
      const found = [...mount.querySelectorAll('button')].reverse().find((b) => label.test(b.textContent ?? ''));
      await act(async () => found!.click());
    };
    await press(/^waitlist/i);
    await press(/promote/i);
    const box = mount.querySelector<HTMLInputElement>('#promote-payment-amount')!;
    expect(box.value).toBe(owed === undefined ? '' : (owed / 100).toFixed(2));
    if (typed !== null) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, typed);
        box.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    await act(async () => box.closest('form')!.requestSubmit());
    expect(sent).toHaveLength(amount ? 1 : 0);
    if (amount) {
      expect(sent[0]).toEqual({ mark_paid: true, payment_method: 'cash', ...amount });
      if (changedTo) {
        expect(toastError).toHaveBeenCalledWith('The amount changed');
        expect(toast.success).not.toHaveBeenCalled();
        expect(box.value).toBe((changedTo / 100).toFixed(2));
        await act(async () => box.closest('form')!.requestSubmit());
        expect(sent[1]).toMatchObject({ shown_amount_cents: changedTo });
      }
      expect(toast.success).toHaveBeenCalledWith('Player One marked as paid: $100. Promoted and checked in.', expect.anything());
    } else {
      expect(toastError).toHaveBeenCalled();
    }
  });

  it('can take the next player off the waitlist while the list loads again', async () => {
    vi.spyOn(api, 'getAdminOrganizations').mockResolvedValue([savedOrg, linkedOrg]);
    vi.spyOn(toast, 'success').mockReturnValue('');
    const waiting = [1, 2].map((id) => ({ ...golfer, id, name: `Player ${id}`, registration_status: 'waitlist', payment_status: 'unpaid', amount_due_cents: 8_000 }) as Golfer);
    let saved = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/golfers/1/promote_and_checkin')) {
        saved = true;
        return Response.json({ id: 1, registration_status: 'confirmed', payment_status: 'paid', checked_in_at: stamp });
      }
      if (saved) return new Promise<Response>(() => {});
      return url.includes('/registrations?') ? Response.json({ registrations: [] }) : detail('Spring Open', waiting);
    }));
    await render();
    const buttons = (label: RegExp) => [...mount.querySelectorAll('button')].filter((b) => label.test(b.textContent?.trim() ?? ''));
    await act(async () => buttons(/^waitlist/i)[0].click());
    await act(async () => buttons(/promote/i)[0].click());
    await act(async () => mount.querySelector<HTMLElement>('#promote-payment-amount')!.closest('form')!.requestSubmit());
    expect(mount.querySelector('#promote-payment-amount')).toBeNull();
    expect(mount.textContent).not.toContain('Player 1');
    await act(async () => buttons(/promote/i)[0].click());
    const form = mount.querySelector('#promote-payment-amount')!.closest('form')!;
    expect(form.textContent).toContain('Player 2');
    expect(form.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
  });

  // The phone and the wide screen each have their own form. Both are in the page here.
  describe.each([['phone', 1], ['wide screen', 0]])('verifying a payment on the %s', (_, form) => {
    async function openForm(owed: number | null, answers: Array<() => Response | Promise<Response>>) {
      vi.spyOn(api, 'getAdminOrganizations').mockResolvedValue([savedOrg, linkedOrg]);
      vi.spyOn(toast, 'success').mockReturnValue('');
      const row = { ...golfer, payment_status: 'unpaid', amount_due_cents: owed } as Golfer;
      const sent: Array<Record<string, unknown>> = [];
      vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/golfers/1/verify_payment')) {
          sent.push(JSON.parse(String(init?.body)));
          const answer = await answers[sent.length - 1]();
          if (answer.ok) row.payment_status = 'paid';
          return answer;
        }
        return url.includes('/registrations?') ? Response.json({ registrations: [] }) : detail('Spring Open', [{ ...row }, { ...row, id: 2, name: 'Player Zed', partner_name: null, payment_status: 'unpaid' } as Golfer, { ...row, id: 3, name: 'Waiting Player', partner_name: null, registration_status: 'waitlist', payment_status: 'unpaid' } as Golfer]);
      }));
      await render();
      await act(async () => [...mount.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Verify Payment')!.click());
      const box = () => [...mount.querySelectorAll('label')].filter((l) => l.textContent?.startsWith('Amount paid'))[form].querySelector('input')!;
      const confirm = () => act(async () => [...mount.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Confirm')[form].click());
      const type = (value: string) => act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box(), value);
        box().dispatchEvent(new Event('input', { bubbles: true }));
      });
      return { sent, box, confirm, type };
    }

    it('shows what is owed and sends it as shown', async () => {
      const { sent, box, confirm } = await openForm(12_500, [() => Response.json({})]);
      expect(box().value).toBe('125.00');
      await confirm();
      expect(sent).toEqual([{ payment_method: 'swipe_simple_confirmed', notes: '', shown_amount_cents: 12_500 }]);
      expect(toast.success).toHaveBeenCalled();
    });

    it('lets staff type the amount when nothing says what is owed, and then check the player in', async () => {
      const { sent, box, confirm, type } = await openForm(null, [() => Response.json({})]);
      expect(box().value).toBe('');
      expect(mount.textContent).toContain('What this entry owes isn’t known');
      await confirm();
      expect(sent).toHaveLength(0);
      await type('200');
      await confirm();
      expect(sent[0]).toMatchObject({ payment_amount_cents: 20_000, amount_typed: true });
      expect([...mount.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Check In Player')).toBe(true);
    });

    it('tells the second desk what is on record', async () => {
      const { confirm } = await openForm(8_000, [() => Response.json({ already_paid: true, booked_amount_cents: 10_000, payment_method: 'cash' })]);
      await confirm();
      expect(toastError).toHaveBeenCalledWith('Already paid: $100 cash is recorded for Player One. Check before taking more.', expect.anything());
      expect(toast.success).not.toHaveBeenCalled();
    });

    it('stays on the player while the payment is being saved', async () => {
      let refuse = () => {};
      const { box, confirm } = await openForm(8_000, [() => new Promise<Response>((resolve) => {
        refuse = () => resolve(Response.json({ error: 'The amount is now $90.00', code: 'amount_changed', amount_due_cents: 9_000 }, { status: 409 }));
      })]);
      await confirm();
      const named = (label: string) => [...mount.querySelectorAll('button')].filter((b) => b.textContent?.trim() === label);
      // The rows have headings too. These are the ones of the two panels.
      const panels = () => [...mount.querySelectorAll('h3')].filter((h) => !h.closest('.cursor-pointer') && /^Player/.test(h.textContent ?? ''));
      const headings = () => panels().map((h) => h.textContent);
      const opened = headings();
      expect(opened).toHaveLength(2);
      const closers = panels().flatMap((h) => [...(h.closest('.bg-brand-600') ?? h.parentElement!).querySelectorAll('button')]);
      expect(closers).toHaveLength(2);
      const otherRow = [...mount.querySelectorAll<HTMLElement>('.cursor-pointer')].find((el) => el.textContent?.includes('Player Zed'))!;
      for (const element of [named('Cancel')[form], ...closers, ...named('Verify Payment'), otherRow]) await act(async () => element.click());
      expect(headings()).toEqual(opened);
      expect(box().value).toBe('80.00');
      const tab = (label: RegExp) => act(async () => [...mount.querySelectorAll('button')].find((b) => label.test(b.textContent ?? ''))!.click());
      await tab(/^waitlist/i);
      const promote = [...mount.querySelectorAll('button')].filter((b) => /promote/i.test(b.textContent ?? ''));
      expect(promote.length).toBeGreaterThan(0);
      expect(promote.every((b) => b.disabled)).toBe(true);
      await act(async () => refuse());
      expect(box().value).toBe('90.00');
      await tab(/^ready/i);
      await act(async () => [...mount.querySelectorAll<HTMLElement>('.cursor-pointer')].find((el) => el.textContent?.includes('Player Zed'))!.click());
      expect(headings()).toEqual(['Player Zed', 'Player Zed']);
    });

    it('is free once the payment is saved, however long the list takes to load again', async () => {
      const { confirm } = await openForm(8_000, [() => Response.json({ id: 1, payment_status: 'paid' })]);
      const normally = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation((url, init) => (init?.method === 'POST' ? normally(url, init) : new Promise<Response>(() => {})));
      await confirm();
      expect(toast.success).toHaveBeenCalledWith('Payment verified for Player One');
      expect([...mount.querySelectorAll('label')].some((l) => l.textContent?.startsWith('Amount paid'))).toBe(false);
      expect([...mount.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Check In Player')?.disabled).toBe(false);
      const otherRow = [...mount.querySelectorAll<HTMLElement>('.cursor-pointer')].find((el) => el.textContent?.includes('Player Zed'))!;
      await act(async () => otherRow.click());
      const headings = [...mount.querySelectorAll('h3')].filter((h) => !h.closest('.cursor-pointer') && /^Player/.test(h.textContent ?? ''));
      expect(headings.map((h) => h.textContent)).toEqual(['Player Zed', 'Player Zed']);
      await act(async () => [...mount.querySelectorAll('button')].reverse().find((b) => b.textContent?.trim() === 'Verify Payment')!.click());
      expect([...mount.querySelectorAll('label')].filter((l) => l.textContent?.startsWith('Amount paid'))[form].closest('fieldset')!.disabled).toBe(false);
    });

    it('forgets the method and notes of a cancelled form', async () => {
      const { sent, confirm } = await openForm(8_000, [() => Response.json({ id: 1, name: 'Player Renamed', payment_status: 'paid' })]);
      const fields = () => [
        [...mount.querySelectorAll<HTMLSelectElement>('select[aria-label="Payment method"]')][form],
        [...mount.querySelectorAll<HTMLTextAreaElement>('textarea[placeholder="Optional notes..."]')][form],
      ] as const;
      await act(async () => {
        const [method, notes] = fields();
        method.value = 'cash';
        method.dispatchEvent(new Event('change', { bubbles: true }));
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(notes, 'Two twenties');
        notes.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(fields().map((field) => field.value)).toEqual(['cash', 'Two twenties']);
      await act(async () => [...mount.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Cancel')[form].click());
      await act(async () => [...mount.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Verify Payment')!.click());
      await confirm();
      expect(sent).toEqual([{ payment_method: 'swipe_simple_confirmed', notes: '', shown_amount_cents: 8_000 }]);
      expect(toast.success).toHaveBeenCalledWith('Payment verified for Player Renamed');
    });

    it('asks again when the server refuses the amount shown', async () => {
      const { sent, box, confirm, type } = await openForm(8_000, [
        () => Response.json({ error: 'The amount is now $100.00', code: 'amount_changed', amount_due_cents: 10_000 }, { status: 409 }),
        () => Response.json({ error: 'Check the amount', code: 'amount_to_check' }, { status: 422 }),
        () => Response.json({}),
      ]);
      await confirm();
      expect(toastError).toHaveBeenLastCalledWith('The amount is now $100.00');
      expect(box().value).toBe('100.00');
      await confirm();
      expect(sent[1]).toMatchObject({ shown_amount_cents: 10_000 });
      expect(toastError).toHaveBeenLastCalledWith('Check the amount');
      expect(box().value).toBe('');
      await type('200');
      await confirm();
      expect(sent[2]).toMatchObject({ payment_amount_cents: 20_000, amount_typed: true });
      expect(toast.success).toHaveBeenCalledTimes(1);
    });
  });

  describe('verifying a team', () => {
    async function openTeam(owed: number | null, answers: Array<(team: object) => Response | Promise<Response>>, others: object[] = []) {
      vi.spyOn(api, 'getAdminOrganizations').mockResolvedValue([savedOrg, linkedOrg]);
      vi.spyOn(toast, 'success').mockReturnValue('');
      const team = { id: 31, golfer_id: null, display_team_name: 'Team One', registration_status: 'confirmed', payment_status: 'unpaid', amount_due_cents: owed, team_members: [member] };
      const sent: Array<Record<string, unknown>> = [];
      vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/registrations/31/verify_payment')) {
          sent.push(JSON.parse(String(init?.body)));
          return answers[sent.length - 1](team);
        }
        return url.includes('/registrations?') ? Response.json({ registrations: [team, ...others] }) : detail();
      }));
      await render();
      const press = (label: string) => act(async () => [...mount.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!.click());
      const box = () => [...mount.querySelectorAll('label')].find((l) => l.textContent?.startsWith('Amount paid'))?.querySelector('input');
      const type = (value: string) => act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box()!, value);
        box()!.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(box()).toBeUndefined();
      await press('Verify Payment');
      return { sent, press, box, type };
    }
    const paid = (team: object) => Response.json({ registration: { ...team, payment_status: 'paid' } });

    it('shows what it owes, sends that figure, and asks again when it changed', async () => {
      const { sent, press, box } = await openTeam(8_000, [
        () => Response.json({ error: 'The amount is now $100.00', code: 'amount_changed', amount_due_cents: 10_000 }, { status: 409 }),
        paid,
      ]);
      expect(sent).toHaveLength(0);
      expect(mount.querySelector('[aria-label="Payment method"]')!.className).toContain('min-h-[44px]');
      expect(box()!.value).toBe('80.00');
      await press('Confirm');
      expect(sent[0]).toMatchObject({ shown_amount_cents: 8_000 });
      expect(toastError).toHaveBeenCalledWith('The amount is now $100.00');
      expect(box()!.value).toBe('100.00');
      await press('Confirm');
      expect(sent[1]).toMatchObject({ shown_amount_cents: 10_000 });
      expect(toast.success).toHaveBeenCalledWith('Payment verified for Team One');
      expect(box()).toBeUndefined();
    });

    it('records the method picked for this team, never one left in another form', async () => {
      const { sent, press } = await openTeam(8_000, [paid]);
      const method = () => mount.querySelector<HTMLSelectElement>('select[aria-label="Payment method"]')!;
      expect([method().value, method().selectedOptions[0].textContent]).toEqual(['swipe_simple_confirmed', 'SwipeSimple Confirmed']);
      const pick = (value: string) => act(async () => {
        method().value = value;
        method().dispatchEvent(new Event('change', { bubbles: true }));
      });
      await pick('check');
      await press('Cancel');
      await press('Verify Payment');
      expect(method().value).toBe('swipe_simple_confirmed');
      await pick('cash');
      await press('Confirm');
      expect(sent).toEqual([{ payment_method: 'cash', shown_amount_cents: 8_000 }]);
    });

    it('asks staff to type the amount when nothing says what it owes', async () => {
      const { sent, press, box, type } = await openTeam(null, [paid]);
      expect(box()!.value).toBe('');
      await press('Confirm');
      expect(sent).toHaveLength(0);
      await type('200');
      await press('Confirm');
      expect(sent[0]).toMatchObject({ payment_amount_cents: 20_000, amount_typed: true });
    });

    it('tells the second desk what is on record', async () => {
      const { press } = await openTeam(8_000, [(team) => Response.json({
        already_paid: true, registration: { ...team, payment_status: 'paid', payment_amount_cents: 10_000, payment_method: 'cash', display_team_name: 'Team New' },
      })]);
      await press('Confirm');
      expect(toastError).toHaveBeenCalledWith('Already paid: $100 cash is recorded for Team New. Check before taking more.', expect.anything());
      expect(toast.success).not.toHaveBeenCalled();
    });

    it('tells a desk without the finances only that the team is paid', async () => {
      const { press } = await openTeam(8_000, [(team) => Response.json({ already_paid: true, registration: { ...team, payment_status: 'paid', payment_method: 'cash' } })]);
      await press('Confirm');
      expect(toastError).toHaveBeenCalledWith('Team One is already marked paid. Check with the organizer before taking more.', expect.anything());
    });

    it('stays on the team while the payment is being saved', async () => {
      let answer = () => {};
      const other = { id: 32, golfer_id: null, display_team_name: 'Team Two', registration_status: 'confirmed', payment_status: 'unpaid', amount_due_cents: 7_000, team_members: [{ ...member, id: 99 }] };
      const { press, box } = await openTeam(8_000, [(team) => new Promise<Response>((resolve) => { answer = () => resolve(paid(team)); })], [other]);
      await press('Confirm');
      await press('Cancel');
      expect(box()?.value).toBe('80.00');
      await press('Verify Payment'); // Team Two's. Team One's form is open.
      expect(box()?.value).toBe('80.00');
      await act(async () => answer());
      expect(box()).toBeUndefined();
      await press('Verify Payment');
      expect(box()?.value).toBe('70.00');
    });
  });
});
