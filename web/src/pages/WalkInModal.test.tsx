// @vitest-environment jsdom
import { act, type ComponentProps } from 'react';
import { createRoot } from 'react-dom/client';
import toast from 'react-hot-toast';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { OrgAdminDashboard, WalkInModal } from './OrgAdminDashboard';

vi.mock('../components/OrganizationProvider', () => {
  const answer = { organization: { id: '1', slug: 'org-a', name: 'Organization A' }, isLoading: false };
  return { useOrganization: () => answer };
});
vi.mock('../contexts', () => ({
  useAdmin: () => ({ isVolunteer: false, isStationOnly: false, stationMode: null, can: () => true }),
  useTournament: () => ({ currentTournament: null }),
}));
vi.mock('../hooks/useAuthToken', () => {
  const auth = { getToken: async () => 'test-session' };
  return { useAuthToken: () => auth };
});

type Tournament = ComponentProps<typeof WalkInModal>['tournament'];

describe('walk-in registration', () => {
  let root: ReturnType<typeof createRoot>;
  let mount: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(toast, 'success').mockReturnValue('');
    vi.spyOn(toast, 'error').mockReturnValue('');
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

  async function type(field: HTMLInputElement | HTMLSelectElement, value: string) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
      field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    });
  }

  async function register(price: number | undefined, typed: string | null, markPaidStatus = 200, create?: (body: Record<string, unknown>) => Response,
    { category = 'Co-Ed', signed = true, waiver = true }: { category?: string; signed?: boolean; waiver?: boolean } = {}) {
    const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init?.body)) });
      if (create && !url.endsWith('/mark_paid')) return create(sent[sent.length - 1].body);
      return url.endsWith('/mark_paid') ? Response.json({}, { status: markPaidStatus }) : Response.json({ golfer: { id: 5 } }, { status: 201 });
    }));
    const tournament = { id: '1', slug: 'spring-open', name: 'Spring Open', walkin_fee: 35_000, walk_in_price_cents: price, waiver_enabled: waiver } as Tournament;
    await act(async () => root.render(
      <WalkInModal tournament={tournament} organizationSlug="org-a" getToken={async () => 'test-session'} onClose={() => undefined} onSuccess={() => undefined} />,
    ));
    const fields = [...mount.querySelectorAll('input')];
    await type(fields[0], 'Player One');
    await type(fields[1], 'one@example.test');
    await type(fields[2], '+16715550100');
    const amount = mount.querySelector<HTMLInputElement>('#walk-in-amount')!;
    const shown = amount.value;
    if (typed !== null) await type(amount, typed);
    if (category) await type(mount.querySelector<HTMLSelectElement>('#walk-in-category')!, category);
    if (signed) await act(async () => mount.querySelector<HTMLInputElement>('#walk-in-waiver')?.click());
    // Past the browser's own check of required fields, so the window's is tested too.
    await act(async () => { mount.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    return { shown, sent };
  }

  it.each([[35_000, '350.00'], [0, '0.00']])('sends the price it showed, not an amount nobody typed: %s', async (price, box) => {
    const { shown, sent } = await register(price, null);
    expect(shown).toBe(box);
    for (const select of mount.querySelectorAll('select')) expect(select.className).toContain('min-h-[44px]');
    expect(sent).toHaveLength(2);
    for (const { body } of sent) {
      expect(body.shown_amount_cents).toBe(price);
      expect(body).not.toHaveProperty('payment_amount_cents');
    }
    expect(sent[0].body).toMatchObject({ golfer: { payment_status: 'paid', payment_method: 'cash' } });
  });

  it('sends the category and the signed waiver, which the server needs to save a walk-in', async () => {
    const { sent } = await register(35_000, null);
    const golfer = sent[0].body.golfer as Record<string, string>;
    expect(golfer.team_category).toBe('Co-Ed');
    expect(Number.isNaN(Date.parse(golfer.waiver_accepted_at))).toBe(false);
  });

  it.each([
    [{ category: '' }, 'Choose the team category'],
    [{ signed: false }, 'Have the golfer sign the waiver, then tick the box'],
  ])('asks for what is missing before anything is sent: %s', async (missing, says) => {
    const { sent } = await register(35_000, null, 200, undefined, missing);
    expect(sent).toHaveLength(0);
    expect(toast.error).toHaveBeenCalledWith(says);
  });

  it('asks for no waiver when the event has none', async () => {
    const { sent } = await register(35_000, null, 200, undefined, { waiver: false });
    expect(mount.querySelector('#walk-in-waiver')).toBeNull();
    expect(sent[0].body.golfer).not.toHaveProperty('waiver_accepted_at');
  });

  it('sends a typed amount with the new entry, and again for an older API', async () => {
    const { sent } = await register(35_000, '20');
    expect(sent.map(({ body }) => body.payment_amount_cents)).toEqual([2_000, 2_000]);
    expect(sent.map(({ body }) => body.amount_typed)).toEqual([true, true]);
  });

  it.each([[undefined, null], [35_000, ''], [35_000, '-5']])('makes up no amount: price %s, typed %s', async (price, typed) => {
    const { sent } = await register(price, typed);
    expect(sent).toHaveLength(0);
    expect(toast.error).toHaveBeenCalled();
  });

  it('shows the new price and asks again when it changed meanwhile', async () => {
    const sent: Array<Record<string, unknown>> = [];
    await register(35_000, null, 200, (body) => {
      sent.push(body);
      return Response.json({ error: 'The amount is now $400.00', code: 'amount_changed', amount_due_cents: 40_000 }, { status: 409 });
    });
    expect(toast.error).toHaveBeenCalledWith('The amount is now $400.00');
    expect(mount.querySelector<HTMLInputElement>('#walk-in-amount')!.value).toBe('400.00');
    await act(async () => mount.querySelector('form')!.requestSubmit());
    expect(sent.map((body) => body.shown_amount_cents)).toEqual([35_000, 40_000]);
  });

  it('says so when the payment part was refused', async () => {
    await register(undefined, '20', 500);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('The walk-in was added. Check the amount paid on the Payments page.');
  });

  it('can’t be closed while the entry is being saved, so its answer is never lost', async () => {
    const onClose = vi.fn();
    let arrive: (answer: Response) => void = () => {};
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { arrive = resolve; })));
    const tournament = { id: '1', slug: 'spring-open', name: 'Spring Open', walk_in_price_cents: 35_000, waiver_enabled: false } as Tournament;
    await act(async () => root.render(
      <WalkInModal tournament={tournament} organizationSlug="org-a" getToken={async () => 'test-session'} onClose={onClose} onSuccess={() => undefined} />,
    ));
    const fields = [...mount.querySelectorAll('input')];
    await type(fields[0], 'Player One');
    await type(fields[1], 'one@example.test');
    await type(fields[2], '+16715550100');
    await type(mount.querySelector<HTMLSelectElement>('#walk-in-category')!, 'Co-Ed');
    await act(async () => { mount.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    const overlay = mount.querySelector<HTMLElement>('.fixed')!;
    const ways = [overlay, mount.querySelector<HTMLElement>('[aria-label="Close"]')!, [...mount.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!];
    for (const way of ways) await act(async () => way.click());
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => arrive(Response.json({ error: 'Not saved' }, { status: 422 })));
    await act(async () => overlay.click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows the new entry on the dashboard without reloading the page, and keeps the page if that read fails', async () => {
    let registered = 3;
    let works = true;
    const event = { id: '1', slug: 'spring-open', name: 'Spring Open', status: 'open', event_date: '2099-01-01', walk_in_price_cents: 35_000, waiver_enabled: false };
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.body) { registered += 1; return Response.json({ golfer: { id: 5 } }, { status: 201 }); }
      if (!works) return new Response(null, { status: 503 });
      return Response.json({ tournaments: [event], stats: { total_tournaments: 1, active_tournaments: 1, total_registrations: registered } });
    }));
    await act(async () => root.render(<MemoryRouter><OrgAdminDashboard /></MemoryRouter>));
    const walkIn = async () => {
      await act(async () => [...mount.querySelectorAll('button')].find((b) => b.textContent === 'Walk-in registration')!.click());
      const fields = [...mount.querySelectorAll<HTMLInputElement>('.fixed input')];
      await type(fields[0], 'Player One');
      await type(fields[1], 'one@example.test');
      await type(fields[2], '+16715550100');
      await type(mount.querySelector<HTMLSelectElement>('#walk-in-category')!, 'Co-Ed');
      await act(async () => { mount.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    };
    expect(mount.textContent).toContain('Confirmed3');
    await walkIn();
    expect(mount.querySelector('form')).toBeNull();
    expect(mount.textContent).toMatch(/Confirmed[45]/);
    works = false;
    await walkIn();
    expect(mount.textContent).toContain('Organization A');
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('couldn’t be refreshed'));
  });
});
