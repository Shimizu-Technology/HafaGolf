import { Link } from 'react-router-dom';
import { hasMoneyOnRecord, PAID_BY_CARD, partRefund } from '../utils/paidAmount';

export interface SignUpTeam {
  id: number;
  name: string;
  players: string[];
  contact_email: string | null;
  registration_status: string;
  payment_status: string | null;
  payment_type?: string | null;
  payment_method?: string | null;
  booked_amount_cents?: number | null;
  refund_amount_cents?: number | null;
  card_charged?: boolean;
  updated_at?: string;
}

const STATUS: Record<string, string> = { confirmed: 'Confirmed', waitlist: 'Waitlist', pending: 'Waiting for payment', cancelled: 'Cancelled' };

function paymentText(team: SignUpTeam) {
  if (team.payment_status === 'refunded') return 'Refunded';
  if (team.payment_status !== 'paid') return 'Not paid';
  const part = partRefund(team);
  if (part) return `Partly refunded: ${part.given}`;
  return team.registration_status === 'cancelled' && hasMoneyOnRecord(team) ? 'Not refunded' : 'Paid';
}

interface Props {
  teams: SignUpTeam[];
  paymentsPath: string;
  /** The step being saved, such as "cancel-registrations/4". Nothing else can be pressed meanwhile. */
  busy: string | null;
  /** Whether this person may cancel and refund. The server refuses everyone else. */
  canLeave: boolean;
  onLeave: (step: 'cancel' | 'refund', team: SignUpTeam) => void;
}

/** Teams from the sign-up form. The event's totals count them, so they are listed next to the golfers. */
export function SignUpTeams({ teams, paymentsPath, busy, canLeave, onLeave }: Props) {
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
          const payment = paymentText(team);
          const paid = hasMoneyOnRecord(team);
          const button = (step: 'cancel' | 'refund', label: string, saving: string, color: string) => (
            <button type="button" onClick={() => onLeave(step, team)} disabled={busy !== null} aria-label={`${label}: ${team.name}`}
              className={`min-h-[44px] rounded-lg border px-4 text-sm font-medium disabled:opacity-50 ${color}`}>
              {busy === `${step}-registrations/${team.id}` ? saving : label}
            </button>
          );
          return (
            <li key={team.id} className="px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="break-words font-medium text-gray-900">{team.name}</p>
                  {players && <p className="break-words text-sm text-gray-600">{players}</p>}
                  {team.contact_email && <p className="break-all text-sm text-gray-500">{team.contact_email}</p>}
                </div>
                <p className="max-w-[7.25rem] flex-shrink-0 text-right text-sm text-gray-600 sm:max-w-none">
                  {STATUS[team.registration_status] ?? team.registration_status}
                  <span className={`block font-medium ${payment === 'Paid' ? 'text-green-700' : 'text-amber-700'}`}>{payment}</span>
                </p>
              </div>
              {canLeave && (paid || team.registration_status !== 'cancelled') && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {/* An older API doesn't say whether it was a card, so nothing is offered then. */}
                  {paid && team.card_charged === false && button('refund', 'Refund', 'Processing...', 'border-amber-300 text-amber-800 hover:bg-amber-50')}
                  {team.registration_status !== 'cancelled' && button('cancel', 'Cancel registration', 'Cancelling...', 'border-red-200 text-red-700 hover:bg-red-50')}
                  {paid && team.card_charged && <p className="text-sm text-gray-600">{PAID_BY_CARD}</p>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
