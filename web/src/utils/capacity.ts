import type { CapacitySummary, CapacityUnit } from '../services/api';

type CapacityRecord = {
  max_capacity?: number | null;
  confirmed_count?: number | null;
  paid_count?: number | null;
  public_confirmed_count?: number | null;
  sponsor_confirmed_count?: number | null;
  sponsor_reserved_teams?: number | null;
  public_capacity?: number | null;
  at_capacity?: boolean;
  public_at_capacity?: boolean;
  waitlist_enabled?: boolean;
  waitlist_max?: number | null;
  capacity_unit?: CapacityUnit;
  capacity_summary?: CapacitySummary;
};

export function getTotalConfirmed(record: CapacityRecord) {
  if (record.capacity_summary) {
    return record.capacity_summary.confirmed_units ?? 0;
  }
  return record.confirmed_count ?? 0;
}

export function getPublicConfirmed(record: CapacityRecord) {
  if (record.capacity_summary) {
    return record.capacity_summary.public_confirmed_units ?? getTotalConfirmed(record);
  }
  return record.public_confirmed_count ?? getTotalConfirmed(record);
}

export function getSponsorConfirmed(record: CapacityRecord) {
  if (record.capacity_summary) {
    return record.capacity_summary.sponsor_confirmed_units ?? 0;
  }
  return record.sponsor_confirmed_count ?? 0;
}

export function getSponsorReservedTeams(record: CapacityRecord) {
  if (record.capacity_summary) {
    return record.capacity_summary.sponsor_reserved ?? 0;
  }
  return record.sponsor_reserved_teams ?? 0;
}

export function getPublicCapacity(record: CapacityRecord) {
  if (record.capacity_summary) {
    return record.capacity_summary.public_capacity ?? record.capacity_summary.max_capacity ?? record.max_capacity ?? null;
  }
  return record.public_capacity ?? record.max_capacity ?? null;
}

export function isAtCapacity(record: CapacityRecord) {
  if (record.capacity_summary) {
    return record.capacity_summary.at_capacity === true;
  }
  return record.at_capacity === true;
}

export function isPublicAtCapacity(record: CapacityRecord) {
  if (record.capacity_summary) {
    return record.capacity_summary.public_at_capacity === true;
  }
  return record.public_at_capacity === true;
}

/** Places a public sign-up can still take, in the event's own unit. Null when the field has no limit, or none is known. */
export function publicPlacesOpen(record: CapacityRecord): number | null {
  if (isAtCapacity(record) || isPublicAtCapacity(record)) return 0;
  const summary = record.capacity_summary;
  if (!summary || summary.max_capacity == null) return null;
  const left = Math.min(summary.public_remaining ?? Infinity, summary.remaining ?? Infinity);
  return Number.isFinite(left) ? Math.max(0, left) : null;
}

/** Places left on the waitlist. Null when it has no limit, or how many are waiting isn't known. */
export function waitlistPlacesOpen(record: CapacityRecord): number | null {
  if (!record.waitlist_enabled) return 0;
  if (!record.waitlist_max || record.waitlist_max <= 0 || !record.capacity_summary) return null;
  return Math.max(0, record.waitlist_max - (record.capacity_summary.waitlist_units ?? 0));
}

/** The server's own rule: a whole team goes in the field, on the waitlist, or nowhere. It is never split. */
export function registrationFit(record: CapacityRecord, playerCount: number): 'field' | 'waitlist' | 'none' {
  const unit = record.capacity_summary?.capacity_unit ?? record.capacity_unit;
  const needed = unit === 'teams' ? 1 : Math.max(1, playerCount);
  if ((publicPlacesOpen(record) ?? Infinity) >= needed) return 'field';
  return (waitlistPlacesOpen(record) ?? Infinity) >= needed ? 'waitlist' : 'none';
}

export function usesReservedPublicCapacity(record: CapacityRecord) {
  const publicCapacity = getPublicCapacity(record);
  const maxCapacity = record.capacity_summary?.max_capacity ?? record.max_capacity ?? null;
  return publicCapacity != null && maxCapacity != null && publicCapacity < maxCapacity;
}

export function getPublicFacingCapacitySummary(record: CapacityRecord) {
  const unit = record.capacity_summary?.capacity_unit ?? record.capacity_unit;
  const unitLabel = unit === 'players' ? 'players' : 'teams';
  const publicCapacity = getPublicCapacity(record);
  const publicConfirmed = getPublicConfirmed(record);
  const sponsorReserved = getSponsorReservedTeams(record);
  const sponsorConfirmed = getSponsorConfirmed(record);
  const usesReservedCapacity = usesReservedPublicCapacity(record);
  const maxCapacity = record.capacity_summary?.max_capacity ?? record.max_capacity ?? null;

  if (publicCapacity == null) {
    return {
      label: `${publicConfirmed} ${unitLabel} registered`,
      secondaryLabel: sponsorReserved > 0 ? `${sponsorConfirmed} / ${sponsorReserved} sponsor-reserved spots used` : null,
      percent: null as number | null,
    };
  }

  const denominator = usesReservedCapacity ? publicCapacity : (maxCapacity ?? publicCapacity);
  const numerator = usesReservedCapacity ? publicConfirmed : getTotalConfirmed(record);
  const label = usesReservedCapacity
    ? `${numerator} / ${denominator} public spots claimed`
    : `${numerator} / ${denominator} ${unitLabel} registered`;

  const secondaryLabel = usesReservedCapacity && sponsorReserved > 0
    ? `${sponsorConfirmed} / ${sponsorReserved} sponsor-reserved spots used`
    : null;

  const percent = denominator > 0 ? Math.min(100, Math.round((numerator / denominator) * 100)) : null;

  return { label, secondaryLabel, percent };
}

export function getRegistrationStatusLabel(record: CapacityRecord) {
  const totalFull = isAtCapacity(record);
  const publicFull = isPublicAtCapacity(record);
  const waitlistEnabled = record.waitlist_enabled === true;

  if (totalFull) {
    return waitlistEnabled ? 'Waitlist Open' : 'At Capacity';
  }

  if (publicFull) {
    return waitlistEnabled ? 'Waitlist Open' : 'Public Registration Full';
  }

  return 'Registration Open';
}
