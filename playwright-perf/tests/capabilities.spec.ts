/**
 * @file tests/capabilities.spec.ts
 * Capabilities verification spec.
 * Runs on chromium, firefox, and webkit to detect browser features and write JSON reports.
 */

import { test, expect } from '@playwright/test';
import { probeCapabilities } from '../src/capabilities.ts';

test.describe('Browser Capabilities Probe', () => {
  test('probe runtime browser engine capabilities', async ({ page, context, browserName }) => {
    const report = await probeCapabilities(page, context, browserName);

    expect(report.browser).toBe(browserName);
    expect(typeof report.browserVersion).toBe('string');
    expect(Array.isArray(report.supportedEntryTypes)).toBe(true);

    if (browserName === 'chromium') {
      expect(report.cdp.supported).toBe(true);
    } else {
      expect(report.cdp.supported).toBe(false);
    }
  });
});
