import { describe, expect, it } from 'vitest';
import type { PricedSponsorTier, Tournament } from '../../../services/api';
import { buildEventFacts, buildFaq, eventDateParts, findHoleTier, readableFee } from './lineContent';

describe('crest public event copy', () => {
  it('keeps an organizer-entered entry fee override intact', () => {
    const entryFee = '$150/player / $600/team';
    const tournament = { entry_fee_display: entryFee, formatted_entry_fee_display: entryFee } as Tournament;

    expect(buildEventFacts(tournament)).toContainEqual({ label: 'Entry', value: entryFee });
    expect(readableFee(tournament)).toBe(entryFee);
    expect(buildEventFacts({ formatted_entry_fee_display: '$150/player' } as Tournament))
      .toContainEqual({ label: 'Entry', value: '$150', detail: 'per player' });
  });

  it('marks a date and a price the organizer has not confirmed', () => {
    const tournament = { status: 'closed', event_date: '2027-05-15', formatted_entry_fee_display: '$150/player', tentative_date: true, tentative_price: true } as Tournament;
    expect(buildEventFacts(tournament)).toEqual([
      { label: 'Date', value: 'Sat, May 15', detail: '2027 (tentative)' },
      { label: 'Entry', value: '$150', detail: 'per player (tentative)' },
    ]);
    expect(eventDateParts(tournament)?.long).toBe('Saturday, May 15, 2027 (tentative)');
    expect(readableFee(tournament)).toBe('$150 per player (tentative)');
    expect(readableFee({ ...tournament, entry_fee_display: '$150 (tentative)' })).toBe('$150 (tentative)');
    expect(readableFee({ ...tournament, tentative_price: false })).toBe('$150 per player');
    expect(eventDateParts({ ...tournament, tentative_date: false })?.long).toBe('Saturday, May 15, 2027');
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

  it("puts the organizer's own payment instructions first", () => {
    const tournament = { payment_mode: 'offline', payment_instructions: 'Mail a check before April 1.' } as Tournament;
    expect(buildFaq(tournament, [], null)).toContainEqual({ question: 'How do I pay?', answer: 'Mail a check before April 1.' });
  });

  it('prefers the canonical key before legacy labels and Hole-in-One in either order', () => {
    const prize = { key: 'hole_in_one_sponsor', label: 'Hole-in-One Sponsor' } as PricedSponsorTier;
    const legacy = { key: 'tee_box', label: 'Hole Sponsor' } as PricedSponsorTier;
    const hole = { key: 'hole', label: 'Tee Box Sponsor' } as PricedSponsorTier;

    expect(findHoleTier([prize, legacy, hole])).toBe(hole);
    expect(findHoleTier([hole, prize, legacy])).toBe(hole);
    expect(findHoleTier([prize, legacy])).toBe(legacy);
    expect(findHoleTier([prize])).toBeNull();
  });

  it('recognizes the key derived from a blank-key Hole Sponsor in either order', () => {
    const derived = { key: 'hole_sponsor', label: 'Tee Box Sponsor' } as PricedSponsorTier;
    const legacy = { key: 'tee_box', label: 'Hole Sponsor' } as PricedSponsorTier;
    const prize = { key: 'hole_in_one_sponsor', label: 'Hole-in-One Sponsor' } as PricedSponsorTier;
    const canonical = { key: 'hole', label: 'Hole' } as PricedSponsorTier;

    expect(findHoleTier([legacy, prize, derived])).toBe(derived);
    expect(findHoleTier([derived, prize, legacy])).toBe(derived);
    expect(findHoleTier([derived, canonical])).toBe(canonical);
    expect(findHoleTier([canonical, derived])).toBe(canonical);
  });
});
