import { useEffect, useState } from 'react';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { getOrganizerConsoleHref } from '../utils/adminHost';
import { PlatformFooter, PlatformHeader } from '../components/platform/PlatformChrome';
import { PlatformHero } from '../components/platform/PlatformHero';
import { TournamentsDirectory } from '../components/platform/TournamentsDirectory';
import { TournamentDayFlow } from '../components/platform/TournamentDayFlow';

export function PlatformHomePage() {
  const consoleHref = getOrganizerConsoleHref();
  const [hasDirectoryEvents, setHasDirectoryEvents] = useState(false);

  useEffect(() => {
    document.title = 'HafaGolf | Golf tournament software for Guam and the Pacific';
  }, []);

  return (
    <div className="ph-root min-h-screen">
      <PlatformHeader consoleHref={consoleHref} home directory={hasDirectoryEvents} />
      <main id="platform-content" tabIndex={-1}>
        <PlatformHero consoleHref={consoleHref} />
        <TournamentsDirectory onHasTournamentsChange={setHasDirectoryEvents} />
        <TournamentDayFlow />
        <section className="ph-closing" aria-labelledby="ph-closing-heading">
          <div className="ph-wrap ph-closing-inner">
            <div>
              <h2 id="ph-closing-heading" className="ph-display">Planning your next tournament?</h2>
              <p>Set up your event or ask for a walkthrough for your committee.</p>
            </div>
            <div className="ph-actions">
              <a href="/contact" className="ph-action ph-action-green">
                Talk with us <ArrowRight aria-hidden="true" size={16} />
              </a>
              <a href={consoleHref} className="ph-action ph-action-text">
                Open Organizer Console <ArrowUpRight aria-hidden="true" size={16} />
              </a>
            </div>
          </div>
        </section>
      </main>
      <PlatformFooter consoleHref={consoleHref} home />
    </div>
  );
}
