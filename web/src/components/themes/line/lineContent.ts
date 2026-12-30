import type { PricedSponsorTier, Tournament } from '../../../services/api';
import { formatEntryFeeDisplay } from '../../../utils/teamRegistration';
import { isDateTentative, isPriceTentative } from '../../../utils/tentativeDetails';
import type { ScorecardFact } from './Scorecard';

export interface LineNavLink {
  label: string;
  to: string;
}

/**
 * Copy and facts for crest-classic pages, built only from tournament and tier
 * data. Nothing here is written for a specific client.
 */

function parseIsoDate(dateStr?: string | null): Date | null {
  if (!dateStr) return null;
  const text = dateStr.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  // Older events carry their date in words ("May 9, 2026").
  if (!match && !/^[a-z]+\.? \d{1,2},? \d{4}$/i.test(text)) return null;
  const date = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

export interface LineDateParts {
  weekday: string;
  month: string;
  day: string;
  year: string;
  short: string;
  long: string;
  /** The organizer has not confirmed it. Don't show it without saying so. */
  tentative?: boolean;
}

export function lineDateParts(dateStr?: string | null): LineDateParts | null {
  const date = parseIsoDate(dateStr);
  if (!date) return null;
  return {
    weekday: date.toLocaleDateString('en-US', { weekday: 'long' }),
    month: date.toLocaleDateString('en-US', { month: 'short' }),
    day: String(date.getDate()),
    year: String(date.getFullYear()),
    short: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    long: date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }),
  };
}

/** The event's own day, with "(tentative)" after it until the organizer confirms it. */
export function eventDateParts(tournament: Tournament): LineDateParts | null {
  const date = lineDateParts(tournament.event_date);
  return date && isDateTentative(tournament) ? { ...date, long: `${date.long} (tentative)`, tentative: true } : date;
}

export function formatCurrencyCents(cents: number): string {
  return (cents / 100).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function entryFeeFact(tournament: Tournament): Pick<ScorecardFact, 'value' | 'detail'> {
  const fee = confirmedFeeFact(tournament);
  // An organizer may already have written the word into their own fee text.
  if (!isPriceTentative(tournament) || /tentative/i.test(fee.value)) return fee;
  return { value: fee.value, detail: [fee.detail, '(tentative)'].filter(Boolean).join(' ') };
}

function confirmedFeeFact(tournament: Tournament): Pick<ScorecardFact, 'value' | 'detail'> {
  if (tournament.entry_fee_display) return { value: tournament.entry_fee_display };

  const fee = formatEntryFeeDisplay(tournament);
  const standardFee = /^(\$\d+(?:\.\d{2})?)\/(player|team)$/.exec(fee);
  return standardFee ? { value: standardFee[1], detail: `per ${standardFee[2]}` } : { value: fee };
}

export function readableFee(tournament: Tournament): string {
  const { value, detail } = entryFeeFact(tournament);
  return detail ? `${value} ${detail}` : value;
}

function capacityUnitLabel(tournament: Tournament): string {
  const unit = tournament.capacity_summary?.capacity_unit ?? tournament.capacity_unit;
  return unit === 'players' ? 'players' : 'teams';
}

export function teamLabel(teamSize?: number | null): string {
  if (!teamSize || teamSize <= 1) return 'Individual play';
  return `Teams of ${teamSize}`;
}

export function startLabel(tournament: Tournament): { value: string; detail?: string } | null {
  if (tournament.shotgun_start) {
    return { value: 'Shotgun', detail: tournament.start_time ? tournament.start_time : undefined };
  }
  if (tournament.start_time) return { value: tournament.start_time };
  return null;
}

/** The day's facts, each once: date, format, start, field, entry. */
export function buildEventFacts(tournament: Tournament): ScorecardFact[] {
  const facts: ScorecardFact[] = [];
  const date = lineDateParts(tournament.event_date);
  if (date) facts.push({ label: 'Date', value: `${date.weekday.slice(0, 3)}, ${date.short}`, detail: isDateTentative(tournament) ? `${date.year} (tentative)` : date.year });
  if (tournament.format_name) {
    facts.push({ label: 'Format', value: tournament.format_name, detail: teamLabel(tournament.team_size) });
  }
  const start = startLabel(tournament);
  if (start) {
    const holes = tournament.total_holes ? `${tournament.total_holes} holes` : undefined;
    facts.push({ label: 'Start', value: start.value, detail: [start.detail, holes].filter(Boolean).join(' · ') || undefined });
  }
  if (tournament.max_capacity) {
    facts.push({ label: 'Field', value: String(tournament.max_capacity), detail: capacityUnitLabel(tournament) });
  }
  // Nobody can enter an event that has been played.
  if (tournament.status !== 'completed' && tournament.status !== 'archived') facts.push({ label: 'Entry', ...entryFeeFact(tournament) });
  return facts;
}

/** Plain-English explanation of the format, only for formats with a fixed meaning. */
export function formatExplainer(tournament: Tournament): string[] {
  const lines: string[] = [];
  const size = tournament.team_size ?? 0;
  if (tournament.tournament_format === 'scramble' && size > 1) {
    lines.push(
      size === 2
        ? 'Both players hit every shot. The team picks the better ball and both play the next shot from there.'
        : `All ${size} players hit every shot. The team picks the best ball and everyone plays the next shot from there.`
    );
  }
  if (tournament.shotgun_start) {
    lines.push(`Shotgun start: every ${size > 1 ? 'team' : 'group'} tees off at the same time, from holes all around the course, and plays the full round.`);
  }
  return lines;
}

export interface LineFaqItem {
  question: string;
  answer: string;
}

function joinWith(items: string[], word: 'or' | 'and'): string {
  if (items.length <= 1) return items.join('');
  if (items.length === 2) return `${items[0]} ${word} ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, ${word} ${items[items.length - 1]}`;
}

const joinList = (items: string[]) => joinWith(items, 'or');

export function buildFaq(
  tournament: Tournament,
  tiers: PricedSponsorTier[],
  registrationOpensLabel?: string | null,
  { organizationPaymentMode, showContact = true, beforeOpening = false, signUpsOver = false }: {
    organizationPaymentMode?: Tournament['payment_mode'] | null;
    showContact?: boolean;
    /** Registration has not opened, so paying is something for later. */
    beforeOpening?: boolean;
    /** Nobody can enter any more, so how to pay for it is no longer a question. */
    signUpsOver?: boolean;
  } = {},
): LineFaqItem[] {
  const faq: LineFaqItem[] = [];
  const size = tournament.team_size ?? 0;

  if (registrationOpensLabel) {
    const available = [
      tournament.features?.sponsor_checkout && 'sponsorships',
      tournament.features?.donations && 'donations',
    ].filter((item): item is string => Boolean(item));
    const availability = joinWith(available, 'and');
    faq.push({
      question: 'When can I register?',
      answer: availability
        ? `${registrationOpensLabel}. ${availability[0].toUpperCase()}${availability.slice(1)} are open now.`
        : `${registrationOpensLabel}.`,
    });
  }

  if (size > 1 || tournament.max_capacity) {
    const parts: string[] = [];
    if (size > 1) parts.push(`Teams of ${size}.`);
    if (tournament.max_capacity) parts.push(`The field is limited to ${tournament.max_capacity} ${capacityUnitLabel(tournament)}.`);
    faq.push({ question: size > 1 ? 'How big is a team?' : 'How many can play?', answer: parts.join(' ') });
  }

  const methods: string[] = [];
  if (tournament.allow_card) methods.push('card online');
  if (tournament.allow_cash) methods.push('cash on tournament day');
  if (tournament.allow_check) {
    methods.push(tournament.checks_payable_to ? `check payable to ${tournament.checks_payable_to}` : 'check');
  }
  const paymentMode = tournament.payment_mode || organizationPaymentMode || 'offline';
  if (signUpsOver) {
    // Left out.
  } else if (tournament.payment_instructions?.trim()) {
    faq.push({ question: 'How do I pay?', answer: tournament.payment_instructions.trim() });
  } else if (paymentMode === 'offline') {
    faq.push({ question: 'How do I pay?', answer: 'No online payment is required. Pay on tournament day.' });
  } else if (methods.length > 0) {
    faq.push({ question: 'How do I pay?', answer: `${beforeOpening ? 'When registration opens: ' : ''}${readableFee(tournament)}, by ${joinList(methods)}.` });
  }

  if (tournament.fee_includes) {
    faq.push({ question: 'What does the entry fee include?', answer: tournament.fee_includes });
  }

  const withPlayers = tournament.features?.sponsor_checkout ? tiers.filter((tier) => tier.included_player_slots > 0) : [];
  if (withPlayers.length > 0) {
    const most = withPlayers.reduce((a, b) => (b.included_player_slots > a.included_player_slots ? b : a));
    faq.push({
      question: 'Do sponsorships include playing spots?',
      answer: `${joinWith(withPlayers.map((tier) => tier.label), 'and')} ${withPlayers.length === 1 ? 'includes' : 'include'} player spots, up to ${most.included_player_slots} players with ${most.label}.${tournament.at_capacity ? ' The field is full right now, so spots aren’t certain.' : ''}`,
    });
  }

  if (tournament.check_in_time || tournament.registration_time) {
    faq.push({
      question: 'When should we arrive?',
      answer: `Check-in is at ${tournament.check_in_time || tournament.registration_time}.${tournament.start_time ? ` Play starts at ${tournament.start_time}.` : ''}`,
    });
  }

  if (showContact && (tournament.contact_name || tournament.contact_email || tournament.contact_phone)) {
    const who = tournament.contact_name ? `${tournament.contact_name}` : 'The organizers';
    const how = [tournament.contact_phone, tournament.contact_email].filter(Boolean).join(' or ');
    faq.push({ question: 'Who do I ask?', answer: how ? `${who}: ${how}.` : `${who}.` });
  }

  return faq;
}

/** Every spot is taken, sponsors' included, so a level that comes with players needs a word with the organizer first, when there is one to ask. */
export function fullFieldNote(tournament: Pick<Tournament, 'at_capacity'>, tiers: PricedSponsorTier[], canAsk: boolean): string | null {
  if (!tournament.at_capacity || !tiers.some((tier) => tier.included_player_slots > 0 && !tier.sold_out)) return null;
  return canAsk
    ? 'The field is full right now. Ask the organizer about player spots before you choose a level that includes them.'
    : 'The field is full right now, so player spots with a sponsorship aren’t certain.';
}

export function findHoleTier(tiers: PricedSponsorTier[]): PricedSponsorTier | null {
  return tiers.find((tier) => tier.key === 'hole')
    ?? tiers.find((tier) => tier.key === 'hole_sponsor')
    ?? tiers.find((tier) => /\bhole\b/i.test(tier.label) && !/\bhole[\s-]+in[\s-]+one\b/i.test(tier.label))
    ?? null;
}

export function holeTierCaption(tier: PricedSponsorTier | null, totalHoles?: number | null): string | undefined {
  if (!tier) return undefined;
  const total = tier.max_quantity ?? totalHoles ?? null;
  if (tier.sold_out) return `Every tee box has a sponsor. ${tier.label}s are sold out.`;
  if (total != null && tier.remaining_quantity != null) {
    return `${tier.remaining_quantity} of ${total} tee boxes open for a ${tier.label.toLowerCase()} at ${formatCurrencyCents(tier.price_cents)}.`;
  }
  return `${tier.label}: ${formatCurrencyCents(tier.price_cents)}.`;
}

export function lineInitials(name?: string | null): string {
  const words = (name || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  if (words[0].length <= 3 && words[0] === words[0].toUpperCase()) return words[0];
  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

/** True when a benefit already says how many players are included, such as "2 teams (4 players)". */
export function benefitsCountPlayers(tier: Pick<PricedSponsorTier, 'benefits' | 'included_player_slots'>): boolean {
  const count = new RegExp(`\\b${tier.included_player_slots}[ -](player|golfer|playing)`, 'i');
  return tier.benefits.some((benefit) => count.test(benefit));
}
