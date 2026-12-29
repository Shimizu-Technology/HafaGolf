import { describe, expect, it } from 'vitest';
import type { Tournament } from '../../../services/api';
import { lineDateParts } from '../line/lineContent';
import { supportClosedCopy, titleStep } from './siteModel';

const event = (over: Partial<Tournament>) => ({ name: 'Spring Open', status: 'closed', registration_open: false, can_register: false, event_date: '2099-05-15', ...over }) as Tournament;

describe('supportClosedCopy', () => {
  it('takes its date from the event and calls it what it is', () => {
    const copy = supportClosedCopy(event({ registration_opens_at: '2099-03-15' }), 'sponsor');
    expect(copy.title).toBe('Sponsorships are not open yet');
    expect(copy.opens).toEqual({ label: 'Registration opens', date: 'Sunday, March 15, 2099' });
  });

  it('promises no date when the event has none', () => {
    const copy = supportClosedCopy(event({ registration_opens_at: null }), 'donate');
    expect(copy.title).toBe('Donations are not open yet');
    expect(copy.opens).toBeNull();
    expect(copy.message).toContain('has not posted an opening date');
  });

  it('says so when the event is over', () => {
    expect(supportClosedCopy(event({ status: 'completed' }), 'donate').title).toBe('Donations are closed');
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
