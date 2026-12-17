import { expect, test } from '@playwright/test';
import { createInitialE2eState, E2E_ORIGIN, installE2eHarness } from './support/e2eApp';

const registrationUrl = `${E2E_ORIGIN}/spring-classic/register?org=island-golf`;
const registrationChunk = '**/assets/OrgRegistrationPage-*.js';

const deferredRoutes = [
  { name: 'registration', url: registrationUrl, chunk: registrationChunk, ready: '#captain-name' },
  {
    name: 'raffle',
    url: `${E2E_ORIGIN}/spring-classic/raffle?org=island-golf`,
    chunk: '**/assets/RaffleBoardPage-*.js',
    ready: 'text=Spring Classic 2027 Raffle',
  },
];

for (const { name, url, chunk, ready } of deferredRoutes) {
  test(`reloads the current URL and recovers from a failed ${name} chunk`, async ({ page }) => {
    await installE2eHarness(page, createInitialE2eState());
    await page.route(chunk, (route) => route.abort(), { times: 1 });

    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'This page couldn’t load' })).toBeVisible();
    await page.getByRole('button', { name: 'Reload page' }).click();

    await expect(page.locator(ready)).toBeVisible();
    await expect(page).toHaveURL(url);
  });

  test(`announces ${name} loading until the deferred chunk arrives`, async ({ page }) => {
    await installE2eHarness(page, createInitialE2eState());
    let releaseChunk!: () => void;
    const chunkReady = new Promise<void>((resolve) => { releaseChunk = resolve; });
    await page.route(chunk, async (route) => {
      await chunkReady;
      await route.fallback();
    });

    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const loading = page.getByRole('status').filter({ hasText: 'Loading page…' });
    try {
      await expect(loading).toBeVisible();
    } finally {
      releaseChunk();
    }

    await expect(page.locator(ready)).toBeVisible();
    await expect(loading).toHaveCount(0);
  });
}

for (const [route, heading] of [
  ['/sponsor-portal?org=island-golf', 'Sponsor Portal Login'],
  ['/payment/success', 'Payment Confirmation Issue'],
  ['/payment/cancel', 'Payment Cancelled'],
  ['/score', 'Access Scoring'],
  ['/score/verify', 'Link Invalid or Expired'],
  ['/golfer/dashboard', 'Access Scoring'],
]) {
  test(`renders the expected state for deferred route ${route}`, async ({ page }) => {
    await installE2eHarness(page, createInitialE2eState());
    await page.goto(`${E2E_ORIGIN}${route}`);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
  });
}
