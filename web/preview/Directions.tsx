import { ArrowRight } from 'lucide-react';
import { PlatformFooter, PlatformHeader } from '../src/components/platform/PlatformChrome';
import { BuiltSites } from '../src/components/platform/BuiltSites';
import { MiniCheckIn } from '../src/components/platform/MiniCheckIn';
import { TournamentDayFlow } from '../src/components/platform/TournamentDayFlow';
import { BOARD_GREENS } from '../src/components/themes/sites/courseMap';
import './directions.css';

const Plan = () => <a className="ph-action ph-action-main" href="/contact">Plan a tournament <ArrowRight size={18} /></a>;

/** B: the page is the day, starting at first light. */
export function DirectionDay() {
  return (
    <div className="ph-root">
      <PlatformHeader consoleHref="/admin" home />
      <main>
        <section className="dx-dawn">
          <div className="ph-wrap dx-dawn-grid">
            <div>
              <p className="dx-clock">6:42 AM</p>
              <h1 className="ph-display">Tournament day, handled.</h1>
              <p>Sign-ups are in, sponsors are paid, and the first golfer is walking to the table.</p>
              <Plan />
            </div>
            <div className="ph-phone ph-phone--live"><MiniCheckIn /></div>
          </div>
        </section>
        <TournamentDayFlow />
        <BuiltSites />
      </main>
      <PlatformFooter consoleHref="/admin" home />
    </div>
  );
}

const HOLES: [number, string, string][] = [
  [8, 'Your own site', 'Your name, logo and colors'], [10, 'Sign-ups', 'Teams or single players'], [9, 'Sponsors', 'Levels, holes and their players'],
  [12, 'Check-in', 'From a phone, two lines at once'], [17, 'Scores', 'Live while they play'], [15, 'Raffle', 'Drawn on the big screen'],
];

/** C: the product as a course you walk, six stops. */
export function DirectionRouting() {
  return (
    <div className="ph-root">
      <PlatformHeader consoleHref="/admin" home />
      <main>
        <section className="dx-map">
          <div className="ph-wrap dx-map-head">
            <h1 className="ph-display">Six stops from idea to last ticket.</h1>
            <Plan />
          </div>
          <div className="dx-map-art" aria-hidden="true">
            {HOLES.map(([hole], index) => {
              const green = BOARD_GREENS.find((item) => item.hole === hole)!;
              return <i key={hole} style={{ '--wx': `${green.wide[0]}%`, '--wy': `${green.wide[1]}%`, '--tx': `${green.tall[0]}%`, '--ty': `${green.tall[1]}%` } as React.CSSProperties}>{index + 1}</i>;
            })}
          </div>
          <ol className="ph-wrap dx-stops">
            {HOLES.map(([hole, title, text], index) => <li key={hole}><b>{index + 1}</b><span><strong>{title}</strong>{text}</span></li>)}
          </ol>
        </section>
        <TournamentDayFlow />
        <BuiltSites />
      </main>
      <PlatformFooter consoleHref="/admin" home />
    </div>
  );
}
