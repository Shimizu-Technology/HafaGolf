import { useState } from 'react';
import { useHref } from 'react-router-dom';
import { CalendarDays, CalendarPlus, Check, Share2 } from 'lucide-react';
import type { Tournament } from '../../../services/api';
import { isDateTentative } from '../../../utils/tentativeDetails';
import { calendarFile, calendarLink } from './siteModel';

/** Two things worth doing before an event opens: keep the day, and tell a partner. */
export function SaveTheDate({ tournament, eventPath, quiet = false }: {
  tournament: Tournament;
  eventPath: string;
  /** Set beside a page's own main button, so there is only one of those. */
  quiet?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const eventUrl = new URL(useHref(eventPath), window.location.href).href;
  const calendar = calendarLink(tournament, eventUrl);
  const download = () => {
    const file = calendarFile(tournament, eventUrl);
    if (!file) return;
    const url = URL.createObjectURL(new Blob([file], { type: 'text/calendar;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${tournament.slug || 'event'}.ics`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: tournament.name, url: eventUrl });
      else {
        await navigator.clipboard.writeText(eventUrl);
        setCopied(true);
      }
    } catch {
      // They closed the share sheet, or copying was not allowed. Nothing was lost.
    }
  };
  return (
    <>
      {isDateTentative(tournament) && <p className="st-lead">The date is tentative and may change.</p>}
      <div className="st-save">
        {calendar && (
          <a className={`line-btn line-btn--${quiet ? 'ghost' : 'brand'}`} href={calendar} target="_blank" rel="noopener noreferrer">
            <CalendarPlus className="h-5 w-5 shrink-0" aria-hidden="true" /><span>Add to Google Calendar</span>
          </a>
        )}
        {calendar && (
          <button type="button" className="line-btn line-btn--ghost" onClick={download}>
            <CalendarDays className="h-5 w-5 shrink-0" aria-hidden="true" /><span>Apple or Outlook calendar</span>
          </button>
        )}
        <button type="button" className="line-btn line-btn--ghost" onClick={share}>
          {copied ? <Check className="h-5 w-5 shrink-0" aria-hidden="true" /> : <Share2 className="h-5 w-5 shrink-0" aria-hidden="true" />}
          <span aria-live="polite">{copied ? 'Link copied' : 'Share the event'}</span>
        </button>
      </div>
    </>
  );
}
