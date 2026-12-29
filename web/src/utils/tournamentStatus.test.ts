import { describe, expect, it } from 'vitest';
import type { Tournament } from '../services/api';
import {
  formatRegistrationOpensLabel,
  getTournamentPublicStatus,
  isTournamentPreOpen,
  shouldShowRegistrationProgress,
} from './tournamentStatus';

function makeTournament(overrides: Partial<Tournament> = {}): Tournament {
  return {
    id: 1,
    name: 'Spring Alumni Classic 2027',
    slug: 'spring-alumni-classic-2027',
    year: 2027,
    edition: '2027 Classic',
    event_type: 'golf_tournament',
    status: 'closed',
    event_date: '2027-05-15',
    registration_time: null,
    start_time: null,
    location_name: null,
    location_address: null,
    max_capacity: 144,
    reserved_slots: 0,
    entry_fee: 15000,
    entry_fee_dollars: 150,
    format_name: '2-Person Scramble',
    fee_includes: null,
    checks_payable_to: null,
    contact_name: null,
    contact_phone: null,
    registration_open: false,
    registration_opens_at: null,
    can_register: false,
    confirmed_count: 0,
    public_confirmed_count: 0,
    sponsor_confirmed_count: 0,
    sponsor_reserved_teams: 0,
    waitlist_count: 0,
    capacity_remaining: 144,
    at_capacity: false,
    public_capacity: 144,
    public_capacity_remaining: 144,
    public_at_capacity: false,
    checked_in_count: 0,
    paid_count: 0,
    pending_payment_count: 0,
    display_name: 'Spring Alumni Classic 2027',
    short_name: 'Spring Alumni Classic 2027',
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

describe('tournamentStatus pre-open state', () => {
  it('treats future closed tournament with 0 confirmed players as pre-open and hides 0% progress bars', () => {
    const preOpen = makeTournament({
      status: 'closed',
      registration_open: false,
      confirmed_count: 0,
      event_date: '2027-05-15',
    });

    expect(isTournamentPreOpen(preOpen)).toBe(true);
    expect(getTournamentPublicStatus(preOpen)).toEqual({
      label: 'Registration isn’t open yet',
      tone: 'coming_soon',
      isPreOpen: true,
    });
    expect(shouldShowRegistrationProgress(preOpen)).toBe(false);
  });

  it('formats scheduled opening dates cleanly as "Registration opens March 15"', () => {
    const scheduled = makeTournament({
      status: 'closed',
      registration_open: false,
      registration_opens_at: '2027-03-15',
      confirmed_count: 0,
    });

    expect(formatRegistrationOpensLabel('2027-03-15')).toBe('Registration opens March 15');
    expect(getTournamentPublicStatus(scheduled)).toEqual({
      label: 'Registration opens March 15',
      tone: 'coming_soon',
      isPreOpen: true,
    });
    expect(shouldShowRegistrationProgress(scheduled)).toBe(false);
  });

  it('shows Registration Closed (not pre-open) once registrations were accepted and then closed', () => {
    const closedAfterOpen = makeTournament({
      status: 'closed',
      registration_open: false,
      confirmed_count: 42,
    });

    expect(isTournamentPreOpen(closedAfterOpen)).toBe(false);
    expect(getTournamentPublicStatus(closedAfterOpen)).toEqual({
      label: 'Registration Closed',
      tone: 'closed',
      isPreOpen: false,
    });
    expect(shouldShowRegistrationProgress(closedAfterOpen)).toBe(true);
  });

  it('shows Registration Open and enables progress bar when registration_open is true', () => {
    const open = makeTournament({
      status: 'open',
      registration_open: true,
      can_register: true,
      confirmed_count: 0,
    });

    expect(isTournamentPreOpen(open)).toBe(false);
    expect(getTournamentPublicStatus(open)).toEqual({
      label: 'Registration Open',
      tone: 'open',
      isPreOpen: false,
    });
    expect(shouldShowRegistrationProgress(open)).toBe(true);
  });

  it('does not mark walk-in-only events as pre-open', () => {
    const walkinOnly = makeTournament({
      status: 'open',
      registration_open: false,
      walkin_registration_open: true,
      confirmed_count: 0,
    });

    expect(isTournamentPreOpen(walkinOnly)).toBe(false);
    expect(getTournamentPublicStatus(walkinOnly)).toEqual({
      label: 'Registration Closed',
      tone: 'closed',
      isPreOpen: false,
    });
  });
});
