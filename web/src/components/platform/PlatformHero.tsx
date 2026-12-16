import { ArrowDown, ArrowUpRight } from 'lucide-react';
import { StyleSwitcher } from './StyleSwitcher';

const HERO_PRODUCT = 'Golf tournament software';
const HERO_PROMISE = 'built for event day.';
export const HERO_HEADLINE = `${HERO_PRODUCT} ${HERO_PROMISE}`;

export function PlatformHero({ consoleHref }: { consoleHref: string }) {
  return (
    <section id="top" className="ph-hero ph-dark" aria-labelledby="ph-home-title">
      <div className="ph-wrap ph-hero-grid">
        <div>
          <p className="ph-label ph-hero-label">For tournament organizers in Guam</p>
          <h1 id="ph-home-title" className="ph-display">
            {HERO_PRODUCT}{' '}<em>{HERO_PROMISE}</em>
          </h1>
          <p className="ph-hero-copy">
            Run registration, sponsorships, morning check-in and the banquet raffle from one place.
            Give your tournament a public site in its own colors.
          </p>
          <div className="ph-actions">
            <a className="ph-action ph-action-brass" href={consoleHref}>
              Open Organizer Console <ArrowUpRight aria-hidden="true" size={18} />
            </a>
            <a className="ph-action ph-action-text" href="#tournament-day">
              See how it works <ArrowDown aria-hidden="true" size={16} />
            </a>
          </div>
        </div>
        <StyleSwitcher />
      </div>
    </section>
  );
}
