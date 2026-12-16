// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DonationsAdminPanel } from './DonationsAdminPanel';
import { api, AdminDonationsResponse } from '../services/api';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

const mockUseAdmin = vi.fn();

vi.mock('../contexts', () => ({
  useAdmin: () => mockUseAdmin(),
}));

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const sampleResponse: AdminDonationsResponse = {
  donations: [
    {
      id: 11,
      organization_id: 'org-1',
      tournament_id: 42,
      donor_name: 'Elena Cruz',
      donor_email: 'elena@example.com',
      donor_phone: null,
      amount_cents: 10000,
      refund_amount_cents: 4000,
      refundable_cents: 6000,
      tax_deductible_cents: 6000,
      partially_refunded: true,
      payment_type: 'stripe',
      payment_method: 'stripe',
      payment_status: 'paid',
      stripe_account_origin: 'platform_test',
      stripe_fee_cents: 320,
      anonymous: false,
      message: 'Good luck!',
      stripe_payment_intent_id: 'pi_test_11',
      stripe_refund_id: 're_test_1',
      refund_reason: null,
      dispute_id: null,
      dispute_status: null,
      disputed_at: null,
      paid_at: '2026-12-16T01:00:00Z',
      refunded_at: '2026-12-16T02:00:00Z',
      tax_receipt_sent_at: null,
      created_at: '2026-12-16T01:00:00Z',
      updated_at: '2026-12-16T02:00:00Z',
    },
    {
      id: 12,
      organization_id: 'org-1',
      tournament_id: 42,
      donor_name: 'Marco Santos',
      donor_email: 'marco@example.com',
      donor_phone: null,
      amount_cents: 5000,
      refund_amount_cents: 0,
      refundable_cents: 0,
      tax_deductible_cents: 0,
      partially_refunded: false,
      payment_type: 'stripe',
      payment_method: 'stripe',
      payment_status: 'disputed',
      stripe_account_origin: 'platform_test',
      stripe_fee_cents: 175,
      anonymous: false,
      message: null,
      stripe_payment_intent_id: 'pi_test_12',
      stripe_refund_id: null,
      refund_reason: null,
      dispute_id: 'dp_test_12',
      dispute_status: 'needs_response',
      disputed_at: '2026-12-16T03:00:00Z',
      paid_at: '2026-12-16T01:00:00Z',
      refunded_at: null,
      tax_receipt_sent_at: null,
      created_at: '2026-12-16T01:00:00Z',
      updated_at: '2026-12-16T03:00:00Z',
    },
  ],
  totals: {
    total_raised_cents: 6000,
    paid_count: 1,
    pending_count: 0,
    disputed_count: 1,
    refunded_cents: 4000,
    stripe_cents: 6000,
    offline_cents: 0,
  },
};

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('DonationsAdminPanel', () => {
  let mount: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.restoreAllMocks();
    mount = document.createElement('div');
    document.body.append(mount);
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    mount.remove();
  });

  it('shows refund button for org admin, renders partial/disputed states, and submits refund modal', async () => {
    mockUseAdmin.mockReturnValue({
      currentAdmin: { id: 1, role: 'org_admin', org_role: 'admin' },
      isSuperAdmin: false,
    });
    vi.spyOn(api, 'getAdminDonations').mockResolvedValue(sampleResponse);
    const refundSpy = vi.spyOn(api, 'refundDonation').mockResolvedValue({
      donation: {
        ...sampleResponse.donations[0],
        payment_status: 'refunded',
        refund_amount_cents: 10000,
        refundable_cents: 0,
        tax_deductible_cents: 0,
        partially_refunded: false,
      },
      refund: { id: 're_test_2', amount_cents: 6000, status: 'succeeded', full_refund: true },
      message: 'Donation refunded',
    });

    await act(async () => {
      root.render(<DonationsAdminPanel tournamentId={42} orgSlug="demo" tournamentSlug="open" />);
    });

    expect(mount.textContent).toContain('Elena Cruz');
    expect(mount.textContent).toContain('Partially Refunded');
    expect(mount.textContent).toContain('disputed');
    expect(mount.textContent).toContain('Refunded: $40.00');

    // Only the refundable paid row gets a Refund button (not the disputed row)
    const tableRefundButtons = Array.from(mount.querySelectorAll<HTMLButtonElement>('table button')).filter(
      (btn) => btn.textContent?.trim() === 'Refund',
    );
    expect(tableRefundButtons).toHaveLength(1);

    await act(async () => {
      tableRefundButtons[0].click();
    });

    const dialog = mount.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();

    const amountInput = mount.querySelector<HTMLInputElement>('#refund-amount-input')!;
    expect(amountInput.value).toBe('60.00');

    const reasonInput = mount.querySelector<HTMLInputElement>('#refund-reason-input')!;
    await act(async () => {
      setInputValue(reasonInput, 'Donor requested refund');
    });

    const form = dialog!.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(refundSpy).toHaveBeenCalledWith(
      42,
      11,
      expect.objectContaining({
        amount_cents: 6000,
        reason: 'Donor requested refund',
        idempotency_key: expect.any(String),
      }),
    );
  });

  it('hides refund button for non-org-admin roles', async () => {
    mockUseAdmin.mockReturnValue({
      currentAdmin: { id: 2, role: 'tournament_admin', org_role: 'volunteer' },
      isSuperAdmin: false,
    });
    vi.spyOn(api, 'getAdminDonations').mockResolvedValue(sampleResponse);

    await act(async () => {
      root.render(<DonationsAdminPanel tournamentId={42} orgSlug="demo" tournamentSlug="open" />);
    });

    expect(mount.textContent).toContain('Elena Cruz');
    const refundButtons = Array.from(mount.querySelectorAll('button')).filter(
      (btn) => btn.textContent?.trim() === 'Refund',
    );
    expect(refundButtons).toHaveLength(0);
  });

  it('hides refund button when global role is org_admin but target org membership is volunteer', async () => {
    mockUseAdmin.mockReturnValue({
      currentAdmin: { id: 3, role: 'org_admin', org_role: 'volunteer' },
      isSuperAdmin: false,
    });
    vi.spyOn(api, 'getAdminDonations').mockResolvedValue(sampleResponse);

    await act(async () => {
      root.render(<DonationsAdminPanel tournamentId={42} orgSlug="demo" tournamentSlug="open" />);
    });

    expect(mount.textContent).toContain('Elena Cruz');
    const refundButtons = Array.from(mount.querySelectorAll('button')).filter(
      (btn) => btn.textContent?.trim() === 'Refund',
    );
    expect(refundButtons).toHaveLength(0);
  });
});
