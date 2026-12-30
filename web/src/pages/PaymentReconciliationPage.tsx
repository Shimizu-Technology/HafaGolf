import { useLatestRequest } from '../hooks/useLatestRequest';
import React, { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useAuthToken } from '../hooks/useAuthToken';
import { useOrganization } from '../components/OrganizationProvider';
import {
  ArrowLeft,
  RefreshCw,
  DollarSign,
  Users,
  CheckCircle,
  Clock,
  CreditCard,
  Loader2,
  AlertCircle,
  X,
  FileText,
  Download,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { adminEventPath } from '../utils/adminRoutes';
import { PaymentsToCheck } from '../components/PaymentsToCheck';
import { ReloadFailed } from '../components/ReloadFailed';
import { formatDateTime } from '../utils/dates';
import { alreadyPaidMessage, amountShown, amountToSend, bookedCents, partRefund, changedAmount, compsText, isComp, isCountedComp, paidMessage, refusalReason, type OwedCents, type SentAmount, type TypedAmount } from '../utils/paidAmount';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Golfer {
  id: number;
  /** A team from the sign-up form. It has its own ids, so they can repeat a golfer's. */
  isTeam?: boolean;
  players?: string[];
  name: string;
  email: string;
  phone: string;
  company: string | null;
  partner_name: string | null;
  partner_email: string | null;
  partner_phone: string | null;
  registration_status: 'confirmed' | 'waitlist' | 'cancelled';
  payment_status: 'paid' | 'unpaid' | 'pending' | 'refunded';
  payment_method: string | null;
  payment_type: string | null;
  payment_notes: string | null;
  payment_amount_cents: number | null;
  booked_amount_cents?: number;
  refund_amount_cents?: number | null;
  /** The agreed total, extras included. An older API doesn't send it. */
  amount_due_cents?: number | null;
  /** What the old payment window saved by itself. It isn't in any total until someone says what was paid. */
  amount_to_confirm_cents?: number;
  receipt_number: string | null;
  notes: string | null;
  checked_in_at: string | null;
  created_at: string;
  updated_at?: string;
  paid_at: string | null;
}

interface Team extends Omit<Golfer, 'email' | 'phone'> {
  players: string[];
  contact_email: string | null;
  contact_phone: string | null;
}

const teamRow = (team: Team): Golfer => ({
  ...team,
  isTeam: true,
  email: team.contact_email ?? '',
  phone: team.contact_phone ?? '',
  partner_name: null,
  partner_email: null,
  partner_phone: null,
});

const rowKey = (row: Golfer) => `${row.isTeam ? 'team' : 'golfer'}-${row.id}`;
/** Who plays, besides the name already shown. */
const playersOf = (row: Golfer) => (row.isTeam ? (row.players ?? []).filter((name) => name !== row.name).join(', ') : row.partner_name && `& ${row.partner_name}`);
const playerCount = (row: Golfer) => (row.isTeam ? Math.max(row.players?.length ?? 0, 1) : row.partner_name ? 2 : 1);

type PaymentMethod = 'swipesimple' | 'check' | 'cash' | 'comp';

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  swipesimple: 'SwipeSimple Confirmed',
  check: 'Check',
  cash: 'Cash',
  comp: 'Comp',
};

type TabKey = 'pending' | 'paid' | 'summary';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const formatCurrency = (cents: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(cents / 100);

const getPaymentBadge = (method: string | null) => {
  const styles: Record<string, string> = {
    swipesimple: 'bg-brand-100 text-brand-700',
    check: 'bg-amber-100 text-amber-700',
    cash: 'bg-green-100 text-green-700',
    comp: 'bg-neutral-100 text-neutral-700',
    stripe: 'bg-brand-100 text-brand-700',
    sponsor: 'bg-blue-100 text-blue-700',
  };
  const label = method
    ? (method === 'sponsor' ? 'Sponsored' : PAYMENT_METHOD_LABELS[method as PaymentMethod] || method)
    : 'Unknown';
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${
        styles[method || ''] || 'bg-gray-100 text-gray-700'
      }`}
    >
      {label}
    </span>
  );
};

// ---------------------------------------------------------------------------
// "Mark as Paid" Modal
// ---------------------------------------------------------------------------

interface MarkPaidModalProps {
  golfer: Golfer;
  onClose: () => void;
  /** Answers with what is owed now if the window showed another figure. Nothing is saved then. */
  onConfirm: (data: {
    payment_method: PaymentMethod;
    payment_notes: string;
    receipt_number: string;
    amount: SentAmount;
  }) => Promise<OwedCents>;
}

const MarkPaidModal: React.FC<MarkPaidModalProps> = ({
  golfer,
  onClose,
  onConfirm,
}) => {
  const [method, setMethod] = useState<PaymentMethod>('swipesimple');
  const [checkNumber, setCheckNumber] = useState('');
  const [dateReceived, setDateReceived] = useState('');
  const [amount, setAmount] = useState<TypedAmount>(null);
  const [owed, setOwed] = useState(golfer.amount_due_cents);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    // A comp is no money. The server saves zero for it, whatever is sent.
    const { sent, problem } = amountToSend(method === 'comp' ? '0' : amount, owed);
    if (!sent) {
      toast.error(problem);
      return;
    }

    setSubmitting(true);
    try {
      let finalNotes = notes;
      if (method === 'check') {
        const parts: string[] = [];
        if (checkNumber) parts.push(`Check #${checkNumber}`);
        if (dateReceived) parts.push(`Received: ${dateReceived}`);
        if (parts.length > 0) {
          finalNotes = [parts.join(' | '), notes].filter(Boolean).join(' -- ');
        }
      }

      const owedNow = await onConfirm({
        payment_method: method,
        payment_notes: finalNotes,
        receipt_number: method === 'check' ? checkNumber : '',
        amount: sent,
      });
      if (owedNow !== undefined) setOwed(owedNow);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The payment was not saved. Try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <h3 className="text-lg font-semibold text-gray-900">
            Mark as Paid
          </h3>
          <button
            onClick={onClose}
            disabled={submitting}
            aria-label="Close"
            className="p-1 hover:bg-gray-100 rounded-lg transition"
          >
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>

        <div className="px-6 py-4 space-y-4">
          <p className="text-sm text-gray-600">
            Recording payment for <span className="font-medium text-gray-900">{golfer.name}</span>
            {playersOf(golfer) && <span className="text-gray-500"> {golfer.isTeam ? `(${playersOf(golfer)})` : playersOf(golfer)}</span>}
          </p>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Payment Method
            </label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              className="min-h-[44px] w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent"
            >
              {Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {method === 'comp' ? (
            <p className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-600">A comp counts as an entry, not as money. No amount is saved.</p>
          ) : <div>
            <label htmlFor="mark-paid-amount" className="block text-sm font-medium text-gray-700 mb-1">
              Amount ($)
            </label>
            <input
              id="mark-paid-amount"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={amountShown(amount, owed)}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>}

          {method === 'check' && (
            <>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Check Number
                </label>
                <input
                  type="text"
                  value={checkNumber}
                  onChange={(e) => setCheckNumber(e.target.value)}
                  placeholder="e.g. 1234"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Date Received
                </label>
                <input
                  type="date"
                  value={dateReceived}
                  onChange={(e) => setDateReceived(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Notes
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="Optional notes..."
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-gray-200">
          <button
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg transition"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-brand-600 hover:bg-brand-700 rounded-lg transition disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle className="w-4 h-4" />
            )}
            {method === 'comp' ? 'Confirm comp' : 'Confirm Payment'}
          </button>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Amounts the old payment window filled in
// ---------------------------------------------------------------------------

const ConfirmAmountRow: React.FC<{ golfer: Golfer; onConfirm: (cents: number) => Promise<void> }> = ({ golfer, onConfirm }) => {
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const { sent, problem } = amountToSend(amount, null);
    if (!sent || !('payment_amount_cents' in sent)) {
      toast.error(problem ?? 'Type the amount paid.');
      return;
    }
    setSaving(true);
    try {
      await onConfirm(sent.payment_amount_cents);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The amount was not saved. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <div className="min-w-0">
        <p className="break-words font-medium text-gray-900">{golfer.name}</p>
        <p className="text-sm text-gray-600">
          {formatCurrency(golfer.amount_to_confirm_cents ?? 0)} saved, {PAYMENT_METHOD_LABELS[golfer.payment_method as PaymentMethod] ?? golfer.payment_method ?? 'no method'}
          {golfer.paid_at && `, ${formatDateTime(golfer.paid_at)}`}
        </p>
      </div>
      <form onSubmit={save} className="flex items-end gap-2">
        <label className="block text-sm font-medium text-gray-700">
          Amount paid ($)
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="mt-1 block w-32 rounded-lg border border-gray-300 bg-white px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </label>
        <button
          type="submit"
          disabled={saving}
          className="min-h-[42px] rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-700 disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save'}
        </button>
      </form>
    </li>
  );
};

// ---------------------------------------------------------------------------
// Changing a payment that is on record
// ---------------------------------------------------------------------------

const ChangePaymentModal: React.FC<{
  row: Golfer;
  shownCents: number;
  onClose: () => void;
  onSaveAmount: (cents: number) => Promise<void>;
  onSetUnpaid: () => Promise<void>;
}> = ({ row, shownCents, onClose, onSaveAmount, onSetUnpaid }) => {
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const comp = isComp(row);

  const run = async (save: () => Promise<void>, otherwise: string) => {
    setSaving(true);
    try {
      await save();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : otherwise);
      setSaving(false);
    }
  };

  const saveAmount = (event: React.FormEvent) => {
    event.preventDefault();
    const { sent, problem } = amountToSend(amount, null);
    if (!sent || !('payment_amount_cents' in sent)) {
      toast.error(problem ?? 'Type the amount paid.');
      return;
    }
    void run(() => onSaveAmount(sent.payment_amount_cents), 'The amount was not saved. Try again.');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
      <div role="dialog" aria-modal="true" aria-labelledby="change-payment-title" className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl bg-white shadow-xl">
        <div className="flex items-center justify-between gap-3 border-b border-gray-200 px-6 py-3">
          <h3 id="change-payment-title" className="min-w-0 break-words text-lg font-semibold text-gray-900">{row.name}</h3>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg transition hover:bg-gray-100 disabled:opacity-50">
            <X className="h-5 w-5 text-gray-500" />
          </button>
        </div>
        <div className="space-y-5 px-6 py-4">
          <p className="text-sm text-gray-700">
            {comp ? 'Recorded as a comp, no money.' : `${formatCurrency(shownCents)} is recorded${PAYMENT_METHOD_LABELS[row.payment_method as PaymentMethod] ? `, ${PAYMENT_METHOD_LABELS[row.payment_method as PaymentMethod]}` : ''}.`}
          </p>
          {!comp && (
            <form onSubmit={saveAmount}>
              <label htmlFor="change-payment-amount" className="mb-1 block text-sm font-medium text-gray-700">Amount that was paid ($)</label>
              <div className="flex gap-2">
                <input
                  id="change-payment-amount"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="min-h-[44px] w-full min-w-0 rounded-lg border border-gray-300 px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
                <button type="submit" disabled={saving} className="min-h-[44px] flex-shrink-0 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white transition hover:bg-brand-700 disabled:opacity-50">Save amount</button>
              </div>
            </form>
          )}
          <div className="border-t border-gray-200 pt-4">
            <p className="text-sm text-gray-700">
              Marked paid by mistake? Set it back to unpaid. {row.registration_status === 'cancelled'
                ? 'The entry stays cancelled and leaves this page'
                : 'It goes back to Pending Payments'}, and its receipt number and payment notes are cleared.
            </p>
            <button
              type="button"
              disabled={saving}
              onClick={() => void run(onSetUnpaid, 'Nothing was changed. Try again.')}
              className="mt-3 min-h-[44px] w-full rounded-lg border border-gray-300 px-4 text-sm font-medium text-gray-800 transition hover:bg-gray-50 disabled:opacity-50"
            >
              Set to unpaid
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Main Page Component
// ---------------------------------------------------------------------------

export const PaymentReconciliationPage: React.FC = () => {
  const { tournamentSlug } = useParams<{
    tournamentSlug: string;
  }>();
  const { organization } = useOrganization();
  const { getToken } = useAuthToken();

  const [entries, setEntries] = useState<Golfer[]>([]);
  const [tournamentId, setTournamentId] = useState<number | null>(null);
  const [tournamentName, setTournamentName] = useState('');
  const [entryFee, setEntryFee] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [markingPaid, setMarkingPaid] = useState<Golfer | null>(null);
  const [changing, setChanging] = useState<Golfer | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('pending');

  const startRefresh = useLatestRequest(`${organization?.slug}/${tournamentSlug}`);

  const fetchData = useCallback(async () => {
    if (!organization || !tournamentSlug) return;

    const isCurrent = startRefresh();
    if (!isCurrent()) return;

    try {
      const token = await getToken();
      if (!isCurrent()) return;
      if (!token) throw new Error('Not authenticated');

      const response = await fetch(
        // Never a saved copy: an old list would show a paid entry as unpaid.
        `${import.meta.env.VITE_API_URL}/api/v1/admin/organizations/${organization.slug}/tournaments/${tournamentSlug}?fresh=${Date.now()}`,
        { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } }
      );

      if (!response.ok) throw new Error('Failed to fetch data');

      const data = await response.json();
      if (!isCurrent()) return;
      const t = data.tournament || data;
      setTournamentId(Number(t.id) || null);
      setTournamentName(t.name || '');
      setEntryFee(t.entry_fee || 0);

      setEntries([...(data.golfers || []), ...(data.teams || []).map(teamRow)]);
      setLoaded(true);
      setError(null);
    } catch (err) {
      if (!isCurrent()) return;
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [organization, tournamentSlug, getToken, startRefresh]);

  useEffect(() => {
    setLoaded(false);
    fetchData();
  }, [fetchData]);

  const handleMarkPaid = async (
    golfer: Golfer,
    payload: {
      payment_method: PaymentMethod;
      payment_notes: string;
      receipt_number: string;
      amount: SentAmount;
    }
  ) => {
    const token = await getToken();
    if (!token) throw new Error('Not authenticated');

    const response = await fetch(
      `${import.meta.env.VITE_API_URL}/api/v1/${golfer.isTeam ? `registrations/${golfer.id}/verify_payment` : `golfers/${golfer.id}/mark_paid`}`,
      {
        method: golfer.isTeam ? 'POST' : 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          payment_method: payload.payment_method,
          payment_notes: payload.payment_notes,
          receipt_number: payload.receipt_number,
          ...payload.amount,
        }),
      }
    );

    const answer = await response.json().catch(() => null);
    if (!response.ok) {
      const reason = refusalReason(answer, 'The payment was not saved. Try again.');
      const owedNow = changedAmount(answer);
      if (owedNow === undefined) throw new Error(reason);
      toast.error(reason);
      return owedNow;
    }

    const saved = golfer.isTeam ? answer?.registration : answer;
    if (answer?.already_paid) toast.error(alreadyPaidMessage(saved ?? {}, golfer.name), { duration: 10_000 });
    else toast.success(paidMessage(saved?.display_team_name ?? saved?.name ?? golfer.name, saved));
    setMarkingPaid(null);
    // By key, because a team can have a golfer's id.
    setEntries((prev) => prev.map((row) => (rowKey(row) === rowKey(golfer) ? { ...row, ...saved, name: saved?.display_team_name ?? saved?.name ?? row.name } : row)));
    void fetchData();
  };

  /** Changes a payment on record. The server changes only the payment seen here. If it was undone or changed since, nothing is saved. */
  const changePayment = async (row: Golfer, [method, path]: [string, string], change: object, said: string, otherwise: string) => {
    const token = await getToken();
    if (!token) throw new Error('Not authenticated');

    const response = await fetch(`${import.meta.env.VITE_API_URL}/api/v1/${row.isTeam ? 'registrations' : 'golfers'}/${row.id}/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...change, seen_updated_at: row.updated_at }),
    });
    const answer = await response.json().catch(() => null);
    if (!response.ok) throw new Error(refusalReason(answer, otherwise));

    toast.success(said);
    setChanging(null);
    const saved = row.isTeam ? answer?.registration : answer;
    setEntries((prev) => prev.map((other) => (rowKey(other) === rowKey(row) ? { ...other, ...saved, name: other.name } : other)));
    void fetchData();
  };

  const correctAmount = (row: Golfer, cents: number) => changePayment(
    row, row.isTeam ? ['POST', 'verify_payment'] : ['PATCH', 'mark_paid'],
    { correction: true, payment_amount_cents: cents, amount_typed: true },
    `${row.name}: ${formatCurrency(cents)} saved`, 'The amount was not saved. Try again.',
  );

  const setUnpaid = (row: Golfer) => changePayment(
    row, ['POST', 'update_payment_status'], { payment_status: 'unpaid' },
    `${row.name} is set to unpaid${row.registration_status === 'cancelled' ? '. The entry stays cancelled, so it left this page.' : ''}`, 'Nothing was changed. Try again.',
  );

  // Derived data
  const golfers = entries.filter((g) => g.registration_status !== 'cancelled');
  // Cancelling an entry doesn't give its money back. Until it is refunded or set to unpaid, the payment stays in the list
  // and the totals. One put at $0 stays too, because this is the only place to correct it.
  const cancelledPaid = entries.filter((g) => g.registration_status === 'cancelled' && g.payment_status === 'paid'
    && g.payment_type !== 'sponsor' && !isComp(g));
  const pendingGolfers = golfers.filter(
    (g) => g.payment_status === 'pending' || g.payment_status === 'unpaid'
  );
  const paidGolfers = [...golfers.filter((g) => g.payment_status === 'paid'), ...cancelledPaid];
  const paidEntries = paidGolfers.length - cancelledPaid.length;
  const comps = golfers.filter(isCountedComp).length;
  const toConfirm = paidGolfers.filter((g) => g.amount_to_confirm_cents != null);
  const walkinGolfers = golfers.filter((g) => g.payment_type === 'walk_in');
  const totalRevenue = paidGolfers.reduce(
    (sum, g) => sum + bookedCents(g, entryFee),
    0
  );
  // Each entry owes its own price. An older API doesn't send it, so the event's fee stands in. When nothing says what is
  // owed, no figure is made up: the entry is counted beside the total.
  const owing = pendingGolfers.filter((g) => g.payment_type !== 'sponsor');
  const outstanding = owing.reduce((sum, g) => sum + (g.amount_due_cents === undefined ? entryFee : g.amount_due_cents ?? 0), 0);
  const unknownDue = owing.filter((g) => g.amount_due_cents === null).length;

  const cancelledText = (g: Golfer) => {
    const part = partRefund(g, entryFee);
    if (part) return `Cancelled, partly refunded: ${part.given}`;
    return bookedCents(g, entryFee) > 0 ? 'Cancelled, not refunded' : 'Cancelled';
  };

  // A paid team shows what was booked, as in the Paid Teams list. Anyone else shows what they owe, if that is known.
  const csvAmount = (g: Golfer) => {
    const cents = g.payment_status === 'paid' ? bookedCents(g, entryFee)
      : g.amount_due_cents === undefined ? g.payment_amount_cents : g.amount_due_cents;
    return cents == null ? '' : (cents / 100).toFixed(2);
  };

  const handleExportCSV = () => {
    const headers = ['Name', 'Partner', 'Email', 'Phone', 'Payment Status', 'Payment Method', 'Amount', 'Paid At', 'Registered At', 'Cancelled'];
    const rows = [...golfers, ...cancelledPaid].map((g) => [
      g.name,
      playersOf(g)?.replace(/^& /, '') || '',
      g.email,
      g.phone,
      g.payment_status,
      g.payment_method || '',
      csvAmount(g),
      g.paid_at || '',
      g.created_at,
      g.registration_status === 'cancelled' ? 'Yes' : '',
    ]);

    const csv = [headers, ...rows].map((row) => row.map((cell) => `"${cell}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tournamentName.replace(/\s+/g, '_')}_payments.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center rounded-3xl bg-white">
        <Loader2 className="w-8 h-8 animate-spin text-brand-600" />
      </div>
    );
  }

  if (error && !loaded) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center rounded-3xl bg-white">
        <div className="text-center">
          <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
          <h2 className="text-xl font-semibold text-gray-900 mb-2">Error</h2>
          <p className="text-gray-600">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-20 lg:pb-0">
      {error && <ReloadFailed onRetry={fetchData} />}

      <section className="rounded-[28px] bg-white px-4 sm:px-6 py-4 sm:py-5 shadow-sm lg:px-8">
        <div className="max-w-6xl">
          <div className="flex items-center justify-between mb-2">
            <Link
              to={adminEventPath(tournamentSlug || '')}
              className="flex items-center gap-2 text-gray-500 hover:text-gray-900 transition text-sm"
            >
              <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" />
              <span>Back to Tournament</span>
            </Link>
            <button
              onClick={fetchData}
              className="flex items-center gap-2 px-3 py-2 text-sm bg-gray-100 hover:bg-gray-200 rounded-lg transition"
            >
              <RefreshCw className="w-4 h-4" />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 truncate">{tournamentName}</h1>
          <p className="text-gray-500 text-sm">Payment Reconciliation</p>
        </div>
      </section>

      <main className="max-w-6xl mx-auto px-4 py-4 sm:py-6">
        {tournamentId && <PaymentsToCheck tournamentId={tournamentId} refreshKey={entries} onChanged={fetchData} />}
        {/* Stats Bar */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 mb-5 sm:mb-6">
          <div className="bg-white rounded-xl shadow-sm p-3.5 sm:p-5">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="p-2 sm:p-2.5 bg-brand-50 rounded-lg flex-shrink-0">
                <Users className="w-4 h-4 sm:w-5 sm:h-5 text-brand-600" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm text-gray-500">Registered</p>
                <p className="text-xl sm:text-2xl font-bold text-gray-900">{golfers.length}</p>
              </div>
            </div>
          </div>
          <div className="bg-white rounded-xl shadow-sm p-3.5 sm:p-5">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="p-2 sm:p-2.5 bg-green-50 rounded-lg flex-shrink-0">
                <CheckCircle className="w-4 h-4 sm:w-5 sm:h-5 text-green-600" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm text-gray-500">Paid</p>
                <p className="text-xl sm:text-2xl font-bold text-gray-900">{paidEntries - comps}</p>
                {comps > 0 && <p className="text-xs text-gray-500">{compsText(comps)}</p>}
                {cancelledPaid.length > 0 && <p className="text-xs text-gray-500">+ {cancelledPaid.length} cancelled, still marked paid</p>}
              </div>
            </div>
          </div>
          <div className="bg-white rounded-xl shadow-sm p-3.5 sm:p-5">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="p-2 sm:p-2.5 bg-amber-50 rounded-lg flex-shrink-0">
                <Clock className="w-4 h-4 sm:w-5 sm:h-5 text-amber-600" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm text-gray-500">Pending</p>
                <p className="text-xl sm:text-2xl font-bold text-gray-900">{pendingGolfers.length}</p>
              </div>
            </div>
          </div>
          <div className="bg-white rounded-xl shadow-sm p-3.5 sm:p-5">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="p-2 sm:p-2.5 bg-emerald-50 rounded-lg flex-shrink-0">
                <DollarSign className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-600" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm text-gray-500">Revenue</p>
                <p className="text-xl sm:text-2xl font-bold text-gray-900 truncate">{formatCurrency(totalRevenue)}</p>
              </div>
            </div>
          </div>
        </div>

        {toConfirm.length > 0 && (
          <section aria-labelledby="amounts-to-check" className="mb-5 overflow-hidden rounded-xl border border-amber-200 bg-amber-50 sm:mb-6">
            <div className="flex items-start gap-3 px-4 py-4 sm:px-6">
              <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-700" />
              <div>
                <h2 id="amounts-to-check" className="font-semibold text-gray-900">
                  Check {toConfirm.length === 1 ? 'this amount' : `these ${toConfirm.length} amounts`}
                </h2>
                <p className="mt-1 text-sm text-gray-700">
                  An older version of this page saved $300.00 by itself, and that isn’t the price. Until you type what was paid, the
                  totals count {toConfirm.length === 1 ? 'it' : 'each one'} at the event’s fee, {formatCurrency(entryFee)}.
                </p>
              </div>
            </div>
            <ul className="divide-y divide-amber-200 border-t border-amber-200">
              {toConfirm.map((golfer) => (
                <ConfirmAmountRow key={rowKey(golfer)} golfer={golfer} onConfirm={(cents) => correctAmount(golfer, cents)} />
              ))}
            </ul>
          </section>
        )}

        {/* Tabs */}
        <div className="border-b border-gray-200 mb-5 sm:mb-6">
          <div className="flex gap-4 sm:gap-8 overflow-x-auto pb-px">
            {([
              { key: 'pending' as TabKey, label: 'Pending Payments', count: pendingGolfers.length, icon: Clock },
              { key: 'paid' as TabKey, label: 'Paid Teams', count: paidGolfers.length, icon: CheckCircle },
              { key: 'summary' as TabKey, label: 'Summary', icon: FileText },
            ]).map((tab) => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`pb-3 px-1 border-b-2 font-medium flex items-center gap-1.5 sm:gap-2 whitespace-nowrap text-sm ${
                  activeTab === tab.key
                    ? 'border-brand-600 text-brand-600'
                    : 'border-transparent text-gray-500 hover:text-gray-700'
                }`}
              >
                <tab.icon className="w-4 h-4 flex-shrink-0" />
                {tab.label}
                {tab.count !== undefined && (
                  <span className="text-xs bg-gray-100 text-gray-600 px-1.5 sm:px-2 py-0.5 rounded-full">{tab.count}</span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Tab: Pending Payments */}
        {activeTab === 'pending' && (
          <section>
            <div className="bg-white rounded-xl shadow-sm overflow-hidden">
              {pendingGolfers.length === 0 ? (
                <div className="px-6 py-12 text-center text-gray-500">
                  <CheckCircle className="w-10 h-10 text-green-400 mx-auto mb-3" />
                  <p className="font-medium">All payments received</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-gray-50 text-xs uppercase text-gray-500 tracking-wider">
                        <th className="px-6 py-3">Team</th>
                        <th className="px-6 py-3">Captain Contact</th>
                        <th className="px-6 py-3">Partner Contact</th>
                        <th className="px-6 py-3">Registered</th>
                        <th className="px-6 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {pendingGolfers.map((golfer) => (
                        <tr key={rowKey(golfer)} className="hover:bg-gray-50 transition">
                          <td className="px-6 py-4">
                            <p className="font-medium text-gray-900">{golfer.name}</p>
                            {playersOf(golfer) && (
                              <p className="text-sm text-gray-500">{playersOf(golfer)}</p>
                            )}
                            {golfer.amount_due_cents === null && (
                              <p className="mt-1 text-sm font-medium text-amber-700">Check the amount</p>
                            )}
                          </td>
                          <td className="px-6 py-4 text-sm">
                            <p className="text-gray-600">{golfer.email}</p>
                            <p className="text-gray-400">{golfer.phone}</p>
                          </td>
                          <td className="px-6 py-4 text-sm">
                            {golfer.partner_email ? (
                              <>
                                <p className="text-gray-600">{golfer.partner_email}</p>
                                {golfer.partner_phone && <p className="text-gray-400">{golfer.partner_phone}</p>}
                              </>
                            ) : (
                              <span className="text-gray-300">--</span>
                            )}
                          </td>
                          <td className="px-6 py-4 text-sm text-gray-500">
                            {formatDateTime(golfer.created_at)}
                          </td>
                          <td className="px-6 py-4 text-right">
                            <button
                              onClick={() => setMarkingPaid(golfer)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-white bg-brand-600 hover:bg-brand-700 rounded-lg transition"
                            >
                              <DollarSign className="w-4 h-4" />
                              Mark as Paid
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Tab: Paid Teams */}
        {activeTab === 'paid' && (
          <section>
            <div className="bg-white rounded-xl shadow-sm overflow-hidden">
              {paidGolfers.length === 0 ? (
                <div className="px-6 py-12 text-center text-gray-500">
                  <CreditCard className="w-10 h-10 text-gray-300 mx-auto mb-3" />
                  <p className="font-medium">No payments recorded yet</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-gray-50 text-xs uppercase text-gray-500 tracking-wider">
                        <th className="px-6 py-3">Team</th>
                        <th className="px-6 py-3">Payment Method</th>
                        <th className="px-6 py-3">Amount</th>
                        <th className="px-6 py-3">Receipt #</th>
                        <th className="px-6 py-3">Paid At</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {paidGolfers.map((golfer) => (
                        <tr key={rowKey(golfer)} className="hover:bg-gray-50 transition">
                          <td className="px-6 py-4">
                            <p className="font-medium text-gray-900">{golfer.name}</p>
                            {playersOf(golfer) && (
                              <p className="text-sm text-gray-500">{playersOf(golfer)}</p>
                            )}
                            {golfer.registration_status === 'cancelled' && (
                              <p className="text-sm font-medium text-amber-700">{cancelledText(golfer)}</p>
                            )}
                            <p className="text-xs text-gray-400">{golfer.email}</p>
                            {golfer.payment_type !== 'sponsor' && golfer.payment_method !== 'stripe' && (
                              <button
                                type="button"
                                onClick={() => setChanging(golfer)}
                                aria-label={`Change the payment of ${golfer.name}`}
                                className="-ml-2 min-h-[44px] rounded-lg px-2 text-sm font-medium text-brand-600 transition hover:bg-brand-50"
                              >
                                Change
                              </button>
                            )}
                          </td>
                          <td className="px-6 py-4">
                            {getPaymentBadge(golfer.payment_type === 'sponsor' ? 'sponsor' : golfer.payment_method)}
                          </td>
                          <td className="px-6 py-4 text-sm font-medium text-gray-900">
                            {isComp(golfer) ? 'No money' : formatCurrency(bookedCents(golfer, entryFee))}
                          </td>
                          <td className="px-6 py-4 text-sm text-gray-500">
                            {golfer.receipt_number || '--'}
                          </td>
                          <td className="px-6 py-4 text-sm text-gray-500">
                            {golfer.paid_at
                              ? formatDateTime(golfer.paid_at)
                              : golfer.created_at
                              ? formatDateTime(golfer.created_at)
                              : '--'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Tab: Summary */}
        {activeTab === 'summary' && (
          <section className="space-y-6">
            <div className="bg-white rounded-xl shadow-sm p-6">
              <h3 className="text-lg font-semibold text-gray-900 mb-6">Payment Summary</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <div className="flex justify-between py-2 border-b border-gray-100">
                    <span className="text-gray-600">Total Registered</span>
                    <span className="font-semibold text-gray-900">{golfers.length} teams ({golfers.reduce((sum, g) => sum + playerCount(g), 0)} players)</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-gray-100">
                    <span className="text-gray-600">Total Paid</span>
                    <span className="font-semibold text-green-600">{paidEntries - comps} teams</span>
                  </div>
                  {cancelledPaid.length > 0 && (
                    <div className="flex justify-between py-2 border-b border-gray-100">
                      <span className="text-gray-600">Cancelled, still marked paid</span>
                      <span className="font-semibold text-gray-900">{cancelledPaid.length} teams</span>
                    </div>
                  )}
                  <div className="flex justify-between py-2 border-b border-gray-100">
                    <span className="text-gray-600">Comps (no money)</span>
                    <span className="font-semibold text-gray-900">{comps} teams</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-gray-100">
                    <span className="text-gray-600">Total Pending</span>
                    <span className="font-semibold text-amber-600">{pendingGolfers.length} teams</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-gray-100">
                    <span className="text-gray-600">Walk-ins</span>
                    <span className="font-semibold text-gray-900">{walkinGolfers.length} teams</span>
                  </div>
                </div>
                <div className="space-y-4">
                  <div className="flex justify-between py-2 border-b border-gray-100">
                    <span className="text-gray-600">Revenue (Paid)</span>
                    <span className="font-bold text-2xl text-green-600">{formatCurrency(totalRevenue)}</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-gray-100">
                    <span className="text-gray-600">Expected (All)</span>
                    <span className="font-semibold text-gray-900">{formatCurrency(totalRevenue + outstanding)}</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-gray-100">
                    <span className="text-gray-600">Outstanding</span>
                    <span className="font-semibold text-amber-600">{formatCurrency(outstanding)}</span>
                  </div>
                  {unknownDue > 0 && (
                    <p className="text-sm text-amber-700">
                      {unknownDue === 1 ? '1 entry has no known price, so it isn’t' : `${unknownDue} entries have no known price, so they aren’t`} in Expected or Outstanding.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Payment method breakdown */}
            <div className="bg-white rounded-xl shadow-sm p-6">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">By Payment Method</h3>
              <div className="space-y-3">
                {Object.entries(
                  paidGolfers.reduce<Record<string, number>>((acc, g) => {
                    const method = g.payment_type === 'sponsor' ? 'sponsor' : (g.payment_method || 'unknown');
                    acc[method] = (acc[method] || 0) + 1;
                    return acc;
                  }, {})
                ).map(([method, count]) => (
                  <div key={method} className="flex items-center justify-between py-2">
                    {getPaymentBadge(method)}
                    <span className="font-medium text-gray-900">{count} team{count !== 1 ? 's' : ''}</span>
                  </div>
                ))}
                {paidGolfers.length === 0 && (
                  <p className="text-gray-400 text-sm">No payments yet</p>
                )}
              </div>
            </div>

            {/* Export */}
            <div className="flex justify-end">
              <button
                onClick={handleExportCSV}
                className="flex items-center gap-2 px-6 py-3 bg-brand-600 text-white rounded-xl hover:bg-brand-700 transition font-medium"
              >
                <Download className="w-5 h-5" />
                Export CSV
              </button>
            </div>
          </section>
        )}
      </main>

      {/* Mark as Paid Modal */}
      {markingPaid && (
        <MarkPaidModal
          golfer={markingPaid}
          onClose={() => setMarkingPaid(null)}
          onConfirm={(data) => handleMarkPaid(markingPaid, data)}
        />
      )}

      {changing && (
        <ChangePaymentModal
          row={changing}
          shownCents={bookedCents(changing, entryFee)}
          onClose={() => setChanging(null)}
          onSaveAmount={(cents) => correctAmount(changing, cents)}
          onSetUnpaid={() => setUnpaid(changing)}
        />
      )}
    </div>
  );
};
