// @vitest-environment jsdom
import { act, type ComponentProps } from 'react';
import { createRoot } from 'react-dom/client';
import toast from 'react-hot-toast';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WalkInModal } from './OrgAdminDashboard';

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

  async function type(field: HTMLInputElement, value: string) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  async function register(price: number | undefined, typed: string | null, markPaidStatus = 200) {
    const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init?.body)) });
      return url.endsWith('/mark_paid') ? Response.json({}, { status: markPaidStatus }) : Response.json({ golfer: { id: 5 } }, { status: 201 });
    }));
    const tournament = { id: '1', slug: 'spring-open', name: 'Spring Open', walkin_fee: 35_000, walk_in_price_cents: price } as Tournament;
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
    await act(async () => mount.querySelector('form')!.requestSubmit());
    return { shown, sent };
  }

  it.each([[35_000, '350.00'], [0, '0.00']])('shows the walk-in price and leaves the amount to the server: %s', async (price, box) => {
    const { shown, sent } = await register(price, null);
    expect(shown).toBe(box);
    expect(sent).toHaveLength(2);
    for (const { body } of sent) expect(body).not.toHaveProperty('payment_amount_cents');
    expect(sent[0].body).toMatchObject({ golfer: { payment_status: 'paid', payment_method: 'cash' } });
  });

  it('sends a typed amount with the new entry, and again for an older API', async () => {
    const { sent } = await register(35_000, '20');
    expect(sent.map(({ body }) => body.payment_amount_cents)).toEqual([2_000, 2_000]);
  });

  it.each([[undefined, null], [35_000, ''], [35_000, '-5']])('makes up no amount: price %s, typed %s', async (price, typed) => {
    const { sent } = await register(price, typed);
    expect(sent).toHaveLength(0);
    expect(toast.error).toHaveBeenCalled();
  });

  it('says so when the payment part was refused', async () => {
    await register(undefined, '20', 500);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('The walk-in was added. Check the amount paid on the Payments page.');
  });
});
