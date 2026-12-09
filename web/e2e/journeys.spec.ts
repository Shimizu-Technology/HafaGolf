import { expect, test } from '@playwright/test';
import { createInitialE2eState, E2E_ORIGIN, installE2eHarness } from './support/e2eApp';

test.describe('HafaGolf core tournament day journey', () => {
  test('register (Guam phone) -> mocked checkout -> check-in -> score -> raffle draw', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const state = createInitialE2eState();
    await installE2eHarness(page, state);

    // 1. Register with local Guam phone number (no leading +)
    await page.goto(`${E2E_ORIGIN}/spring-classic/register?org=island-golf`);
    await expect(page.locator('#captain-name')).toBeVisible();
    await page.fill('#captain-name', 'Avery Lindqvist');
    await page.fill('#captain-email', 'avery@example.test');
    await page.fill('#captain-phone', '671-555-0123');
    await page.getByRole('button', { name: /continue|next/i }).click();

    // Partner step
    await expect(page.locator('#player-1-name')).toBeVisible();
    await page.fill('#player-1-name', 'Greer Halvorsen');
    await page.fill('#player-1-phone', '(671) 555-0199');
    await page.getByRole('button', { name: /continue|next/i }).click();

    // Waiver step
    const waiverCheckboxes = page.locator('input[type="checkbox"]');
    const checkboxCount = await waiverCheckboxes.count();
    for (let i = 0; i < checkboxCount; i += 1) {
      await waiverCheckboxes.nth(i).check();
    }
    await page.getByRole('button', { name: /continue|next/i }).click();

    // 2. Pay via mocked test-mode checkout session -> redirects to success page
    await page.getByRole('button', { name: /complete registration|pay|proceed to payment/i }).click();
    await expect(page).toHaveURL(/\/spring-classic\/success/);
    expect(state.registrations).toHaveLength(1);
    expect(state.registrations[0].contact_phone).toBe('+16715550123');
    expect(state.lastCheckoutPayload?.payment_token).toBe(state.registrations[0].payment_token);
    expect(state.registrations[0].payment_status).toBe('paid');
    await expect(page.getByText(/Registration Confirmed|Payment Successful|Thank You/i).first()).toBeVisible();

    // 3. Check-in station
    await page.goto(`${E2E_ORIGIN}/admin/events/spring-classic/checkin?org=island-golf`);
    await expect(page.getByText('Avery Lindqvist').first()).toBeVisible();
    const checkInButton = page.getByRole('button', { name: /^Check In$/i }).first();
    await expect(checkInButton).toBeVisible();
    await checkInButton.click();
    await expect.poll(() => state.golfers[0]?.checked_in || state.registrations[0]?.team_members.some((m) => m.checked_in)).toBe(true);

    // 4. Admin scoring route (verifies ScorecardPage renders without GolferAuthProvider)
    await page.goto(`${E2E_ORIGIN}/admin/events/spring-classic/scoring?org=island-golf`);
    await expect(page.getByTestId('scoring-group-picker')).toBeVisible();
    await page.getByRole('button', { name: /Group 1/i }).click();
    await expect(page.getByRole('heading', { name: /Hole 1/i })).toBeVisible();
    // Select par 4 via Quick Entry and save
    await page.getByText('Quick Entry').locator('..').getByRole('button', { name: /^4$/ }).click();
    await page.getByRole('button', { name: /Save \(1\)/i }).click();
    await expect.poll(() => state.scores[1]).toBe(4);

    // 5. Raffle draw in admin + verify drawn winner on public raffle board
    await page.goto(`${E2E_ORIGIN}/admin/events/spring-classic/raffle?org=island-golf`);
    await expect(page.getByText('Island Resort Weekend').first()).toBeVisible();
    await page.getByRole('button', { name: /^Draw$/i }).first().click();
    // Confirm pre-draw readiness modal
    const confirmDrawBtn = page.getByRole('button', { name: /Draw Winner|Confirm Draw|Draw Now/i }).first();
    await expect(confirmDrawBtn).toBeVisible();
    await confirmDrawBtn.click();
    await expect.poll(() => state.prizeDrawn).toBe(true);

    // Verify public raffle board shows the drawn winner's name
    await page.goto(`${E2E_ORIGIN}/spring-classic/raffle?org=island-golf`);
    await expect(page.getByText('Avery Lindqvist').first()).toBeVisible();

    expect(state.unmockedRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
