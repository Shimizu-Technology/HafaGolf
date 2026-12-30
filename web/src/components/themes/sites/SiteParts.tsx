import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowRight, ArrowUpRight, Flag, Plus } from 'lucide-react';
import { api, type PricedSponsorTier, type StoryPhoto, type Tournament } from '../../../services/api';
import { resolvePublicImageUrl } from '../../../utils/branding';
import { withPreservedOrgParam } from '../../../utils/homepageConfig';
import { isDateTentative } from '../../../utils/tentativeDetails';
import { safeExternalUrl } from '../../../utils/publicLinks';
import type { ThemePackDefinition } from '../../../utils/themePacks';
import { getTournamentPublicStatus } from '../../../utils/tournamentStatus';
import { benefitsCountPlayers, formatCurrencyCents, fullFieldNote, readableFee, type LineFaqItem } from '../line/lineContent';
import {
  holesTaken,
  lineDateParts,
  sitePhase,
  siteStatusText,
  sponsorGroups,
  type ScheduleItem,
  type SiteAction,
  type SiteContact,
} from './siteModel';
import '../line/line.css';
import './site.css';

export { SiteBar, SiteFooter } from './SiteChrome';

/** Pieces the four templates arrange in their own order and dress in their own way. */

export type Ground = 'light' | 'tint' | 'dark';

export function SiteSection({ id, title, intro, ground = 'light', className = '', children }: {
  id: string;
  title?: ReactNode;
  intro?: ReactNode;
  ground?: Ground;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <section id={id} className={`st st--${ground} ${ground === 'dark' ? '' : 'line-on-paper'} ${className}`} aria-labelledby={title ? `${id}-title` : undefined}>
      <div className="st-in">
        {title && (
          <div className="st-head">
            <h2 id={`${id}-title`}>{title}</h2>
            {intro && <p>{intro}</p>}
          </div>
        )}
        {children}
      </div>
    </section>
  );
}

export function SiteButton({ action, variant }: { action: SiteAction; variant: 'accent' | 'brand' | 'ghost' | 'ghost-light' }) {
  const onThisPage = action.to.startsWith('#');
  const Arrow = onThisPage ? ArrowDown : ArrowRight;
  const inner = <><span>{action.label}</span><Arrow className="h-4 w-4 shrink-0" aria-hidden="true" /></>;
  const className = `line-btn line-btn--${variant}`;
  return onThisPage
    ? <a href={action.to} className={className}>{inner}</a>
    : <Link to={action.to} className={className}>{inner}</Link>;
}

export function SiteActions({ actions, onDark }: { actions: SiteAction[]; onDark: boolean }) {
  if (actions.length === 0) return null;
  return (
    <>
      {actions.map((action, index) => (
        <SiteButton
          key={action.to}
          action={action}
          variant={index === 0 ? (onDark ? 'accent' : 'brand') : onDark ? 'ghost-light' : 'ghost'}
        />
      ))}
    </>
  );
}

/** Tier data only feeds sections below the opening, so it waits for the browser to go idle. */
export function useSiteTiers(tournamentId: number | undefined, enabled: boolean): PricedSponsorTier[] {
  const [tiers, setTiers] = useState<PricedSponsorTier[]>([]);
  useEffect(() => {
    if (!enabled || tournamentId == null) return;
    let cancelled = false;
    const load = () => {
      api.getSponsorTiers(tournamentId)
        .then((res) => { if (!cancelled) setTiers(res.sponsor_tiers || []); })
        .catch(() => { if (!cancelled) setTiers([]); });
    };
    const idle = typeof window.requestIdleCallback === 'function';
    const handle = idle ? window.requestIdleCallback(load, { timeout: 1500 }) : window.setTimeout(load, 0);
    return () => {
      cancelled = true;
      if (idle) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
    };
  }, [enabled, tournamentId]);
  return tiers;
}

export function Schedule({ items }: { items: ScheduleItem[] }) {
  const timed = items.some((item) => item.time);
  return (
    <ol className="st-schedule" data-timed={timed || undefined}>
      {items.map((item, index) => (
        <li key={`${item.label}-${index}`}>
          {item.time && <span className="st-time">{item.time}</span>}
          <span className="st-what">{item.label}</span>
        </li>
      ))}
    </ol>
  );
}

function tierAvailability(tier: PricedSponsorTier): string {
  if (tier.sold_out) return 'Sold out';
  if (tier.remaining_quantity == null) return 'Open';
  return tier.max_quantity != null ? `${tier.remaining_quantity} of ${tier.max_quantity} left` : `${tier.remaining_quantity} left`;
}

/** An organizer's email and phone, ready to tap. */
export function ContactLinks({ contact }: { contact: SiteContact }) {
  return (
    <>
      {contact.email && <a className="line-inline-link" href={`mailto:${contact.email}`}>{contact.email}</a>}
      {contact.email && contact.phone && ' or '}
      {contact.phone && <a className="line-inline-link" href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`}>{contact.phone}</a>}
    </>
  );
}

/**
 * For someone the payment page has just sent back. The address alone can't show how it ended,
 * and anyone can open it, so this neither thanks nor says that nothing was charged.
 */
export function PaymentReturnNote({ result, kind, contact }: { result: string | null; kind: 'sponsor' | 'donate'; contact: SiteContact }) {
  if (result !== 'success' && result !== 'cancelled') return null;
  return (
    <div role="status" className="mb-10 max-w-2xl border-l-2 border-[color:var(--line-brand)] pl-4 text-lg">
      <p className="font-semibold">Back from paying?</p>
      <p className="mt-1">
        This page can’t tell whether a payment went through. Your card or bank account will show it.
        If you’re not sure, ask the organizer before you pay again.
        <span className="block"><ContactLinks contact={contact} /></span>
      </p>
      {kind === 'sponsor' && (
        <p className="mt-1">
          If you paid for a level with players, you add their names in the{' '}
          <Link className="line-inline-link" to="/sponsor-portal">Sponsor Portal</Link>.
        </p>
      )}
    </div>
  );
}

/** Said beside sponsor levels that come with players once the field is full, with a way to ask. */
export function FullFieldNote({ tournament, tiers, contact, className = 'st-tiers-note' }: {
  tournament: Tournament;
  tiers: PricedSponsorTier[];
  contact: SiteContact;
  className?: string;
}) {
  const canAsk = Boolean(contact.email || contact.phone);
  const note = fullFieldNote(tournament, tiers, canAsk);
  return note ? <p className={className}>{note}{canAsk && <> <ContactLinks contact={contact} /></>}</p> : null;
}

export function Tiers({ tiers, note }: { tiers: PricedSponsorTier[]; note?: ReactNode }) {
  return (
    <>
    {note}
    <ul className="st-tiers">
      {tiers.map((tier) => (
        <li key={tier.id} data-tier-key={tier.key} data-sold-out={tier.sold_out || undefined}>
          <h3>{tier.label}</h3>
          <p className="st-price">{formatCurrencyCents(tier.price_cents)}</p>
          <p className="st-tier-more">
            {[
              // Skipped when the organizer's own words already give the same count.
              tier.included_player_slots > 0 && !benefitsCountPlayers(tier) ? `${tier.included_player_slots} player ${tier.included_player_slots === 1 ? 'spot' : 'spots'}` : null,
              ...tier.benefits,
            ].filter(Boolean).join(', ') || tier.description}
          </p>
          <p className="st-left">{tierAvailability(tier)}</p>
        </li>
      ))}
    </ul>
    </>
  );
}

/** Every tee box, with the sponsored ones marked. When only the count is known, the boxes carry no numbers. */
export function HoleBoard({ tier, totalHoles, sponsors, onSale = true }: {
  tier: PricedSponsorTier | null;
  totalHoles?: number | null;
  sponsors: Map<number, string>;
  /** Off once holes can no longer be bought, so none is called open. */
  onSale?: boolean;
}) {
  const total = Math.min(36, Math.max(1, totalHoles || 18));
  const holeKnown = sponsors.size > 0;
  const taken = holeKnown ? 0 : holesTaken(tier, total);
  const open = Array.from({ length: total }, (_, index) => index + 1).filter((hole) => !(sponsors.get(hole) || hole <= taken || tier?.sold_out)).length;
  return (
    <>
    <ol className="st-holes" aria-label={taken > 0 && onSale ? `${total - taken} of ${total} holes open` : `${total} holes`} data-scorecard="holes" data-blank={open === total || undefined}>
      {Array.from({ length: total }, (_, index) => {
        const hole = index + 1;
        const sponsor = sponsors.get(hole);
        const isTaken = Boolean(sponsor) || index < taken || Boolean(tier?.sold_out);
        return (
          <li key={hole} data-taken={isTaken || undefined}>
            {taken > 0 ? <Flag className="h-6 w-6" aria-label={isTaken ? 'Taken' : 'Open'} /> : <b>{hole}</b>}
            {sponsor && <span>{sponsor}</span>}
          </li>
        );
      })}
    </ol>
    <p className="st-holes-key">
      {open < total && <span data-taken>Sponsored</span>}
      {onSale && open > 0 && <span>{open === total ? 'All open' : 'Open'}</span>}
    </p>
    </>
  );
}

export interface Way {
  key: 'play' | 'sponsor' | 'give' | 'raffle';
  title: string;
  text: string;
  action: SiteAction | null;
  note?: string;
}

export function Ways({ ways }: { ways: Way[] }) {
  return (
    <ul className="st-ways" data-count={ways.length}>
      {ways.map((way) => (
        <li key={way.key} data-way={way.key}>
          {way.action ? (
            <Link to={way.action.to}>
              <h3>{way.title}</h3>
              <p>{way.text}</p>
              <span className="st-go">{way.action.label}<ArrowRight className="h-5 w-5" aria-hidden="true" /></span>
            </Link>
          ) : (
            <div>
              <h3>{way.title}</h3>
              <p>{way.text}</p>
              {way.note && <span className="st-go">{way.note}</span>}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export function SponsorWall({ tournament, featuredOnly = false, skipHoles = false }: { tournament: Tournament; featuredOnly?: boolean; skipHoles?: boolean }) {
  const groups = sponsorGroups(tournament).filter((group) => !skipHoles || group.key !== 'hole');
  const shown = featuredOnly ? groups.slice(0, 1) : groups;
  return (
    <div className="st-wall" data-testid="sponsor-wall">
      {shown.map((group, rank) => (
        <div key={group.key} data-rank={Math.min(rank, 2)} data-tier-key={group.key}>
          <h3>{group.label}</h3>
          <ul>
            {group.sponsors.map((sponsor) => {
              const logo = resolvePublicImageUrl(sponsor.logo_url);
              const website = safeExternalUrl(sponsor.website_url);
              const course = tournament.course_configs && tournament.course_configs.length > 1
                ? tournament.course_configs.find((item) => item.key === sponsor.course_key)?.name
                : null;
              const inner = (
                <>
                  {logo && <img src={logo} alt="" loading="lazy" />}
                  <span className="st-wall-name">{sponsor.name}</span>
                  {sponsor.hole_number != null && <small>{course ? `${course}, ` : ''}Hole {sponsor.hole_number}</small>}
                </>
              );
              return (
                <li key={sponsor.id} data-has-logo={Boolean(logo) || undefined}>
                  {website ? (
                    <a href={website} target="_blank" rel="noopener noreferrer">{inner}<ArrowUpRight className="h-4 w-4" aria-hidden="true" /></a>
                  ) : <div>{inner}</div>}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function Questions({ items }: { items: LineFaqItem[] }) {
  return (
    <div className="st-faq">
      {items.map((item) => (
        <details key={item.question} className="line-faq">
          <summary>
            <span>{item.question}</span>
            <Plus className="line-faq__icon h-5 w-5 shrink-0" aria-hidden="true" />
          </summary>
          <p>{item.answer}</p>
        </details>
      ))}
    </div>
  );
}

/** A caption can end with who took or gave the picture: "The first tee, 2026. Photo: Sample Club". */
function splitCredit(caption?: string | null): { text: string; credit: string | null } {
  const [, text, credit] = caption?.trim().match(/^(.*?)\s*(Photo: .+)?$/s) ?? [];
  return { text: text || '', credit: credit || null };
}

export function StoryPhotos({ photos, wideUrl, wideAlt }: { photos: StoryPhoto[]; wideUrl?: string | null; wideAlt?: string }) {
  return (
    <div className="st-photos" data-count={photos.length + (wideUrl ? 1 : 0)}>
      {wideUrl && <figure className="st-photo-wide"><img src={wideUrl} alt={wideAlt || ''} loading="lazy" /></figure>}
      {photos.map((photo) => {
        const { text, credit } = splitCredit(photo.caption);
        return (
          <figure key={photo.url}>
            <img src={photo.url} alt={text} loading="lazy" />
            {(text || credit) && <figcaption>{text}{credit && <small>{credit}</small>}</figcaption>}
          </figure>
        );
      })}
    </div>
  );
}

export function EventList({ tournaments, search }: { tournaments: Tournament[]; search: string }) {
  return (
    <ul className="st-events">
      {tournaments.map((tournament) => {
        const date = lineDateParts(tournament.event_date);
        const status = getTournamentPublicStatus(tournament);
        const phase = sitePhase(tournament, status);
        const detail = [tournament.location_name, tournament.format_name, phase === 'finished' ? null : readableFee(tournament)].filter(Boolean);
        return (
          <li key={tournament.id} data-phase={phase}>
            <Link to={withPreservedOrgParam(`/${tournament.slug}`, search)}>
              <span className="st-event-date">
                {date ? <><span>{date.month}</span><b>{date.day}</b><span>{date.year}</span>{isDateTentative(tournament) && <span>Tentative</span>}</> : <span>{phase === 'finished' ? tournament.year : 'Date to come'}</span>}
              </span>
              <span className="st-event-text">
                <span className="st-event-status">{siteStatusText(tournament, status, phase)}</span>
                <h3>{tournament.name}</h3>
                {detail.length > 0 && <span>{detail.join(', ')}</span>}
              </span>
              <ArrowRight className="h-6 w-6 shrink-0" aria-hidden="true" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function SiteRoot({ pack, page, children }: { pack: ThemePackDefinition; page: string; children: ReactNode }) {
  return (
    <div data-line-skin={pack.line?.skin} data-theme-pack={pack.id} data-line-page={page} className="line-root st-root">
      {children}
    </div>
  );
}
