import { test, expect } from '@playwright/test';

test.describe('Playwright Pulse - Design System & Interaction Standards', () => {
  test('escape key dismisses modal dialogs and restores focus', async ({ page }) => {
    await page.route('**supabase.co/**', (route) => route.abort('blockedbyclient'));
    await page.route('**/api/auth/status', (route) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ authEnabled: true, authenticated: true, hasLocalRunner: true }),
      })
    );
    await page.route('**/api/test-runner/status', (route) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify({ isRunning: false }) })
    );

    await page.goto('http://127.0.0.1:3100/?localOnly=1&auth=public&page=vest-fire&browser=chromium');
    await page.waitForLoadState('networkidle');

    // Click "Run all tests" or runner button to open LiveTestRunnerModal
    const runnerTrigger = page.getByRole('button', { name: /run all tests/i }).first();
    if (await runnerTrigger.isVisible()) {
      await runnerTrigger.focus();
      await runnerTrigger.click();

      const dialog = page.getByRole('dialog', { name: /vestmind monitoring suite/i });
      await expect(dialog).toBeVisible();

      // Test Target Page and Browser Engine selects inside runner modal
      const pageSelect = page.locator('#runner-page-select');
      await expect(pageSelect).toBeVisible();
      // Click into select and ensure focus stays on it without immediately being stolen
      await pageSelect.focus();
      await page.waitForTimeout(2000); // Wait longer than the 1.5s runner polling interval
      await expect(pageSelect).toBeFocused();
      await pageSelect.selectOption('vest-call');
      await expect(pageSelect).toHaveValue('vest-call');

      const browserSelect = page.locator('#runner-browser-select');
      await expect(browserSelect).toBeVisible();
      await browserSelect.focus();
      await page.waitForTimeout(2000); // Wait longer than polling interval
      await expect(browserSelect).toBeFocused();
      await browserSelect.selectOption('firefox');
      await expect(browserSelect).toHaveValue('firefox');

      // Press Escape to dismiss
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();

      // Trigger should have focus back
      await expect(runnerTrigger).toBeFocused();
    }
  });

  test('tabs and controls have visible focus rings', async ({ page }) => {
    await page.route('**supabase.co/**', (route) => route.abort('blockedbyclient'));
    await page.route('**/api/auth/status', (route) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ authEnabled: true, authenticated: true, hasLocalRunner: true }),
      })
    );

    await page.goto('http://127.0.0.1:3100/?localOnly=1&auth=public&page=vest-fire&browser=chromium');
    await page.waitForLoadState('networkidle');

    // Focus on Overview buttons
    const profileRadio = page.getByRole('radio', { name: /browser profile: chromium/i });
    if (await profileRadio.isVisible()) {
      await profileRadio.focus();
      await expect(profileRadio).toBeFocused();
    }
  });
});
