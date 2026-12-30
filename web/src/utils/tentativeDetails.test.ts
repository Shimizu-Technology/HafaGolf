import { expect, it } from 'vitest';
import { eventDateText, isPriceTentative, tentativeNote } from './tentativeDetails';

it('says a date is tentative only while it is one', () => {
  const event = { status: 'closed', event_date: '2027-05-15', tentative_date: true };
  expect(eventDateText(event)).toBe('May 15, 2027 (tentative)');
  expect(eventDateText({ ...event, tentative_date: false })).toBe('May 15, 2027');
  expect(eventDateText({ ...event, event_date: null })).toBe('');
});

it.each(['in_progress', 'completed', 'archived'])('drops the word once an event is %s', (status) => {
  expect(eventDateText({ status, event_date: '2027-05-15', tentative_date: true })).toBe('May 15, 2027');
  expect(isPriceTentative({ status, tentative_price: true })).toBe(false);
});

it('tells the organizer what to confirm first', () => {
  expect(tentativeNote({ tentative_date: false, tentative_price: false })).toBeNull();
  expect(tentativeNote({ tentative_date: true, tentative_price: false })).toBe('The event date is marked tentative. Confirm it before opening online registration.');
  expect(tentativeNote({ tentative_date: true, tentative_price: true })).toBe('The event date and price are marked tentative. Confirm them before opening online registration.');
});
