// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { AddGolferModal } from './AddGolferModal';

const mocks = vi.hoisted(() => ({ getToken: async () => 'test-session' }));
vi.mock('@clerk/react', () => ({ useAuth: () => mocks }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

afterEach(() => vi.unstubAllGlobals());

it.each([
  ['refused', { error: 'Not saved' }, 422],
  ['saved, without waiting for the second call an older API needs', { id: 5 }, 200],
])('stays open while a paid entry is being saved: %s', async (_, answer, status) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  let arrive: (answer: Response) => void = () => {};
  const sent = vi.fn(() => new Promise<Response>((resolve) => { arrive = resolve; }));
  vi.stubGlobal('fetch', sent);
  const closed = vi.fn();
  const mount = document.body.appendChild(document.createElement('div'));
  const root = createRoot(mount);
  await act(async () => root.render(
    <AddGolferModal isOpen onClose={closed} onSuccess={() => undefined} tournamentId={21} tournamentSlug="spring-open" orgSlug="org-a" entryFee={30_000} />,
  ));
  const type = (name: string, value: string) => act(async () => {
    const field = mount.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`)!;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
  await type('name', 'Player One');
  await type('email', 'one@example.test');
  await type('phone', '6715550100');
  await type('partner_name', 'Player Two');
  await type('team_category', 'Male');
  await act(async () => mount.querySelector<HTMLInputElement>('[name="payment_option"][value="already_paid"]')!.click());
  await act(async () => mount.querySelector<HTMLInputElement>('[name="payment_method"]')!.click());
  await act(async () => mount.querySelector('form')!.requestSubmit());
  expect(sent).toHaveBeenCalledTimes(1);
  await act(async () => mount.querySelector<HTMLElement>('.fixed')!.click());
  for (const button of mount.querySelectorAll('button')) await act(async () => button.click());
  expect(closed).not.toHaveBeenCalled();
  await act(async () => arrive(Response.json(answer, { status })));
  expect(closed).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
  if (status !== 200) await act(async () => mount.querySelector<HTMLElement>('.fixed')!.click());
  expect(closed).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount());
});
