// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, type PaymentLink } from '../services/api';
import { PaymentLinkPage } from './PaymentLinkPage';

vi.mock('../components/OrganizationProvider', () => ({
  useOrganization: () => ({ organization: { id: 'org-1', slug: 'island-club', name: 'Island Golf Club' }, isLoading: false }),
}));

const link: PaymentLink = {
  golfer: { id: 4, name: 'Sample Player', registration_status: 'pending' },
  tournament: { id: 21, name: 'Island Classic', slug: 'classic-2027', event_date: '2027-05-01', contact_email: 'golf@example.test' },
  state: 'unpaid', pay_with: 'card', entry_fee_cents: 11_000,
  amount_lines: [{ kind: 'entry', name: 'Entry', quantity: 1, total_cents: 10_000 }, { kind: 'extra', name: 'Mulligan', quantity: 2, total_cents: 1_000 }],
};

describe('the page behind an emailed payment link', () => {
  let root: ReturnType<typeof createRoot>;
  let mount: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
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

  const open = async (answer: PaymentLink | Error) => {
    const read = vi.spyOn(api, 'getPaymentLink');
    if (answer instanceof Error) read.mockRejectedValue(answer);
    else read.mockResolvedValue(answer);
    await act(async () => root.render(
      <MemoryRouter initialEntries={['/pay/tok_sample']}><Routes><Route path="/pay/:token" element={<PaymentLinkPage />} /></Routes></MemoryRouter>,
    ));
    return read;
  };
  const payButton = () => [...mount.querySelectorAll('button')].find((button) => /^(Pay|Confirm)/.test(button.textContent ?? ''));

  it('shows who and what the money is for, and sends the amount on the button', async () => {
    const pay = vi.spyOn(api, 'openPaymentLink').mockResolvedValue({ checkout_url: '#payment-page' } as Awaited<ReturnType<typeof api.openPaymentLink>>);
    await open(link);
    for (const words of ['Sample Player', 'Island Classic', 'Mulligan × 2', '$110']) expect(mount.textContent).toContain(words);
    expect(payButton()!.textContent).toBe('Pay $110');
    await act(async () => payButton()!.click());
    expect(pay).toHaveBeenCalledWith('tok_sample', 11_000);
    expect(mount.querySelector('a[href="#payment-page"]')).not.toBeNull();
  });

  it('says when the date or the price is not confirmed, and still sends the amount on the button', async () => {
    const page = () => mount.textContent ?? '';
    await open({ ...link, tournament: { ...link.tournament, status: 'closed', tentative_date: true, tentative_price: true } });
    expect(page()).toContain('May 1, 2027 (tentative)');
    expect(page()).toContain('$110 (tentative)');
    // The entry's own price is the one that isn't confirmed. An extra costs what it costs.
    expect(page()).toContain('Entry$100 (tentative)Mulligan × 2$10Amount');
    expect(payButton()!.textContent).toBe('Pay $110');
  });

  it('leaves an entry without a price unmarked', async () => {
    await open({ ...link, entry_fee_cents: 1_000, tournament: { ...link.tournament, status: 'closed', tentative_price: true },
      amount_lines: [{ kind: 'entry', name: 'Entry', quantity: 1, total_cents: 0 }, link.amount_lines![1]] });
    expect(mount.textContent).toContain('Entry$0Mulligan × 2$10Amount');
  });

  it.each([
    ['the switches are off', { status: 'closed', tentative_date: false, tentative_price: false }],
    ['play has started', { status: 'in_progress', tentative_date: true, tentative_price: true }],
    ['the API is an older one', {}],
  ])('gives the date and the price plainly when %s', async (_, details) => {
    await open({ ...link, tournament: { ...link.tournament, ...details } });
    expect(mount.textContent).toContain('May 1, 2027');
    expect(mount.textContent).not.toContain('tentative');
  });

  it('shows a changed total and waits for another press', async () => {
    const pay = vi.spyOn(api, 'openPaymentLink').mockRejectedValue(new ApiError('changed', 409, { code: 'total_changed' }));
    const read = await open(link);
    read.mockResolvedValue({ ...link, entry_fee_cents: 12_000 });
    await act(async () => payButton()!.click());
    expect(mount.querySelector('[role="alert"]')!.textContent).toContain('nothing was charged');
    expect(payButton()!.textContent).toBe('Pay $120');
    expect(pay).toHaveBeenCalledOnce();
  });

  it('confirms an entry that costs nothing without a payment page', async () => {
    vi.spyOn(api, 'openPaymentLink').mockResolvedValue({ settled: true } as Awaited<ReturnType<typeof api.openPaymentLink>>);
    await open({ ...link, entry_fee_cents: 0, amount_lines: [] });
    expect(payButton()!.textContent).toBe('Confirm this entry');
    await act(async () => payButton()!.click());
    expect(mount.textContent).toContain('you’re all set');
    expect(payButton()).toBeUndefined();
  });

  it.each([
    ['checking', { ...link, state: 'checking' }, 'Don’t pay again'],
    ['waitlist', { ...link, state: 'waitlist' }, 'on the waitlist'],
    ['closed', { ...link, state: 'closed' }, 'can’t be paid here'],
    ['an older API without a state', { ...link, state: undefined }, 'can’t be paid here'],
    ['the organizer takes the money', { ...link, pay_with: 'organizer' }, 'Ask the organizer how to pay'],
    ['paid', new ApiError('paid', 422, { code: 'already_paid' }), 'already paid'],
    ['cancelled', new ApiError('cancelled', 422, { code: 'not_payable' }), 'can’t be paid'],
    ['nothing says what is owed', new ApiError('check', 409, { code: 'amount_to_check' }), 'The organizer has to confirm what this entry costs'],
    ['a wrong link', new ApiError('missing', 404, {}), 'doesn’t work'],
    ['an unread answer', new Error('offline'), 'Nothing was charged'],
  ] as Array<[string, PaymentLink | Error, string]>)('offers no Pay button: %s', async (_case, answer, words) => {
    await open(answer);
    expect(mount.textContent).toContain(words);
    expect(payButton()).toBeUndefined();
  });
});
