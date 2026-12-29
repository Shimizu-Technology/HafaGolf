import type { ReactNode } from 'react';
import type { PricedSponsorTier } from '../../../services/api';
import { benefitsCountPlayers, formatCurrencyCents } from './lineContent';

interface LineTierTableProps {
  tiers: PricedSponsorTier[];
  renderAction?: (tier: PricedSponsorTier) => ReactNode;
  showBenefits?: boolean;
}

function availability(tier: PricedSponsorTier): string | null {
  if (tier.sold_out) return 'Sold out';
  if (tier.remaining_quantity == null) return null;
  if (tier.max_quantity != null) return `${tier.remaining_quantity} of ${tier.max_quantity} left`;
  return `${tier.remaining_quantity} left`;
}

function playerSpots(tier: PricedSponsorTier): string | null {
  if (tier.included_player_slots <= 0) return null;
  return `${tier.included_player_slots} player ${tier.included_player_slots === 1 ? 'spot' : 'spots'}`;
}

/** Sponsor tiers as one ruled scorecard list instead of a stack of cards. */
export function LineTierTable({ tiers, renderAction, showBenefits = true }: LineTierTableProps) {
  const said = (tier: PricedSponsorTier) => showBenefits && benefitsCountPlayers(tier);
  // Left out when every level with spots already says so in the organizer's own words.
  const playersColumn = tiers.some((tier) => tier.included_player_slots > 0 && !said(tier));
  const cols = renderAction
    ? playersColumn ? 'lg:grid-cols-[minmax(0,1.6fr)_8rem_8rem_7rem_13rem]' : 'lg:grid-cols-[minmax(0,1.6fr)_8rem_7rem_13rem]'
    : playersColumn ? 'lg:grid-cols-[minmax(0,1.6fr)_9rem_9rem_8rem]' : 'lg:grid-cols-[minmax(0,1.6fr)_9rem_8rem]';
  return (
    <div data-scorecard="tiers" className="border-t-2 border-[color:var(--line-brand)]">
      <div className={`hidden gap-6 border-b border-[color:var(--line-rule-strong)] py-3 lg:grid ${cols}`}>
        <span className="line-label line-muted">Tier</span>
        {playersColumn && <span className="line-label line-muted">Players</span>}
        <span className="line-label line-muted">Available</span>
        <span className="line-label line-muted text-right">Price</span>
        {renderAction && <span className="sr-only">Action</span>}
      </div>
      <ul className="m-0 list-none p-0">
        {tiers.map((tier) => {
          const spots = playerSpots(tier);
          const left = availability(tier);
          return (
            <li
              key={tier.id}
              id={`level-${tier.key}`}
              data-tier-key={tier.key}
              className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-3 border-b border-[color:var(--line-rule-strong)] py-6 lg:items-center lg:gap-6 ${cols}`}
            >
              <div className="min-w-0">
                <h3 className="line-heading text-2xl text-[color:var(--line-ink)] sm:text-3xl">{tier.label}</h3>
                {tier.description && <p className="mt-1.5 text-sm line-muted">{tier.description}</p>}
                {showBenefits && tier.benefits.length > 0 && (
                  <p className="mt-2 text-sm line-muted">{tier.benefits.join(' · ')}</p>
                )}
              </div>
              <p className="line-num m-0 self-start text-right text-3xl text-[color:var(--line-brand)] lg:order-4 lg:self-center">
                {formatCurrencyCents(tier.price_cents)}
              </p>
              <p className={`col-span-2 m-0 text-sm lg:order-2 lg:col-span-1 ${spots && !said(tier) ? '' : playersColumn ? 'hidden lg:block' : 'hidden'}`}>
                <span className="line-label line-muted mr-2 lg:hidden">Players</span>
                <span className="line-num text-lg">{spots ?? '—'}</span>
              </p>
              <p className="col-span-2 m-0 text-sm lg:order-3 lg:col-span-1 lg:mt-0">
                <span className="line-label line-muted mr-2 lg:hidden">Available</span>
                <span className={`line-num text-lg ${tier.sold_out ? 'line-muted' : ''}`}>{left ?? 'Open'}</span>
              </p>
              {renderAction && <div className="col-span-2 lg:order-5 lg:col-span-1">{renderAction(tier)}</div>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
