import type { ThemePackId } from '../../utils/themePacks';

// Every tournament, person, and business on the platform homepage is fictional sample data.
// People and businesses follow the shared demo-data rules: distinctive names, "(demo)" markers.

export type SampleStyleId = 'memorial' | 'charity' | 'alumni';

export interface SampleTournamentStyle {
  id: SampleStyleId;
  label: string;
  packId: ThemePackId;
  eyebrow: string;
  edition?: string;
  tournamentName: string;
  dateLabel: string;
  formatLabel: string;
  teamsRegistered: number;
  teamCapacity: number;
  sponsorTier: string;
  sponsorName: string;
  raffleHighlight: string;
  ctaLabel: string;
  brandPrimary: string;
  brandAccent: string;
}

export const SAMPLE_STYLES: SampleTournamentStyle[] = [
  {
    id: 'memorial',
    label: 'Memorial',
    packId: 'memorial-formal',
    eyebrow: 'In loving memory',
    edition: '12th',
    tournamentName: 'Pacific Links Memorial Classic',
    dateLabel: 'Saturday, March 13',
    formatLabel: 'Shotgun start 7:00 AM · Teams of four',
    teamsRegistered: 31,
    teamCapacity: 36,
    sponsorTier: 'Tribute hole sponsor',
    sponsorName: 'Bluefin Ledger Co. (demo)',
    raffleHighlight: 'Scholarship raffle at the banquet',
    ctaLabel: 'Register a team',
    brandPrimary: '#1e3553',
    brandAccent: '#b68b3a',
  },
  {
    id: 'charity',
    label: 'Charity',
    packId: 'charity-bright',
    eyebrow: 'Raising funds for youth sports',
    tournamentName: 'Island Youth Charity Cup',
    dateLabel: 'Sunday, May 2',
    formatLabel: 'Scramble · 8:00 AM tee times',
    teamsRegistered: 22,
    teamCapacity: 30,
    sponsorTier: 'Eagle sponsor',
    sponsorName: 'Coral Lantern Studio (demo)',
    raffleHighlight: '$5 tickets · 6 for $25 · drawn live',
    ctaLabel: 'Join the cup',
    brandPrimary: '#0f766e',
    brandAccent: '#f97316',
  },
  {
    id: 'alumni',
    label: 'Alumni',
    packId: 'crest-classic',
    eyebrow: 'Class reunion weekend',
    tournamentName: 'Heritage Alumni Invitational',
    dateLabel: 'Saturday, August 21',
    formatLabel: '2-Person Scramble · Alumni and friends',
    teamsRegistered: 18,
    teamCapacity: 24,
    sponsorTier: 'Crest sponsor',
    sponsorName: 'Tidepool Logistics (demo)',
    raffleHighlight: 'Class gift raffle and putting contest',
    ctaLabel: 'Register your team',
    brandPrimary: '#6b1d2f',
    brandAccent: '#c9a24a',
  },
];

export interface SampleGolfer {
  id: string;
  firstName: string;
  lastName: string;
  team: string;
}

export const SAMPLE_GOLFERS: SampleGolfer[] = [
  { id: 'abara', firstName: 'Fenwick', lastName: 'Abara', team: 'Team 4 · Hole 7' },
  { id: 'halvorsen', firstName: 'Greer', lastName: 'Halvorsen', team: 'Team 9 · Hole 12' },
  { id: 'lindqvist', firstName: 'Avery', lastName: 'Lindqvist', team: 'Team 4 · Hole 7' },
  { id: 'tarrant', firstName: 'Milo', lastName: 'Tarrant', team: 'Team 15 · Hole 2' },
];

export type CheckInLane = 'A–J' | 'K–Z';

export function laneFor(lastName: string): CheckInLane {
  const initial = lastName.trim().charAt(0).toUpperCase();
  return initial >= 'A' && initial <= 'J' ? 'A–J' : 'K–Z';
}

export interface SamplePayoutLine {
  label: string;
  amount: number;
}

export const SAMPLE_PAYOUT_LINES: SamplePayoutLine[] = [
  { label: 'Team registrations', amount: 14400 },
  { label: 'Sponsorships', amount: 9750 },
  { label: 'Raffle sales', amount: 3125 },
];

export function payoutTotal(lines: SamplePayoutLine[] = SAMPLE_PAYOUT_LINES): number {
  return lines.reduce((sum, line) => sum + line.amount, 0);
}

export const SAMPLE_RAFFLE_DRAW = {
  ticketNumber: '0427',
  prize: 'Dinner for four',
  donor: 'Starfruit Lane Café (demo)',
};

export const formatUsd = (amount: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(amount);
