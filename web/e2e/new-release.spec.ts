import { expect, test, type Page } from '@playwright/test';
import { createInitialE2eState, E2E_API_ORIGIN, installE2eApi } from './support/e2eApp';
import { buildRelease, PAGE_FIRST_WORKER, ReleaseSite } from './support/site';

test.use({ serviceWorkers: 'allow' });

const event = '/spring-classic?org=island-golf';
const register = '/spring-classic/register?org=island-golf';
const checkIn = '/admin/events/spring-classic/checkin?org=island-golf';
const trouble = /Something went wrong|This page couldn’t load/;

let site: ReleaseSite;
let before: string;
let after: string;
let pageLoads: number;

const release = (page: Page) => page.evaluate(() => (window as unknown as { __release?: string }).__release);
const search = (page: Page) => page.getByPlaceholder(/Search by name, partner/);

async function workerInCharge(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    }
  });
}

/** The browser finds the new release on its own, as it does when another tab opens the site. */
async function newWorkerTakesOver(page: Page) {
  await page.evaluate(async () => {
    const changed = new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    await (await navigator.serviceWorker.getRegistration())!.update();
    await changed;
  });
}

test.beforeAll(async () => {
  test.setTimeout(180_000);
  [before, after] = await Promise.all(['before', 'after'].map((name) => buildRelease(name, test.info().outputPath(name))));
});

test.beforeEach(async ({ page }) => {
  site = new ReleaseSite();
  await site.start();
  site.release(before);
  await installE2eApi(page, createInitialE2eState());
  pageLoads = 0;
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) pageLoads += 1;
  });
});

test.afterEach(() => site.stop());

test('a returning organizer opens the admin of the new release, with no error and no reload', async ({ page }) => {
  await page.goto(site.origin + event);
  await workerInCharge(page);
  site.release(after);

  await page.goto(site.origin + checkIn);
  await expect(search(page)).toBeVisible();
  await expect(page.getByText(trouble)).toHaveCount(0);
  expect(await release(page)).toBe('after');
  await expect.poll(() => pageLoads).toBe(2);
});

test('a copy saved by the old page-first worker reloads itself once into the new admin', async ({ page }) => {
  site.release(before, { worker: PAGE_FIRST_WORKER });
  await page.goto(site.origin + event);
  await workerInCharge(page);
  site.release(after);

  await page.goto(site.origin + checkIn);
  await expect(search(page)).toBeVisible();
  await expect(page.getByText(trouble)).toHaveCount(0);
  expect(await release(page)).toBe('after');
  await expect.poll(() => pageLoads).toBe(3);
});

test('a tab left open through a release opens its next page after one reload', async ({ page }) => {
  await page.goto(site.origin + event);
  await workerInCharge(page);
  site.release(after);
  await newWorkerTakesOver(page);
  expect(pageLoads).toBe(1);

  const earlier = site.requests.length;
  await page.locator('a[href*="/register"]').first().click();
  await expect(page.locator('#captain-name')).toBeVisible();
  expect(await release(page)).toBe('after');
  // The open tab asked for its own file, which is gone, and only then reloaded.
  expect(site.requests.slice(earlier).findIndex((path) => path.startsWith('/assets/OrgRegistrationPage-')))
    .toBeLessThan(site.requests.slice(earlier).indexOf('/spring-classic/register'));
  await expect.poll(() => pageLoads).toBe(2);
});

for (const [name, url, field] of [
  ['a sign-up', register, '#captain-name'],
  ['the check-in desk', checkIn, 'input[placeholder^="Search by name"]'],
]) {
  test(`${name} being typed in is left alone when a new release arrives`, async ({ page }) => {
    await page.goto(site.origin + url);
    await workerInCharge(page);
    await page.locator(field).fill('Avery Lind');
    site.release(after);
    await newWorkerTakesOver(page);

    await page.locator(field).pressSequentially('qvist');
    await page.waitForTimeout(1_500);
    await expect(page.locator(field)).toHaveValue('Avery Lindqvist');
    expect(await release(page)).toBe('before');
    expect(pageLoads).toBe(1);
  });
}

test('the saved copy opens when the site can’t be reached', async ({ page }) => {
  await page.goto(site.origin + event);
  await workerInCharge(page);
  site.down = true;

  await page.goto(site.origin + register);
  await expect(page.locator('#captain-name')).toBeVisible();
});

test('an open check-in desk keeps working with no connection, and opens again once it is back', async ({ page }) => {
  await page.goto(site.origin + checkIn);
  await workerInCharge(page);
  await expect(search(page)).toBeVisible();
  site.down = true;
  await page.route(`${E2E_API_ORIGIN}/**`, (route) => route.abort());
  await search(page).fill('Avery');
  await expect(search(page)).toHaveValue('Avery');

  // Opening it afresh needs the server, so the site's own page says so, not the browser's error page.
  await page.goto(site.origin + checkIn);
  await expect(page.getByRole('button', { name: /Check services again/i })).toBeVisible();

  site.down = false;
  await page.unroute(`${E2E_API_ORIGIN}/**`);
  await installE2eApi(page, createInitialE2eState());
  await page.getByRole('button', { name: /Check services again/i }).click();
  await expect(search(page)).toBeVisible();
});

test('the saved copy opens when the connection stalls', async ({ page }) => {
  await page.goto(site.origin + event);
  await workerInCharge(page);
  site.stalled = true;

  await page.goto(site.origin + register);
  await expect(page.locator('#captain-name')).toBeVisible();
});

test('an admin file that was never saved says so offline, and opens once the site is back', async ({ page }) => {
  await page.goto(site.origin + event);
  await workerInCharge(page);
  site.down = true;

  await page.goto(site.origin + checkIn);
  await expect(page.getByRole('heading', { name: 'This page couldn’t load' })).toBeVisible();
  const loads = pageLoads;
  await page.waitForTimeout(1_500);
  expect(pageLoads).toBe(loads);

  site.down = false;
  await page.getByRole('button', { name: 'Reload page' }).click();
  await expect(search(page)).toBeVisible();
});

test('a file that is gone is missing, not the app page', async ({ request }) => {
  const gone = await request.get(`${site.origin}/assets/OrgRegistrationPage-gone.js`);
  expect(gone.status()).toBe(404);
  expect(gone.headers()['cache-control']).toBe('no-store');
  expect(await gone.text()).not.toContain('<html');
  expect((await request.get(`${site.origin}/spring-classic`)).status()).toBe(200);
});
