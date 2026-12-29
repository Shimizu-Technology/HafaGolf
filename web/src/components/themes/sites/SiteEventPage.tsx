import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { isSectionEnabled, withPreservedOrgParam, type ResolvedHomepageConfig } from '../../../utils/homepageConfig';
import type { PricedSponsorTier, Tournament } from '../../../services/api';
import type { ThemePackDefinition, ThemePackId } from '../../../utils/themePacks';
import { getTournamentPublicStatus, type TournamentPublicStatus } from '../../../utils/tournamentStatus';
import { buildEventFacts, buildFaq, findHoleTier, formatCurrencyCents, formatExplainer, fullFieldNote, readableFee } from '../line/lineContent';
import { SiteCover } from './SiteCovers';
import { SaveTheDate } from './SaveTheDate';
import { siteLogo } from './siteLogo';
import {
  EventList,
  HoleBoard,
  Questions,
  Schedule,
  SiteActions,
  SiteBar,
  SiteButton,
  SiteFooter,
  SiteRoot,
  SiteSection,
  SponsorWall,
  StoryPhotos,
  Tiers,
  useSiteTiers,
  Ways,
  type Way,
} from './SiteParts';
import {
  editionLabel,
  feeItems,
  holeBoardNames,
  holesTaken,
  lineDateParts,
  notOpenYet,
  dayTimes,
  orgContact,
  siteActions,
  siteNav,
  sitePhase,
  siteProgress,
  siteSchedule,
  siteStatusText,
  sponsorGroups,
  type SiteAction,
  type SiteLinks,
  type SitePhase,
} from './siteModel';

export interface SiteOrg {
  name?: string | null;
  slug?: string | null;
  description?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  website_url?: string | null;
  primary_host?: string | null;
  payment_mode?: Tournament['payment_mode'] | null;
  settings?: { homepage_mission?: string | null; homepage_tagline?: string | null; homepage_stats?: { value?: string | null; label?: string | null }[] | null } | null;
}

const DARK_COVER: Record<ThemePackId, boolean> = {
  'default-clean': false,
  'charity-bright': true,
  'memorial-formal': false,
  'crest-classic': true,
};

/** "2-Person Scramble, $150 per player" */
const termsLine = (tournament: Tournament) => [tournament.format_name, readableFee(tournament)].filter(Boolean).join(', ') || null;

function buildWays(tournament: Tournament, phase: SitePhase, links: SiteLinks, statusText: string, lowestTier: number | null): Way[] {
  const ways: Way[] = [];
  const team = (tournament.team_size ?? 1) > 1;
  if (phase !== 'finished') {
    const canRegister = phase === 'open' || phase === 'waitlist';
    ways.push({
      key: 'play',
      title: 'Play',
      text: [readableFee(tournament), team ? `teams of ${tournament.team_size}` : null].filter(Boolean).join(', '),
      action: canRegister ? { label: phase === 'waitlist' ? 'Join the waitlist' : team ? 'Register your team' : 'Register', to: links.register } : null,
      note: statusText,
    });
  }
  if (tournament.features?.sponsor_checkout && phase !== 'finished' && phase !== 'live') {
    ways.push({
      key: 'sponsor',
      title: 'Sponsor',
      text: lowestTier != null ? `From ${formatCurrencyCents(lowestTier)}` : 'Put your name on the day',
      action: { label: 'See the levels', to: links.sponsor },
    });
  }
  if (tournament.features?.donations) {
    ways.push({ key: 'give', title: 'Give', text: tournament.allow_check && tournament.checks_payable_to ? `Any amount online, or by check to ${tournament.checks_payable_to}` : 'Any amount, online', action: { label: 'Donate', to: links.donate } });
  }
  if (tournament.raffle_enabled) {
    ways.push({ key: 'raffle', title: 'Raffle', text: phase === 'finished' ? 'See who won and check your ticket' : tournament.raffle_description || 'See the prizes and check your ticket', action: { label: 'Raffle board', to: links.raffle } });
  }
  return ways;
}

/** The main thing to do and the date, whichever a visitor can use most first. A raffle board alone is no reason to skip past the day. */
function withSaveDate(saveDate: SiteAction, actions: SiteAction[], links: SiteLinks): SiteAction[] {
  const main = actions.find((action) => [links.register, links.sponsor, links.donate].includes(action.to));
  return main ? [main, saveDate] : [saveDate, ...actions.slice(0, 1)];
}

function lowestPrice(tiers: PricedSponsorTier[]): number | null {
  const open = tiers.filter((tier) => !tier.sold_out).map((tier) => tier.price_cents);
  return open.length > 0 ? Math.min(...open) : null;
}

/** The holes already sponsored, or null when the course isn't one round of 18 or a sponsored hole can't be placed. */
function holeFlags(tournament: Tournament, holeTier: PricedSponsorTier | null, sponsors: Map<number, string>): Set<number> | null {
  const total = tournament.total_holes || 18;
  return total === 18 && (tournament.course_configs?.length ?? 0) < 2 && sponsors.size >= holesTaken(holeTier, total) ? new Set(sponsors.keys()) : null;
}

interface SiteEventPageProps {
  tournament: Tournament;
  organization: SiteOrg | null;
  pack: ThemePackDefinition;
  status: TournamentPublicStatus;
  logoUrl: string | null;
  reversedLogoUrl: string | null;
  photoUrl: string | null;
  lockupUrl: string | null;
  links: SiteLinks;
  homepageConfig: ResolvedHomepageConfig;
}

export function SiteEventPage(props: SiteEventPageProps) {
  const { tournament, organization, pack, status, logoUrl, reversedLogoUrl, photoUrl, lockupUrl, links, homepageConfig } = props;
  // An event photo set to fill the opening takes the drawing's place there, so it is not shown twice.
  const coursePhotoUrl = homepageConfig.artwork_display === 'full_bleed_bg' ? photoUrl : null;
  const albumPhotoUrl = coursePhotoUrl ? null : photoUrl;
  const sponsorOn = Boolean(tournament.features?.sponsor_checkout);
  const tiers = useSiteTiers(tournament.id, sponsorOn);
  const on = (key: Parameters<typeof isSectionEnabled>[1]) => isSectionEnabled(homepageConfig, key);

  const orgName = organization?.name || tournament.name;
  const phase = sitePhase(tournament, status);
  const statusText = siteStatusText(tournament, status, phase);
  const actions = siteActions(tournament, links, phase);
  const facts = on('key_stats_bar') ? buildEventFacts(tournament) : [];
  const showCard = on('event_details_card');
  const details = facts.length > 0 || showCard ? buildEventFacts(tournament) : [];
  const playFacts = details.filter((item) => item.label !== 'Date' && item.label !== 'Format');
  const formatName = facts.length > 0 || showCard ? tournament.format_name : null;
  const nav = siteNav(tournament, links);
  const logo = siteLogo(pack.id, homepageConfig.logo_display === 'none' ? null : logoUrl, homepageConfig.logo_display === 'none' ? null : reversedLogoUrl);
  const mission = organization?.settings?.homepage_mission || organization?.description || null;
  const info = on('event_details_card') ? tournament.tournament_info?.trim() || null : null;
  const schedule = on('event_details_card') ? siteSchedule(tournament) : [];
  const explainer = on('event_details_card') && phase !== 'finished' ? formatExplainer(tournament) : [];
  const included = on('event_details_card') && phase !== 'finished' ? feeItems(tournament.fee_includes) : [];
  const photos = on('story_strip') ? (tournament.story_photos || []).filter((photo) => photo?.url).slice(0, 3) : [];
  const sponsored = on('sponsor_wall') && sponsorGroups(tournament).length > 0;
  const holeTier = findHoleTier(tiers);
  const lowestTier = lowestPrice(tiers);
  const showActions = on('action_cards');
  // The raffle has a switch of its own, so it can stay when the other cards are off.
  const visibleWays = buildWays(tournament, phase, links, statusText, lowestTier)
    .filter((way) => showActions || (way.key === 'raffle' && on('raffle_spotlight')));
  const contactName = tournament.contact_name || null;
  const contact = {
    name: contactName,
    phone: tournament.contact_phone || organization?.contact_phone,
    email: tournament.contact_email || organization?.contact_email,
    website: orgContact(organization).website,
  };
  // With the event's contact switched off, the organization's own public one stays, as in the footer.
  const shownContact = on('contact_bar') ? contact : orgContact(organization);
  const faq = phase === 'finished' ? [] : buildFaq(tournament, sponsorOn && phase !== 'live' ? tiers : [], status.isPreOpen && tournament.registration_opens_at ? status.label : null, {
    organizationPaymentMode: organization?.payment_mode,
    showContact: on('contact_bar'),
    beforeOpening: phase === 'pre-open',
    signUpsOver: phase === 'live' || phase === 'closed',
  });
  const sponsorTitle = tournament.sponsor_wall_title?.trim() || 'Our sponsors';
  const holeSponsors = on('sponsor_wall') ? holeBoardNames(tournament, holeTier) : new Map<number, string>();
  const holeOffer = showActions && phase !== 'live' ? holeTier : null;
  // On the opening the flags of sponsored holes stand out from the ones still for sale, when every name is known.
  const flagKey = holeOffer && sponsorOn && phase !== 'finished' ? holeFlags(tournament, holeTier, holeSponsors) : null;
  const showTiers = sponsorOn && phase !== 'finished' && phase !== 'live' && tiers.length > 0 && showActions;
  // The board already offers the holes on that page, so the list carries the rest.
  const otherTiers = holeOffer ? tiers.filter((tier) => tier !== holeOffer) : tiers;
  const fullField = fullFieldNote(tournament, otherTiers);
  const sponsorAction: SiteAction = { label: 'Choose a sponsorship', to: links.sponsor };
  const support = visibleWays.filter((way) => way.key === 'give' || way.key === 'raffle');
  const supportTitle = support[0]?.key !== 'give' ? (phase === 'finished' ? 'Prizes and winners' : 'Prizes to win') : phase === 'finished' ? 'Still want to give?' : "Can't play? Give.";

  const wall = (ground: 'light' | 'tint' | 'dark', skipHoles = false) => sponsored && (!skipHoles || sponsorGroups(tournament).some((group) => group.key !== 'hole')) && (
    <SiteSection id="partners" title={sponsorTitle} ground={ground} className="st-partners"><SponsorWall tournament={tournament} skipHoles={skipHoles} /></SiteSection>
  );
  const questions = (ground: 'light' | 'tint') => faq.length > 0 && (
    <SiteSection id="questions" title="Good to know" ground={ground} className="st-questions"><Questions items={faq} /></SiteSection>
  );
  // With nothing to sign up for or buy, the opening still leads somewhere: the rest of this page.
  const waiting = notOpenYet(tournament, phase);
  const date = lineDateParts(tournament.event_date);
  // Before sign-ups open and after they end, the day itself is what a golfer can keep.
  const keepDate = waiting || (date && (phase === 'pre-open' || phase === 'closed' || phase === 'full') ? `${statusText}.` : null);
  const saveDate: SiteAction | null = keepDate && date ? { label: 'Save the date', to: '#not-yet' } : null;
  const readOn: SiteAction | null = saveDate || actions.length > 0 || phase === 'finished' ? null
    : schedule.length > 0 ? { label: 'See the day', to: '#the-day' }
      : pack.id === 'memorial-formal' ? (formatName ? { label: 'See the format', to: '#play' } : null)
        : explainer.length > 0 ? { label: 'See the format', to: '#the-day' }
          : null;
  const coverActions = saveDate ? withSaveDate(saveDate, actions, links) : readOn ? [readOn] : actions;
  // The flag's cards carry what the opening doesn't already offer.
  const moreWays = visibleWays.filter((way) => way.action && !coverActions.some((action) => action.to === way.action!.to));
  // The crest opens with who is behind the day, when the organizer has put it in a line.
  const saidInOpening = pack.id === 'crest-classic' && mission && mission.length <= 110 ? mission : null;
  const eyebrow = homepageConfig.eyebrow_label || editionLabel(tournament.edition);
  // "2027 Alumni Classic" over "Alumni Golf Tournament 2027" gives the year twice.
  const repeatsYear = Boolean(saidInOpening && !homepageConfig.eyebrow_label && eyebrow?.match(/\b20\d\d\b/)?.some((year) => tournament.name.includes(year)));
  const notes = (explainer.length > 0 || included.length > 0) && (
    <div className="st-notes">
      {explainer.length > 0 && tournament.format_name && <h3>{tournament.format_name}</h3>}
      {explainer.map((line) => <p key={line}>{line}</p>)}
      {included.length > 0 && <><h3>Your entry covers</h3><ul className="st-included">{included.map((item) => <li key={item}>{item}</li>)}</ul></>}
    </div>
  );
  // With no schedule yet there is little to say about the day, so it sits beside the date.
  const pairUp = Boolean(keepDate && notes) && schedule.length === 0 && !info;
  const notYet = (ground: 'light' | 'tint', beside?: ReactNode) => keepDate && (
    <section id="not-yet" className={`st st--${ground} line-on-paper st-not-yet`} aria-labelledby="not-yet-title">
      <div className={`st-in ${beside ? 'st-split' : ''}`}>
        <div>
          <div className="st-head"><h2 id="not-yet-title">{date ? 'Save the date' : 'Not open yet'}</h2></div>
          <p className="st-lead">{keepDate}</p>
          <SaveTheDate tournament={tournament} eventPath={links.event} />
          {(shownContact.email || shownContact.phone) && (
            <p className="st-lead">Questions? Contact{' '}
              {shownContact.email && <a className="line-inline-link" href={`mailto:${shownContact.email}`}>{shownContact.email}</a>}
              {shownContact.email && shownContact.phone && ' or '}
              {shownContact.phone && <a className="line-inline-link" href={`tel:${shownContact.phone.replace(/[^\d+]/g, '')}`}>{shownContact.phone}</a>}
            </p>
          )}
        </div>
        {beside}
      </div>
    </section>
  );
  const album = (ground: 'light' | 'tint', title?: string) => (photos.length > 0 || albumPhotoUrl) && (
    <SiteSection id="photos" title={title} ground={ground} className="st-album"><StoryPhotos photos={photos} wideUrl={albumPhotoUrl} wideAlt={tournament.name} /></SiteSection>
  );

  const bodies: Record<ThemePackId, () => ReactNode> = {
    // The yardage book: numbers first, plainly set.
    'default-clean': () => (
      <>
        {notYet('tint')}
        {(schedule.length > 0 || explainer.length > 0 || included.length > 0) && (
          <SiteSection id="the-day" title={schedule.length > 0 ? 'The day' : 'How it plays'} ground="dark">
            <div className="st-split">
              {schedule.length > 0 && <Schedule items={schedule} />}
              {notes}
            </div>
          </SiteSection>
        )}
        {(info || mission) && <SiteSection id="about" ground="light" className="st-about"><p className="st-big">{info || mission}</p></SiteSection>}
        {album('light')}
        {showTiers && (
          <SiteSection id="sponsor" title="Sponsor the day" ground="tint">
            <Tiers tiers={tiers} note={fullField} />
            <div className="st-cta"><SiteButton action={sponsorAction} variant="brand" /></div>
          </SiteSection>
        )}
        {wall('light')}
        {support.length > 0 && <SiteSection id="support" title={phase === 'finished' ? supportTitle : 'More ways in'} ground="dark"><Ways ways={support} /></SiteSection>}
        {questions('light')}
      </>
    ),
    // The flag: what you can do, then why.
    'charity-bright': () => (
      <>
        {notYet('tint')}
        {mission && <SiteSection id="mission" ground="light" className="st-mission"><p className="st-big">{mission}</p></SiteSection>}
        {moreWays.length > 0 && <SiteSection id="ways" ground="light" className="st-ways-first"><h2 className="sr-only">Ways to help</h2><Ways ways={moreWays} /></SiteSection>}
        {album('light')}
        {(schedule.length > 0 || explainer.length > 0 || included.length > 0 || info) && (
          <SiteSection id="the-day" title={schedule.length > 0 ? 'The day' : 'How it plays'} ground="dark">
            {info && <p className="st-lead">{info}</p>}
            <div className="st-split">
              {schedule.length > 0 && <Schedule items={schedule} />}
              {notes}
            </div>
          </SiteSection>
        )}
        {showTiers && (
          <SiteSection id="sponsor" title="Sponsor levels" ground="tint">
            <Tiers tiers={tiers} note={fullField} />
            <div className="st-cta"><SiteButton action={sponsorAction} variant="brand" /></div>
          </SiteSection>
        )}
        {wall('light')}
        {questions('tint')}
      </>
    ),
    // The program: an order of service, set in the middle of the page.
    'memorial-formal': () => (
      <>
        {notYet('tint')}
        {(tournament.tribute_title || tournament.tribute_subtitle || info || schedule.length > 0) && (
          <SiteSection id="the-day" title={schedule.length > 0 ? 'Order of the day' : tournament.tribute_title || 'The tournament'} ground="light">
            {tournament.tribute_title && schedule.length > 0 && <p className="st-tribute">{tournament.tribute_title}</p>}
            {tournament.tribute_subtitle && <p className="st-lead">{tournament.tribute_subtitle}</p>}
            {info && <p className="st-lead">{info}</p>}
            {schedule.length > 0 && <Schedule items={schedule} />}
          </SiteSection>
        )}
        {(formatName || playFacts.length > 0) && (
          <SiteSection id="play" title="Details of play" ground="dark">
            <dl className="st-details">
              {formatName && <div><dt>Format</dt><dd>{formatName}</dd></div>}
              {playFacts.map((item) => (
                <div key={item.label}><dt>{item.label}</dt><dd>{[item.value, item.detail].filter(Boolean).join(item.label === 'Start' && !/\d/.test(item.value) && !/^\d+:/.test(item.detail || '') ? ' · ' : ' ')}</dd></div>
              ))}
              {included.length > 0 && <div><dt>Entry includes</dt><dd>{included.join(', ')}</dd></div>}
              {showCard && tournament.checks_payable_to && phase !== 'finished' && <div><dt>Checks payable to</dt><dd>{tournament.checks_payable_to}</dd></div>}
            </dl>
            {(actions[0]?.to === links.register || phase === 'live') && actions[0] && <div className="st-cta"><SiteActions actions={actions.slice(0, 1)} onDark /></div>}
          </SiteSection>
        )}
        {album('light')}
        {sponsored && <SiteSection id="partners" title={tournament.sponsor_wall_title?.trim() || 'With thanks to'} ground="light" className="st-partners"><SponsorWall tournament={tournament} /></SiteSection>}
        {showTiers && (
          <SiteSection id="sponsor" title="Sponsorship" ground="tint">
            <Tiers tiers={tiers} note={fullField} />
            <div className="st-cta"><SiteButton action={sponsorAction} variant="brand" /></div>
          </SiteSection>
        )}
        {support.length > 0 && <SiteSection id="support" title="In support" ground="light"><Ways ways={support} /></SiteSection>}
        {questions('tint')}
      </>
    ),
    // The shotgun start: eighteen holes, eighteen names.
    'crest-classic': () => (
      <>
        {notYet('light', pairUp ? <div id="the-day"><h2 className="st-beside">How it plays</h2>{notes}</div> : undefined)}
        {(holeOffer || holeSponsors.size > 0) && phase !== 'finished' && (
          <SiteSection
            id="holes"
            title={holeTier?.sold_out ? 'Every hole has a sponsor' : !holeOffer ? 'Hole sponsors' : holeOffer.remaining_quantity != null ? `${holeOffer.remaining_quantity} ${holeOffer.remaining_quantity === 1 ? 'hole' : 'holes'} to sponsor` : 'Put your name on a hole'}
            intro={holeOffer && !holeOffer.sold_out ? `${holeOffer.label}: ${formatCurrencyCents(holeOffer.price_cents)}${holeOffer.benefits.length > 0 ? `. ${holeOffer.benefits.join(', ')}.` : ''}` : undefined}
            ground="light"
          >
            <HoleBoard tier={holeTier} totalHoles={tournament.total_holes} sponsors={holeSponsors} onSale={sponsorOn && Boolean(holeOffer)} />
            {sponsorOn && holeOffer && !holeOffer.sold_out && <div className="st-cta"><SiteButton action={{ label: 'Sponsor a hole', to: `${links.sponsor}#level-${holeOffer.key}` }} variant="brand" /></div>}
          </SiteSection>
        )}
        {!pairUp && (schedule.length > 0 || explainer.length > 0 || included.length > 0 || info) && (
          <SiteSection id="the-day" title={schedule.length > 0 ? 'The day' : 'How it plays'} ground="dark">
            {(info || (mission && !saidInOpening)) && <p className="st-lead">{info || mission}</p>}
            <div className="st-split">
              {schedule.length > 0 && <Schedule items={schedule} />}
              {notes}
            </div>
          </SiteSection>
        )}
        {album('light')}
        {showTiers && otherTiers.length > 0 && (
          <SiteSection id="sponsor" title="Sponsor levels" ground="light">
            <Tiers tiers={otherTiers} note={fullField} />
            <div className="st-cta"><SiteButton action={sponsorAction} variant="brand" /></div>
          </SiteSection>
        )}
        {wall('tint', holeSponsors.size > 0 && phase !== 'finished')}
        {support.length > 0 && <SiteSection id="support" title={supportTitle} ground="dark"><Ways ways={support} /></SiteSection>}
        {questions(pairUp && !sponsored ? 'tint' : 'light')}
      </>
    ),
  };

  return (
    <SiteRoot pack={pack} page="event">
      <SiteCover
        packId={pack.id}
        title={tournament.name}
        orgName={orgName}
        logoUrl={homepageConfig.logo_display === 'none' ? null : logoUrl}
        edition={repeatsYear ? null : eyebrow}
        lead={saidInOpening}
        statusText={statusText}
        today={phase === 'live'}
        date={date}
        venue={tournament.location_name}
        address={tournament.location_address}
        terms={phase === 'finished' ? null : (phase === 'live' && dayTimes(tournament)) || termsLine(tournament)}
        facts={facts}
        progress={siteProgress(tournament)}
        lockupUrl={lockupUrl}
        coursePhotoUrl={coursePhotoUrl}
        sponsoredHoles={flagKey}
        holesOnOffer={sponsorOn && phase !== 'finished' && phase !== 'live'}
        plain={homepageConfig.artwork_display === 'none'}
        bar={<SiteBar orgName={orgName} logoUrl={logo.url} logoOnPlate={logo.plate} homeTo={links.hub} links={nav.slice(1)} />}
        actions={coverActions.length > 0 ? <SiteActions actions={coverActions} onDark={DARK_COVER[pack.id]} /> : undefined}
      />
      <main id="content" tabIndex={-1}>{bodies[pack.id]()}</main>
      <SiteFooter
        orgName={orgName}
        logoUrl={logo.url}
        logoOnPlate={logo.plate}
        homeTo={links.hub}
        links={nav}
        contact={shownContact}
      />
    </SiteRoot>
  );
}

export interface SiteHomeProps {
  organization: SiteOrg;
  tournaments: Tournament[];
  pack: ThemePackDefinition;
  logoUrl: string | null;
  reversedLogoUrl: string | null;
  bannerUrl: string | null;
  /** The organizer chose words only, so the opening carries no picture. */
  plain?: boolean;
  search: string;
  error?: string | null;
  featuredSponsors: Tournament | null;
  linksFor: (tournament: Tournament) => SiteLinks;
}

/** The organization's own front page: the next event leads, the rest follow. */
export function SiteHome({ organization, tournaments, pack, logoUrl, reversedLogoUrl, bannerUrl, plain, search, error, featuredSponsors, linksFor }: SiteHomeProps) {
  const orgName = organization.name || '';
  const phases = tournaments.map((tournament) => ({ tournament, phase: sitePhase(tournament) }));
  const current = phases.filter(({ phase }) => phase !== 'finished').map(({ tournament }) => tournament)
    .sort((a, b) => (a.event_date || '9999').localeCompare(b.event_date || '9999'));
  const past = phases.filter(({ phase }) => phase === 'finished').map(({ tournament }) => tournament)
    .sort((a, b) => (b.event_date || '').localeCompare(a.event_date || ''));
  const next = current.find((t) => t.status === 'in_progress') || current.find((t) => t.can_register) || current[0] || past[0] || null;
  const links = next ? linksFor(next) : null;
  const status = next ? sitePhase(next) : null;
  const logo = siteLogo(pack.id, logoUrl, reversedLogoUrl);
  const nav = next && links ? siteNav(next, links) : [];
  const eventActions = next && links ? siteActions(next, links) : [];
  const about: SiteAction | null = links ? { label: 'About the event', to: links.event } : null;
  // One event on its own is already named in the opening, so this page goes straight to what someone can do.
  const only = current.length === 1 ? next : null;
  // A memorial leads with the name it is played for, and the committee keeps the line above.
  const honored = pack.id === 'memorial-formal' ? only : null;
  const waiting = only && status ? notOpenYet(only, status) : null;
  const statusText = only && status ? siteStatusText(only, getTournamentPublicStatus(only), status) : '';
  const date = lineDateParts(next?.event_date);
  const saveDate: SiteAction | null = only && status === 'pre-open' && date ? { label: 'Save the date', to: '#save-the-date' } : null;
  // The first thing to do, then where to read more. The rest is listed under the opening.
  const lead = saveDate && links ? withSaveDate(saveDate, eventActions, links) : eventActions;
  const actions: SiteAction[] = about ? (saveDate && lead[0] !== saveDate ? lead : [...lead.slice(0, 1), about]) : [];
  const offersSponsor = Boolean(only?.features?.sponsor_checkout) && status !== 'finished' && status !== 'live';
  const tiers = useSiteTiers(only?.id, offersSponsor);
  const lowestTier = lowestPrice(tiers);
  const holeTier = findHoleTier(tiers);
  const sponsorsKnown = featuredSponsors?.id === only?.id ? featuredSponsors : null;
  const flagKey = only && offersSponsor && holeTier ? holeFlags(only, holeTier, sponsorsKnown ? holeBoardNames(sponsorsKnown, holeTier) : new Map()) : null;
  const ways = only && links && status ? buildWays(only, status, links, statusText, lowestTier) : [];
  const moreWays = ways.filter((way) => way.action && !actions.some((action) => action.to === way.action!.to));
  const takePart = moreWays.length > 0;
  const howItPlays = only && !takePart ? formatExplainer(only) : [];
  // While there is nothing to do but wait, the usual questions are answered here too.
  const faq = only && waiting && !takePart
    ? buildFaq(only, [], null, { organizationPaymentMode: organization.payment_mode, showContact: false, beforeOpening: true }) : [];
  const tagline = organization.settings?.homepage_tagline || null;
  const mission = organization.settings?.homepage_mission || organization.description || null;
  // These two openings carry the organizer's own highlights, as they always have.
  const saved = organization.settings?.homepage_stats;
  const highlights = (pack.id === 'default-clean' || pack.id === 'memorial-formal') && Array.isArray(saved)
    ? saved.filter((item) => item?.value?.trim() && item.label?.trim()).slice(0, 4) : [];
  const sponsored = featuredSponsors ? sponsorGroups(featuredSponsors).length > 0 : false;
  const homeTo = links?.hub || withPreservedOrgParam('/', search);

  return (
    <SiteRoot pack={pack} page="home">
      <SiteCover
        packId={pack.id}
        title={honored ? honored.name : orgName}
        orgName={orgName}
        logoUrl={logoUrl}
        edition={pack.id === 'charity-bright' ? null : tagline}
        lead={pack.id === 'charity-bright' ? tagline || mission : tagline ? null : mission}
        eventName={only && !honored && !sameName(orgName, only.name) ? only.name : null}
        statusText={next && status ? homeStatus(next, status, orgName, current.length === 1) : null}
        today={status === 'live'}
        date={date}
        venue={next?.location_name}
        address={next?.location_address}
        terms={next && status !== 'finished' ? termsLine(next) : null}
        facts={next ? buildEventFacts(next) : []}
        progress={next ? siteProgress(next) : null}
        sponsoredHoles={flagKey}
        plain={plain}
        bar={<SiteBar orgName={orgName} logoUrl={logo.url} logoOnPlate={logo.plate} homeTo={homeTo} links={nav} />}
        actions={actions.length > 0 ? <SiteActions actions={actions} onDark={DARK_COVER[pack.id]} /> : undefined}
      />
      <main id="content" tabIndex={-1}>
        {error && only && <SiteSection id="error" ground="light"><p role="alert" className="st-lead">{error}</p></SiteSection>}
        {only && links && saveDate && (
          <section id="save-the-date" className="st st--light line-on-paper st-not-yet" aria-labelledby="save-the-date-title">
            <div className={`st-in ${howItPlays.length > 0 ? 'st-split' : ''}`}>
              <div>
                <div className="st-head"><h2 id="save-the-date-title">Save the date</h2></div>
                <p className="st-lead">{waiting || `${statusText}.`}</p>
                <SaveTheDate tournament={only} eventPath={links.event} />
                {about && !actions.includes(about) && <p className="st-lead"><Link className="line-inline-link" to={about.to}>{about.label}</Link></p>}
              </div>
              {howItPlays.length > 0 && (
                <div>
                  <h2 className="st-beside">How it plays</h2>
                  <div className="st-notes">
                    {only.format_name && <h3>{only.format_name}</h3>}
                    {howItPlays.map((line) => <p key={line}>{line}</p>)}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}
        {only && about && takePart && (
          <SiteSection id="ways" title={moreWays.some((way) => way.key === 'play' || way.key === 'sponsor') ? 'Take part' : moreWays[0].key === 'give' ? "Can't play? Give." : status === 'finished' ? 'Prizes and winners' : 'Prizes to win'} ground={pack.id === 'default-clean' ? 'dark' : 'light'}>
            <Ways ways={moreWays} />
          </SiteSection>
        )}
        {only && about && howItPlays.length > 0 && !saveDate && (
          <SiteSection id="how-it-plays" title="How it plays" ground="light">
            <div className="st-notes">
              {only.format_name && <h3>{only.format_name}</h3>}
              {howItPlays.map((line) => <p key={line}>{line}</p>)}
            </div>
          </SiteSection>
        )}
        {faq.length > 0 && <SiteSection id="questions" title="Good to know" ground="tint" className="st-questions"><Questions items={faq} /></SiteSection>}
        {!(takePart || howItPlays.length > 0) && <SiteSection id="events" title={current.length === 0 && past.length > 0 ? 'Past tournaments' : current.length === 1 ? 'The next tournament' : 'Tournaments'} ground="light">
          {error && <p role="alert" className="st-lead">{error}</p>}
          {tournaments.length === 0 && !error && <p className="st-lead">No tournaments are listed right now. Check back soon.</p>}
          <EventList tournaments={current.length > 0 ? current : past} search={search} />
        </SiteSection>}
        {mission && (tagline || pack.id === 'charity-bright') && (
          <SiteSection id="mission" ground="dark" className="st-mission"><p className="st-big">{mission}</p></SiteSection>
        )}
        {highlights.length > 0 && (
          <SiteSection id="highlights" ground="light">
            <dl className="st-highlights">{highlights.map((item) => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>
          </SiteSection>
        )}
        {bannerUrl && <SiteSection id="photos" ground="light" className="st-album"><StoryPhotos photos={[]} wideUrl={bannerUrl} /></SiteSection>}
        {sponsored && featuredSponsors && (
          <SiteSection id="partners" title={featuredSponsors.sponsor_wall_title?.trim() || 'Our sponsors'} ground="tint" className="st-partners">
            <SponsorWall tournament={featuredSponsors} featuredOnly />
          </SiteSection>
        )}
        {current.length > 0 && past.length > 0 && (
          <SiteSection id="past" title="Past tournaments" ground="tint"><EventList tournaments={past} search={search} /></SiteSection>
        )}
      </main>
      <SiteFooter
        orgName={orgName}
        logoUrl={logo.url}
        logoOnPlate={logo.plate}
        homeTo={homeTo}
        links={nav}
        contact={orgContact(organization)}
      />
    </SiteRoot>
  );
}

/** "Samplewood Alumni" already says it when the event is "Samplewood Alumni Classic". */
const sameName = (org: string, event: string) => event.toLowerCase().includes(org.toLowerCase()) || org.toLowerCase().includes(event.toLowerCase());

function homeStatus(tournament: Tournament, phase: SitePhase, orgName: string, onlyOne: boolean): string {
  const words: Record<SitePhase, string> = {
    'pre-open': getTournamentPublicStatus(tournament).label,
    open: 'Registration is open',
    waitlist: 'Field full, waitlist open',
    full: 'The field is full',
    closed: 'Registration is closed',
    live: 'Playing today',
    finished: 'Finished',
  };
  if (tournament.name === orgName || onlyOne) return words[phase];
  return `${tournament.name}: ${words[phase].charAt(0).toLowerCase()}${words[phase].slice(1)}`;
}
