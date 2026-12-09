import { describe, expect, it } from 'vitest';
import {
  getPublicFacingCapacitySummary,
  getRegistrationStatusLabel,
  isAtCapacity,
  isPublicAtCapacity,
} from './capacity';
import {
  buildInitialPlayers,
  buildRegistrationPayload,
  calculateRegistrationTotalCents,
  canAddPlayer,
  canRemovePlayer,
  formatCapacityUnitName,
  formatEntryFeeDisplay,
  formatEntryUnitSubtitle,
  getDisplayTeamName,
  getStepNames,
  hasValidationErrors,
  normalizePhoneNumber,
  normalizeTeamSize,
  validateCaptainStep,
  validateTeammatesStep,
  validateWaiverStep,
  type TeamPlayerDraft,
} from './teamRegistration';

describe('teamRegistration helpers (1/2/4 players + partial teams)', () => {
  it('normalizes team sizes cleanly between 1 and 4', () => {
    expect(normalizeTeamSize(1)).toBe(1);
    expect(normalizeTeamSize(2)).toBe(2);
    expect(normalizeTeamSize(4)).toBe(4);
    expect(normalizeTeamSize(undefined)).toBe(2);
    expect(normalizeTeamSize(6)).toBe(4);
    expect(normalizeTeamSize(0)).toBe(2);
  });

  it('builds the right initial players for sizes 1, 2, 4, and partial foursomes', () => {
    expect(buildInitialPlayers(1, false)).toHaveLength(1);
    expect(buildInitialPlayers(2, false)).toHaveLength(2);
    expect(buildInitialPlayers(4, false)).toHaveLength(4);
    expect(buildInitialPlayers(4, true)).toHaveLength(2);
  });

  it('computes add/remove player eligibility for partial vs full teams', () => {
    expect(canAddPlayer(2, 4, true)).toBe(true);
    expect(canAddPlayer(4, 4, true)).toBe(false);
    expect(canAddPlayer(2, 4, false)).toBe(false);

    expect(canRemovePlayer(2, 4, true)).toBe(true);
    expect(canRemovePlayer(1, 4, true)).toBe(false);
    expect(canRemovePlayer(2, 4, false)).toBe(false);
    expect(canRemovePlayer(1, 1, true)).toBe(false);
  });

  it('returns 3 steps for individual tournaments and 4 steps for multi-player teams', () => {
    expect(getStepNames(1)).toEqual(['Player Info', 'Waiver', 'Review & Pay']);
    expect(getStepNames(2)).toEqual(['Team Captain', 'Partner', 'Waiver', 'Review & Pay']);
    expect(getStepNames(4)).toEqual(['Team Captain', 'Teammates', 'Waiver', 'Review & Pay']);
  });

  it('skips straight to review for individual, pair, and foursome registrations when waivers are disabled', () => {
    expect(getStepNames(1, false)).toEqual(['Player Info', 'Review & Pay']);
    expect(getStepNames(2, false)).toEqual(['Team Captain', 'Partner', 'Review & Pay']);
    expect(getStepNames(4, false)).toEqual(['Team Captain', 'Teammates', 'Review & Pay']);
  });

  it('validates captain step and requires category only when configured', () => {
    const validCaptain: TeamPlayerDraft[] = [
      {
        name: 'Alex Rivera',
        email: 'alex@example.com',
        phone: '+16715551234',
        tshirt_size: 'L',
        handicap: '12',
        waiver_accepted: true,
      },
    ];

    expect(hasValidationErrors(validateCaptainStep(validCaptain, { teamSize: 1 }))).toBe(false);

    const missingCategoryErrors = validateCaptainStep(validCaptain, {
      teamSize: 1,
      teamCategories: ['Open', 'Senior'],
      teamCategory: '',
    });
    expect(missingCategoryErrors.teamCategory).toBe('Category is required');

    const invalidCaptain: TeamPlayerDraft[] = [
      { name: '', email: 'bad-email', phone: '+1671', tshirt_size: '', handicap: '', waiver_accepted: false },
    ];
    const errors = validateCaptainStep(invalidCaptain, { handicapRequired: true });
    expect(errors.players[0]?.name).toBeDefined();
    expect(errors.players[0]?.email).toBeDefined();
    expect(errors.players[0]?.phone).toBeDefined();
    expect(errors.players[0]?.handicap).toBeDefined();
  });

  it('rejects duplicate player emails and missing names on teammates step', () => {
    const players: TeamPlayerDraft[] = [
      { name: 'Captain One', email: 'same@example.com', phone: '+16715550001', tshirt_size: '', handicap: '', waiver_accepted: true },
      { name: 'Teammate Two', email: 'SAME@example.com', phone: '', tshirt_size: '', handicap: '', waiver_accepted: true },
      { name: '', email: 'p3@example.com', phone: '', tshirt_size: '', handicap: '', waiver_accepted: true },
      { name: 'Teammate Four', email: 'p4@example.com', phone: '', tshirt_size: '', handicap: '', waiver_accepted: true },
    ];

    const errors = validateTeammatesStep(players, { teamSize: 4, allowPartialTeams: false });
    expect(errors.players[1]?.email).toContain('already listed');
    expect(errors.players[2]?.name).toBe('Full name is required');
    expect(errors.teamCategory).toBeUndefined();
  });

  it('requires every player to accept the waiver', () => {
    const players: TeamPlayerDraft[] = [
      { name: 'P1', email: 'p1@example.com', phone: '+16715550001', tshirt_size: '', handicap: '', waiver_accepted: true },
      { name: 'P2', email: '', phone: '', tshirt_size: '', handicap: '', waiver_accepted: false },
      { name: 'P3', email: '', phone: '', tshirt_size: '', handicap: '', waiver_accepted: true },
    ];

    const errors = validateWaiverStep(players);
    expect(errors.players[0]).toBeUndefined();
    expect(errors.players[1]?.waiver_accepted).toContain('Player 2');
    expect(errors.players[2]).toBeUndefined();
  });

  it('builds a clean registration payload for a 4-player foursome and strips bare +1671 on teammates', () => {
    const players: TeamPlayerDraft[] = [
      { name: '  Captain One ', email: 'CAP@Example.com', phone: '+16715550101', tshirt_size: 'L', handicap: '8.5', waiver_accepted: true },
      { name: 'Player Two', email: 'p2@example.com', phone: '+1671', tshirt_size: 'M', handicap: '', waiver_accepted: true },
      { name: 'Player Three', email: '', phone: '+16715550103', tshirt_size: 'XL', handicap: '14', waiver_accepted: true },
      { name: 'Player Four', email: 'p4@example.com', phone: '', tshirt_size: '', handicap: '', waiver_accepted: true },
    ];

    const payload = buildRegistrationPayload(
      {
        players,
        teamName: 'Island Foursome',
        teamCategory: '',
      },
      { paymentType: 'swipe_simple', organizationSlug: 'island-golf' }
    );

    expect(payload.organization_slug).toBe('island-golf');
    expect(payload.waiver_accepted).toBe(true);
    expect(payload.registration.team_name).toBe('Island Foursome');
    expect(payload.registration.team_category).toBeUndefined();
    expect(payload.registration.contact_email).toBe('cap@example.com');
    expect(payload.registration.team_members).toHaveLength(4);
    expect(payload.registration.team_members[0]).toMatchObject({
      position: 1,
      is_captain: true,
      name: 'Captain One',
      email: 'cap@example.com',
      phone: '+16715550101',
      tshirt_size: 'L',
      handicap: 8.5,
      waiver_accepted: true,
    });
    expect(payload.registration.team_members[1].phone).toBeUndefined();
    expect(payload.registration.team_members[2]).toMatchObject({
      position: 3,
      is_captain: false,
      phone: '+16715550103',
      handicap: 14,
    });
  });

  it('formats display names and unit labels properly', () => {
    expect(getDisplayTeamName('', [
      { name: 'Alice', email: '', phone: '', tshirt_size: '', handicap: '', waiver_accepted: false },
    ])).toBe('Alice');
    expect(getDisplayTeamName('', [
      { name: 'Alice', email: '', phone: '', tshirt_size: '', handicap: '', waiver_accepted: false },
      { name: 'Bob', email: '', phone: '', tshirt_size: '', handicap: '', waiver_accepted: false },
    ])).toBe('Alice & Bob');
    expect(getDisplayTeamName('', [
      { name: 'Alice', email: '', phone: '', tshirt_size: '', handicap: '', waiver_accepted: false },
      { name: 'Bob', email: '', phone: '', tshirt_size: '', handicap: '', waiver_accepted: false },
      { name: 'Cara', email: '', phone: '', tshirt_size: '', handicap: '', waiver_accepted: false },
    ])).toBe('Alice + 2 teammates');

    expect(formatEntryUnitSubtitle(1, false)).toBe('per player (individual entry)');
    expect(formatEntryUnitSubtitle(2, false)).toBe('per team (2 players)');
    expect(formatEntryUnitSubtitle(4, true)).toBe('per team (up to 4 players)');
    expect(formatCapacityUnitName('players', 1)).toBe('player');
    expect(formatCapacityUnitName('players', 10)).toBe('players');
    expect(formatCapacityUnitName('teams', 2)).toBe('teams');
  });

  it('rejects out-of-range handicap values outside -10..54 on captain and teammates', () => {
    const outOfRange: TeamPlayerDraft[] = [
      { name: 'Captain One', email: 'c@example.com', phone: '+16715550001', tshirt_size: '', handicap: '60', waiver_accepted: true },
      { name: 'Player Two', email: 'p2@example.com', phone: '', tshirt_size: '', handicap: '-12', waiver_accepted: true },
    ];

    const capErrors = validateCaptainStep(outOfRange, { handicapRequired: false });
    expect(capErrors.players[0]?.handicap).toContain('between -10 and 54');

    const teamErrors = validateTeammatesStep(outOfRange, { teamSize: 2, handicapRequired: false });
    expect(teamErrors.players[1]?.handicap).toContain('between -10 and 54');
  });

  it('reads player-unit counts from capacity_summary when capacity_unit is players', () => {
    const summary = getPublicFacingCapacitySummary({
      capacity_unit: 'players',
      max_capacity: 20,
      confirmed_count: 1,
      public_confirmed_count: 1,
      sponsor_reserved_teams: 1,
      capacity_summary: {
        capacity_unit: 'players',
        team_size: 4,
        allow_partial_teams: true,
        max_capacity: 20,
        reserved_slots: 0,
        sponsor_reserved_slots: 4,
        sponsor_reserved: 4,
        effective_reserved: 4,
        public_capacity: 16,
        confirmed_units: 6,
        public_confirmed_units: 6,
        sponsor_confirmed_units: 0,
        waitlist_units: 0,
        confirmed_registrations_count: 2,
        confirmed_players_count: 6,
        waitlist_registrations_count: 0,
        waitlist_players_count: 0,
        remaining: 14,
        public_remaining: 10,
        at_capacity: false,
        public_at_capacity: false,
      },
    });

    expect(summary.label).toBe('6 / 16 public spots claimed');
    expect(summary.secondaryLabel).toBe('0 / 4 sponsor-reserved spots used');
  });

  it('reads capacity_summary for BOTH teams and players modes even when legacy confirmed_count is 0', () => {
    const teamsRecord = {
      capacity_unit: 'teams' as const,
      max_capacity: 10,
      confirmed_count: 0,
      public_confirmed_count: 0,
      at_capacity: false,
      public_at_capacity: false,
      waitlist_enabled: true,
      capacity_summary: {
        capacity_unit: 'teams' as const,
        team_size: 2,
        allow_partial_teams: false,
        max_capacity: 10,
        reserved_slots: 0,
        sponsor_reserved_slots: 4,
        sponsor_reserved: 2,
        effective_reserved: 2,
        public_capacity: 8,
        confirmed_units: 8,
        public_confirmed_units: 8,
        sponsor_confirmed_units: 0,
        waitlist_units: 1,
        confirmed_registrations_count: 8,
        confirmed_players_count: 16,
        waitlist_registrations_count: 1,
        waitlist_players_count: 2,
        remaining: 2,
        public_remaining: 0,
        at_capacity: false,
        public_at_capacity: true,
      },
    };

    const summary = getPublicFacingCapacitySummary(teamsRecord);
    expect(summary.label).toBe('8 / 8 public spots claimed');
    expect(summary.secondaryLabel).toBe('0 / 2 sponsor-reserved spots used');
    expect(isAtCapacity(teamsRecord)).toBe(false);
    expect(isPublicAtCapacity(teamsRecord)).toBe(true);
    expect(getRegistrationStatusLabel(teamsRecord)).toBe('Waitlist Open');
  });

  it('formats entry fee display, per-player subtitles, totals, and employee payload fields accurately', () => {
    expect(formatEntryFeeDisplay({ entry_fee: 15000, team_size: 4, capacity_unit: 'players' })).toBe('$150/player');
    expect(formatEntryFeeDisplay({ entry_fee: 12500, team_size: 1, capacity_unit: 'players' })).toBe('$125/player');
    expect(formatEntryFeeDisplay({ entry_fee: 30000, team_size: 2, capacity_unit: 'teams' })).toBe('$300/team');
    expect(formatEntryFeeDisplay({ entry_fee: 15000, entry_fee_display: '$150 per golfer' })).toBe('$150 per golfer');

    expect(formatEntryUnitSubtitle(4, true, 'players')).toBe('per player (teams up to 4 players)');
    expect(formatEntryUnitSubtitle(4, false, 'players')).toBe('per player (4-player teams)');
    expect(formatEntryUnitSubtitle(2, false, 'teams')).toBe('per team (2 players)');

    // 4-player per-player tournament: 2-player partial = $300, 4-player full = $600
    expect(
      calculateRegistrationTotalCents({
        entryFeeCents: 15000,
        captainEffectiveFeeCents: 15000,
        playerCount: 2,
        teamSize: 4,
        capacityUnit: 'players',
      })
    ).toBe(30000);
    expect(
      calculateRegistrationTotalCents({
        entryFeeCents: 15000,
        captainEffectiveFeeCents: 15000,
        playerCount: 4,
        teamSize: 4,
        capacityUnit: 'players',
      })
    ).toBe(60000);
    // 2-player per-team tournament: $300 flat
    expect(
      calculateRegistrationTotalCents({
        entryFeeCents: 30000,
        captainEffectiveFeeCents: 30000,
        playerCount: 2,
        teamSize: 2,
        capacityUnit: 'teams',
      })
    ).toBe(30000);
    // Solo with employee discount: $75
    expect(
      calculateRegistrationTotalCents({
        entryFeeCents: 12500,
        captainEffectiveFeeCents: 7500,
        playerCount: 1,
        teamSize: 1,
        capacityUnit: 'players',
      })
    ).toBe(7500);

    const empPayload = buildRegistrationPayload(
      {
        players: [
          { name: 'Staff Player', email: 'staff@example.test', phone: '+16715550111', tshirt_size: '', handicap: '', waiver_accepted: true },
        ],
        teamName: '',
        teamCategory: '',
      },
      {
        paymentType: 'pay_on_day',
        organizationSlug: 'memorial-qa',
        isEmployee: true,
        employeeNumber: 'EMP-1001',
      }
    );
    expect(empPayload.is_employee).toBe(true);
    expect(empPayload.employee_number).toBe('EMP-1001');
    expect(empPayload.registration.payment_type).toBe('pay_on_day');
  });

  it('accepts local Guam phone numbers for captain and teammates and normalizes to E.164', () => {
    expect(normalizePhoneNumber('671-555-0123')).toBe('+16715550123');
    expect(normalizePhoneNumber('(671) 555-0123')).toBe('+16715550123');
    expect(normalizePhoneNumber('555-0123')).toBe('+16715550123');
    expect(normalizePhoneNumber('1-671-555-0123')).toBe('+16715550123');
    expect(normalizePhoneNumber('+16715550123')).toBe('+16715550123');
    expect(normalizePhoneNumber('+81 90 1234 5678')).toBe('+819012345678');
    expect(normalizePhoneNumber('+1671')).toBeNull();
    expect(normalizePhoneNumber('12345')).toBeNull();

    const players: TeamPlayerDraft[] = [
      {
        name: 'Captain Local',
        email: 'captain@example.test',
        phone: '671-555-0123',
        tshirt_size: 'L',
        handicap: '',
        waiver_accepted: true,
      },
      {
        name: 'Partner Local',
        email: 'partner@example.test',
        phone: '(671) 555-0199',
        tshirt_size: 'M',
        handicap: '',
        waiver_accepted: true,
      },
    ];

    expect(hasValidationErrors(validateCaptainStep(players, { teamSize: 2 }))).toBe(false);
    expect(hasValidationErrors(validateTeammatesStep(players, { teamSize: 2 }))).toBe(false);

    const payload = buildRegistrationPayload(
      { players, teamName: '', teamCategory: '' },
      { paymentType: 'stripe', organizationSlug: 'island-golf' }
    );
    expect(payload.registration.contact_phone).toBe('+16715550123');
    expect(payload.registration.team_members[0].phone).toBe('+16715550123');
    expect(payload.registration.team_members[1].phone).toBe('+16715550199');

    const badTeammate = validateTeammatesStep(
      [
        players[0],
        { ...players[1], phone: '555' },
      ],
      { teamSize: 2 }
    );
    expect(badTeammate.players[1]?.phone).toContain('671-555-0123');
  });
});
