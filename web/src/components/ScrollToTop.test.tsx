// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ScrollToTop } from './ScrollToTop';

let mount: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const scrollTo = vi.fn();

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('scrollTo', scrollTo);
  mount = document.createElement('div');
  root = createRoot(mount);
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  scrollTo.mockClear();
});

it('opens another page at the top and leaves back, forward and filters alone', async () => {
  const router = createMemoryRouter([{ element: <><ScrollToTop /><Outlet /></>, children: [{ path: '*', element: <p>Page</p> }] }], { initialEntries: ['/event'] });
  const go = (...args: Parameters<typeof router.navigate>) => act(async () => { await router.navigate(...args); });
  await act(async () => root.render(<RouterProvider router={router} />));
  expect(scrollTo).not.toHaveBeenCalled();

  await go('/event/sponsor');
  expect(scrollTo).toHaveBeenCalledTimes(1);
  expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: 'instant' });
  await go('/event/sponsor?tier=gold');
  await go(-1 as never);
  await go(-1 as never);
  await go(1 as never);
  expect(scrollTo).toHaveBeenCalledTimes(1);

  await go('/event/donate', { replace: true });
  expect(scrollTo).toHaveBeenCalledTimes(2);
});
