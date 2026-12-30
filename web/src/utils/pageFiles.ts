import { lazy, type ComponentType } from 'react';

/** The file for a page could not be loaded, even after bringing in the newest version of the site. */
export class PageChunkLoadError extends Error {
  constructor(readonly cause: unknown) {
    super('The page module could not load.');
    this.name = 'PageChunkLoadError';
  }
}

type PageModule = { default: ComponentType };

// Also set by netlify/edge-functions/lib/pageAssets.ts, so the two never add up to a second reload.
const RELOADED_FOR = 'hafagolf:reloaded:';
const VERSION_WAIT_MS = 8_000;
const RELOAD_WAIT_MS = 10_000;

const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** True once per page until that page opens, so a page that keeps failing can't reload forever. */
function firstTry(page: string): boolean {
  try {
    if (sessionStorage.getItem(RELOADED_FOR + page)) return false;
    sessionStorage.setItem(RELOADED_FOR + page, '1');
    return true;
  } catch {
    return false;
  }
}

function forgetTry(page: string) {
  try {
    sessionStorage.removeItem(RELOADED_FOR + page);
  } catch {
    // Storage is blocked, so nothing was noted.
  }
}

const ADMIN_PAGE = /^\/admin(?:\/|$)/i;

/** False once the person has gone to another page, where they may be typing. All of /admin is one page file. */
function stillOn(address: string): boolean {
  const now = window.location.pathname;
  return now === address || (ADMIN_PAGE.test(now) && ADMIN_PAGE.test(address));
}

async function bringInNewVersion() {
  const registration = await navigator.serviceWorker?.getRegistration();
  if (!registration) return;
  await registration.update();
  const next = registration.installing ?? registration.waiting;
  if (!next) return;
  await new Promise<void>((resolve) => {
    const settled = () => { if (next.state === 'activated' || next.state === 'redundant') resolve(); };
    next.addEventListener('statechange', settled);
    settled();
  });
}

/**
 * Each release renames the page files, so a tab or saved copy from before it can ask for one that is gone.
 * Nothing reloads until someone opens such a page. Then the new version is brought in and the page reloads once.
 * If they have gone elsewhere by then, nothing reloads: only the page that couldn't load says so.
 */
export async function loadPage(page: string, load: () => Promise<PageModule>): Promise<PageModule> {
  const askedOn = window.location.pathname;
  try {
    const module = await load();
    forgetTry(page);
    return module;
  } catch (cause) {
    if (navigator.onLine && stillOn(askedOn) && firstTry(page)) {
      await Promise.race([bringInNewVersion().catch(() => undefined), wait(VERSION_WAIT_MS)]);
      if (stillOn(askedOn)) {
        window.location.reload();
        // Still here only if the person chose to stay when the browser asked about unsaved changes.
        await wait(RELOAD_WAIT_MS);
      } else {
        forgetTry(page);
      }
    }
    throw new PageChunkLoadError(cause);
  }
}

export function lazyPage(page: string, load: () => Promise<PageModule>) {
  return lazy(() => loadPage(page, load));
}

/** The reload button: removes the saved copy's worker when the site answers, so the reload can't get the old page. */
export async function reloadPastSavedCopy() {
  const dropWorker = async () => {
    const answer = await fetch('/sw.js', { cache: 'no-store' });
    if (!answer.ok || !answer.headers.get('content-type')?.includes('javascript')) return;
    const registration = await navigator.serviceWorker?.getRegistration();
    await registration?.unregister();
  };
  await Promise.race([dropWorker().catch(() => undefined), wait(VERSION_WAIT_MS)]);
  window.location.reload();
}
