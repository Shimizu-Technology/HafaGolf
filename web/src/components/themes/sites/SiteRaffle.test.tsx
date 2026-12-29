// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Tournament } from '../../../services/api';
import { SponsorWall } from './SiteParts';
import { SiteRaffle, type RafflePrize } from './SiteRaffle';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let mount: HTMLDivElement;
let root: Root;
beforeEach(() => {
  mount = document.createElement('div');
  document.body.append(mount);
  root = createRoot(mount);
});
afterEach(async () => {
  await act(async () => root.unmount());
  mount.remove();
});

const prizes = (count: number): RafflePrize[] => Array.from({ length: count }, (_, index) => ({
  id: index + 1, name: `Sample prize ${index + 1}`, description: null, value_dollars: 0, tier_display: 'Prize', image_url: null, sponsor_name: null, won: false, claimed: false,
}));
const show = (count: number, won = 0) => act(async () => {
  root.render(
    <MemoryRouter>
      <SiteRaffle
        orgName="Sample Club" eventName="Sample Open" logo={{ url: null, plate: false }} homeTo="/" backTo="/open" links={[]}
        prizes={prizes(count).map((prize, index) => ({ ...prize, won: index < won }))} stats={{ total_prizes: count, prizes_won: won, prizes_remaining: count - won, total_tickets_sold: 0 }}
        onRefresh={() => undefined} ticketCheck={null}
      />
    </MemoryRouter>,
  );
});
const search = () => mount.querySelector<HTMLInputElement>('input[type="search"]');
const type = (value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search(), value);
  search()!.dispatchEvent(new Event('input', { bubbles: true }));
});

it('keeps the search field while a filter is on, even when a refresh leaves a shorter list', async () => {
  await show(10);
  await type('prize 3');
  expect(mount.querySelectorAll('.st-prizes > li')).toHaveLength(1);
  await show(9);
  expect(search()?.value).toBe('prize 3');
  await type('');
  expect(mount.querySelectorAll('.st-prizes > li')).toHaveLength(9);
});

it('calls the list "Winners" once every prize is drawn', async () => {
  await show(2, 1);
  expect([...mount.querySelectorAll('.st-prize-group > h2')].map((item) => item.textContent)).toEqual(['Still to be won', 'Won so far']);
  await show(2, 2);
  expect([...mount.querySelectorAll('.st-prize-group > h2')].map((item) => item.textContent)).toEqual(['Winners']);
});

it('keeps both sponsors of the same hole number on the wall, each with its course', async () => {
  const tournament = {
    course_configs: [{ key: 'north', name: 'North' }, { key: 'south', name: 'South' }],
    sponsors: [
      { id: 1, name: 'Sample Bakery', tier: 'hole', hole_number: 4, course_key: 'north' },
      { id: 2, name: 'Sample Tire', tier: 'hole', hole_number: 4, course_key: 'south' },
    ],
  } as unknown as Tournament;
  await act(async () => root.render(<SponsorWall tournament={tournament} />));
  expect([...mount.querySelectorAll('li')].map((item) => item.textContent)).toEqual(['Sample BakeryNorth, Hole 4', 'Sample TireSouth, Hole 4']);
});
