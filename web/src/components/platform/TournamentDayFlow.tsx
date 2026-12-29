import { MiniCheckIn } from './MiniCheckIn';
import { BigScreen, DayStep, PhoneShot } from './PlatformScreens';
import registerShot from '../../assets/platform/register.webp';
import sponsorShot from '../../assets/platform/sponsor.webp';
import leaderboardShot from '../../assets/platform/leaderboard.webp';
import raffleShot from '../../assets/platform/raffle-tv.webp';
import raffleDraw from '../../assets/platform/raffle-draw.webp';
import raffleWinners from '../../assets/platform/raffle-winners.webp';

export function TournamentDayFlow() {
  return (
    <section id="tournament-day" className="ph-day" aria-labelledby="ph-day-title">
      <div className="ph-wrap ph-day-head">
        <h2 id="ph-day-title" className="ph-display">From the first sign-up to the last raffle ticket.</h2>
      </div>
      <ol className="ph-day-list">
        <DayStep
          when="Weeks before"
          title="Players and sponsors sign up on their phones"
          tone="light"
          media={
            <div className="ph-pair">
              <PhoneShot src={registerShot} alt="Registration page on a phone, asking for the team captain’s details" />
              <PhoneShot src={sponsorShot} alt="Sponsor page on a phone, listing sponsor levels and prices" />
            </div>
          }
        >
          <p>Take teams or single players, by card, cash or check. Sponsors pick a level and name their own players.</p>
        </DayStep>
        <DayStep
          when="7:00 AM"
          title="Check-in from a phone, two lines at once"
          tone="green"
          media={<div className="ph-phone ph-phone--live"><MiniCheckIn /></div>}
        >
          <p>Split the line by last name. Tap a golfer in, and see who still owes a waiver.</p>
          <p className="ph-hint">This one works. Tap Check in.</p>
        </DayStep>
        <DayStep
          when="On the course"
          title="Scores go up while they play"
          tone="white"
          media={<PhoneShot src={leaderboardShot} alt="Live leaderboard on a phone, with the leading team at 11 under par" />}
        >
          <p>Groups enter scores on a phone. Anyone with the link sees the same board.</p>
        </DayStep>
        <DayStep
          when="At the banquet"
          title="Draw the raffle on the big screen"
          tone="night"
          media={<BigScreen src={raffleShot} close={[raffleDraw, raffleWinners]} alt="Raffle board on a projector, drawing a winner for a dinner for four" />}
        >
          <p>Sell tickets at the table, draw on the projector, and let players check their numbers on their phones.</p>
          <p>After, one statement shows what came in from entries, sponsors and raffle sales.</p>
        </DayStep>
      </ol>
      <p className="ph-wrap ph-day-note">Real HafaGolf screens with made-up names. The check-in above is a working copy.</p>
    </section>
  );
}
