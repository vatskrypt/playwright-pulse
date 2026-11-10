/**
 * @file src/fixtures.ts
 * Playwright custom test fixture for cold-cache, isolated performance benchmarks.
 *
 * Guarantees:
 * 1. Fresh context + page per run (cold cache).
 * 2. Fixed viewport from config/settings.json.
 * 3. Applies CDP network + CPU throttling ONLY to the reference 'chromium' project.
 * 4. Strictly skips throttling on 'chromium-unthrottled', 'firefox', and 'webkit',
 *    recording honest throttling metadata { applied: false, reason: ... }.
 */

import { test as base, type BrowserContext, type Page } from '@playwright/test';
import { getSettings } from './config.ts';
import { emulateNetworkConditions, setCPUThrottlingRate, type ThrottlingResult } from './cdp.ts';

export interface ThrottlingState {
  applied: boolean;
  reason?: string;
  profile?: any;
}

export interface BenchmarkFixtures {
  benchmarkContext: {
    context: BrowserContext;
    page: Page;
    throttling: ThrottlingState;
  };
}

export const test = base.extend<BenchmarkFixtures>({
  benchmarkContext: async ({ browser, browserName }, use, testInfo) => {
    const settings = getSettings();
    const projectName = testInfo.project.name;

    // 1. Create a pristine, isolated browser context (cold cache)
    const context = await browser.newContext({
      viewport: settings.viewport,
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    await page.bringToFront().catch(() => {});

    let throttlingState: ThrottlingState;

    // 2. Apply throttling based on project and engine
    if (projectName === 'chromium') {
      const netRes = await emulateNetworkConditions(
        context,
        page,
        browserName,
        settings.throttling?.network
      );
      const cpuRes = await setCPUThrottlingRate(
        context,
        page,
        browserName,
        settings.throttling?.cpuThrottlingRate || 4
      );

      throttlingState = {
        applied: netRes.applied && cpuRes.applied,
        profile: settings.throttling,
        reason: !netRes.applied ? netRes.reason : (!cpuRes.applied ? cpuRes.reason : undefined),
      };
    } else if (projectName === 'chromium-unthrottled') {
      throttlingState = {
        applied: false,
        reason: 'Chromium unthrottled control group',
      };
    } else {
      // firefox and webkit
      throttlingState = {
        applied: false,
        reason: 'Engine does not support Chrome DevTools Protocol',
      };
    }

    // 3. Provide fixture to test
    await use({
      context,
      page,
      throttling: throttlingState,
    });

    // 4. Teardown: ensure complete isolation
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  },
});

export { expect } from '@playwright/test';
