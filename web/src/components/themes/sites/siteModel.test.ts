import { describe, expect, it } from 'vitest';
import type { PricedSponsorTier, Tournament } from '../../../services/api';
import { benefitsCountPlayers, fullFieldNote, lineDateParts } from '../line/lineContent';
import { calendarFile, calendarLink, dayTimes, holeBoardNames, longestWord, notOpenYet, orgContact, siteActions, siteNav, sitePhase, supportClosedCopy, titleStep, type SiteLinks } from './siteModel';

const event = (over: Partial<Tournament>) => ({ name: 'Spring Open', status: 'closed', registration_open: false, can_register: false, event_date: '2099-05-15', ...over }) as Tournament;

describe('supportClosedCopy', () => {
  it('takes its date from the event and calls it what it is', () => {
    const copy = supportClosedCopy(event({ registration_opens_at: '2099-03-15' }), 'sponsor');
    expect(copy.title).toBe("Online sponsorships aren’t open yet");
    expect(copy.opens).toEqual({ label: 'Registration opens', date: 'Sunday, March 15, 2099' });
  });

  it('promises no date when the event has none', () => {
    const copy = supportClosedCopy(event({ registration_opens_at: null }), 'donate');
    expect(copy.title).toBe("Online donations aren’t open yet");
    expect(copy.opens).toBeNull();
    expect(copy.message).not.toMatch(/soon|\d/);
  });

  it('says so when the event is over', () => {
    expect(supportClosedCopy(event({ status: 'completed' }), 'donate').title).toBe('Online donations are closed');
  });
});

describe('notOpenYet', () => {
  const paused = { sponsor_checkout: false, donations: false } as Tournament['features'];
  it('speaks only when registration, sponsoring and giving are all shut', () => {
    expect(notOpenYet(event({ features: paused }), 'pre-open')).toContain("aren’t open yet");
    expect(notOpenYet(event({ features: { ...paused, donations: true } as Tournament['features'] }), 'pre-open')).toBeNull();
    expect(notOpenYet(event({ features: paused }), 'closed')).toBeNull();
  });
});

it('reads dates saved in words and leaves anything else alone', () => {
  expect(lineDateParts('January 9, 2026')?.long).toBe('Friday, January 9, 2026');
  expect(lineDateParts('To be announced')).toBeNull();
});

it('steps the title down for long names and long words', () => {
  expect(titleStep('Banyan Cup')).toBe('s');
  expect(titleStep('Supercalifragilisticexpialidocious')).toBe('xl');
});

it('offers the waitlist only while it has room', () => {
  const full = { status: 'open', registration_open: true, at_capacity: true, waitlist_enabled: true, features: {} } as Partial<Tournament>;
  const links = { register: '/register' } as SiteLinks;
  expect(sitePhase(event({ ...full, can_register: true }))).toBe('waitlist');
  expect(sitePhase(event({ ...full, can_register: false }))).toBe('full');
  expect(siteActions(event({ ...full, can_register: false }), links)).toEqual([]);
});

describe('holeBoardNames', () => {
  const sponsor = (id: number, hole_number: number, course_key?: string) => ({ id, name: `Sample ${id}`, tier: 'hole', hole_number, course_key });
  const tier = (over: Partial<PricedSponsorTier>) => ({ key: 'hole', max_quantity: 18, remaining_quantity: 16, sold_out: false, ...over }) as PricedSponsorTier;
  const two = event({ sponsors: [sponsor(1, 1), sponsor(2, 5)] as Tournament['sponsors'] });

  it('names the holes once every sold hole has been placed', () => {
    expect(holeBoardNames(two, tier({})).get(5)).toBe('Sample 2');
    expect(holeBoardNames(two, null).size).toBe(2);
  });

  it('leaves a count when more holes are sold than placed', () => {
    expect(holeBoardNames(two, tier({ remaining_quantity: 10 })).size).toBe(0);
    expect(holeBoardNames(two, tier({ remaining_quantity: 0, sold_out: true })).size).toBe(0);
  });

  it('never lets one course overwrite another', () => {
    const courses = [{ key: 'north' }, { key: 'south' }] as Tournament['course_configs'];
    const both = event({ course_configs: courses, sponsors: [sponsor(1, 1, 'north'), sponsor(2, 1, 'south')] as Tournament['sponsors'] });
    expect(holeBoardNames(both, null).size).toBe(0);
  });
});

describe('siteNav', () => {
  const links = { event: '/e', sponsor: '/s', donate: '/d', raffle: '/r', leaderboard: '/l' };
  const all = { features: { sponsor_checkout: true, donations: true, live_scoring: true } as Tournament['features'], raffle_enabled: true };
  const labels = (over: Partial<Tournament>) => siteNav(event({ ...all, ...over }), links).map((item) => item.label);
  it('stops offering sponsorships once play starts, and brings in the scores', () => {
    expect(labels({ status: 'open' })).toEqual(['The event', 'Sponsor', 'Donate', 'Raffle']);
    expect(labels({ status: 'in_progress' })).toEqual(['The event', 'Donate', 'Raffle', 'Leaderboard']);
    expect(labels({ status: 'completed' })).toEqual(['The event', 'Donate', 'Raffle', 'Leaderboard']);
  });
});

it('puts only what is on file into the calendar', () => {
  expect(calendarLink(event({ event_date: '2027-12-31' }))).toContain('dates=20271231%2F20280101');
  expect(calendarLink(event({ event_date: '2027-12-31' }))).not.toContain('location');
  expect(calendarLink(event({ event_date: undefined }))).toBeNull();
});

it('gives the times that matter on the day', () => {
  expect(dayTimes(event({ check_in_time: '7:00 AM', start_time: '8:30 AM', shotgun_start: true }))).toBe('Check-in 7:00\u00a0AM, shotgun start 8:30\u00a0AM');
  expect(dayTimes(event({}))).toBeNull();
});

it('hides a website only when it is the site the reader is already on', () => {
  expect(orgContact({ primary_host: 'club.org', website_url: 'https://club.org/' }).website).toBeNull();
  expect(orgContact({ primary_host: 'club.org', website_url: 'https://club.org.au/' }).website).toBe('https://club.org.au/');
  expect(orgContact({ primary_host: 'club.org', website_url: 'not a url' }).website).toBe('not a url');
});

it('drops the player count only when a benefit gives the same one', () => {
  const says = (...benefits: string[]) => benefitsCountPlayers({ included_player_slots: 4, benefits });
  expect(says('2 Two-Person Teams (4 players)')).toBe(true);
  expect(says('Logo in every player gift bag')).toBe(false);
  expect(says('14 player prizes')).toBe(false);
});

it('writes the same entry as a calendar file, with the times and the link in the notes', () => {
  const day = event({ id: 7, name: 'Sample Open; Day 1, North', event_date: '2027-05-15', location_name: 'Sample Links', check_in_time: '7:00 AM' });
  const file = calendarFile(day, 'https://example.com/open', new Date('2027-01-02T03:04:05.678Z'))!;
  expect(file).toContain('DTSTAMP:20270102T030405Z\r\nDTSTART;VALUE=DATE:20270515\r\nDTEND;VALUE=DATE:20270516\r\n');
  expect(file).toContain('SUMMARY:Sample Open\\; Day 1\\, North\r\n');
  expect(file).toContain('DESCRIPTION:Check-in 7:00 AM\\nhttps://example.com/open\r\n');
  expect(new URL(calendarLink(day, 'https://example.com/open')!).searchParams.get('details')).toBe('Check-in 7:00 AM\nhttps://example.com/open');
  expect(calendarFile(event({ event_date: undefined }), 'https://example.com/open')).toBeNull();
});

it('says in the calendar entry itself that a date is tentative', () => {
  const day = event({ id: 7, name: 'Sample Open', event_date: '2027-05-15', tentative_date: true });
  const file = calendarFile(day, 'https://example.com/open')!;
  expect(file).toContain('SUMMARY:Sample Open (tentative date)\r\n');
  expect(file).toContain('DESCRIPTION:The date is tentative and may change.\\nhttps://example.com/open\r\n');
  expect(new URL(calendarLink(day)!).searchParams.get('text')).toBe('Sample Open (tentative date)');
});

it('measures a title by its longest word', () => {
  expect(longestWord('A Samplewood Day')).toBeGreaterThan(longestWord('Sample wood day'));
  expect(longestWord('MMMM', true)).toBeCloseTo(5.4);
});

it('sends sponsors to the organizer first when the field is full and a level comes with players', () => {
  const level = (over: object) => ({ id: 1, key: 'gold', label: 'Gold', price_cents: 250000, benefits: [], included_player_slots: 4, max_quantity: 4, remaining_quantity: 2, sold_out: false, ...over }) as never;
  expect(fullFieldNote({ at_capacity: true }, [level({})], true)).toContain('Ask the organizer');
  expect(fullFieldNote({ at_capacity: true }, [level({})], false)).not.toContain('organizer');
  expect(fullFieldNote({ at_capacity: false }, [level({})], true)).toBeNull();
  expect(fullFieldNote({ at_capacity: true }, [level({ included_player_slots: 0 }), level({ sold_out: true })], true)).toBeNull();
});
