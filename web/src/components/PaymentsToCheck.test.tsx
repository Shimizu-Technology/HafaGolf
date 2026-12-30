// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import toast from 'react-hot-toast';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, type PaymentToCheck } from '../services/api';
import { PaymentsToCheck } from './PaymentsToCheck';

const admin = vi.hoisted(() => ({ allowed: true }));
vi.mock('../contexts', () => ({ useAdmin: () => ({ can: () => admin.allowed }) }));

const row: PaymentToCheck = {
  id: 5, state: 'outside', golfer_id: 7, registration_id: null, name: 'Sample Player', amount_cents: 12_500, started_at: '2027-01-02T00:00:00Z',
  page_closes_at: null, problem: null, review_reason: null, agreed_cents: 12_500, paid_cents: null, paid_at: null, payment_reference: null,
};

describe('payments to check', () => {
  let root: ReturnType<typeof createRoot>;
  let mount: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    admin.allowed = true;
    // jsdom has the element without its methods.
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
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

  const show = async (payments: PaymentToCheck[], onChanged?: () => void) => {
    const read = vi.spyOn(api, 'getPaymentsToCheck').mockResolvedValue({ payments });
    await act(async () => root.render(<PaymentsToCheck tournamentId={21} onChanged={onChanged} />));
    return read;
  };
  const labels = () => [...mount.querySelectorAll('li button')].map((button) => button.textContent);
  const press = (label: string) => act(async () => [...document.querySelectorAll('button')].find((button) => button.textContent?.includes(label))!.click());

  it('takes no room when there is nothing to check, and never asks for people who don’t manage money', async () => {
    await show([]);
    expect(mount.textContent).toBe('');
    admin.allowed = false;
    act(() => root.unmount());
    root = createRoot(mount);
    vi.restoreAllMocks();
    const read = await show([row]);
    expect(read).not.toHaveBeenCalled();
    expect(mount.textContent).toBe('');
  });

  it.each([
    ['outside', 'outside payment page', ['Not paid. Let them pay again']],
    ['unreadable', 'Until that’s cleared up', ['Ask Stripe again', 'Not paid. Let them pay again']],
    ['processing', 'still processing', ['Ask Stripe again']],
    ['still_open', 'Already paid, but another payment page', ['Ask Stripe again']],
  ] as const)('%s says what happened and offers only what helps', async (state, words, buttons) => {
    await show([{ ...row, state, problem: 'Stripe didn’t answer' }]);
    expect(mount.textContent).toContain(words);
    expect(labels()).toEqual(buttons);
  });

  it('waits until nobody can pay on a page Stripe can’t tell us about before offering another', async () => {
    const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
    await show([{ ...row, state: 'unreadable', problem: 'Stripe didn’t answer', page_closes_at: at(2) }]);
    expect(mount.textContent).toContain('someone can still pay on that page');
    expect(labels()).toEqual(['Ask Stripe again']);

    act(() => root.unmount());
    root = createRoot(mount);
    await show([{ ...row, state: 'unreadable', problem: 'Stripe didn’t answer', page_closes_at: at(-2) }]);
    expect(mount.textContent).toContain('look in the Stripe account for $125');
    expect(labels()).toEqual(['Ask Stripe again', 'Not paid. Let them pay again']);
  });

  it('says which attempt the organizer looked for', async () => {
    const sent = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ result: 'closed', message: '', payments: [] }));
    await api.letThemPayAgain(21, row);
    expect(JSON.parse(String(sent.mock.calls[0][1]?.body))).toMatchObject({ attempt_id: 5, golfer_id: 7, account_checked: true });
  });

  it.each([
    ['second_payment', 'Paid twice'],
    ['paid_after_cancel', 'after the entry was cancelled'],
    ['paid_on_waitlist', 'while on the waitlist'],
    ['amount_differs', 'the agreed price is $125'],
    ['entry_removed', 'for an entry that was deleted'],
  ] as const)('a payment to look at: %s', async (review_reason, words) => {
    await show([{ ...row, state: 'review', review_reason, paid_cents: 10_000, payment_reference: 'pi_sample' }]);
    expect(mount.textContent).toContain(words);
    expect(mount.textContent).toContain('pi_sample');
    expect(labels()).toEqual(['Done, take it off this list']);
  });

  it('lets them pay again only after the organizer says they looked in the account', async () => {
    const release = vi.spyOn(api, 'letThemPayAgain').mockResolvedValue({ result: 'closed', message: 'They can pay again.', payments: [] });
    const changed = vi.fn();
    await show([row], changed);
    await press('Not paid. Let them pay again');
    expect(document.body.textContent).toContain('they could be charged twice');
    await press('Cancel');
    expect(release).not.toHaveBeenCalled();
    await press('Not paid. Let them pay again');
    await press('I looked. There is no payment');
    expect(release).toHaveBeenCalledWith(21, row);
    expect(changed).toHaveBeenCalledOnce();
    expect(mount.textContent).toBe('');
  });

  it('keeps the list and says why when an answer is refused, and offers a retry when the list can’t be read', async () => {
    const said = vi.spyOn(toast, 'error').mockReturnValue('');
    vi.spyOn(api, 'askStripeAboutPayment').mockRejectedValue(new Error('Not now'));
    await show([{ ...row, state: 'unreadable', problem: 'Stripe didn’t answer' }]);
    await press('Ask Stripe again');
    expect(said).toHaveBeenCalledWith('Not now');
    expect(labels()).toHaveLength(2);

    act(() => root.unmount());
    root = createRoot(mount);
    vi.spyOn(api, 'getPaymentsToCheck').mockRejectedValue(Object.assign(new Error('down'), { status: 500 }));
    await act(async () => root.render(<PaymentsToCheck tournamentId={21} />));
    expect(mount.textContent).toContain('We couldn’t load the payments');
  });
});
