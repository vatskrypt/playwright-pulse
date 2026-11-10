/**
 * @file tests/record.spec.ts
 * Unit tests verifying codegen script parsing into InteractionConfig[] objects.
 */

import { test, expect } from '@playwright/test';
import { parseCodegenScript } from '../scripts/record.ts';

test.describe('Codegen Interaction Parser', () => {
  test('parses locator clicks, fills, and hovers cleanly', () => {
    const sampleScript = `
import { test, expect } from '@playwright/test';

test('test', async ({ page }) => {
  await page.goto('https://vestmind.in/stock-intel');
  await page.locator('input#si-query').click();
  await page.locator('input#si-query').fill('RELIANCE');
  await page.locator('button#si-search-submit').click();
  await page.locator('div.tooltip-trigger').hover();
});
    `;

    const interactions = parseCodegenScript(sampleScript);
    expect(interactions.length).toBe(3);

    // 1. Fill step (redundant click before fill on same input is removed)
    expect(interactions[0].action).toBe('type');
    expect(interactions[0].selector).toBe('input#si-query');
    expect(interactions[0].value).toBe('RELIANCE');
    expect(interactions[0].waitMs).toBe(300);

    // 2. Click submit button
    expect(interactions[1].action).toBe('click');
    expect(interactions[1].selector).toBe('button#si-search-submit');

    // 3. Hover tooltip
    expect(interactions[2].action).toBe('hover');
    expect(interactions[2].selector).toBe('div.tooltip-trigger');
  });

  test('normalizes getByRole, getByPlaceholder, and getByText locators', () => {
    const sampleScript = `
  await page.getByRole('button', { name: 'Calculate' }).click();
  await page.getByPlaceholder('Enter your age').fill('35');
  await page.getByText('View Analysis').click();
  await page.getByLabel('Search stocks').fill('TCS');
  await page.getByTestId('fire-submit-btn').click();
    `;

    const interactions = parseCodegenScript(sampleScript);
    expect(interactions.length).toBe(5);

    expect(interactions[0].selector).toBe('role=button[name="Calculate"]');
    expect(interactions[0].action).toBe('click');

    expect(interactions[1].selector).toBe('[placeholder="Enter your age"]');
    expect(interactions[1].action).toBe('type');
    expect(interactions[1].value).toBe('35');

    expect(interactions[2].selector).toBe('text="View Analysis"');
    expect(interactions[2].action).toBe('click');

    expect(interactions[3].selector).toBe('[aria-label="Search stocks"]');
    expect(interactions[3].action).toBe('type');
    expect(interactions[3].value).toBe('TCS');

    expect(interactions[4].selector).toBe('[data-testid="fire-submit-btn"]');
    expect(interactions[4].action).toBe('click');
  });

  test('handles empty or navigation-only script gracefully', () => {
    const sampleScript = `
await page.goto('https://vestmind.in/');
    `;

    const interactions = parseCodegenScript(sampleScript);
    expect(interactions.length).toBe(0);
  });
});
