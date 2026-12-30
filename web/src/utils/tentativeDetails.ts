import { formatEventDate } from './dates';

/** The parts of an event these read. Every page's own event type has them. */
interface Details {
  status?: string;
  event_date?: string | null;
  tentative_date?: boolean;
  tentative_price?: boolean;
}

/** Once play starts the day and the price are what they are. */
const settled = ({ status }: Details) => status === 'in_progress' || status === 'completed' || status === 'archived';

/** The organizer has not confirmed the date. */
export const isDateTentative = (event: Details) => Boolean(event.tentative_date && event.event_date) && !settled(event);

/** The organizer has not confirmed the price. */
export const isPriceTentative = (event: Details) => Boolean(event.tentative_price) && !settled(event);

/** "May 15, 2027", or "May 15, 2027 (tentative)" while the organizer has not confirmed it. */
export function eventDateText(event: Details): string {
  const date = formatEventDate(event.event_date);
  return date && isDateTentative(event) ? `${date} (tentative)` : date;
}

/** Why online registration can't be opened yet, in words for the organizer. Null when nothing is tentative. */
export function tentativeNote({ tentative_date: date, tentative_price: price }: { tentative_date: boolean; tentative_price: boolean }): string | null {
  if (!date && !price) return null;
  const what = date && price ? 'date and price are' : date ? 'date is' : 'price is';
  return `The event ${what} marked tentative. Confirm ${date && price ? 'them' : 'it'} before opening online registration.`;
}
