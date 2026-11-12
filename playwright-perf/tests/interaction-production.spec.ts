import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { discoverPageElements, assertProductionGuard } from '../src/discover/discovery.ts';
import { guardDiscoveryPage, replayInteractionPath, sameLogicalUrl } from '../src/interactionReplay.ts';

// Explicit opt-in: no credentials, clicks, form input, approval or report overwrites.
for (const url of ['https://vestmind.in/', 'https://vestmind.in/stock-intel']) {
  test(`production read-only discovery and observed-selector hover: ${url}`, async ({ browser }, testInfo) => {
    test.skip(process.env.RUN_PRODUCTION_INTERACTION_SMOKE !== '1', 'Explicit production smoke opt-in required');
    assertProductionGuard(url);
    const before = fs.readFileSync('config/pages.json');
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const blockedMethods: string[] = [];
    await context.route('**/*', route => {
      const request = route.request();
      if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
        blockedMethods.push(request.method());
        return route.abort();
      }
      if (request.isNavigationRequest() && !sameLogicalUrl(url, request.url())) return route.abort();
      return route.continue();
    });
    try {
      const page = await context.newPage();
      const response = await page.goto(url, { waitUntil: 'load' });
      expect(response?.ok()).toBe(true);
      const report = await discoverPageElements(page, { pageId: 'production-smoke', settleMs: 0,
        monitoringTimeoutMs: 0, enableMutationObserver: false, exploration: { maxPaths: 0 } });
      expect(report.elements.length).toBeGreaterThan(0);
      // Selector comes from actual discovery and must resolve uniquely before any action.
      let selector: string | undefined;
      for (const element of report.elements) {
        if (!element.selector || element.framePath?.length || element.initialVisibility !== 'visible') continue;
        const locator = page.locator(element.selector);
        if (await locator.count() === 1 && await locator.isVisible()) { selector = element.selector; break; }
      }
      expect(selector, 'A validated visible selector must be observed').toBeTruthy();
      const guard = await guardDiscoveryPage(page);
      try {
        const replay = await replayInteractionPath(page, [{ action: 'hover', target: selector!, timeoutMs: 3000 }], guard);
        expect(replay.success, JSON.stringify(replay.steps)).toBe(true);
        await expect(page.locator(selector!)).toBeVisible();
        await guard.assert();
        expect(page.url()).toBe(url);
        expect(context.pages()).toHaveLength(1);
        await testInfo.attach('production-smoke', { body: JSON.stringify({ url, selector,
          inventoryCount: report.elements.length, blockedMethods, steps: replay.steps }, null, 2), contentType: 'application/json' });
      } finally { await guard.dispose(); }
    } finally {
      await context.close();
      expect(fs.readFileSync('config/pages.json').equals(before)).toBe(true);
    }
  });
}
