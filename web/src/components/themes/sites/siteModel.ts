import type { PricedSponsorTier, Sponsor, Tournament } from '../../../services/api';
import { getPublicFacingCapacitySummary } from '../../../utils/capacity';
import { getTournamentPublicStatus, shouldShowRegistrationProgress, type TournamentPublicStatus } from '../../../utils/tournamentStatus';
import { lineDateParts, type LineDateParts } from '../line/lineContent';

/** Everything the public templates say about an event, built only from its own data. */

export interface SiteAction {
  label: string;
  to: string;
}

export interface SiteLinks {
  hub: string;
  event: string;
  register: string;
  sponsor: string;
  donate: string;
  raffle: string;
  leaderboard: string;
}

export type SitePhase = 'pre-open' | 'open' | 'waitlist' | 'full' | 'closed' | 'live' | 'finished';

export function sitePhase(tournament: Tournament, status: TournamentPublicStatus = getTournamentPublicStatus(tournament)): SitePhase {
  if (tournament.status === 'in_progress') return 'live';
  if (tournament.status === 'completed' || tournament.status === 'archived') return 'finished';
  if (status.isPreOpen) return 'pre-open';
  if (status.tone === 'waitlist' && tournament.can_register) return 'waitlist';
  if (tournament.can_register) return 'open';
  if (tournament.registration_open && (tournament.at_capacity || tournament.public_at_capacity)) return 'full';
  return 'closed';
}

export const isEventDay = (tournament: Tournament) => tournament.status === 'in_progress';

const hasLeaderboard = (tournament: Tournament) => Boolean(tournament.features?.live_scoring);
const hasRaffle = (tournament: Tournament) => Boolean(tournament.raffle_enabled);

/** One main action and at most one more, chosen by where the event is in its life. */
export function siteActions(tournament: Tournament, links: SiteLinks, phase = sitePhase(tournament)): SiteAction[] {
  const sponsor = tournament.features?.sponsor_checkout ? { label: 'Become a sponsor', to: links.sponsor } : null;
  const donate = tournament.features?.donations ? { label: 'Donate', to: links.donate } : null;
  const raffle = hasRaffle(tournament) ? { label: 'Raffle board', to: links.raffle } : null;
  const team = (tournament.team_size ?? 1) > 1;
  let actions: (SiteAction | null)[];
  switch (phase) {
    case 'open':
      actions = [{ label: team ? 'Register your team' : 'Register', to: links.register }, sponsor ?? donate ?? raffle];
      break;
    case 'waitlist':
      actions = [{ label: 'Join the waitlist', to: links.register }, sponsor ?? donate ?? raffle];
      break;
    case 'live':
      actions = [hasLeaderboard(tournament) ? { label: 'Live leaderboard', to: links.leaderboard } : null, raffle, donate];
      break;
    case 'finished':
      actions = [hasLeaderboard(tournament) ? { label: 'See the results', to: links.leaderboard } : null, raffle];
      break;
    default:
      actions = [sponsor, donate, raffle];
  }
  return actions.filter((action): action is SiteAction => Boolean(action)).slice(0, 2);
}

export interface SiteProgress {
  percent: number;
  label: string;
  /** Set once the field is most of the way full. */
  spotsLeft: string | null;
}

/** Registration progress, shown once there is something worth showing. */
export function siteProgress(tournament: Tournament): SiteProgress | null {
  if (!shouldShowRegistrationProgress(tournament)) return null;
  if (tournament.status === 'completed' || tournament.status === 'archived' || tournament.status === 'in_progress') return null;
  const summary = getPublicFacingCapacitySummary(tournament);
  // An empty bar on the first morning helps nobody.
  if (!summary.percent) return null;
  const unit = (tournament.capacity_summary?.capacity_unit ?? tournament.capacity_unit) === 'players' ? 'player spot' : 'team spot';
  const left = tournament.capacity_summary?.public_remaining ?? tournament.public_capacity_remaining;
  return {
    percent: summary.percent,
    label: summary.label,
    spotsLeft: summary.percent >= 80 && summary.percent < 100 && left > 0 ? `${left} ${unit}${left === 1 ? '' : 's'} left` : null,
  };
}

/** Status in words a golfer would use. */
export function siteStatusText(tournament: Tournament, status: TournamentPublicStatus, phase: SitePhase): string {
  const progress = siteProgress(tournament);
  if (phase === 'open' && progress?.spotsLeft) return progress.spotsLeft;
  if (phase === 'live') return 'Playing today';
  if (phase === 'finished') return 'Finished';
  if (phase === 'full') return 'The field is full';
  if (phase === 'waitlist') return 'Field full, waitlist open';
  if (phase === 'pre-open') return status.label;
  return status.label.charAt(0) + status.label.slice(1).toLowerCase();
}

export interface SupportClosedCopy {
  title: string;
  message: string;
  /** What to say before the organizer's email or phone. */
  ask: string;
  opens: { label: string; date: string } | null;
}

/**
 * Words for a sponsor or donate page with nothing to buy on it. The only opening date
 * an event carries is the one for registration, so that is what the date is called.
 */
export function supportClosedCopy(tournament: Tournament, kind: 'sponsor' | 'donate'): SupportClosedCopy {
  const lower = kind === 'sponsor' ? 'sponsorships' : 'donations';
  const phase = sitePhase(tournament);
  if (phase === 'finished' || phase === 'live') {
    return {
      title: `Online ${lower} are closed`,
      message: phase === 'finished' ? `${tournament.name} has been played.` : `${tournament.name} is being played today.`,
      ask: phase === 'live' && kind === 'sponsor' ? 'Want to sponsor today? Contact' : 'Questions? Contact',
      opens: null,
    };
  }
  const opens = phase === 'pre-open' ? lineDateParts(tournament.registration_opens_at) : null;
  return {
    title: `Online ${lower} aren’t open yet`,
    message: 'There is nothing to pay or fill in today.',
    ask: kind === 'sponsor' ? 'Want to sponsor? Contact' : 'Want to give? Contact',
    opens: opens ? { label: 'Registration opens', date: opens.long } : null,
  };
}

/** Words for someone back from paying when the page has since been switched off. */
export function supportResultCopy(result: string | null, kind: 'sponsor' | 'donate'): Pick<SupportClosedCopy, 'title' | 'message'> | null {
  if (result === 'success') {
    return kind === 'sponsor'
      ? { title: 'Thank you for your sponsorship!', message: 'Your payment is being confirmed. If your level includes players, a link to enter their names comes to your contact email.' }
      : { title: 'Thank you for your donation!', message: 'Your payment is being confirmed.' };
  }
  if (result === 'cancelled') {
    return { title: 'Checkout was cancelled', message: `No charge was made. Online ${kind === 'sponsor' ? 'sponsorships' : 'donations'} aren’t open right now.` };
  }
  return null;
}

/** What is still shut before an event opens, in one sentence. Null once anything is open. */
export function notOpenYet(tournament: Tournament, phase: SitePhase): string | null {
  const features = tournament.features;
  if (phase !== 'pre-open' || features?.sponsor_checkout !== false || features?.donations !== false) return null;
  return 'Registration, online sponsorships and online donations aren’t open yet.';
}

export interface ScheduleItem {
  time: string | null;
  label: string;
}

const TIME = String.raw`\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?(?:\s*(?:-|–|to)\s*\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?)?|noon`;
const LEADING_TIME = new RegExp(`^(${TIME})\\s*(?:-|–|—|:|\\s)\\s*(.+)$`, 'i');
const TRAILING_TIME = new RegExp(`^(.+?)\\s*(?:-|–|—|:|\\bat\\b)\\s*(${TIME})$`, 'i');

/** Splits "7:00 AM - Check-in" (either way round) into a time and a label. */
export function parseSchedule(schedule?: string | null): ScheduleItem[] {
  return (schedule || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const lead = LEADING_TIME.exec(line);
      // A bare number ("18 holes") is not a time.
      if (lead && /[:apn]/i.test(lead[1])) return { time: lead[1].trim(), label: lead[2].trim() };
      const trail = TRAILING_TIME.exec(line);
      if (trail && /[:apn]/i.test(trail[2])) return { time: trail[2].trim(), label: trail[1].trim() };
      return { time: null, label: line };
    });
}

/** The saved schedule, or the check-in and start times when that is all there is. */
export function siteSchedule(tournament: Tournament): ScheduleItem[] {
  const saved = parseSchedule(tournament.event_schedule);
  if (saved.length > 0) return saved;
  const items: ScheduleItem[] = [];
  const checkIn = tournament.check_in_time || tournament.registration_time;
  if (checkIn) items.push({ time: checkIn, label: 'Check-in' });
  if (tournament.start_time) items.push({ time: tournament.start_time, label: tournament.shotgun_start ? 'Shotgun start' : 'First tee' });
  return items;
}

/** "Harlow Finch Memorial Golf Tournament" -> the person, then the rest. */
export function splitHonoree(name: string): { honoree: string; rest: string } | null {
  const match = /^(.+?)\s+((?:annual\s+)?(?:memorial|tribute|remembrance)\b.*)$/i.exec(name.trim());
  return match ? { honoree: match[1], rest: match[2] } : null;
}

/** "5th" reads as "5th annual". Anything longer is shown as saved. */
export function editionLabel(edition?: string | null): string | null {
  const text = edition?.trim();
  if (!text) return null;
  return /^\d+(st|nd|rd|th)$/i.test(text) ? `${text} annual` : text;
}

/** Picks a type size step so a long name never has to be cut. */
export function titleStep(title: string): 's' | 'm' | 'l' | 'xl' {
  const longestWord = Math.max(...title.split(/\s+/).map((word) => word.length));
  if (title.length > 58 || longestWord > 16) return 'xl';
  if (title.length > 36 || longestWord > 12) return 'l';
  if (title.length > 20 || longestWord > 9) return 'm';
  return 's';
}

export function feeItems(feeIncludes?: string | null): string[] {
  return (feeIncludes || '')
    .split(/[•·,;\n]+/)
    .map((item) => item.replace(/^and\s+/i, '').trim())
    .filter(Boolean)
    .map((item) => item.charAt(0).toUpperCase() + item.slice(1));
}

const FALLBACK_TIER_ORDER = ['title', 'platinum', 'gold', 'silver', 'bronze', 'hole'];

export interface SponsorGroup {
  key: string;
  label: string;
  sponsors: Sponsor[];
}

export function sponsorGroups(tournament: Tournament): SponsorGroup[] {
  if (tournament.show_public_sponsors === false || !tournament.sponsors?.length) return [];
  const tiers = new Map((tournament.sponsor_tiers || []).map((tier) => [tier.key, tier]));
  const rank = (key: string) => tiers.get(key)?.sort_order
    ?? (FALLBACK_TIER_ORDER.includes(key) ? FALLBACK_TIER_ORDER.indexOf(key) : FALLBACK_TIER_ORDER.length);
  const groups = new Map<string, SponsorGroup>();
  for (const sponsor of tournament.sponsors) {
    const group = groups.get(sponsor.tier) ?? {
      key: sponsor.tier,
      label: tiers.get(sponsor.tier)?.label || sponsor.tier_display || sponsor.tier,
      sponsors: [],
    };
    group.sponsors.push(sponsor);
    groups.set(sponsor.tier, group);
  }
  for (const group of groups.values()) {
    group.sponsors.sort((a, b) => (a.hole_number ?? 0) - (b.hole_number ?? 0) || a.name.localeCompare(b.name));
  }
  return [...groups.values()].sort((a, b) => rank(a.key) - rank(b.key));
}

/** Sponsors with a hole of their own, by hole number. */
export function holeSponsorNames(tournament: Tournament): Map<number, string> {
  if (tournament.show_public_sponsors === false) return new Map();
  return new Map((tournament.sponsors || []).filter((sponsor) => sponsor.hole_number != null).map((sponsor) => [sponsor.hole_number!, sponsor.name]));
}

/**
 * Names for the hole board, only when they tell the whole story. With two courses there are two
 * of every hole, and with some holes sold but not yet placed the board would show them as open.
 * Then the board shows a count and the names go on the sponsor wall.
 */
export function holeBoardNames(tournament: Tournament, tier: PricedSponsorTier | null): Map<number, string> {
  if ((tournament.course_configs?.length ?? 0) > 1) return new Map();
  const names = holeSponsorNames(tournament);
  const total = tournament.total_holes || 18;
  const sold = tier?.sold_out ? Math.min(total, tier.max_quantity ?? total) : holesTaken(tier, total);
  return names.size >= sold ? names : new Map();
}

/** How many tee boxes to mark as taken, from the hole tier's own counts. */
export function holesTaken(tier: PricedSponsorTier | null, totalHoles: number): number {
  if (!tier) return 0;
  if (tier.sold_out) return totalHoles;
  if (tier.max_quantity == null || tier.remaining_quantity == null) return 0;
  return Math.min(totalHoles, Math.max(0, tier.max_quantity - tier.remaining_quantity));
}

export type { LineDateParts };
export { lineDateParts };

/** The event's own pages, in the order someone needs them. Nothing is sold once play starts. */
export function siteNav(tournament: Tournament, links: Pick<SiteLinks, 'event' | 'sponsor' | 'donate' | 'raffle' | 'leaderboard'>): SiteAction[] {
  const phase = sitePhase(tournament);
  const played = phase === 'live' || phase === 'finished';
  const nav: SiteAction[] = [{ label: 'The event', to: links.event }];
  if (tournament.features?.sponsor_checkout && !played) nav.push({ label: 'Sponsor', to: links.sponsor });
  if (tournament.features?.donations) nav.push({ label: 'Donate', to: links.donate });
  if (hasRaffle(tournament)) nav.push({ label: 'Raffle', to: links.raffle });
  if (hasLeaderboard(tournament) && played) nav.push({ label: 'Leaderboard', to: links.leaderboard });
  return nav;
}

/** When to be there, for the morning itself: "Check-in 7:00 AM, shotgun start 8:30 AM". */
export function dayTimes(tournament: Tournament): string | null {
  const checkIn = tournament.check_in_time || tournament.registration_time;
  const words = [
    checkIn ? `check-in ${checkIn}` : null,
    tournament.start_time ? `${tournament.shotgun_start ? 'shotgun start' : 'first tee'} ${tournament.start_time}` : null,
  ].filter(Boolean).join(', ');
  // The hour and its AM or PM stay on one line.
  return words ? (words.charAt(0).toUpperCase() + words.slice(1)).replace(/(\d) ([ap]\.?m)/gi, '$1\u00a0$2') : null;
}

/** An all-day entry, built only from what is on file. The times go in the notes, since no end time is known. */
function calendarEntry(tournament: Tournament, eventUrl?: string) {
  const date = lineDateParts(tournament.event_date);
  if (!date) return null;
  const day = new Date(`${date.month} ${date.day}, ${date.year} 12:00`);
  const stamp = (value: Date) => `${value.getFullYear()}${String(value.getMonth() + 1).padStart(2, '0')}${String(value.getDate()).padStart(2, '0')}`;
  const next = new Date(day);
  next.setDate(day.getDate() + 1);
  return {
    start: stamp(day),
    end: stamp(next),
    place: [tournament.location_name, tournament.location_address].filter(Boolean).join(', '),
    notes: [dayTimes(tournament)?.replace(/\u00a0/g, ' '), eventUrl].filter(Boolean).join('\n'),
  };
}

export function calendarLink(tournament: Tournament, eventUrl?: string): string | null {
  const entry = calendarEntry(tournament, eventUrl);
  if (!entry) return null;
  const query = new URLSearchParams({ action: 'TEMPLATE', text: tournament.name, dates: `${entry.start}/${entry.end}` });
  if (entry.place) query.set('location', entry.place);
  if (entry.notes) query.set('details', entry.notes);
  return `https://calendar.google.com/calendar/render?${query}`;
}

/** The same entry as a calendar file, for Apple Calendar and Outlook. */
export function calendarFile(tournament: Tournament, eventUrl: string, now = new Date()): string | null {
  const entry = calendarEntry(tournament, eventUrl);
  if (!entry) return null;
  const text = (value: string) => value.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HafaGolf//Event//EN', 'BEGIN:VEVENT',
    `UID:event-${tournament.id}@hafagolf`, `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, '')}`,
    `DTSTART;VALUE=DATE:${entry.start}`, `DTEND;VALUE=DATE:${entry.end}`, `SUMMARY:${text(tournament.name)}`,
    entry.place && `LOCATION:${text(entry.place)}`, entry.notes && `DESCRIPTION:${text(entry.notes)}`, `URL:${eventUrl}`,
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean).join('\r\n') + '\r\n';
}

/** How wide a title's longest word runs, counted in average letters, so it can be set small enough not to break. */
export function longestWord(title: string, capitals = false): number {
  const size = (letter: string) => capitals
    ? /[MW]/.test(letter) ? 1.35 : /[IJ1.,'’]/.test(letter) ? 0.5 : 1
    : /[mw]/i.test(letter) ? 1.45 : /[iljtfrI1.,'’]/.test(letter) ? 0.62 : 1;
  const width = (word: string) => [...(capitals ? word.toUpperCase() : word)].reduce((sum, letter) => sum + size(letter), 0);
  return Math.max(1, ...title.split(/\s+/).map(width));
}

export interface SiteContact {
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
}

const hostOf = (url?: string | null) => {
  try {
    return url ? new URL(url).hostname.toLowerCase() : null;
  } catch {
    return null;
  }
};

/** What an organization publishes about itself. Its own golf address is where the reader already is. */
/** Who to ask about one event: its own contact, or the organization's. */
export function eventContact(tournament: Pick<Tournament, 'contact_name' | 'contact_phone' | 'contact_email'>, organization?: Parameters<typeof orgContact>[0]): SiteContact {
  const base = orgContact(organization);
  return { ...base, name: tournament.contact_name || null, phone: tournament.contact_phone || base.phone, email: tournament.contact_email || base.email };
}

export function orgContact(organization?: { contact_phone?: string | null; contact_email?: string | null; website_url?: string | null; primary_host?: string | null } | null): SiteContact {
  const website = organization?.website_url;
  const here = Boolean(organization?.primary_host && hostOf(website) === organization.primary_host.toLowerCase());
  return { phone: organization?.contact_phone, email: organization?.contact_email, website: here ? null : website };
}
