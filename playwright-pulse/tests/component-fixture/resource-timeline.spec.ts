import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.beforeEach(async ({ page }) => {
  await page.goto('http://127.0.0.1:3100/resource-timeline-fixture.html');
});

test('opens and closes the expanded waterfall accessibly', async ({ page }) => {
  const expand = page.getByRole('button', { name: 'Expand timeline' });
  await expand.focus();
  await expand.click();
  const dialog = page.getByRole('dialog', { name: 'Expanded per-resource request timeline' });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zoom in' })).toBeVisible();
  const accessibility = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
  expect(accessibility.violations.filter(violation => violation.impact === 'critical')).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(expand).toBeFocused();
});

test('shares filters and supports zoom and reset', async ({ page }) => {
  await page.getByRole('button', { name: 'script 1' }).click();
  await page.getByRole('button', { name: 'Expand timeline' }).click();
  const grid = page.getByRole('grid', { name: 'Resource request waterfall grid' });
  await expect(grid.getByText('app.js')).toBeVisible();
  await expect(grid.getByText('app.css')).toHaveCount(0);
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(page.getByText(/1\.5×/)).toBeVisible();
  await page.getByRole('button', { name: /Reset/ }).click();
  await expect(page.getByText(/1\.0×/)).toBeVisible();
});
