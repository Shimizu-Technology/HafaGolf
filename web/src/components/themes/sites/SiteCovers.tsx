import { Fragment, type CSSProperties, type ReactNode } from 'react';
import type { ThemePackId } from '../../../utils/themePacks';
import type { ScorecardFact } from '../line/Scorecard';
import { BOARD_GREENS, FLAG_CUP, YARDAGE_HOLE } from './courseMap';
import { longestWord, splitHonoree, titleStep, type LineDateParts, type SiteProgress } from './siteModel';
import './siteFonts.css';
import './covers.css';

/**
 * The four openings, one idea each:
 *   default-clean    the yardage book: one hole, drawn to scale, carrying the day's facts
 *   charity-bright   the flag: the date flying on a green over the sea
 *   memorial-formal  the program: the honoree's name at first light
 *   crest-classic    the shotgun start: 18 flags, all up at once
 *
 * They take plain data and size themselves to their container, so the event page
 * and the platform home's phone show the same component.
 */

export interface SiteCoverProps {
  title: string;
  orgName: string;
  logoUrl?: string | null;
  edition?: string | null;
  statusText?: string | null;
  /** True on the day itself. */
  today?: boolean;
  date?: LineDateParts | null;
  venue?: string | null;
  address?: string | null;
  lead?: string | null;
  /** The one event on an organization's front page, when its name isn't the title. */
  eventName?: string | null;
  /** The format and the price in one line, for the first screen. */
  terms?: string | null;
  facts: ScorecardFact[];
  progress?: SiteProgress | null;
  /** A supplied name lockup (for example a memorial banner) shown in place of the set name. */
  lockupUrl?: string | null;
  /** The client's own course photo. It replaces the drawing and everything pinned to it. */
  coursePhotoUrl?: string | null;
  /** Holes with a sponsor, while the rest are for sale. Null when that isn't known or isn't on offer. */
  sponsoredHoles?: Set<number> | null;
  /** Sponsorships are being sold, so the whole course shows from the first paint. */
  holesOnOffer?: boolean;
  /** Words only: no drawing and no photo. */
  plain?: boolean;
  bar: ReactNode;
  actions?: ReactNode;
  /** `p` when the opening is a preview inside another page. */
  as?: 'h1' | 'p';
}

/** Keeps a short hyphenated word ("Tee-Off") on one line. */
const Words = ({ text }: { text: string }) => (
  <>{text.split(/(\s+)/).map((word, index) => (/\w-\w/.test(word) && word.length <= 13 ? <span key={index} className="whitespace-nowrap">{word}</span> : word))}</>
);

/** Names such as Håfa need room above the letters. */
const hasMarks = (title: string) => (/[\u00c0-\u024f]/.test(title) ? true : undefined);

/** Sets the title small enough for its longest word. */
const wordVar = (title: string, capitals = false) => ({ '--word': longestWord(title, capitals) }) as CSSProperties;

const Status = ({ text }: { text?: string | null }) =>
  text ? (
    <p className="sc-status" data-status-pill>
      <span aria-hidden="true" />
      {text}
    </p>
  ) : null;

export function CoverProgress({ progress }: { progress?: SiteProgress | null }) {
  if (!progress) return null;
  return (
    <div className="sc-progress">
      <p>{progress.label}</p>
      <div role="meter" aria-label="Registration progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent}>
        <span style={{ transform: `scaleX(${progress.percent / 100})` }} />
      </div>
    </div>
  );
}

/** Our drawing is never passed off as the client's course. */
export const COURSE_NOTE = 'Illustration, not the actual course';

const photoProps = (url?: string | null) => (url ? { 'data-photo': true, style: { '--sc-photo': `url("${url.replace(/["\\\n]/g, encodeURIComponent)}")` } as CSSProperties } : {});

const plainProps = (plain?: boolean) => (plain ? { 'data-plain': true } : {});

const fact = (facts: ScorecardFact[], label: string) => facts.find((item) => item.label === label);
/** The day and the place, one line each on a phone and side by side on a wide screen. */
const WhenWhere = ({ date, venue, address }: Pick<SiteCoverProps, 'date' | 'venue' | 'address'>) =>
  date || venue || address ? (
    <p className="sc-when">
      {date && <span>{date.long}</span>} {venue && <span>{venue}</span>} {address && <span>{address}</span>}
    </p>
  ) : null;

/** `below`: the figures under the opening say the same, so a wide screen shows only those. */
const Terms = ({ text, below }: { text?: string | null; below?: boolean }) => (text ? (
  <p className="sc-when sc-terms" data-below={below || undefined}>
    {text.split(', ').map((part, index, all) => <Fragment key={part}><span>{part}{index < all.length - 1 ? ',' : ''}</span> </Fragment>)}
  </p>
) : null);
const EventName = ({ text }: { text?: string | null }) => (text ? <p className="sc-event">{text}</p> : null);

function YardageCover({ title, edition, statusText, today, date, venue, address, lead, eventName, terms, facts, progress, coursePhotoUrl, plain, bar, actions, as: Heading = 'h1' }: SiteCoverProps) {
  const drawn = !coursePhotoUrl && !plain;
  const start = fact(facts, 'Start');
  const format = fact(facts, 'Format');
  const entry = fact(facts, 'Entry');
  const callouts: { fact: ScorecardFact; spot: 'tee' | 'turn' | 'green' }[] = [];
  if (start) callouts.push({ fact: start, spot: 'tee' });
  if (format) callouts.push({ fact: format, spot: 'turn' });
  if (entry) callouts.push({ fact: entry, spot: 'green' });
  return (
    <header className="sc sc--yardage" data-hero-variant="yardage" {...photoProps(coursePhotoUrl)} {...plainProps(plain)}>
      <div className="sc-in">
        {bar}
        <div className="sc-text">
          <Status text={statusText} />
          <Heading className="sc-title" data-step={titleStep(title)} data-marks={hasMarks(title)} style={wordVar(title)}><Words text={title} /></Heading>
          {edition && <p className="sc-edition">{edition}</p>}
          <EventName text={eventName} />
          <WhenWhere date={date} venue={venue} address={address} />
          <Terms text={terms} below={facts.length > 0 && !today} />
          {lead && <p className="sc-lead">{lead}</p>}
          {actions && <div className="sc-actions">{actions}</div>}
          <CoverProgress progress={progress} />
        </div>
        <figure className="sc-plan">
          <div className="sc-plan-art">
            {drawn && (
              <>
                <svg viewBox="0 0 100 129.6" aria-hidden="true">
                  <path d={YARDAGE_HOLE.flight} pathLength={1} className="sc-flight" />
                </svg>
                <span aria-hidden="true" className="sc-ball" style={{ left: `${YARDAGE_HOLE.tee[0]}%`, top: `${YARDAGE_HOLE.tee[1]}%` }} />
                <span aria-hidden="true" className="sc-pin" style={{ left: `${YARDAGE_HOLE.green[0]}%`, top: `${YARDAGE_HOLE.green[1]}%` }} />
              </>
            )}
            <dl className="sc-callouts">
              {callouts.map(({ fact: item, spot }) => (
                <div key={spot} data-spot={spot} style={{ '--x': `${YARDAGE_HOLE[spot][0]}%`, '--y': `${YARDAGE_HOLE[spot][1]}%` } as CSSProperties}>
                  <dt>{item.label}</dt>
                  <dd>{item.value}</dd>
                  {item.detail && <dd className="sc-callout-detail">{item.detail}</dd>}
                </div>
              ))}
            </dl>
          </div>
          {drawn && <figcaption>{COURSE_NOTE}</figcaption>}
        </figure>
      </div>
    </header>
  );
}

function FlagCover({ title, orgName, edition, statusText, today, date, venue, address, lead, eventName, terms, progress, coursePhotoUrl, plain, bar, actions, as: Heading = 'h1' }: SiteCoverProps) {
  return (
    <header className="sc sc--flag" data-hero-variant="flag" {...photoProps(coursePhotoUrl)} {...plainProps(plain)}>
      {!plain && <div className="sc-sea" aria-hidden="true">
        <div className="sc-sea-art">
          <div className="sc-flag" style={{ '--tx': `${FLAG_CUP.tall[0]}%`, '--ty': `${FLAG_CUP.tall[1]}%`, '--wx': `${FLAG_CUP.wide[0]}%`, '--wy': `${FLAG_CUP.wide[1]}%` } as CSSProperties}>
            <span className="sc-flag-shadow" />
            <span className="sc-flag-pole" />
            <div className="sc-flag-cloth">
              <svg viewBox="0 0 200 128" preserveAspectRatio="none">
                <path d="M0 4C34-6 62 14 100 6s64-8 100 2v112c-36-10-62-8-100 0S34 114 0 124Z" />
                <path className="sc-flag-fold" d="M58 8c18 4 28 2 42-2v116c-14 4-24 6-42 2ZM150 1c18 0 34 2 50 7v112c-16-5-32-7-50-7Z" />
              </svg>
              {today ? (
                <p><strong>Today</strong></p>
              ) : date && !date.tentative ? (
                <p>
                  <span>{date.month}</span>
                  <strong>{date.day}</strong>
                </p>
              ) : (
                <p><span>Golf day</span></p>
              )}
            </div>
          </div>
        </div>
      </div>}
      <div className="sc-in">
        {bar}
        <div className="sc-text">
          <Status text={statusText} />
          <Heading className="sc-title" data-step={titleStep(title)} data-marks={hasMarks(title)} style={wordVar(title)}><Words text={title} /></Heading>
          {(edition || (lead && lead !== orgName)) && <p className="sc-lead">{lead || edition}</p>}
          <EventName text={eventName} />
          <WhenWhere date={date} venue={venue} address={address} />
          <Terms text={terms} />
          {actions && <div className="sc-actions">{actions}</div>}
          <CoverProgress progress={progress} />
          {!coursePhotoUrl && !plain && <p className="sc-note">{COURSE_NOTE}</p>}
        </div>
      </div>
    </header>
  );
}

function ProgramCover({ title, edition, statusText, date, venue, address, lead, eventName, terms, progress, lockupUrl, coursePhotoUrl, plain, bar, actions, as: Heading = 'h1' }: SiteCoverProps) {
  const split = splitHonoree(title);
  return (
    <header className="sc sc--program" data-hero-variant="program" {...photoProps(coursePhotoUrl)} {...plainProps(plain)}>
      {!plain && <div className="sc-dawn" aria-hidden="true" />}
      <div className="sc-in">
        {bar}
        <div className="sc-text">
          {edition && <p className="sc-edition">{edition}</p>}
          {lockupUrl ? (
            <Heading className="sc-lockup"><img src={lockupUrl} alt={title} /></Heading>
          ) : (
            <Heading className="sc-title" data-step={titleStep(split?.honoree ?? title)} data-marks={hasMarks(title)} style={wordVar(title, true)}>
              {split ? <><span className="sc-honoree">{split.honoree}</span> <span className="sc-rest">{split.rest}</span></> : <span className="sc-honoree">{title}</span>}
            </Heading>
          )}
          <span className="sc-ornament" aria-hidden="true" />
          <EventName text={eventName} />
          {date && <p className="sc-when">{date.long}</p>}
          {(venue || address) && <p className="sc-venue">{venue}{venue && address && <br />}{address}</p>}
          <Terms text={terms} />
          {lead && <p className="sc-lead">{lead}</p>}
          <Status text={statusText} />
          <CoverProgress progress={progress} />
          {actions && <div className="sc-actions">{actions}</div>}
        </div>
      </div>
    </header>
  );
}

function BoardCover({ title, orgName, logoUrl, edition, statusText, today, date, venue, address, lead, eventName, terms, facts, progress, coursePhotoUrl, sponsoredHoles, holesOnOffer, plain, bar, actions, as: Heading = 'h1' }: SiteCoverProps) {
  return (
    <header className="sc sc--board" data-hero-variant="board" data-holes={holesOnOffer || undefined} {...photoProps(coursePhotoUrl)} {...plainProps(plain)}>
      <div className="sc-in">
        {bar}
        <div className="sc-text">
          {logoUrl && <img className="sc-crest" src={logoUrl} alt={`${orgName} crest`} decoding="async" />}
          <div>
            {edition && <p className="sc-edition">{edition}</p>}
            <Heading className="sc-title" data-step={titleStep(title)} data-marks={hasMarks(title)} style={wordVar(title, true)}><Words text={title} /></Heading>
          </div>
          {lead && <p className="sc-lead">{lead}</p>}
          <EventName text={eventName} />
          <WhenWhere date={date} venue={venue} address={address} />
          <Terms text={terms} below={facts.length > 0 && !today} />
          <Status text={statusText} />
          {actions && <div className="sc-actions">{actions}</div>}
          <CoverProgress progress={progress} />
        </div>
      </div>
      {!plain && <figure className="sc-routing">
        <div className="sc-routing-art">
          <div className="sc-routing-image" />
          {!coursePhotoUrl && <div className="sc-routing-flags" aria-hidden="true">
            {BOARD_GREENS.map(({ hole, tall, wide }) => (
              <span key={hole} style={{ '--tx': `${tall[0]}%`, '--ty': `${tall[1]}%`, '--wx': `${wide[0]}%`, '--wy': `${wide[1]}%` } as CSSProperties}>
                <i data-open={(sponsoredHoles && !sponsoredHoles.has(hole)) || undefined}>{hole}</i>
              </span>
            ))}
          </div>}
        </div>
        {!coursePhotoUrl && (
          <figcaption>
            {sponsoredHoles && (
              <span className="sc-flag-key">
                {sponsoredHoles.size > 0 && <span data-sold>Sponsored</span>}
                {sponsoredHoles.size < 18 && <span>Open to sponsor</span>}
              </span>
            )}
            {COURSE_NOTE}
          </figcaption>
        )}
      </figure>}
      {facts.length > 0 && (
        <dl className="sc-slats" data-scorecard="facts" data-count={facts.length}>
          {facts.map((item) => (
            <div key={item.label}>
              <dt>{item.label}</dt>
              <dd>{item.value}</dd>
              {item.detail && <dd className="sc-slat-detail">{item.detail}</dd>}
            </div>
          ))}
        </dl>
      )}
    </header>
  );
}

const COVERS: Record<ThemePackId, (props: SiteCoverProps) => JSX.Element> = {
  'default-clean': YardageCover,
  'charity-bright': FlagCover,
  'memorial-formal': ProgramCover,
  'crest-classic': BoardCover,
};

export function SiteCover({ packId, ...props }: SiteCoverProps & { packId: ThemePackId }) {
  const Cover = COVERS[packId];
  return <Cover {...props} />;
}
