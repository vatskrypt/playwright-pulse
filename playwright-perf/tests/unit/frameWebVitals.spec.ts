import { test, expect } from '@playwright/test';
import { collectFrameWebVitalsBySelector } from '../../src/frameWebVitals.ts';
import { assertExportPrivacy } from '../../src/privacy.ts';

test('main-page shell remains separate from a synthetic iframe observation', async ({ page }) => {
  await page.setContent('<main>shell</main><iframe id="frame-master" srcdoc="<h1>frame</h1>"></iframe>');
  await page.locator('#frame-master').contentFrame().locator('h1').waitFor();
  const observations = await collectFrameWebVitalsBySelector(page, '#frame-master', { frameId: 'frame-master', browserProject: 'chromium' });
  expect(observations.length).toBe(5);
  expect(observations.every((item) => item.observationScope === 'frame')).toBeTruthy();
  expect(new Set(observations.map((item) => item.documentId)).size).toBe(1);
  expect(observations.every((item) => item.frameOrigin === null || item.frameOrigin.startsWith('http'))).toBeTruthy();
});

test('missing frame is represented by no observations and does not throw', async ({ page }) => {
  await page.setContent('<main>shell</main>');
  await expect(collectFrameWebVitalsBySelector(page, '#missing', { frameId: 'missing', browserProject: 'chromium' })).resolves.toEqual([]);
});

test('authenticated frame metrics cannot cross the public export boundary', () => {
  expect(() => assertExportPrivacy({ mode: 'auth', frameMetrics: [{ observationScope: 'frame' }] }, 'auth')).toThrow(/privacy/i);
});
