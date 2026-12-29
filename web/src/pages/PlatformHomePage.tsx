import { useEffect, useState } from 'react';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { getOrganizerConsoleHref } from '../utils/adminHost';
import { PlatformFooter, PlatformHeader } from '../components/platform/PlatformChrome';
import { BuiltSites } from '../components/platform/BuiltSites';
import { NameIt } from '../components/platform/NameIt';
import { carryPlan } from '../components/platform/planDraft';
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
        <NameIt />
        <TournamentDayFlow />
        <BuiltSites />
        <TournamentsDirectory onHasTournamentsChange={setHasDirectoryEvents} />
        <section className="ph-closing" aria-labelledby="ph-closing-heading">
          <div className="ph-wrap">
            <h2 id="ph-closing-heading" className="ph-display">Got a date in mind?</h2>
            <p>Tell us the date, the course and about how many players. We’ll walk your committee through it.</p>
            <div className="ph-actions">
              <a href="/contact" className="ph-action ph-action-main" onClick={carryPlan}>Plan a tournament <ArrowRight aria-hidden="true" size={18} /></a>
              <a href={consoleHref} className="ph-action ph-action-text">Organizer sign in <ArrowUpRight aria-hidden="true" size={16} /></a>
            </div>
          </div>
        </section>
      </main>
      <PlatformFooter consoleHref={consoleHref} home />
    </div>
  );
}
