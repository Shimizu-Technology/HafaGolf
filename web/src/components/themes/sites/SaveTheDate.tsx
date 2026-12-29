import { useState } from 'react';
import { CalendarPlus, Check, Share2 } from 'lucide-react';
import type { Tournament } from '../../../services/api';
import { calendarLink } from './siteModel';

/** Two things worth doing before an event opens: keep the day, and tell a partner. */
export function SaveTheDate({ tournament, eventPath }: { tournament: Tournament; eventPath: string }) {
  const [copied, setCopied] = useState(false);
  const calendar = calendarLink(tournament);
  const share = async () => {
    const url = new URL(eventPath, window.location.href).href;
    try {
      if (navigator.share) await navigator.share({ title: tournament.name, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
      }
    } catch {
      // They closed the share sheet, or copying was not allowed. Nothing was lost.
    }
  };
  return (
    <div className="st-save">
      {calendar && (
        <a className="line-btn line-btn--brand" href={calendar} target="_blank" rel="noopener noreferrer">
          <CalendarPlus className="h-5 w-5 shrink-0" aria-hidden="true" /><span>Add to Google Calendar</span>
        </a>
      )}
      <button type="button" className="line-btn line-btn--ghost" onClick={share}>
        {copied ? <Check className="h-5 w-5 shrink-0" aria-hidden="true" /> : <Share2 className="h-5 w-5 shrink-0" aria-hidden="true" />}
        <span aria-live="polite">{copied ? 'Link copied' : 'Share the event'}</span>
      </button>
    </div>
  );
}
