import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { SignUpTeams, type SignUpTeam } from './SignUpTeams';

const team: SignUpTeam = { id: 1, name: 'Sample Team', players: ['Player One', 'Player Two'], contact_email: null, registration_status: 'confirmed', payment_status: 'unpaid' };
const show = (teams: SignUpTeam[], canLeave = true) => renderToStaticMarkup(<MemoryRouter><SignUpTeams teams={teams} paymentsPath="/admin/events/spring-open/payments" busy={null} canLeave={canLeave} onLeave={() => {}} /></MemoryRouter>);

describe('teams from the sign-up form on the event page', () => {
  it('lists each team, whether it paid, and where to take a payment', () => {
    const page = show([team, { ...team, id: 2, name: 'Player One', payment_status: 'paid' }]);
    expect(page).toContain('Teams from the sign-up form (2)');
    expect(page).toContain('Player One, Player Two');
    expect(page.match(/Not paid/g)).toHaveLength(1);
    expect(page).toContain('href="/admin/events/spring-open/payments"');
  });

  it.each([
    ['not paid', { payment_status: 'unpaid' }, ['Cancel registration'], 'Not paid'],
    ['paid by hand', { payment_status: 'paid', booked_amount_cents: 20_000, card_charged: false }, ['Refund', 'Cancel registration'], 'Paid'],
    ['paid by card', { payment_status: 'paid', booked_amount_cents: 20_000, card_charged: true }, ['Cancel registration'], 'Paid by card. Refund it in Stripe.'],
    ['paid, says an older API', { payment_status: 'paid', booked_amount_cents: 20_000 }, ['Cancel registration'], 'Paid'],
    ['a comp', { payment_status: 'paid', payment_method: 'comp', booked_amount_cents: 0, card_charged: false }, ['Cancel registration'], 'Paid'],
    ['paid and cancelled', { payment_status: 'paid', booked_amount_cents: 20_000, card_charged: false, registration_status: 'cancelled' }, ['Refund'], 'Not refunded'],
    ['partly refunded', { payment_status: 'paid', booked_amount_cents: 20_000, refund_amount_cents: 5_000, card_charged: false }, ['Refund', 'Cancel registration'], 'Partly refunded: $50 of $200'],
    ['partly refunded and cancelled', { payment_status: 'paid', booked_amount_cents: 20_000, refund_amount_cents: 5_050, card_charged: false, registration_status: 'cancelled' }, ['Refund'], 'Partly refunded: $50.50 of $200'],
    ['refunded', { payment_status: 'refunded', booked_amount_cents: 20_000, card_charged: false, registration_status: 'cancelled' }, [], 'Refunded'],
  ])('offers what can be done with a team that is %s', (_, details, buttons, words) => {
    const page = show([{ ...team, ...details }]);
    expect([...page.matchAll(/aria-label="([^:]+): Sample Team"/g)].map(([, label]) => label)).toEqual(buttons);
    expect(page).toContain(words);
  });

  it('offers nothing to someone the server would refuse, and still says what was paid', () => {
    const page = show([{ ...team, payment_status: 'paid', booked_amount_cents: 20_000, card_charged: false }, { ...team, id: 2, payment_status: 'paid', booked_amount_cents: 20_000, card_charged: true }], false);
    expect(page).not.toContain('<button');
    expect(page).toContain('Paid');
    expect(page).toContain('Take a payment');
  });

  it('shows nothing when there are none, as with an older API', () => {
    expect(show([])).toBe('');
  });
});
