import { describe, expect, it } from 'vitest';
import type { Tournament } from '../../../services/api';
import { lineDateParts } from '../line/lineContent';
import { notOpenYet, supportClosedCopy, titleStep } from './siteModel';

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
