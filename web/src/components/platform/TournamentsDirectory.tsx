import { useEffect, useState } from 'react';
import { ArrowUpRight, Trophy } from 'lucide-react';
import { eventDateText, isPriceTentative } from '../../utils/tentativeDetails';
import { formatRegistrationOpensLabel } from '../../utils/tournamentStatus';

export interface DirectoryOrganization {
  name: string;
  slug: string;
  primary_color: string | null;
  logo_url: string | null;
  primary_host: string;
}

export interface DirectoryTournament {
  slug: string;
  name: string;
  edition: string | null;
  year: number;
  status: string;
  event_date: string | null;
  tentative_date?: boolean;
  location_name: string | null;
  format_name: string | null;
  tournament_format: string | null;
  team_size: number | null;
  entry_fee_display: string | null;
  tentative_price?: boolean;
  registration_open: boolean;
  registration_opens_at?: string | null;
  can_register: boolean;
  availability: 'open' | 'waitlist' | 'full' | 'in_progress' | 'coming_soon' | 'closed' | 'completed';
  public_url: string | null;
  register_url: string | null;
  leaderboard_url: string | null;
  organization: DirectoryOrganization;
}

export interface DirectoryResponse {
  upcoming: DirectoryTournament[];
  past: DirectoryTournament[];
  updated_at?: string;
}

const VALID_HTTP_URL = /^https?:\/\//i;
const FETCH_TIMEOUT_MS = 6000;

function safeExternalUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  return VALID_HTTP_URL.test(trimmed) ? trimmed : null;
}

function statusLabel(item: DirectoryTournament): string {
  switch (item.availability) {
    case 'in_progress': return 'Tournament Day';
    case 'open': return 'Registration Open';
    case 'waitlist': return 'Waitlist Open';
    case 'coming_soon':
      return item.registration_opens_at
        ? formatRegistrationOpensLabel(item.registration_opens_at)
        : 'Not open yet';
    case 'full': return 'Field Full';
    case 'completed': return 'Completed';
    default: return 'Registration Closed';
  }
}

function formatSummary(item: DirectoryTournament): string | null {
  if (item.format_name) return item.format_name;
  const parts: string[] = [];
  if (item.team_size && item.team_size > 1) parts.push(`${item.team_size}-Person`);
  if (item.tournament_format) {
    parts.push(
      item.tournament_format
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase())
    );
  }
  return parts.length > 0 ? parts.join(' ') : null;
}

export function TournamentsDirectory({
  onHasTournamentsChange,
}: {
  onHasTournamentsChange?: (hasAny: boolean) => void;
}) {
  const [data, setData] = useState<DirectoryResponse | null>(null);
  const [view, setView] = useState<'upcoming' | 'past'>('upcoming');

  useEffect(() => {
    const apiUrl = import.meta.env.VITE_API_URL;
    if (!apiUrl || typeof fetch !== 'function') {
      onHasTournamentsChange?.(false);
      return;
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    fetch(`${apiUrl}/api/v1/directory/tournaments`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: DirectoryResponse | null) => {
        if (!payload || !Array.isArray(payload.upcoming) || !Array.isArray(payload.past)) {
          onHasTournamentsChange?.(false);
          return;
        }
        const hasAny = payload.upcoming.length > 0 || payload.past.length > 0;
        onHasTournamentsChange?.(hasAny);
        if (!hasAny) return;
        setData(payload);
        if (payload.upcoming.length === 0 && payload.past.length > 0) {
          setView('past');
        }
      })
      .catch(() => {
        // Silently degrade if the backend is paused or unreachable so the homepage stays clean.
        onHasTournamentsChange?.(false);
      })
      .finally(() => {
        window.clearTimeout(timeout);
      });

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [onHasTournamentsChange]);

  if (!data) return null;

  const hasUpcoming = data.upcoming.length > 0;
  const hasPast = data.past.length > 0;
  if (!hasUpcoming && !hasPast) return null;

  const activeView = view === 'upcoming' && !hasUpcoming ? 'past' : view === 'past' && !hasPast ? 'upcoming' : view;
  const items = activeView === 'upcoming' ? data.upcoming : data.past;

  return (
    <section id="tournaments" className="ph-directory" aria-labelledby="ph-directory-heading">
      <div className="ph-wrap">
        <div className="ph-directory-heading">
          <div>
            <p className="ph-label">Tournament directory</p>
            <h2 id="ph-directory-heading" className="ph-section-title ph-display">
              {activeView === 'upcoming' ? 'Active and upcoming tournaments' : 'Recent tournaments'}
            </h2>
          </div>
          {hasUpcoming && hasPast && (
            <div role="group" aria-label="Filter tournaments" className="ph-filter">
              <button type="button" aria-pressed={activeView === 'upcoming'} onClick={() => setView('upcoming')}>
                Active & Upcoming ({data.upcoming.length})
              </button>
              <button type="button" aria-pressed={activeView === 'past'} onClick={() => setView('past')}>
                Past ({data.past.length})
              </button>
            </div>
          )}
        </div>

        <ul className="ph-event-list">
          {items.map((item) => {
            const logoUrl = safeExternalUrl(item.organization.logo_url);
            const publicUrl = safeExternalUrl(item.public_url);
            const registerUrl = safeExternalUrl(item.register_url);
            const leaderboardUrl = safeExternalUrl(item.leaderboard_url);
            const fee = item.entry_fee_display && isPriceTentative(item) ? `${item.entry_fee_display} (tentative)` : item.entry_fee_display;
            const formatAndFee = [formatSummary(item), fee].filter(Boolean).join(' · ');

            return (
              <li key={`${item.organization.slug}-${item.slug}`} className="ph-event-row">
                <div className="ph-event-date ph-display">
                  {item.event_date && <time dateTime={item.event_date}>{eventDateText(item)}</time>}
                </div>
                <div>
                  <p className="ph-event-organization ph-label">
                    {logoUrl && <img src={logoUrl} alt="" width="30" height="24" loading="lazy" />}
                    {item.organization.name}
                  </p>
                  <h3 className="ph-display">{item.name}</h3>
                  <dl>
                    {item.edition && <div><dt className="sr-only">Edition</dt><dd>{item.edition}</dd></div>}
                    {item.location_name && <div><dt className="sr-only">Course</dt><dd>{item.location_name}</dd></div>}
                    {formatAndFee && <div><dt className="sr-only">Format and entry fee</dt><dd>{formatAndFee}</dd></div>}
                  </dl>
                </div>
                <div className="ph-event-status-group">
                  <p className="ph-event-status ph-label">{statusLabel(item)}</p>
                  {(publicUrl || registerUrl || leaderboardUrl) && (
                    <div className="ph-row-actions">
                      {registerUrl && (
                        <a href={registerUrl}>
                          {item.availability === 'waitlist' ? 'Join Waitlist' : 'Register'}
                          <ArrowUpRight aria-hidden="true" size={15} />
                        </a>
                      )}
                      {publicUrl && (
                        <a href={publicUrl}>
                          {registerUrl ? 'Details' : 'View Event'}
                          <ArrowUpRight aria-hidden="true" size={15} />
                        </a>
                      )}
                      {leaderboardUrl && (
                        <a href={leaderboardUrl} aria-label={`View leaderboard for ${item.name}`}>
                          <Trophy aria-hidden="true" size={15} /> Scores
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
