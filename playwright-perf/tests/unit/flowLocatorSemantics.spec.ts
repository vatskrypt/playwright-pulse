import { expect, test } from '@playwright/test';

test('exact Capital label selects only its paired definition value', async ({ page }) => {
  await page.setContent(`
    <dl>
      <dt>Capital</dt><dd>₹19,000</dd>
      <dt>Capital attributed to the goal each month</dt><dd>₹0</dd>
    </dl>
  `);

  const capital = page.locator('dt:text-is("Capital") + dd');
  await expect(capital).toHaveCount(1);
  await expect(capital).toHaveText('₹19,000');
});
