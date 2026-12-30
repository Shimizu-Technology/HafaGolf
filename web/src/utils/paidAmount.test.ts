import { describe, expect, it } from 'vitest';
import { alreadyPaidMessage, amountShown, amountToSend, bookedCents, changedAmount, isCountedComp, paidMessage, refusalReason } from './paidAmount';

describe('the amount a window sends when an entry is marked paid', () => {
  it.each([
    ['never typed, total known', null, 8_000, { shown_amount_cents: 8_000 }],
    ['never typed, owes nothing', null, 0, { shown_amount_cents: 0 }],
    ['typed', '80', 10_000, { payment_amount_cents: 8_000, amount_typed: true }],
    ['typed with cents', ' 125.5 ', 10_000, { payment_amount_cents: 12_550, amount_typed: true }],
    ['typed the same as shown', '100.00', 10_000, { payment_amount_cents: 10_000, amount_typed: true }],
    ['typed zero', '0', 10_000, { payment_amount_cents: 0, amount_typed: true }],
    ['typed on an older API', '35', undefined, { payment_amount_cents: 3_500, amount_typed: true }],
  ])('%s', (_, typed, owed, sent) => {
    expect(amountToSend(typed, owed)).toEqual({ sent });
  });

  it.each([
    ['never typed, older API without totals', null, undefined],
    ['never typed, total kept from this reader', null, null],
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
    expect(answer.sent).toBeUndefined();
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

describe('which comps count', () => {
  const comp = { payment_method: 'comp', payment_status: 'paid', registration_status: 'confirmed' };
  it.each([
    [true, 'marked paid', comp],
    [true, 'on the waitlist', { ...comp, registration_status: 'waitlist' }],
    [false, 'cancelled', { ...comp, registration_status: 'cancelled' }],
    [false, 'not marked paid yet', { ...comp, payment_status: 'unpaid' }],
    [false, 'refunded by an older version', { ...comp, payment_status: 'refunded' }],
    [false, 'a sponsor’s', { ...comp, payment_type: 'sponsor' }],
  ])('%s: %s', (counts, _what, row) => expect(isCountedComp(row)).toBe(counts));
});

describe('what the organizer is told', () => {
  it('names the amount the server saved, or that nothing changed', () => {
    expect(paidMessage('Team One', { booked_amount_cents: 12_550 })).toBe('Team One marked as paid: $125.50');
    expect(paidMessage('Team One', { payment_amount_cents: 0 })).toBe('Team One marked as paid: $0');
    expect(paidMessage('Team One', null)).toBe('Team One marked as paid');
  });

  it('tells a second desk what is already on record', () => {
    const team = { display_team_name: 'Team One' };
    expect(alreadyPaidMessage({ ...team, booked_amount_cents: 10_000, payment_method: 'cash' }, 'Old Name')).toBe('Already paid: $100 cash is recorded for Team One. Check before taking more.');
    expect(alreadyPaidMessage({ ...team, payment_amount_cents: 8_050, payment_method: 'check' }, 'Old Name')).toBe('Already paid: $80.50 by check is recorded for Team One. Check before taking more.');
    expect(alreadyPaidMessage({ name: 'Player One', payment_amount_cents: 8_000, payment_method: 'online' }, 'Old Name')).toBe('Already paid: $80 online is recorded for Player One. Check before taking more.');
    expect(alreadyPaidMessage({ payment_amount_cents: 8_000, payment_method: 'other' }, 'Player One')).toBe('Already paid: $80 by another method is recorded for Player One. Check before taking more.');
    expect(alreadyPaidMessage({ ...team, payment_method: 'cash' }, 'Old Name')).toBe('Team One is already marked paid. Check with the organizer before taking more.');
    expect(alreadyPaidMessage({ ...team, payment_type: 'sponsor' }, 'Old Name')).toBe('Already paid: a sponsor covers Team One. Check before taking more.');
  });

  it('takes the new figure only from a refusal about the amount', () => {
    expect(changedAmount({ code: 'amount_changed', amount_due_cents: 0 })).toBe(0);
    expect(changedAmount({ code: 'amount_to_check' })).toBeNull();
    expect(changedAmount({ code: 'page_outdated', amount_due_cents: 5 })).toBeUndefined();
    expect(changedAmount(null)).toBeUndefined();
  });

  it('reads the reason however the API words it', () => {
    expect(refusalReason({ error: 'No' }, 'x')).toBe('No');
    expect(refusalReason({ error: { message: 'No' } }, 'x')).toBe('No');
    expect(refusalReason({ errors: ['A', 'B'] }, 'x')).toBe('A, B');
    expect(refusalReason(null, 'x')).toBe('x');
  });
});
