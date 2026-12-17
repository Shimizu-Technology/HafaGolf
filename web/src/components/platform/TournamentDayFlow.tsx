import { MiniCheckIn } from './MiniCheckIn';

export function TournamentDayFlow() {
  return (
    <section id="tournament-day" className="ph-day" aria-labelledby="ph-day-title">
      <div className="ph-wrap">
        <h2 id="ph-day-title" className="ph-section-title ph-display">From sign-up to the last raffle ticket.</h2>
        <ol className="ph-day-list">
          <li>
            <p className="ph-label">Before the tournament</p>
            <div>
              <h3 className="ph-display">Registration and the sponsor portal</h3>
              <p>Publish a tournament site with your own logo and colors. Take individual or team registrations, and give sponsors their own link to name their players.</p>
            </div>
          </li>
          <li>
            <p className="ph-label">Arrival</p>
            <div>
              <h3 className="ph-display">A–J and K–Z phone check-in</h3>
              <p>Volunteers can split the line by last name, check golfers in on their phones and confirm waivers before the carts roll.</p>
              <MiniCheckIn />
            </div>
          </li>
          <li>
            <p className="ph-label">Banquet and wrap-up</p>
            <div>
              <h3 className="ph-display">Live raffle board and payout statement</h3>
              <p>Sell raffle tickets from a tablet, run the draw on the banquet projector and reconcile registrations, sponsors and raffle sales after the event.</p>
            </div>
          </li>
        </ol>
      </div>
    </section>
  );
}
