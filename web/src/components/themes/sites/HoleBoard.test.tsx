// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PricedSponsorTier, Tournament } from '../../../services/api';
import { HoleBoard } from './SiteParts';
import { holeBoardNames } from './siteModel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const tier = (over: Partial<PricedSponsorTier>) => ({ id: 1, key: 'hole', label: 'Hole Sponsor', price_cents: 50000, max_quantity: 18, remaining_quantity: 18, sold_out: false, included_player_slots: 0, benefits: [], ...over }) as PricedSponsorTier;
const event = (names: number) => ({
  total_holes: 18,
  sponsors: Array.from({ length: names }, (_, index) => ({ id: index + 1, name: `Sample ${index + 1}`, tier: 'hole', hole_number: index + 1 })),
}) as unknown as Tournament;

/** The event page and the sponsor page both draw this board from these two calls. */
describe('HoleBoard', () => {
  let mount: HTMLDivElement;
  let root: Root;
  const show = (tournament: Tournament, holeTier: PricedSponsorTier, onSale?: boolean) => act(async () => {
    root.render(<HoleBoard tier={holeTier} totalHoles={18} sponsors={holeBoardNames(tournament, holeTier)} onSale={onSale} />);
  });
  const taken = () => mount.querySelectorAll('li[data-taken]').length;
  const label = () => mount.querySelector('ol')!.getAttribute('aria-label');
  const key = () => mount.querySelector('.st-holes-key')!.textContent;

  beforeEach(() => {
    mount = document.createElement('div');
    document.body.append(mount);
    root = createRoot(mount);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    mount.remove();
  });

  it('names every sponsored hole when all of them are published', async () => {
    await show(event(3), tier({ remaining_quantity: 15 }));
    expect(taken()).toBe(3);
    expect(mount.textContent).toContain('Sample 3');
    expect(label()).toBe('18 holes');
    expect(key()).toBe('SponsoredOpen');
  });

  it('shows the sold count, not hole numbers, when only some names are published', async () => {
    await show(event(3), tier({ remaining_quantity: 8 }));
    expect(taken()).toBe(10);
    expect(mount.textContent).not.toContain('Sample 1');
    expect(label()).toBe('8 of 18 holes open');
    expect(mount.querySelectorAll('svg[aria-label="Taken"]')).toHaveLength(10);
    expect(mount.querySelectorAll('svg[aria-label="Open"]')).toHaveLength(8);
  });

  it('shows no open hole once the level is sold out, however few names are published', async () => {
    await show(event(2), tier({ remaining_quantity: 0, sold_out: true }));
    expect(taken()).toBe(18);
    expect(label()).toBe('0 of 18 holes open');
    expect(mount.querySelector('svg[aria-label="Open"]')).toBeNull();
    expect(key()).toBe('Sponsored');
  });

  it('calls no hole open after sales have stopped', async () => {
    await show(event(3), tier({ remaining_quantity: 15 }), false);
    expect(taken()).toBe(3);
    expect(key()).toBe('Sponsored');
  });
});
