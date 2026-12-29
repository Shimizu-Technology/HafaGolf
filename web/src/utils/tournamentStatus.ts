import type { StatusTone } from '../components/ui/PublicPrimitives';
import type { Tournament } from '../services/api';
import { getRegistrationStatusLabel } from './capacity';

export interface TournamentPublicStatus {
  label: string;
  tone: StatusTone;
  isPreOpen: boolean;
}

function parseCalendarDate(dateStr?: string | null): Date | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const parsed = new Date(year, month - 1, day);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export function formatRegistrationOpensLabel(dateStr?: string | null): string {
  const parsed = parseCalendarDate(dateStr);
  if (!parsed) return 'Registration isn’t open yet';

  const today = startOfToday();
  const monthsAway =
    (parsed.getFullYear() - today.getFullYear()) * 12 + (parsed.getMonth() - today.getMonth());
  const includeYear = monthsAway >= 11 || parsed.getFullYear() < today.getFullYear();

  const formatted = parsed.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    ...(includeYear ? { year: 'numeric' } : {}),
  });

  return `Registration opens ${formatted}`;
}

export function isTournamentPreOpen(
  tournament: Pick<
    Tournament,
    'status' | 'registration_open' | 'walkin_registration_open' | 'registration_opens_at' | 'registration_deadline' | 'confirmed_count' | 'event_date'
  >
): boolean {
  if (tournament.registration_open || tournament.walkin_registration_open) return false;
  if (tournament.status === 'in_progress' || tournament.status === 'completed' || tournament.status === 'archived') {
    return false;
  }

  if (tournament.registration_deadline) {
    const deadline = new Date(tournament.registration_deadline);
    if (!Number.isNaN(deadline.getTime()) && deadline.getTime() <= Date.now()) {
      return false;
    }
  }

  if (tournament.status === 'draft') return true;

  const today = startOfToday();
  if (tournament.registration_opens_at) {
    const opensDate = parseCalendarDate(tournament.registration_opens_at);
    if (opensDate && opensDate.getTime() >= today.getTime()) {
      return true;
    }
  }

  if ((tournament.confirmed_count ?? 0) > 0) return false;

  const eventDate = parseCalendarDate(tournament.event_date);
  return !eventDate || eventDate.getTime() >= today.getTime();
}

export function getTournamentPublicStatus(tournament: Tournament): TournamentPublicStatus {
  if (tournament.status === 'in_progress') {
    return { label: 'In Progress', tone: 'in_progress', isPreOpen: false };
  }
  if (tournament.status === 'completed') {
    return { label: 'Completed', tone: 'closed', isPreOpen: false };
  }
  if (tournament.status === 'archived') {
    return { label: 'Archived', tone: 'closed', isPreOpen: false };
  }

  if (isTournamentPreOpen(tournament)) {
    return {
      label: formatRegistrationOpensLabel(tournament.registration_opens_at),
      tone: 'coming_soon',
      isPreOpen: true,
    };
  }

  if (!tournament.registration_open) {
    return { label: 'Registration Closed', tone: 'closed', isPreOpen: false };
  }

  const statusLabel = getRegistrationStatusLabel(tournament);
  if (statusLabel === 'Waitlist Open') {
    return { label: 'Waitlist Open', tone: 'waitlist', isPreOpen: false };
  }
  if (statusLabel === 'At Capacity') {
    return { label: 'At Capacity', tone: 'closed', isPreOpen: false };
  }
  if (statusLabel === 'Public Registration Full') {
    return { label: 'Public Registration Full', tone: 'closed', isPreOpen: false };
  }
  return { label: 'Registration Open', tone: 'open', isPreOpen: false };
}

export function shouldShowRegistrationProgress(
  tournament: Pick<
    Tournament,
    'status' | 'registration_open' | 'registration_opens_at' | 'registration_deadline' | 'confirmed_count' | 'event_date'
  >
): boolean {
  if (isTournamentPreOpen(tournament)) return false;
  if (!tournament.registration_open && (tournament.confirmed_count ?? 0) === 0) return false;
  return true;
}
