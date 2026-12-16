import { expect, test } from '@playwright/test';
import { createInitialE2eState, E2E_ORIGIN, installE2eHarness } from './support/e2eApp';

const registrationUrl = `${E2E_ORIGIN}/spring-classic/register?org=island-golf`;
const registrationChunk = '**/assets/OrgRegistrationPage-*.js';

test('reloads the current URL and recovers from a failed registration chunk', async ({ page }) => {
  await installE2eHarness(page, createInitialE2eState());
  await page.route(registrationChunk, (route) => route.abort(), { times: 1 });

  await page.goto(registrationUrl);
  await expect(page.getByRole('heading', { name: 'This page couldn’t load' })).toBeVisible();
  await page.getByRole('button', { name: 'Reload page' }).click();

  await expect(page.locator('#captain-name')).toBeVisible();
  await expect(page).toHaveURL(registrationUrl);
});

test('announces registration loading until the deferred chunk arrives', async ({ page }) => {
  await installE2eHarness(page, createInitialE2eState());
  let releaseChunk!: () => void;
  const chunkReady = new Promise<void>((resolve) => { releaseChunk = resolve; });
  await page.route(registrationChunk, async (route) => {
    await chunkReady;
    await route.fallback();
  });

  await page.goto(registrationUrl, { waitUntil: 'domcontentloaded' });
  const loading = page.getByRole('status').filter({ hasText: 'Loading page…' });
  try {
    await expect(loading).toBeVisible();
  } finally {
    releaseChunk();
  }

  await expect(page.locator('#captain-name')).toBeVisible();
  await expect(loading).toHaveCount(0);
});
