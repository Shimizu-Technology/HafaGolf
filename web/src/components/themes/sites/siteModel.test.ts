import { describe, expect, it } from 'vitest';
import type { PricedSponsorTier, Tournament } from '../../../services/api';
import { lineDateParts } from '../line/lineContent';
import { holeBoardNames, notOpenYet, siteActions, sitePhase, supportClosedCopy, titleStep, type SiteLinks } from './siteModel';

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
