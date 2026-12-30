// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../services/api';
import { ReportsPage } from './ReportsPage';

const mocks = vi.hoisted(() => {
  const event = { id: 21, slug: 'spring-open', name: 'Spring Open' };
  return { tournament: { activeTournament: event, tournaments: [event], isLoading: false } };
});
vi.mock('../contexts', () => ({ useTournament: () => mocks.tournament }));
vi.mock('../hooks/useGolferChannel', () => ({ useGolferChannel: () => ({ isConnected: false }) }));

const golfer = { partner_name: null, email: '', phone: '', registration_status: 'confirmed', payment_status: 'paid', payment_type: 'pay_on_day' };

describe('the paid list in Reports', () => {
  let root: ReturnType<typeof createRoot>;
  let mount: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    mount = document.createElement('div');
    document.body.append(mount);
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    mount.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function amounts(golfers: object[], teams: object[] = []) {
    vi.spyOn(api, 'getGolfers').mockResolvedValue({ golfers } as never);
    vi.spyOn(api, 'getTournamentRegistrations').mockResolvedValue({ registrations: teams } as never);
    vi.spyOn(api, 'getGroups').mockResolvedValue([]);
    vi.spyOn(api, 'getGolferStats').mockResolvedValue({} as never);
    vi.spyOn(api, 'getPaymentReport').mockResolvedValue(null as never);
    await act(async () => root.render(
      <MemoryRouter initialEntries={['/admin/events/spring-open/reports']}>
        <Routes><Route path="/admin/events/:tournamentSlug/reports" element={<ReportsPage />} /></Routes>
      </MemoryRouter>,
    ));
    const tab = [...mount.querySelectorAll('button')].find((button) => /^payment summary/i.test(button.textContent?.trim() ?? ''));
    await act(async () => tab!.click());
    return [...golfers, ...teams.filter((team) => !('golfer_id' in team))].map((_, index) => [...mount.querySelectorAll('table')][0].querySelectorAll('tbody tr')[index].lastElementChild!.textContent!.trim());
  }

  it('leaves an unknown amount as a dash while an older API answers, and never says $0.00', async () => {
    expect(await amounts([
      { ...golfer, id: 1, name: 'No amount', payment_amount_cents: null },
      { ...golfer, id: 2, name: 'Saved amount', payment_amount_cents: 8_000 },
    ])).toEqual(['-', '$80.00']);
    expect(mount.textContent).not.toContain('No amount$0.00');
  });

  it('shows the booked amount from the new API, zero included', async () => {
    expect(await amounts([
      { ...golfer, id: 1, name: 'Older payment', payment_amount_cents: null, booked_amount_cents: 10_000 },
      { ...golfer, id: 2, name: 'Free', payment_amount_cents: 0, booked_amount_cents: 0 },
    ])).toEqual(['$100.00', '$0.00']);
  });

  it('lists teams from the sign-up form too, and an imported team only as its golfer', async () => {
    const team = {
      id: 1, display_team_name: 'Sample Team', team_members: [{ name: 'Player Two' }, { name: 'Player Three' }], contact_email: 'team@example.test',
      registration_status: 'confirmed', payment_status: 'paid', payment_type: 'pay_on_day', booked_amount_cents: 20_000,
    };
    expect(await amounts(
      [{ ...golfer, id: 1, name: 'Player One', booked_amount_cents: 10_000 }],
      [team, { ...team, id: 2, golfer_id: 1, display_team_name: 'Imported Team' }],
    )).toEqual(['$100.00', '$200.00']);
    expect(mount.textContent).toContain('Player Two, Player Three');
    expect(mount.textContent).not.toContain('Imported Team');
  });

  describe('when the numbers can’t be trusted', () => {
    const report = { summary: { registration_paid_count: 1, registration_revenue_cents: 8_000, raffle_revenue_cents: 0, total_revenue_cents: 8_000 }, raffle_sales: [], raffle_sale_groups: [], sponsored_registrations: [], registration_payments: [], combined_ledger: [] };
    const comp = { ...golfer, id: 1, name: 'Free Player', payment_method: 'comp', booked_amount_cents: 15_000 };
    const exportButton = () => mount.querySelector<HTMLButtonElement>('button[title^="Export"]')!;

    async function openPayments(golfers: object[], answer: () => Promise<never>) {
      vi.spyOn(api, 'getGolfers').mockResolvedValue({ golfers } as never);
      vi.spyOn(api, 'getTournamentRegistrations').mockResolvedValue({ registrations: [] } as never);
      vi.spyOn(api, 'getGroups').mockResolvedValue([]);
      vi.spyOn(api, 'getGolferStats').mockResolvedValue({} as never);
      vi.spyOn(api, 'getPaymentReport').mockImplementation(answer);
      await act(async () => root.render(
        <MemoryRouter initialEntries={['/admin/events/spring-open/reports']}>
          <Routes><Route path="/admin/events/:tournamentSlug/reports" element={<ReportsPage />} /></Routes>
        </MemoryRouter>,
      ));
      await act(async () => [...mount.querySelectorAll('button')].find((b) => /^payment summary/i.test(b.textContent?.trim() ?? ''))!.click());
    }

    it('says the payment totals are missing instead of $0, keeps the lists, exports nothing, and can try again', async () => {
      let works = false;
      await openPayments([{ ...golfer, id: 1, name: 'Player One', booked_amount_cents: 8_000 }], async () => {
        if (!works) throw new Error('unreachable');
        return report as never;
      });
      expect(mount.textContent).toContain('We couldn’t load: payment totals.');
      expect(mount.textContent).toContain('Total CollectedNot ready');
      expect(mount.textContent).toContain('Player One');
      expect(exportButton().disabled).toBe(true);
      works = true;
      await act(async () => [...mount.querySelectorAll('button')].find((b) => b.textContent === 'Try again')!.click());
      expect(mount.textContent).toContain('Total Collected$80');
      expect(exportButton().disabled).toBe(false);
    });

    it('shows no totals while an older server still counts comps as money', async () => {
      await openPayments([comp], async () => report as never);
      expect(mount.textContent).toContain('Registration RevenueNot ready');
      expect(mount.textContent).toContain('The system is being updated');
      expect(exportButton().disabled).toBe(true);
    });

    it('reads every page of golfers and teams', async () => {
      const read = vi.spyOn(api, 'getGolfers');
      const teams = vi.spyOn(api, 'getTournamentRegistrations');
      await openPayments([], async () => report as never);
      read.mockImplementation(async (params) => ({ golfers: [{ ...golfer, id: params!.page, name: `Player ${params!.page}` }], meta: { total_pages: 2 } }) as never);
      teams.mockImplementation(async (_id, params) => ({ registrations: [{ ...golfer, id: params!.page, display_team_name: `Team ${params!.page}`, team_members: [] }], meta: { total_pages: 2 } }) as never);
      await act(async () => mount.querySelector<HTMLButtonElement>('button[title="Refresh"], button[title^="Refresh"]')!.click());
      for (const name of ['Player 1', 'Player 2', 'Team 1', 'Team 2']) expect(mount.textContent).toContain(name);
    });
  });
});
