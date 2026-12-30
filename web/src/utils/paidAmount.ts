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
}

/** What a paid entry counts for. Zero is an amount; only a missing one falls back. */
export function bookedCents(row: PaidRow, entryFeeCents = 0): number {
  return row.booked_amount_cents ?? row.payment_amount_cents ?? entryFeeCents;
}

/** What to say once the server answers. */
export function paidMessage(name: string, answer: (PaidRow & { already_paid?: boolean }) | null): string {
  if (answer?.already_paid) return `${name} was already paid. Nothing was changed.`;
  const cents = answer?.booked_amount_cents ?? answer?.payment_amount_cents;
  return cents == null ? `${name} marked as paid` : `${name} marked as paid: ${formatUsdFromCents(cents)}`;
}

/** The reason in a refused answer, whichever way the API words it. */
export function refusalReason(answer: unknown, otherwise: string): string {
  const { error, errors } = (answer ?? {}) as { error?: string | { message?: string }; errors?: string[] };
  return (typeof error === 'string' ? error : error?.message) || errors?.join(', ') || otherwise;
}
