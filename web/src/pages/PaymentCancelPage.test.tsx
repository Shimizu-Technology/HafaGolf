// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { PaymentCancelPage } from './PaymentCancelPage';

vi.mock('../components/OrganizationProvider', () => ({
  useOrganization: () => ({ organization: { id: 'org-1', slug: 'island-club', name: 'Island Golf Club' }, isLoading: false }),
}));

it.each([
  ['a saved entry', '?registration_id=9&tournament_slug=classic-2027&org=island-club', '/classic-2027/register?org=island-club', true],
  ['an older sign-up', '?golfer_id=4&tournament_slug=classic-2027', '/classic-2027', false],
  ['a bare address', '', '/', false],
])('claims nothing about the payment or the entry: %s', async (_case, search, href, entry) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const root = createRoot(mount);
  await act(async () => root.render(<MemoryRouter initialEntries={[`/payment/cancel${search}`]}><PaymentCancelPage /></MemoryRouter>));
  expect(mount.textContent).toContain('This page can’t tell whether a payment went through.');
  expect(mount.textContent).toContain('ask the organizer before you pay again');
  expect(mount.textContent).not.toMatch(/not been charged|no charge|has been saved|cancelled/i);
  expect(mount.textContent?.includes('an entry you saved in this tab')).toBe(entry);
  expect([...mount.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toContain(href);
  await act(async () => root.unmount());
  mount.remove();
  vi.unstubAllGlobals();
});
