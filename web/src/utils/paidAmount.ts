import { formatUsdFromCents } from './employeePricing';

/**
 * The server decides what a payment is booked at. A window sends an amount only if the organizer typed it,
 * and says so. Otherwise it sends the figure it showed. If the entry owes something else by now, the server
 * saves nothing and answers with the new figure, and the window asks again.
 */

/** What the server says is owed. `undefined` means an older API answered, which doesn't know the total. */
export type OwedCents = number | null | undefined;

/** `null` until the organizer types in the box. */
export type TypedAmount = string | null;

const MOST_CENTS = 2_147_483_647;

export function amountShown(typed: TypedAmount, owed: OwedCents): string {
  return typed ?? (owed == null ? '' : (owed / 100).toFixed(2));
}

/** What goes in the request. The server only believes an amount that says a person typed it. */
export type SentAmount = { payment_amount_cents: number; amount_typed: true } | { shown_amount_cents: number };

/** What to send about the amount, or what to tell the organizer. */
export function amountToSend(typed: TypedAmount, owed: OwedCents): { sent: SentAmount; problem?: undefined } | { sent?: undefined; problem: string } {
  if (typed === null) {
    return owed == null ? { problem: 'Type the amount paid. If nothing was paid, type 0.' } : { sent: { shown_amount_cents: owed } };
  }
  const amount = typed.trim();
  if (!amount) return { problem: 'Type the amount paid. If nothing was paid, type 0.' };
  if (!/^\d+(\.\d{1,2})?$/.test(amount)) return { problem: 'Type the amount as a number, such as 125 or 125.50.' };
  const cents = Math.round(Number(amount) * 100);
  return cents > MOST_CENTS ? { problem: 'That amount is too large.' } : { sent: { payment_amount_cents: cents, amount_typed: true } };
}

/** What is owed now, when the server refused because the window showed another figure. Null when nothing says, so a person has to type it. */
export function changedAmount(answer: unknown): OwedCents {
  const { code, amount_due_cents: cents } = (answer ?? {}) as { code?: string; amount_due_cents?: number };
  if (code === 'amount_to_check') return null;
  return code === 'amount_changed' && typeof cents === 'number' ? cents : undefined;
}

interface PaidRow {
  /** What every report counts. An older API doesn't send it. */
  booked_amount_cents?: number | null;
  payment_amount_cents?: number | null;
  /** What was already given back. An older API doesn't send it, and only people who see the finances get it. */
  refund_amount_cents?: number | null;
  payment_method?: string | null;
  payment_type?: string | null;
}

/** Let in for free. How it was marked paid decides, not how it was going to be paid. */
export const isComp = (row: PaidRow) => row.payment_type !== 'sponsor' && (row.payment_method || row.payment_type) === 'comp';

/** The one rule for which comps count: marked paid, and still in the event. The server counts them the same way. */
export const isCountedComp = (row: PaidRow & { payment_status?: string | null; registration_status?: string | null }) =>
  row.payment_status === 'paid' && row.registration_status !== 'cancelled' && isComp(row);

/** Goes next to every total of money, so nobody wonders why the entries don't add up to it. */
export const compsText = (count?: number) => (count ? `+ ${count} comp${count === 1 ? '' : 's'}, no money` : '');

/** What a paid entry counts for. Zero is an amount; only a missing one falls back. */
export function bookedCents(row: PaidRow, entryFeeCents = 0): number {
  if (isComp(row)) return 0;
  return row.booked_amount_cents ?? row.payment_amount_cents ?? entryFeeCents;
}

/** Money came in for this entry and is still on record, so it can be given back. A comp or a sponsored entry has none. */
export const hasMoneyOnRecord = (row: PaidRow & { payment_status?: string | null }) => row.payment_status === 'paid' && bookedCents(row) > 0;

/** "$50 of $200", when a part of a payment was given back. Reports still count the whole payment, and the refund beside it. */
export function partRefund(row: PaidRow & { payment_status?: string | null }, entryFeeCents = 0) {
  const paid = bookedCents(row, entryFeeCents);
  const back = row.refund_amount_cents ?? 0;
  if (row.payment_status !== 'paid' || back <= 0 || back >= paid) return null;
  return { given: `${formatUsdFromCents(back)} of ${formatUsdFromCents(paid)}`, left: formatUsdFromCents(paid - back) };
}

export const PAID_BY_CARD = 'Paid by card. Refund it in Stripe.';

interface PaymentOnRecord extends PaidRow {
  /** A golfer has a name, a team a team name. */
  name?: string;
  display_team_name?: string;
}

const PAID_WITH: Record<string, string> = {
  cash: ' cash', check: ' by check', card: ' by card', credit: ' by card', stripe: ' by card',
  online: ' online', other: ' by another method',
  swipesimple: ' by SwipeSimple', swipe_simple: ' by SwipeSimple', swipe_simple_confirmed: ' by SwipeSimple',
};

/** For whoever tried to take a payment that someone else had already recorded. The amount is only sent to people who see the finances. */
export function alreadyPaidMessage(entry: PaymentOnRecord, shownName: string): string {
  const name = entry.name || entry.display_team_name || shownName;
  if (entry.payment_type === 'sponsor') return `Already paid: a sponsor covers ${name}. Check before taking more.`;
  if (isComp(entry)) return `Already recorded: ${name} is a comp, so there is nothing to pay. Check before taking money.`;
  const cents = entry.booked_amount_cents ?? entry.payment_amount_cents;
  if (cents == null) return `${name} is already marked paid. Check with the organizer before taking more.`;
  return `Already paid: ${formatUsdFromCents(cents)}${PAID_WITH[entry.payment_method ?? ''] ?? ''} is recorded for ${name}. Check before taking more.`;
}

/** What to say once the server answers. */
export function paidMessage(name: string, answer: PaidRow | null): string {
  if (answer && isComp(answer)) return `${name} marked as a comp`;
  const cents = answer?.booked_amount_cents ?? answer?.payment_amount_cents;
  return cents == null ? `${name} marked as paid` : `${name} marked as paid: ${formatUsdFromCents(cents)}`;
}

/** The reason in a refused answer, whichever way the API words it. */
export function refusalReason(answer: unknown, otherwise: string): string {
  const { error, errors } = (answer ?? {}) as { error?: string | { message?: string }; errors?: string[] };
  return (typeof error === 'string' ? error : error?.message) || errors?.join(', ') || otherwise;
}

/** The list with the saved entry in it, so nobody waits for the list to load again. An answer without an entry changes nothing. */
export function withSaved<T extends { id: number }>(rows: T[], saved: Partial<T> | null | undefined): T[] {
  return saved?.id ? rows.map((row) => (row.id === saved.id ? { ...row, ...saved } : row)) : rows;
}
