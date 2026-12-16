import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { Tournament } from '../../../services/api';
import { withPreservedOrgParam } from '../../../utils/homepageConfig';
import { getTournamentPublicStatus } from '../../../utils/tournamentStatus';
import { LineButton } from './LinePrimitives';
import { lineDateParts, readableFee } from './lineContent';

export function LineEventList({ tournaments, search }: { tournaments: Tournament[]; search: string }) {
  return tournaments.length === 0 ? (
    <p className="text-lg line-muted">No tournaments are listed right now. Check back soon.</p>
  ) : (
    <ul className="m-0 list-none border-t-2 border-[color:var(--line-brand)] p-0">
      {tournaments.map((tournament) => {
        const date = lineDateParts(tournament.event_date);
        const status = getTournamentPublicStatus(tournament);
        const detailHref = withPreservedOrgParam(`/${tournament.slug}`, search);
        const registerHref = withPreservedOrgParam(`/${tournament.slug}/register`, search);
        const meta = [tournament.format_name, readableFee(tournament), tournament.location_name].filter(Boolean);
        const isWaitlist = Boolean((tournament.at_capacity || tournament.public_at_capacity) && tournament.waitlist_enabled);
        return (
          <li
            key={tournament.id}
            className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-5 gap-y-4 border-b border-[color:var(--line-rule-strong)] py-7 sm:grid-cols-[6rem_minmax(0,1fr)_auto] sm:items-center sm:gap-x-8"
          >
            <div className="text-[color:var(--line-brand)]" aria-hidden={date ? undefined : true}>
              {date ? (
                <>
                  <span className="line-label block">{date.month}</span>
                  <span className="line-num block text-5xl leading-none sm:text-6xl">{date.day}</span>
                  <span className="line-num block text-sm line-muted">{date.year}</span>
                </>
              ) : (
                <span className="line-label block">Date TBA</span>
              )}
            </div>
            <div className="min-w-0">
              <p className="line-label m-0 text-[color:var(--line-brand)]">{status.label}</p>
              <h3 className="line-heading mt-1.5 text-3xl text-[color:var(--line-ink)] sm:text-4xl">
                <Link to={detailHref} className="hover:underline hover:decoration-1 hover:underline-offset-4">
                  {tournament.name}
                </Link>
              </h3>
              {meta.length > 0 && <p className="mt-2 text-base line-muted">{meta.join(' · ')}</p>}
            </div>
            <div className="col-span-2 flex flex-col gap-3 sm:col-span-1 sm:items-end">
              {tournament.can_register ? (
                <LineButton to={registerHref} variant="brand">
                  {isWaitlist ? 'Join Waitlist' : 'Register'}
                </LineButton>
              ) : null}
              <Link
                to={detailHref}
                className={`line-btn ${tournament.can_register ? 'line-btn--ghost' : 'line-btn--brand'}`}
                aria-label={`Event details: ${tournament.name}`}
              >
                <span>Event details</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
