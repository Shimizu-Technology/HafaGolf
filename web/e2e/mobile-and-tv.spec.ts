import { expect, test } from '@playwright/test';
import { createInitialE2eState, E2E_ORIGIN, installE2eHarness } from './support/e2eApp';

test.describe('GOLF-3 phone-first registration, check-in station, and single-screen Raffle TV', () => {
  test('registration on 390px phone uses 16px inputs, autoComplete, visible step labels, and folds summary after step 1', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const state = createInitialE2eState();
    await installE2eHarness(page, state);

    await page.goto(`${E2E_ORIGIN}/spring-classic/register?org=island-golf`);
    const captainName = page.locator('#captain-name');
    const captainEmail = page.locator('#captain-email');
    const captainPhone = page.locator('#captain-phone');
    await expect(captainName).toBeVisible();

    // 16px font-size prevents iOS Safari auto-zoom
    for (const input of [captainName, captainEmail, captainPhone]) {
      const fontSize = await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(fontSize).toBeGreaterThanOrEqual(16);
    }

    // Proper autoComplete attributes
    await expect(captainName).toHaveAttribute('autocomplete', 'name');
    await expect(captainEmail).toHaveAttribute('autocomplete', 'email');
    await expect(captainPhone).toHaveAttribute('autocomplete', 'tel');

    // Step labels are visible on 390px mobile
    const stepNav = page.getByRole('navigation', { name: 'Registration steps' });
    await expect(stepNav).toBeVisible();
    await expect(stepNav.getByText(/Captain|Player/i).first()).toBeVisible();
    await expect(stepNav.getByText(/Partner|Teammates/i).first()).toBeVisible();

    // Summary is visible on step 1, then automatically folds after moving to step 2
    await expect(page.getByTestId('registration-summary-body')).toBeVisible();

    await captainName.fill('Avery Lindqvist');
    await captainEmail.fill('avery@example.test');
    await captainPhone.fill('671-555-0123');
    await page.getByRole('button', { name: /next/i }).click();

    await expect(page.locator('#player-1-name')).toBeVisible();
    await expect(page.getByTestId('registration-summary-body')).toBeHidden();
  });

  test('check-in station on 390px phone shows 16px player names and >=44px Check In buttons', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const state = createInitialE2eState();
    state.golfers.push({
      id: 401,
      tournament_id: 42,
      name: 'Avery Lindqvist',
      email: 'avery@example.test',
      phone: '+16715550123',
      partner_name: 'Greer Halvorsen',
      team_name: 'Avery Lindqvist & Greer Halvorsen',
      payment_type: 'stripe',
      payment_status: 'paid',
      registration_status: 'confirmed',
      checked_in: false,
      checked_in_at: null,
      waiver_accepted: true,
      waiver_accepted_at: '2027-05-01T00:00:00Z',
      group_id: 101,
      hole_position: '1A',
      payment_token: 'tok_test_401',
    });
    await installE2eHarness(page, state);

    await page.goto(`${E2E_ORIGIN}/admin/events/spring-classic/checkin?org=island-golf`);
    const playerHeading = page.getByRole('heading', { name: /Avery Lindqvist/i }).first();
    await expect(playerHeading).toBeVisible();
    const nameFontSize = await playerHeading.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(nameFontSize).toBeGreaterThanOrEqual(16);

    const checkInBtn = page.getByRole('button', { name: /^Check In$/i }).first();
    await expect(checkInBtn).toBeVisible();
    const box = await checkInBtn.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  });

  test('raffle TV fits cleanly inside 1600x900 without vertical scroll and hides operator controls from public view', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    const state = createInitialE2eState();
    await installE2eHarness(page, state);

    // Public raffle page hides operator controls
    await page.goto(`${E2E_ORIGIN}/spring-classic/raffle?org=island-golf`);
    await expect(page.getByText('Spring Classic 2027 Raffle')).toBeVisible();
    await expect(page.getByRole('button', { name: /TV \/ Projector Mode/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Hold Winner|Auto-Dismiss/i })).toHaveCount(0);

    // TV / Projector mode fits within both 1600x900 and 1440x900 without vertical scroll
    await page.goto(`${E2E_ORIGIN}/spring-classic/raffle?org=island-golf&display=tv`);
    await expect(page.getByTestId('raffle-tv-stage')).toBeVisible();
    await expect(page.getByText('Live Raffle Draw')).toBeVisible();
    for (const viewport of [
      { width: 1600, height: 900 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      const metrics = await page.evaluate(() => ({
        scrollHeight: document.documentElement.scrollHeight,
        clientHeight: document.documentElement.clientHeight,
      }));
      expect(metrics.scrollHeight, `TV mode overflowed at ${viewport.width}x${viewport.height}`).toBeLessThanOrEqual(
        metrics.clientHeight
      );
    }
  });
});
