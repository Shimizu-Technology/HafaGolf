import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAdmin } from '../contexts';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import { useLatestRequest } from '../hooks/useLatestRequest';
import { api, type PaymentToCheck } from '../services/api';
import { formatDateTime } from '../utils/dates';
import { formatUsdFromCents } from '../utils/employeePricing';

const money = (cents: number | null) => (cents == null ? 'an unknown amount' : formatUsdFromCents(cents));
const on = (date: string | null) => (date ? ` on ${formatDateTime(date)}` : '');

/** Someone can still pay on that page, so a new one would make two. The server refuses it too. */
const stillPayable = (row: PaymentToCheck) => row.state === 'unreadable' && row.page_closes_at != null && new Date(row.page_closes_at) > new Date();

/** What happened and what to do about it, in that order. */
function explain(row: PaymentToCheck): string {
  switch (row.state) {
    case 'outside':
      return `Sent to your outside payment page${on(row.started_at)} to pay ${money(row.amount_cents)}. Look for it in that payment account. If it’s there, mark the entry paid.`;
    case 'processing':
      return `Stripe is still processing ${money(row.amount_cents)}. Ask Stripe again in a few minutes.`;
    case 'still_open':
      return `Already paid, but another payment page for this entry is still open${row.page_closes_at ? ` until ${formatDateTime(row.page_closes_at)}` : ''}. Ask Stripe again to close it.`;
    case 'unreadable':
      return `${row.problem}. Until that’s cleared up, they can’t pay for this entry. Ask Stripe again first. ${stillPayable(row)
        ? `If it still can’t answer, come back after ${formatDateTime(row.page_closes_at!)}. Until then someone can still pay on that page.`
        : `If it still can’t answer, look in the Stripe account for ${money(row.amount_cents)}.`}`;
    case 'review':
      switch (row.review_reason) {
        case 'second_payment':
          return `Paid twice. A second payment of ${money(row.paid_cents)} came in${on(row.paid_at)}. Refund one of them in Stripe.`;
        case 'paid_after_cancel':
          return `Paid ${money(row.paid_cents)}${on(row.paid_at)}, after the entry was cancelled. Refund it in Stripe, or put them back in.`;
        case 'paid_on_waitlist':
          return `Paid ${money(row.paid_cents)}${on(row.paid_at)} while on the waitlist. Give them a spot, or refund it in Stripe.`;
        case 'entry_removed':
          return `Paid ${money(row.paid_cents)}${on(row.paid_at)} for an entry that was deleted. Refund it in Stripe, or add them again and mark them paid.`;
        default:
          return `Paid ${money(row.paid_cents)}${on(row.paid_at)}, but the agreed price is ${money(row.agreed_cents)}. Settle the difference with them.`;
      }
  }
}

/**
 * Payments the organizer has to look at. It shows nothing when there are none, and nothing to people
 * who don't manage money. `refreshKey` changes when the page around it has loaded its entries again.
 */
export function PaymentsToCheck({ tournamentId, refreshKey, onChanged }: {
  tournamentId: number;
  refreshKey?: unknown;
  onChanged?: () => void;
}) {
  const { can } = useAdmin();
  const allowed = can('manage_finances');
  const { requestConfirmation, confirmationDialog } = useConfirmDialog();
  const [rows, setRows] = useState<PaymentToCheck[]>([]);
  const [unread, setUnread] = useState(false);
  const [busy, setBusy] = useState(false);
  const startRefresh = useLatestRequest(String(tournamentId));

  const load = useCallback(async () => {
    const isCurrent = startRefresh();
    try {
      const { payments } = await api.getPaymentsToCheck(tournamentId);
      if (!isCurrent()) return;
      setRows(payments ?? []);
      setUnread(false);
    } catch (error) {
      // An older API has no such list, and then there is nothing to show.
      if (isCurrent()) setUnread((error as { status?: number }).status !== 404);
    }
  }, [startRefresh, tournamentId]);

  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load, refreshKey]);

  const act = async (work: () => Promise<{ payments: PaymentToCheck[]; message?: string }>) => {
    setBusy(true);
    try {
      const answer = await work();
      setRows(answer.payments ?? []);
      if (answer.message) toast(answer.message, { duration: 8000 });
      onChanged?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'That didn’t work. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const letThemPay = async (row: PaymentToCheck) => {
    const agreed = await requestConfirmation({
      title: `Did you look for ${row.name}’s payment?`,
      description: `Look in your ${row.state === 'outside' ? 'outside payment' : 'Stripe'} account for ${money(row.amount_cents)} from ${row.name} first. If they did pay and you continue, they could be charged twice. Your name and the time are saved with this.`,
      confirmLabel: 'I looked. There is no payment',
    });
    if (agreed) await act(() => api.letThemPayAgain(tournamentId, row));
  };

  if (!allowed || (rows.length === 0 && !unread)) return null;

  const button = 'inline-flex min-h-[44px] items-center justify-center rounded-lg px-4 text-sm font-semibold disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';
  const quiet = `${button} border border-gray-300 bg-white text-gray-800 hover:bg-gray-50`;

  return (
    <section aria-labelledby="payments-to-check" className="mb-6 rounded-xl border border-amber-300 bg-white">
      {confirmationDialog}
      <h2 id="payments-to-check" className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-3 text-base font-semibold text-amber-950 rounded-t-xl sm:px-6">
        <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
        Payments to check
        {busy && <Loader2 className="ml-auto h-4 w-4 animate-spin" aria-label="Working" />}
      </h2>
      {unread && (
        <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="text-sm text-gray-700">We couldn’t load the payments that need checking.</p>
          <button type="button" onClick={() => void load()} className={quiet}>Try again</button>
        </div>
      )}
      <ul className="divide-y divide-gray-100">
        {rows.map((row) => (
          <li key={`${row.state}-${row.id ?? `${row.golfer_id}-${row.registration_id}`}`} className="px-4 py-4 sm:px-6">
            <p className="break-words font-medium text-gray-900">{row.name}</p>
            <p className="mt-1 break-words text-sm text-gray-700">{explain(row)}</p>
            {row.state === 'review' && row.payment_reference && (
              <p className="mt-1 break-all text-xs text-gray-600">Stripe reference: {row.payment_reference}</p>
            )}
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              {row.state !== 'outside' && row.state !== 'review' && (
                <button type="button" disabled={busy} onClick={() => void act(() => api.askStripeAboutPayment(tournamentId, row))} className={quiet}>Ask Stripe again</button>
              )}
              {(row.state === 'outside' || (row.state === 'unreadable' && !stillPayable(row))) && (
                <button type="button" disabled={busy} onClick={() => void letThemPay(row)} className={quiet}>Not paid. Let them pay again</button>
              )}
              {row.state === 'review' && row.id != null && (
                <button type="button" disabled={busy} onClick={() => void act(() => api.markPaymentReviewed(tournamentId, row.id!))} className={quiet}>Done, take it off this list</button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
