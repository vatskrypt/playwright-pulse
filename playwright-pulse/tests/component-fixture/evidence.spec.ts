import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
test('EvidenceFindingsPanel fixture mounts and supports core interactions', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => undefined, readText: async () => 'synthetic prompt' }, configurable: true }); });
  await page.goto('http://127.0.0.1:3100/component-fixture.html');
  await expect(page.getByRole('heading', { name: 'Top fixes' })).toBeVisible();
  await expect(page.getByText('Synthetic finding 4')).toBeVisible();
  await expect(page.getByText('Needs investigation (1)')).toBeVisible();
  const first = page.getByRole('button', { name: /Synthetic finding 0/ });
  await expect(first).toHaveAttribute('aria-expanded', 'true');
  await first.press('Enter'); await expect(first).toHaveAttribute('aria-expanded', 'false');
  await first.press('Enter'); await page.getByRole('button', { name: 'Copy as AI Prompt' }).click();
  await expect(page.getByText('Copied')).toBeVisible();
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === 'critical')).toEqual([]);
  for (const [name, width, height] of [['desktop', 1440, 900], ['tablet', 768, 1024], ['mobile', 390, 844]] as const) { await page.setViewportSize({ width, height }); await page.screenshot({ path: `test-results/component-fixture/${name}.png`, fullPage: true }); }
});
