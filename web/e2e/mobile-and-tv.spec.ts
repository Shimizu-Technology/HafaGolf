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

    // The summary starts folded with the fee on show, opens on a tap, and folds again on step 2
    await expect(page.getByTestId('registration-summary-body')).toBeHidden();
    await page.locator('[aria-controls="registration-summary-body"]').click();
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
    await expect(page.getByRole('heading', { level: 1, name: 'Raffle' })).toBeVisible();
    await expect(page.locator('.line-page-header').getByText('Spring Classic 2027').first()).toBeVisible();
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

  test('platform home shows a typed name in every template with no overflow, Super Admin wears neutral branding, and settings splits Organization tab', async ({ page }) => {
    const state = createInitialE2eState();
    await installE2eHarness(page, state);

    // 1. Platform home from the smallest phone to a desktop
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 1024, height: 768 },
      { width: 320, height: 568 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto(`${E2E_ORIGIN}/platform`);
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Run your golf tournament from one place.');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `Platform home overflowed horizontally at ${viewport.width}px`).toBeLessThanOrEqual(1);
      const phonesFit = await page.locator('.ph-step-media').evaluateAll((all) => all.every((media) => {
        const room = media.getBoundingClientRect();
        return [...media.querySelectorAll('.ph-phone')].every((phone) => {
          const box = phone.getBoundingClientRect();
          return box.left >= room.left - 1 && box.right <= room.right + 1;
        });
      }));
      expect(phonesFit, `A phone picture left its column at ${viewport.width}px`).toBe(true);
    }

    // A long name fits its field on a phone, and each style puts it in a different template.
    const name = 'Fairhollow Volunteer Firefighters Annual Benefit Golf Open';
    const field = page.getByLabel('Type your tournament’s name');
    await field.fill(name);
    for (const [style, pack] of [['Alumni', 'crest-classic'], ['Memorial', 'memorial-formal'], ['Club', 'default-clean'], ['Charity', 'charity-bright']]) {
      await page.getByRole('radio', { name: style }).check({ force: true });
      await expect(page.locator(`.ph-hero .ph-phone [data-line-skin="${pack}"]`)).toContainText(name);
      expect(await field.evaluate((el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    // Sixty of the widest letters on the smallest phone still show in full once the field is left.
    await page.setViewportSize({ width: 320, height: 568 });
    await field.fill('W'.repeat(60));
    await field.blur();
    expect(await field.evaluate((el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth && el.scrollTop === 0)).toBe(true);
    for (const href of ['https://fd-golf.shimizu-technology.com/', 'https://golfforwishes.com/', 'https://giaa-tournament.netlify.app/']) {
      await expect(page.locator(`.ph-sites a[href="${href}"]`)).toBeVisible();
    }

    // 2. Super Admin console stays neutral platform teal (#0f766e), not tenant color (#1b4332)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${E2E_ORIGIN}/admin/platform?org=island-golf`);
    await expect(page.locator('main').getByText(/Platform|Organizations/i).first()).toBeVisible();
    const platformBrand = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--brand-600').trim().toLowerCase()
    );
    expect(platformBrand).toBe('#0f766e');

    // 3. Settings page applies org color (#1b4332), splits Organization from Event Info, and Homepage Studio shows 4 canonical packs
    await page.goto(`${E2E_ORIGIN}/admin/events/spring-classic/settings?org=island-golf`);
    await expect(page.getByRole('tab', { name: 'Event Info' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Organization' })).toBeVisible();
    const orgBrand = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--brand-600').trim().toLowerCase()
    );
    expect(orgBrand).toBe('#1b4332');
    await page.getByRole('tab', { name: 'Look & Photos' }).click();
    await expect(page.getByTestId('homepage-studio-preview')).toBeVisible();
    for (const packName of ['Memorial Formal', 'Charity Bright', 'Crest Classic', 'Default Clean']) {
      await expect(page.getByRole('button', { name: new RegExp(packName) })).toBeVisible();
    }
  });
});
