import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { SignUpTeams, type SignUpTeam } from './SignUpTeams';

const team: SignUpTeam = { id: 1, name: 'Sample Team', players: ['Player One', 'Player Two'], contact_email: null, registration_status: 'confirmed', payment_status: 'unpaid' };
const show = (teams: SignUpTeam[]) => renderToStaticMarkup(<MemoryRouter><SignUpTeams teams={teams} paymentsPath="/admin/events/spring-open/payments" /></MemoryRouter>);

describe('teams from the sign-up form on the event page', () => {
  it('lists each team, whether it paid, and where to take a payment', () => {
    const page = show([team, { ...team, id: 2, name: 'Player One', payment_status: 'paid' }]);
    expect(page).toContain('Teams from the sign-up form (2)');
    expect(page).toContain('Player One, Player Two');
    expect(page.match(/Not paid/g)).toHaveLength(1);
    expect(page).toContain('href="/admin/events/spring-open/payments"');
  });

  it('shows nothing when there are none, as with an older API', () => {
    expect(show([])).toBe('');
  });
});
