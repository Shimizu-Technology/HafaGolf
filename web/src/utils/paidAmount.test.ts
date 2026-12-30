import { describe, expect, it } from 'vitest';
import { amountShown, amountToSend, bookedCents, paidMessage, refusalReason } from './paidAmount';

describe('the amount a window sends when an entry is marked paid', () => {
  it.each([
    ['never typed, total known', null, 8_000, {}],
    ['never typed, owes nothing', null, 0, {}],
    ['never typed, total kept from this reader', null, null, {}],
    ['typed', '80', 10_000, { cents: 8_000 }],
    ['typed with cents', ' 125.5 ', 10_000, { cents: 12_550 }],
    ['typed the same as shown', '100.00', 10_000, { cents: 10_000 }],
    ['typed zero', '0', 10_000, { cents: 0 }],
    ['typed on an older API', '35', undefined, { cents: 3_500 }],
  ])('%s', (_, typed, owed, sent) => {
    expect(amountToSend(typed, owed)).toEqual(sent);
  });

  it.each([
    ['never typed, older API without totals', null, undefined],
    ['cleared', '', 10_000],
    ['negative', '-5', 10_000],
    ['words', 'ten', 10_000],
    ['an exponent', '1e3', 10_000],
    ['part of a cent', '10.005', 10_000],
    ['a comma', '1,250', 10_000],
    ['too large', '99999999999', 10_000],
  ])('is refused: %s', (_, typed, owed) => {
    const answer = amountToSend(typed, owed);
    expect(answer.problem).toBeTruthy();
    expect(answer.cents).toBeUndefined();
  });

  it('shows what is owed until something is typed', () => {
    expect(amountShown(null, 8_000)).toBe('80.00');
    expect(amountShown(null, 0)).toBe('0.00');
    expect(amountShown(null, undefined)).toBe('');
    expect(amountShown('', 8_000)).toBe('');
  });
});

describe('what a paid entry counts for', () => {
  it.each([
    [{ booked_amount_cents: 0, payment_amount_cents: 5_000 }, 0],
    [{ payment_amount_cents: 0 }, 0],
    [{ booked_amount_cents: 5_000 }, 5_000],
    [{ payment_amount_cents: null }, 30_000],
  ])('%o', (row, cents) => {
    expect(bookedCents(row, 30_000)).toBe(cents);
  });
});

describe('what the organizer is told', () => {
  it('names the amount the server saved, or that nothing changed', () => {
    expect(paidMessage('Team One', { booked_amount_cents: 12_550 })).toBe('Team One marked as paid: $125.50');
    expect(paidMessage('Team One', { payment_amount_cents: 0 })).toBe('Team One marked as paid: $0');
    expect(paidMessage('Team One', null)).toBe('Team One marked as paid');
    expect(paidMessage('Team One', { already_paid: true, booked_amount_cents: 5 })).toBe('Team One was already paid. Nothing was changed.');
  });

  it('reads the reason however the API words it', () => {
    expect(refusalReason({ error: 'No' }, 'x')).toBe('No');
    expect(refusalReason({ error: { message: 'No' } }, 'x')).toBe('No');
    expect(refusalReason({ errors: ['A', 'B'] }, 'x')).toBe('A, B');
    expect(refusalReason(null, 'x')).toBe('x');
  });
});
