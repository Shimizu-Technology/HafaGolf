import { readdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { createInitialE2eState, E2E_API_ORIGIN, installE2eApi } from './support/e2eApp';
import { buildRelease, pageFirstWorker, ReleaseSite, savedFiles } from './support/site';

test.use({ serviceWorkers: 'allow' });

const event = '/spring-classic?org=island-golf';
const register = '/spring-classic/register?org=island-golf';
const checkIn = '/admin/events/spring-classic/checkin?org=island-golf';
const trouble = /Something went wrong|This page couldn’t load/;

let site: ReleaseSite;
let before: string;
let after: string;
/** A release from before pages could recover by themselves, like the one people have saved today. */
let old: string;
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
  [before, after, old] = await Promise.all(['before', 'after', 'old'].map((name) =>
    buildRelease(name, test.info().outputPath(name), { pagesRecover: name !== 'old' })));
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
  // As in real life, the old copy has every old file but the admin's, so it gets as far as asking for that one.
  expect(savedFiles(old).some((file) => file.includes('/ServiceCheck-'))).toBe(true);
  expect(savedFiles(old).some((file) => /AdminRoutesApp|\/admin-/.test(file))).toBe(false);
  site.release(old, { worker: pageFirstWorker(old) });
  await page.goto(site.origin + event);
  await workerInCharge(page);
  site.release(after);

  const earlier = site.requests.length;
  await page.goto(site.origin + checkIn);
  await expect(search(page)).toBeVisible();
  await expect(page.getByText(trouble)).toHaveCount(0);
  expect(await release(page)).toBe('after');
  await expect.poll(() => pageLoads).toBe(3);
  // It asked for its own admin file before any page came from the site. It can't recover by itself, so the reload
  // was done by the script that stands in for that file.
  const asked = site.requests.slice(earlier);
  const oldAdmin = readdirSync(`${old}/assets`).find((file) => /^AdminRoutesApp-.*\.js$/.test(file));
  expect(asked).toContain(`/assets/${oldAdmin}`);
  expect(asked.indexOf(`/assets/${oldAdmin}`)).toBeLessThan(asked.indexOf('/admin/events/spring-classic/checkin'));
});

test('the script for a missing admin file touches nothing once the person has left the admin', async ({ page }) => {
  await page.goto(site.origin + register);
  await workerInCharge(page);
  await page.locator('#captain-name').fill('Avery Lind');

  const outcome = await page.evaluate(() => import('/assets/AdminRoutesApp-gone.js' as string).then(() => 'loaded', (error: Error) => error.message));
  expect(outcome).toContain('left before it loaded');
  expect(await page.evaluate(async () => Boolean(await navigator.serviceWorker.getRegistration()))).toBe(true);
  await expect(page.locator('#captain-name')).toHaveValue('Avery Lind');
  expect(pageLoads).toBe(1);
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
  const asked = site.requests.slice(earlier);
  const oldPage = readdirSync(`${before}/assets`).find((file) => /^OrgRegistrationPage-.*\.js$/.test(file));
  expect(asked).toContain(`/assets/${oldPage}`);
  expect(asked.indexOf(`/assets/${oldPage}`)).toBeLessThan(asked.indexOf('/spring-classic/register'));
  await expect.poll(() => pageLoads).toBe(2);
});

/** Opens the sponsor page, whose file doesn't arrive, then goes back and starts a sign-up instead. */
async function leaveForSignUp(page: Page) {
  await page.goBack();
  await page.locator('a[href*="/register"]').first().click();
  await page.locator('#captain-name').fill('Avery Lind');
}

async function stillTyping(page: Page) {
  await page.locator('#captain-name').pressSequentially('qvist');
  await page.waitForTimeout(1_500);
  await expect(page.locator('#captain-name')).toHaveValue('Avery Lindqvist');
  expect(pageLoads).toBe(1);
  // The page they left didn't use up its one try.
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith('hafagolf:reloaded:')))).toEqual([]);
}

test.describe('with no service worker', () => {
  test.use({ serviceWorkers: 'block' });

  test('a page file that fails after the person left doesn’t reload the sign-up they are typing in', async ({ page }) => {
    await page.goto(site.origin + event);
    const failNow = site.hold(/SponsorCheckoutPage-.*\.js$/);
    await page.locator('a[href*="/sponsor?"], a[href$="/sponsor"]').first().click();
    await expect(page.getByText('Loading page…')).toBeVisible();
    await expect.poll(() => site.requests.some((path) => path.includes('SponsorCheckoutPage-'))).toBe(true);
    await leaveForSignUp(page);

    site.release(after);
    const failed = page.waitForResponse((response) => response.url().includes('SponsorCheckoutPage-'));
    failNow();
    expect((await failed).status()).toBe(404);
    await stillTyping(page);
  });

  test('moving within the admin while its file loads still opens the new release', async ({ page }) => {
    const failNow = site.hold(/AdminRoutesApp-.*\.js$/);
    await page.goto(`${site.origin}/admin/events?org=island-golf`);
    await expect(page.getByText('Loading Admin Console…')).toBeVisible();
    await page.evaluate((address) => {
      history.pushState(null, '', address);
      dispatchEvent(new PopStateEvent('popstate'));
    }, checkIn);
    site.release(after);
    failNow();
    await expect(search(page)).toBeVisible();
    expect(await release(page)).toBe('after');
    expect(pageLoads).toBe(2);
  });
});

test('a person who leaves while the new version is fetched keeps what they type', async ({ page }) => {
  await page.goto(site.origin + event);
  await workerInCharge(page);
  // Read in advance, so that the sign-up page itself still opens in this tab after the release.
  await page.locator('a[href*="/register"]').first().click();
  await expect(page.locator('#captain-name')).toBeVisible();
  await page.goBack();
  site.release(after);
  await newWorkerTakesOver(page);

  const answerNow = site.hold(/^\/sw\.js$/);
  const checks = site.requests.filter((path) => path === '/sw.js').length;
  await page.locator('a[href*="/sponsor?"], a[href$="/sponsor"]').first().click();
  await expect.poll(() => site.requests.filter((path) => path === '/sw.js').length).toBeGreaterThan(checks);
  await leaveForSignUp(page);
  answerNow();
  await stillTyping(page);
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
