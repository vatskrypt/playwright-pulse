import { expect, test } from '@playwright/test';
import { requestUserAssistance } from '../../src/interactiveAssist.ts';

test('assistance stops promptly when the browser page closes', async ({ context }) => {
  const page = await context.newPage();
  await page.setContent('<button>Target</button>');

  const assistance = requestUserAssistance(page, 'Test step', 'button', 60_000);
  await page.close();

  await expect(assistance).resolves.toBeNull();
});

test('assistance does not wait when the browser page is already closed', async ({ context }) => {
  const page = await context.newPage();
  await page.close();

  const startedAt = Date.now();
  await expect(requestUserAssistance(page, 'Test step', 'button', 60_000)).resolves.toBeNull();
  expect(Date.now() - startedAt).toBeLessThan(1_000);
});
