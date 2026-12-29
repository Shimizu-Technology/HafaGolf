import { useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { LineFooter, LinePageHeader } from '../line/LinePrimitives';
import { ScorecardFacts } from '../line/Scorecard';
import type { SiteAction, SiteContact } from './siteModel';

export interface RafflePrize {
  id: number;
  name: string;
  description: string | null;
  value_dollars: number;
  tier_display: string;
  image_url: string | null;
  sponsor_name: string | null;
  won: boolean;
  claimed: boolean;
  winner?: { name: string; ticket_number: string };
}

interface SiteRaffleProps {
  orgName: string;
  eventName: string;
  logo: { url?: string | null; plate: boolean };
  homeTo: string;
  backTo: string;
  links: SiteAction[];
  contact?: SiteContact;
  description?: string | null;
  /** Time left until the draw, already formatted, or null when no time is set. */
  countdown?: string | null;
  prizes: RafflePrize[];
  stats: { total_prizes: number; prizes_won: number; prizes_remaining: number; total_tickets_sold: number };
  stale?: boolean;
  onRefresh: () => void;
  ticketCheck: ReactNode;
}

const money = (value: number) => value.toLocaleString('en-US', {
  style: 'currency', currency: 'USD', minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
});

/** A list this long is worth searching. Shorter ones read faster without controls. */
const SEARCH_FROM = 10;

function PrizePhoto({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? null : <img src={url} alt="" loading="lazy" onError={() => setFailed(true)} />;
}

function PrizeRow({ prize }: { prize: RafflePrize }) {
  return (
    <li data-won={prize.won || undefined}>
      {prize.image_url && <PrizePhoto key={prize.image_url} url={prize.image_url} />}
      <div className="st-prize">
        <p className="st-prize-tier">{prize.tier_display}</p>
        <h3>{prize.name}</h3>
        {prize.description && <p>{prize.description}</p>}
        {prize.sponsor_name && <p>Sponsored by {prize.sponsor_name}</p>}
        {prize.won && prize.winner && (
          <p className="st-prize-winner">
            Won by <b>{prize.winner.name}</b>, <span className="whitespace-nowrap">ticket {prize.winner.ticket_number}</span>{prize.claimed ? ' (claimed)' : ''}
          </p>
        )}
      </div>
      {prize.value_dollars > 0 && (
        <p className="st-prize-value"><b>{money(prize.value_dollars)}</b><span> value</span></p>
      )}
    </li>
  );
}

/** The public raffle page. Drawing, TV and operator screens stay in RaffleBoardPage. */
export function SiteRaffle({
  orgName, eventName, logo, homeTo, backTo, links, contact, description, countdown, prizes, stats, stale, onRefresh, ticketCheck,
}: SiteRaffleProps) {
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const shown = term
    ? prizes.filter((prize) => [prize.name, prize.description, prize.sponsor_name, prize.tier_display, prize.winner?.name]
      .some((text) => text?.toLowerCase().includes(term)))
    : prizes;
  const groups = [
    { title: 'Still to be won', items: shown.filter((prize) => !prize.won) },
    { title: stats.total_prizes > 0 && stats.prizes_remaining === 0 ? 'Winners' : 'Won so far', items: shown.filter((prize) => prize.won) },
  ].filter((group) => group.items.length > 0);

  return (
    <>
      <LinePageHeader
        orgName={orgName}
        logoUrl={logo.url}
        logoOnPlate={logo.plate}
        homeTo={homeTo}
        links={links}
        backTo={backTo}
        backLabel={eventName}
        title="Raffle"
        subtitle={description || undefined}
      >
        {countdown && <p className="st-raffle-clock">{countdown === 'Drawing now!' ? 'Drawing now' : <>Drawing in <b>{countdown}</b></>}</p>}
        <ScorecardFacts facts={[
          { label: 'Prizes', value: String(stats.total_prizes) },
          { label: 'Won', value: String(stats.prizes_won) },
          { label: 'Remaining', value: String(stats.prizes_remaining) },
          { label: 'Tickets sold', value: stats.total_tickets_sold.toLocaleString('en-US') },
        ]} />
      </LinePageHeader>
      <main id="content" tabIndex={-1} className="st st--light line-on-paper st-raffle-main">
        <div className="st-in">
          {ticketCheck}
          {(prizes.length >= SEARCH_FROM || query) && (
            <input
              type="search"
              className="line-input st-prize-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find a prize or sponsor"
              aria-label="Search prizes or sponsors"
            />
          )}
          {prizes.length === 0 && (
            <div className="st-board-empty">
              <h2>No prizes listed yet</h2>
              <p>Prizes show up here once the organizer adds them.</p>
            </div>
          )}
          {prizes.length > 0 && shown.length === 0 && <p className="st-board-empty">No prizes match “{query.trim()}”.</p>}
          {groups.map((group) => (
            <section key={group.title} className="st-prize-group">
              <h2>{group.title}</h2>
              <ul className="st-prizes">{group.items.map((prize) => <PrizeRow key={prize.id} prize={prize} />)}</ul>
            </section>
          ))}
          <div className="st-board-bar">
            <p role={stale ? 'status' : undefined}>
              {stale ? 'Could not refresh. Showing the last results.' : stats.total_prizes > 0 && stats.prizes_remaining === 0 ? 'Every prize has been drawn.' : 'New winners show up here by themselves.'}
            </p>
            <button type="button" onClick={onRefresh}><RefreshCw className="h-4 w-4" aria-hidden="true" />Refresh</button>
          </div>
        </div>
      </main>
      <LineFooter orgName={orgName} logoUrl={logo.url} logoOnPlate={logo.plate} homeTo={homeTo} links={links} contact={contact} />
    </>
  );
}
