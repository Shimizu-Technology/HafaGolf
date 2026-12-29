import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { Pause, Play, RefreshCw } from 'lucide-react';
import { useOrganization } from '../components/OrganizationProvider';
import { LineButton, LineFooter, LinePageHeader } from '../components/themes/line/LinePrimitives';
import { PublicMessage } from '../components/themes/sites/PublicMessage';
import { orgContact, siteNav } from '../components/themes/sites/siteModel';
import { siteLinks } from '../components/themes/sites/siteLinks';
import { brandingLogos, siteLogo } from '../components/themes/sites/siteLogo';
import { isEventDay } from '../components/themes/sites/siteModel';
import type { Tournament } from '../services/api';
import { useApplyBranding } from '../utils/branding';
import { getDefaultOrgSlug } from '../utils/tenant';

const API_URL = import.meta.env.VITE_API_URL;
const REFRESH_MS = 30000;

interface LeaderboardEntry {
  position: number;
  golfer_id?: number;
  group_id?: number;
  name?: string;
  team_name?: string;
  group_number?: number;
  total_strokes: number;
  total_relative: number;
  holes_completed: number;
  thru: number;
  display_score: string | null;
  golfers?: { id: number; name: string }[];
}

interface LeaderboardData {
  tournament: { id: string; name: string; format: string; total_holes: number; total_par: number };
  scoring_type: 'individual' | 'team';
  leaderboard: LeaderboardEntry[];
  last_updated: string;
}

const clock = (date: Date) => date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

export function LeaderboardPage() {
  const { tournamentSlug } = useParams<{ tournamentSlug: string }>();
  const { search } = useLocation();
  const { organization } = useOrganization();
  const orgSlug = organization?.slug || getDefaultOrgSlug();
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [data, setData] = useState<LeaderboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastRefresh, setLastRefresh] = useState<Date>(new Date());
  const branding = useApplyBranding(organization, tournament);

  // Requests are numbered so a slow answer never replaces a newer one.
  const asked = useRef(0);
  const shown = useRef(0);
  const fetchLeaderboard = useCallback(async (isManual = false) => {
    const request = ++asked.current;
    if (isManual) setRefreshing(true);
    try {
      const tournamentRes = await fetch(`${API_URL}/api/v1/organizations/${orgSlug}/tournaments/${tournamentSlug}`);
      if (!tournamentRes.ok) throw new Error('Tournament not found');
      const tournamentData = await tournamentRes.json();
      const found: Tournament = tournamentData.tournament ?? tournamentData;
      const leaderboardRes = await fetch(`${API_URL}/api/v1/tournaments/${found.id}/scores/leaderboard`);
      if (!leaderboardRes.ok) throw new Error('Failed to load leaderboard');
      const scores: LeaderboardData = await leaderboardRes.json();
      if (request < shown.current) return;
      shown.current = request;
      // The event goes in with its scores: a finished one stops the refresh, so it has to have them.
      setTournament(found);
      setData(scores);
      setLastRefresh(new Date());
      setError(null);
    } catch (err) {
      if (request < shown.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load leaderboard');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [orgSlug, tournamentSlug]);

  useEffect(() => {
    // Anything still on its way belongs to the page before this one.
    shown.current = asked.current + 1;
    fetchLeaderboard();
  }, [fetchLeaderboard]);

  const finished = tournament?.status === 'completed' || tournament?.status === 'archived';
  useEffect(() => {
    if (!autoRefresh || finished) return;
    const interval = setInterval(() => fetchLeaderboard(), REFRESH_MS);
    return () => clearInterval(interval);
  }, [autoRefresh, finished, fetchLeaderboard]);

  const links = siteLinks(orgSlug, tournamentSlug || '', search);

  if (loading) return <PublicMessage loading title="Loading the leaderboard" />;
  // A failed refresh keeps the last scores on screen.
  if (!data || !tournament) {
    return (
      <PublicMessage title="Leaderboard Unavailable" action={{ label: 'Back to the event', to: links.event }}>
        {error === 'Tournament not found' ? 'We could not find this tournament.' : 'The scores did not load. Please try again in a moment.'}
      </PublicMessage>
    );
  }

  const { scoring_type: scoringType, leaderboard } = data;
  const team = scoringType === 'team';
  const pack = branding.themePack;
  const logos = brandingLogos(branding);
  const logo = siteLogo(pack.id, logos.logoUrl, logos.reversedLogoUrl);
  const orgName = organization?.name || tournament.name;
  const nav = siteNav(tournament, links);
  const positions = leaderboard.map((entry) => entry.position);
  const place = (position: number) => positions.filter((item) => item === position).length > 1 ? `T${position}` : String(position);
  const subtitle = [
    leaderboard.length > 0 ? `${leaderboard.length} ${team ? (leaderboard.length === 1 ? 'team' : 'teams') : (leaderboard.length === 1 ? 'player' : 'players')}` : null,
    data.tournament.total_par ? `Par ${data.tournament.total_par}` : null,
  ].filter(Boolean).join(', ');

  return (
    <div className="line-root st-root" data-line-skin={pack.id} data-line-page="leaderboard">
      <LinePageHeader
        orgName={orgName}
        logoUrl={logo.url}
        logoOnPlate={logo.plate}
        homeTo={links.hub}
        links={nav}
        backTo={links.event}
        backLabel={tournament.name}
        title={finished ? 'Results' : 'Leaderboard'}
        subtitle={subtitle || undefined}
      />
      <main id="content" tabIndex={-1} className="st st--light line-on-paper st-board">
        <div className="st-in">
          <div className="st-board-bar">
            <p role="status">
              {error ? `Could not refresh. Scores from ${clock(lastRefresh)}.` : finished ? 'Final scores' : `Updated ${clock(lastRefresh)}`}
            </p>
            {!finished && (
              <div>
                <button type="button" onClick={() => setAutoRefresh(!autoRefresh)} aria-pressed={autoRefresh}>
                  {autoRefresh ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
                  {autoRefresh ? 'Pause updates' : 'Resume updates'}
                </button>
                <button type="button" onClick={() => fetchLeaderboard(true)} disabled={refreshing}>
                  <RefreshCw className={`h-4 w-4 ${refreshing ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
                  Refresh
                </button>
              </div>
            )}
          </div>
          {leaderboard.length === 0 ? (
            <div className="st-board-empty">
              <h2>No scores yet</h2>
              <p>{isEventDay(tournament) ? 'Scores show up here as groups turn them in.' : 'Scores show up here on the day of play.'}</p>
              <LineButton to={links.event} variant="brand">See the event</LineButton>
            </div>
          ) : (
            <table className="st-scores">
              <thead>
                <tr><th scope="col">Place</th><th scope="col">{team ? 'Team' : 'Player'}</th><th scope="col">Thru</th><th scope="col">Strokes</th><th scope="col">Score</th></tr>
              </thead>
              <tbody>
                {leaderboard.map((entry) => {
                  const done = entry.thru >= data.tournament.total_holes;
                  return (
                    <tr key={String(entry.golfer_id || entry.group_id || entry.position)} data-lead={entry.position === 1 || undefined}>
                      <td>{place(entry.position)}</td>
                      <th scope="row">
                        {team ? entry.team_name : entry.name}
                        {team && entry.golfers && entry.golfers.length > 0 && <small>{entry.golfers.map((golfer) => golfer.name).join(', ')}</small>}
                        <small className="st-scores-phone">{done ? 'Finished' : `Thru ${entry.thru}`}, {entry.total_strokes} strokes</small>
                      </th>
                      <td>{done ? 'F' : entry.thru}</td>
                      <td>{entry.total_strokes}</td>
                      <td data-under={entry.total_relative < 0 || undefined}>{entry.display_score || 'E'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </main>
      <LineFooter orgName={orgName} logoUrl={logo.url} logoOnPlate={logo.plate} homeTo={links.hub} links={nav} contact={orgContact(organization)} />
    </div>
  );
}
