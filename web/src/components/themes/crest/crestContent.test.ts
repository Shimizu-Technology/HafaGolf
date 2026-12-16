import { describe, expect, it } from 'vitest';
import type { PricedSponsorTier, Tournament } from '../../../services/api';
import { buildEventFacts, buildFaq, findHoleTier, readableFee } from './crestContent';

describe('crest public event copy', () => {
  it('keeps an organizer-entered entry fee override intact', () => {
    const entryFee = '$150/player / $600/team';
    const tournament = { entry_fee_display: entryFee, formatted_entry_fee_display: entryFee } as Tournament;

    expect(buildEventFacts(tournament)).toContainEqual({ label: 'Entry', value: entryFee });
    expect(readableFee(tournament)).toBe(entryFee);
    expect(buildEventFacts({ formatted_entry_fee_display: '$150/player' } as Tournament))
      .toContainEqual({ label: 'Entry', value: '$150', detail: 'per player' });
  });

  it.each([
    [false, false, 'Registration opens March 15.'],
    [true, false, 'Registration opens March 15. Sponsorships are open now.'],
    [false, true, 'Registration opens March 15. Donations are open now.'],
    [true, true, 'Registration opens March 15. Sponsorships and donations are open now.'],
  ])('reports only the enabled support actions (%s, %s)', (sponsorCheckout, donations, answer) => {
    const tournament = { features: { sponsor_checkout: sponsorCheckout, donations } } as Tournament;

    expect(buildFaq(tournament, [], 'Registration opens March 15')).toContainEqual({
      question: 'When can I register?',
      answer,
    });
  });

  it('uses pay-on-the-day copy in offline mode even when card is enabled', () => {
    const tournament = { payment_mode: 'offline', allow_card: true, allow_cash: true } as Tournament;
    const answer = { question: 'How do I pay?', answer: 'No online payment is required. Pay on tournament day.' };

    expect(buildFaq(tournament, [], null, { organizationPaymentMode: 'platform_collect' })).toContainEqual(answer);
    expect(buildFaq({ ...tournament, payment_mode: undefined }, [], null, { organizationPaymentMode: 'offline' }))
      .toContainEqual(answer);
  });

  it('prefers the hole key, falls back to the label, and skips hole-in-one tiers', () => {
    const prize = { key: 'contest', label: 'Hole-in-One Sponsor' } as PricedSponsorTier;
    const legacy = { key: 'tee_box', label: 'Hole Sponsor' } as PricedSponsorTier;
    const hole = { key: 'hole', label: 'Tee Box Sponsor' } as PricedSponsorTier;

    expect(findHoleTier([prize, legacy, hole])).toBe(hole);
    expect(findHoleTier([hole, prize])).toBe(hole);
    expect(findHoleTier([prize, legacy])).toBe(legacy);
    expect(findHoleTier([prize])).toBeNull();
  });
});
