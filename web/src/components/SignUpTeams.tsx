import { Link } from 'react-router-dom';

export interface SignUpTeam {
  id: number;
  name: string;
  players: string[];
  contact_email: string | null;
  registration_status: string;
  payment_status: string | null;
}

const STATUS: Record<string, string> = { confirmed: 'Confirmed', waitlist: 'Waitlist', pending: 'Waiting for payment', cancelled: 'Cancelled' };

/** Teams from the sign-up form. The event's totals count them, so they are listed next to the golfers. */
export function SignUpTeams({ teams, paymentsPath }: { teams: SignUpTeam[]; paymentsPath: string }) {
  if (teams.length === 0) return null;

  return (
    <section aria-labelledby="sign-up-teams" className="mb-6 rounded-xl bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 p-4">
        <h2 id="sign-up-teams" className="font-semibold text-gray-900">Teams from the sign-up form ({teams.length})</h2>
        <Link to={paymentsPath} className="inline-flex min-h-[44px] items-center text-sm font-medium text-brand-700 hover:underline">
          Take a payment
        </Link>
      </div>
      <ul className="divide-y divide-gray-100">
        {teams.map((team) => {
          const players = team.players.filter((name) => name !== team.name).join(', ');
          return (
            <li key={team.id} className="flex items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="break-words font-medium text-gray-900">{team.name}</p>
                {players && <p className="break-words text-sm text-gray-600">{players}</p>}
                {team.contact_email && <p className="break-all text-sm text-gray-500">{team.contact_email}</p>}
              </div>
              <p className="flex-shrink-0 text-right text-sm text-gray-600">
                {STATUS[team.registration_status] ?? team.registration_status}
                <span className={`block font-medium ${team.payment_status === 'paid' ? 'text-green-700' : 'text-amber-700'}`}>
                  {team.payment_status === 'paid' ? 'Paid' : team.payment_status === 'refunded' ? 'Refunded' : 'Not paid'}
                </span>
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
