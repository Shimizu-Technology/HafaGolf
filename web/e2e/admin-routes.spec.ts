import { expect, test } from '@playwright/test';
import { createInitialE2eState, E2E_ORIGIN, installE2eHarness } from './support/e2eApp';

interface AdminRouteExpectation {
  path: string;
  expectedUrl?: RegExp;
  readyText: RegExp;
}

const ADMIN_ROUTES: AdminRouteExpectation[] = [
  { path: '/admin/login', readyText: /Admin Console|Sign In|Island Golf Club/i },
  { path: '/admin?org=island-golf', readyText: /Dashboard|Spring Classic 2027/i },
  { path: '/admin/platform?org=island-golf', readyText: /Platform|Organizations/i },
  { path: '/admin/organizations?org=island-golf', expectedUrl: /\/admin\/platform/, readyText: /Platform|Organizations/i },
  { path: '/admin/events?org=island-golf', readyText: /Events|Spring Classic 2027/i },
  { path: '/admin/events/new?org=island-golf', readyText: /Create|New.*Tournament|New.*Event/i },
  { path: '/admin/events/spring-classic?org=island-golf', readyText: /Spring Classic 2027/i },
  { path: '/admin/events/spring-classic/registrations?org=island-golf', readyText: /Registrations|Spring Classic 2027/i },
  { path: '/admin/events/spring-classic/payments?org=island-golf', readyText: /Payment/i },
  { path: '/admin/events/spring-classic/checkin?org=island-golf', readyText: /Check-In Station/i },
  { path: '/admin/events/spring-classic/groups?org=island-golf', readyText: /Starting Positions/i },
  { path: '/admin/events/spring-classic/scoring?org=island-golf', readyText: /Group 1|Select a Group|Scoring/i },
  { path: '/admin/events/spring-classic/printables?org=island-golf', readyText: /Printable|Check-In Sheet|Alpha/i },
  { path: '/admin/events/spring-classic/announcements?org=island-golf', readyText: /Announcement|Broadcast/i },
  { path: '/admin/events/spring-classic/raffle?org=island-golf', readyText: /Island Resort Weekend|Raffle/i },
  { path: '/admin/events/spring-classic/sponsors?org=island-golf', readyText: /Sponsor/i },
  { path: '/admin/events/spring-classic/employee-numbers?org=island-golf', readyText: /Employee/i },
  { path: '/admin/events/spring-classic/settings?org=island-golf', readyText: /Event Info|Settings/i },
  { path: '/admin/events/spring-classic/reports?org=island-golf', readyText: /Report|Registrations/i },
  { path: '/admin/sponsors?org=island-golf', readyText: /Sponsor/i },
  { path: '/admin/settings?org=island-golf', readyText: /Settings|Organization/i },
  { path: '/admin/activity?org=island-golf', readyText: /Activity/i },
  // Legacy /admin/tournaments/* redirects
  { path: '/admin/tournaments/new?org=island-golf', expectedUrl: /\/admin\/events\/new/, readyText: /Create|New.*Tournament|New.*Event/i },
  { path: '/admin/tournaments/spring-classic?org=island-golf', expectedUrl: /\/admin\/events\/spring-classic/, readyText: /Spring Classic 2027/i },
  { path: '/admin/tournaments/spring-classic/checkin?org=island-golf', expectedUrl: /\/admin\/events\/spring-classic\/checkin/, readyText: /Check-In Station/i },
  { path: '/admin/tournaments/spring-classic/payments?org=island-golf', expectedUrl: /\/admin\/events\/spring-classic\/payments/, readyText: /Payment/i },
  { path: '/admin/tournaments/spring-classic/scorecard?org=island-golf', expectedUrl: /\/admin\/events\/spring-classic\/groups/, readyText: /Starting Positions/i },
  { path: '/admin/tournaments/spring-classic/raffle?org=island-golf', expectedUrl: /\/admin\/events\/spring-classic\/raffle/, readyText: /Island Resort Weekend|Raffle/i },
  { path: '/admin/tournaments/spring-classic/sponsors?org=island-golf', expectedUrl: /\/admin\/events\/spring-classic\/sponsors/, readyText: /Sponsor/i },
];

test.describe('Admin console route smoke suite', () => {
  test('every admin route and legacy redirect renders cleanly without errors', async ({ page }) => {
    const state = createInitialE2eState();
    await installE2eHarness(page, state);

    for (const route of ADMIN_ROUTES) {
      const pageErrors: string[] = [];
      const onError = (err: Error) => pageErrors.push(err.message);
      page.on('pageerror', onError);

      await page.goto(`${E2E_ORIGIN}${route.path}`, { waitUntil: 'domcontentloaded' });
      if (route.expectedUrl) {
        await expect(page, `Redirect failed for ${route.path}`).toHaveURL(route.expectedUrl);
      }
      const readyScope = route.path === '/admin/login' ? page.locator('#root') : page.locator('main');
      await expect(readyScope.getByText(route.readyText).first(), `Ready content missing on ${route.path}`).toBeVisible({
        timeout: 10_000,
      });

      const bodyText = await page.locator('body').innerText();
      expect(bodyText, `Route ${route.path} hit ErrorBoundary`).not.toContain('Something went wrong');
      expect(bodyText, `Route ${route.path} hit Access Denied`).not.toContain('Access Denied');
      expect(bodyText, `Route ${route.path} failed org load`).not.toContain('Unable to Load Organizations');
      expect(bodyText, `Route ${route.path} hit Organization Not Found`).not.toContain('Organization Not Found');
      expect(pageErrors, `Uncaught pageerror on ${route.path}`).toEqual([]);

      page.off('pageerror', onError);
    }

    expect(state.unmockedRequests, 'Unexpected unmocked API calls during admin route smoke test').toEqual([]);
  });
});
