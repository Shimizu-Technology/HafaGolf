import type { ReactNode } from 'react';
import type { PricedSponsorTier } from '../../../services/api';
import { formatCurrencyCents } from './crestContent';

interface CrestTierTableProps {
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
export function CrestTierTable({ tiers, renderAction, showBenefits = true }: CrestTierTableProps) {
  const cols = renderAction
    ? 'lg:grid-cols-[minmax(0,1.6fr)_8rem_8rem_7rem_12rem]'
    : 'lg:grid-cols-[minmax(0,1.6fr)_9rem_9rem_8rem]';
  return (
    <div data-scorecard="tiers" className="border-t-2 border-[color:var(--crest-maroon)]">
      <div className={`hidden gap-6 border-b border-[color:var(--crest-line-strong)] py-3 lg:grid ${cols}`}>
        <span className="crest-label crest-muted">Tier</span>
        <span className="crest-label crest-muted">Players</span>
        <span className="crest-label crest-muted">Available</span>
        <span className="crest-label crest-muted text-right">Price</span>
        {renderAction && <span className="sr-only">Action</span>}
      </div>
      <ul className="m-0 list-none p-0">
        {tiers.map((tier) => {
          const spots = playerSpots(tier);
          const left = availability(tier);
          return (
            <li
              key={tier.id}
              data-tier-key={tier.key}
              className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-3 border-b border-[color:var(--crest-line-strong)] py-6 lg:items-center lg:gap-6 ${cols}`}
            >
              <div className="min-w-0">
                <h3 className="crest-heading text-2xl text-[color:var(--crest-ink)] sm:text-3xl">{tier.label}</h3>
                {tier.description && <p className="mt-1.5 text-sm crest-muted">{tier.description}</p>}
                {showBenefits && tier.benefits.length > 0 && (
                  <p className="mt-2 text-sm crest-muted">{tier.benefits.join(' · ')}</p>
                )}
              </div>
              <p className="crest-num m-0 self-start text-right text-3xl text-[color:var(--crest-maroon)] lg:order-4 lg:self-center">
                {formatCurrencyCents(tier.price_cents)}
              </p>
              <p className="col-span-2 m-0 text-sm lg:order-2 lg:col-span-1">
                <span className="crest-label crest-muted mr-2 lg:hidden">Players</span>
                <span className="crest-num text-lg">{spots ?? '—'}</span>
              </p>
              <p className="col-span-2 -mt-2 m-0 text-sm lg:order-3 lg:col-span-1 lg:mt-0">
                <span className="crest-label crest-muted mr-2 lg:hidden">Available</span>
                <span className={`crest-num text-lg ${tier.sold_out ? 'crest-muted' : ''}`}>{left ?? 'Open'}</span>
              </p>
              {renderAction && <div className="col-span-2 lg:order-5 lg:col-span-1">{renderAction(tier)}</div>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
