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

  async function amounts(golfers: object[]) {
    vi.spyOn(api, 'getGolfers').mockResolvedValue({ golfers } as never);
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
    return golfers.map((_, index) => [...mount.querySelectorAll('table')][0].querySelectorAll('tbody tr')[index].lastElementChild!.textContent!.trim());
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
});
