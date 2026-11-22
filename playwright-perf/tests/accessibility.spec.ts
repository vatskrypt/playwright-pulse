/**
 * @file tests/accessibility.spec.ts
 * Accessibility audit specification using @axe-core/playwright.
 *
 * Runs on chromium, firefox, webkit (separate page load from performance runs so axe
 * does not distort performance timings).
 *
 * Writes results/<page>/<browser>/a11y-<timestamp>.json and flags any rule that
 * appears in one browser but not the others.
 */

import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { getSettings, getActivePages, checkAuthStatePreflight } from '../src/config.ts';
import {
  collectAccessibility,
  syncCrossBrowserA11yDiscrepancies,
} from '../src/collectors/accessibility.ts';
import { saveAccessibilityResult, type AccessibilityRunResult } from '../src/results.ts';
import { assertProductionExecutionAllowed } from '../src/productionGuard.ts';
import { verifyPageMode } from '../src/authVerify.ts';

const settings = getSettings();
const activePages = getActivePages();

for (const pageConfig of activePages) {
  const pageMode = pageConfig.mode ?? (pageConfig.requiresAuth ? 'auth' : 'public');
  test.describe(`[${pageConfig.id}] (${pageMode}) Accessibility Audit`, () => {
    test(`axe-core WCAG audit on separate load`, async ({ browser, browserName }, testInfo) => {
      assertProductionExecutionAllowed(pageConfig.url);
      const timestamp = new Date().toISOString();
      const browserVersion = browser.version();

      // 1. Auth guard & preflight for protected pages
      let storageStatePath: string | undefined;
      if (pageConfig.requiresAuth) {
        const preflight = checkAuthStatePreflight(pageConfig, testInfo.project.name);
        if (preflight.shouldSkip) {
          test.skip(
            true,
            preflight.skipReason ||
              `[${testInfo.project.name}] Skipped "${pageConfig.name}"`
          );
          return;
        }
        storageStatePath = preflight.resolvedPath;
      }

      // 2. Create a fresh context and page with fixed viewport (no CDP throttling needed for axe)
      const context = await browser.newContext({
        viewport: settings.viewport,
        ...(storageStatePath ? { storageState: storageStatePath } : {}),
      });
      const page = await context.newPage();

      try {
        // 3. Navigate waiting for 'load' event
        await page.goto(pageConfig.url, {
          waitUntil: 'load',
          timeout: settings.timeouts.navigationMs || 30000,
        });

        if (pageConfig.requiresAuth) {
          const verification = await verifyPageMode(page, context, 'auth');
          if (!verification.verified) {
            test.skip(true, verification.reason || 'Authenticated application UI was not verified');
            return;
          }
        }

        // Brief settle for client-rendered UI
        await page.waitForTimeout(500);

        // 4. Run axe-core collector with tags from settings.json
        const axeTags = settings.axe?.tags || ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
        const accessibility = await collectAccessibility(page, axeTags);

        if (pageConfig.requiresAuth) {
          const finalVerification = await verifyPageMode(page, context, 'auth');
          if (!finalVerification.verified) {
            test.skip(true, `Authenticated session was not valid before accessibility persistence: ${finalVerification.reason || 'unverified'}`);
            return;
          }
        }

        // 5. Save per-browser a11y JSON result
        const runResult: AccessibilityRunResult = {
          mode: pageMode,
          pageId: pageConfig.id,
          pageName: pageConfig.name,
          url: pageConfig.url,
          browser: testInfo.project.name,
          browserVersion,
          timestamp,
          settingsSnapshot: settings,
          accessibility,
        };

        const savedPath = saveAccessibilityResult(runResult);
        expect(fs.existsSync(savedPath)).toBe(true);

        // 6. Synchronize cross-browser rule discrepancies across chromium/firefox/webkit
        const discrepancies = syncCrossBrowserA11yDiscrepancies(pageConfig.id, pageMode);

        // Verify structure integrity
        expect(accessibility.totalViolationRules.status).toBe('measured');
        expect(Array.isArray(accessibility.groupedByImpact.Critical)).toBe(true);
        expect(Array.isArray(accessibility.groupedByImpact.Serious)).toBe(true);
        expect(Array.isArray(accessibility.groupedByImpact.Moderate)).toBe(true);
        expect(Array.isArray(accessibility.groupedByImpact.Minor)).toBe(true);
        expect(Array.isArray(discrepancies.evaluatedBrowsers)).toBe(true);
      } finally {
        await context.close();
      }
    });
  });
}
