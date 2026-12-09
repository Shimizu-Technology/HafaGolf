import { expect, test } from '@playwright/test';
import { createInitialE2eState, E2E_ORIGIN, installE2eHarness } from './support/e2eApp';

const ADMIN_ROUTES = [
  '/admin?org=island-golf',
  '/admin/platform?org=island-golf',
  '/admin/events?org=island-golf',
  '/admin/events/new?org=island-golf',
  '/admin/events/spring-classic?org=island-golf',
  '/admin/events/spring-classic/registrations?org=island-golf',
  '/admin/events/spring-classic/payments?org=island-golf',
  '/admin/events/spring-classic/checkin?org=island-golf',
  '/admin/events/spring-classic/groups?org=island-golf',
  '/admin/events/spring-classic/scoring?org=island-golf',
  '/admin/events/spring-classic/printables?org=island-golf',
  '/admin/events/spring-classic/announcements?org=island-golf',
  '/admin/events/spring-classic/raffle?org=island-golf',
  '/admin/events/spring-classic/sponsors?org=island-golf',
  '/admin/events/spring-classic/employee-numbers?org=island-golf',
  '/admin/events/spring-classic/settings?org=island-golf',
  '/admin/events/spring-classic/reports?org=island-golf',
  '/admin/sponsors?org=island-golf',
  '/admin/settings?org=island-golf',
  '/admin/activity?org=island-golf',
];

test.describe('Admin console route smoke suite', () => {
  test('every admin route renders without uncaught errors or ErrorBoundary fallback', async ({ page }) => {
    const state = createInitialE2eState();
    await installE2eHarness(page, state);

    for (const routePath of ADMIN_ROUTES) {
      const pageErrors: string[] = [];
      const onError = (err: Error) => pageErrors.push(err.message);
      page.on('pageerror', onError);

      await page.goto(`${E2E_ORIGIN}${routePath}`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#root')).not.toBeEmpty();
      await page.waitForTimeout(250);

      const bodyText = await page.locator('body').innerText();
      expect(bodyText, `Route ${routePath} hit ErrorBoundary`).not.toContain('Something went wrong');
      expect(bodyText, `Route ${routePath} hit Access Denied`).not.toContain('Access Denied');
      expect(bodyText, `Route ${routePath} failed org load`).not.toContain('Unable to Load Organizations');
      expect(bodyText, `Route ${routePath} hit Organization Not Found`).not.toContain('Organization Not Found');
      expect(bodyText.trim().length, `Route ${routePath} rendered blank page`).toBeGreaterThan(20);
      expect(pageErrors, `Uncaught pageerror on ${routePath}`).toEqual([]);

      page.off('pageerror', onError);
    }
  });
});
