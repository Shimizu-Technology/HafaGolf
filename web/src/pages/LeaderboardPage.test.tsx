// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LeaderboardPage } from './LeaderboardPage';

vi.mock('../components/OrganizationProvider', () => ({ useOrganization: () => ({ organization: { name: 'Sample Club', slug: 'sample' } }) }));

const board = (name: string) => ({
  tournament: { id: '7', name: 'Spring Open', format: 'scramble', total_holes: 18, total_par: 72 },
  scoring_type: 'team',
  last_updated: '2027-05-22T01:00:00Z',
  leaderboard: [{ position: 1, group_id: 1, name, team_name: name, golfers: [], total_strokes: 60, total_relative: -12, holes_completed: 18, thru: 18, display_score: '-12' }],
});

describe('LeaderboardPage', () => {
  let mount: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let status: string;
  let scores: ReturnType<typeof vi.fn<() => Promise<Response>>>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    mount = document.createElement('div');
    document.body.append(mount);
    root = createRoot(mount);
    status = 'in_progress';
    scores = vi.fn();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (
      url.endsWith('/scores/leaderboard') ? scores() : Response.json({ id: 7, slug: 'spring-open', name: 'Spring Open', status, features: { live_scoring: true } })
    )));
  });

  afterEach(() => {
    act(() => root.unmount());
    mount.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const open = () => act(async () => {
    root.render(<MemoryRouter initialEntries={['/spring-open/leaderboard']}><Routes><Route path="/:tournamentSlug/leaderboard" element={<LeaderboardPage />} /></Routes></MemoryRouter>);
    await vi.advanceTimersByTimeAsync(0);
  });
  const wait = () => act(async () => { await vi.advanceTimersByTimeAsync(61_000); });

  it('keeps trying until the final scores have loaded', async () => {
    status = 'completed';
    scores.mockResolvedValueOnce(new Response(null, { status: 500 })).mockResolvedValue(Response.json(board('Team Final')));
    await open();
    expect(mount.textContent).toContain('Leaderboard Unavailable');
    await wait();
    expect(mount.textContent).toContain('Team Final');
  });

  it('ignores an old answer that arrives after a newer one', async () => {
    let answerLate!: (response: Response) => void;
    scores.mockReturnValueOnce(new Promise((resolve) => { answerLate = resolve; })).mockImplementation(async () => Response.json(board('Team New')));
    await open();
    await wait();
    expect(mount.textContent).toContain('Team New');
    await act(async () => { answerLate(Response.json(board('Team Old'))); await vi.advanceTimersByTimeAsync(0); });
    expect(mount.textContent).toContain('Team New');
    expect(mount.textContent).not.toContain('Team Old');
  });
});
