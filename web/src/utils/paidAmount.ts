import { formatUsdFromCents } from './employeePricing';

/**
 * The server decides what a payment is booked at. A window only sends an amount the organizer typed,
 * so one left open since the price changed can't save the old price.
 */

/** What the server says is owed. `undefined` means an older API answered, which doesn't know the total. */
export type OwedCents = number | null | undefined;

/** `null` until the organizer types in the box. */
export type TypedAmount = string | null;

const MOST_CENTS = 2_147_483_647;

export function amountShown(typed: TypedAmount, owed: OwedCents): string {
  return typed ?? (owed == null ? '' : (owed / 100).toFixed(2));
}

/** The amount to send, nothing when the server should work it out, or what to tell the organizer. */
export function amountToSend(typed: TypedAmount, owed: OwedCents): { cents?: number; problem?: string } {
  if (typed === null) {
    return owed === undefined ? { problem: 'Type the amount paid. If nothing was paid, type 0.' } : {};
  }
  const amount = typed.trim();
  if (!amount) return { problem: 'Type the amount paid. If nothing was paid, type 0.' };
  if (!/^\d+(\.\d{1,2})?$/.test(amount)) return { problem: 'Type the amount as a number, such as 125 or 125.50.' };
  const cents = Math.round(Number(amount) * 100);
  return cents > MOST_CENTS ? { problem: 'That amount is too large.' } : { cents };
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
