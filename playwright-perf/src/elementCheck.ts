/**
 * @file src/elementCheck.ts
 * Core runner for baseline element checks across pages and browsers.
 *
 * Key Design Decisions:
 * 1. Concurrent Soft Assertions (Promise.all):
 *    All elements are evaluated in parallel. When multiple selectors are broken,
 *    they all wait their timeout simultaneously (~10s total) rather than sequentially
 *    (which would take 5 x 10s = 50s and risk test timeout).
 * 2. expect.soft:
 *    Ensures a single test run captures and reports EVERY missing or non-compliant element,
 *    tagging each message with the exact browser engine.
 * 3. Auth Guard:
 *    If `requiresAuth: true` and the required `storageState` file is absent on disk,
 *    the test is skipped with `test.skip(true, ...)`. No substitute checks are performed.
 * 4. Watched Container:
 *    Extra elements found in watchedContainer are added as test annotations without failing.
 */

import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import type { PageConfig, ElementBaseline } from './types.ts';
import { getSettings, getActivePages, checkAuthStatePreflight } from './config.ts';
import { DASHBOARD_SCHEMA_VERSION, saveElementCheckResult } from './results.ts';
import { resolveResultMode, resultsDir } from './modeStorage.ts';
import { verifyPageMode } from './authVerify.ts';

export interface ElementCheckOptions {
  page: Page;
  browserName: string;
  pageConfig: PageConfig;
  context?: BrowserContext;
}

interface SingleElementOutcome {
  name: string;
  optional: boolean;
  passed: boolean;
}

/**
 * Resolves a Playwright Locator from an ElementBaseline, supporting:
 * - Standard Playwright/CSS selectors (including `>>` and `role=...`)
 * - Code-style expressions like `page.locator('header').getByRole('link', { name: 'About Us' })`
 * - `containerSelector` scoping when the selector itself is not already scoped
 * - `frame` / `frameContext` iframe scoping
 */
export function resolveElementLocator(page: Page, element: ElementBaseline) {
  const rawSelector = element.selector.trim();
  const root = element.frame ? page.frameLocator(element.frame) : page;

  // Support Playwright code-style expressions (including optional .nth(N)) natively
  if (rawSelector.startsWith('page.')) {
    let expr = rawSelector.slice('page.'.length);
    let nthIndex: number | null = null;
    const trailingNth = expr.match(/\.nth\((\d+)\)$/);
    if (trailingNth) {
      nthIndex = Number(trailingNth[1]);
      expr = expr.slice(0, -trailingNth[0].length);
    }

    let scoped: ReturnType<typeof root.locator> | null = null;
    const locMatch = expr.match(/^locator\(['"](.+?)['"]\)\.?(.*)$/);
    if (locMatch) {
      scoped = root.locator(locMatch[1]);
      expr = locMatch[2];
    } else {
      const dialogMatch = expr.match(/^getByRole\(['"]dialog['"]\)\.?(.*)$/);
      if (dialogMatch) {
        scoped = root.getByRole('dialog');
        expr = dialogMatch[1];
      }
    }

    const base = scoped || root;
    let resolvedLoc: ReturnType<typeof root.locator> | null = null;

    const roleNameMatch = expr.match(
      /^getByRole\(['"]([^'"]+)['"](?:,\s*\{\s*name:\s*['"](.+?)['"]\s*\})?\)$/
    );
    if (roleNameMatch) {
      const r = roleNameMatch[1] as Parameters<typeof base.getByRole>[0];
      const n = roleNameMatch[2];
      resolvedLoc = n ? base.getByRole(r, { name: n }) : base.getByRole(r);
    } else {
      const labelMatch = expr.match(/^getByLabel\(['"](.+?)['"]\)$/);
      const placeholderMatch = expr.match(/^getByPlaceholder\(['"](.+?)['"]\)$/);
      const textMatch = expr.match(/^getByText\(['"](.+?)['"]\)$/);
      if (labelMatch) {
        resolvedLoc = base.getByLabel(labelMatch[1]);
      } else if (placeholderMatch) {
        resolvedLoc = base.getByPlaceholder(placeholderMatch[1]);
      } else if (textMatch) {
        resolvedLoc = base.getByText(textMatch[1]);
      }
    }

    if (resolvedLoc) {
      return nthIndex !== null ? resolvedLoc.nth(nthIndex) : resolvedLoc;
    }
    if (scoped && !expr) {
      return nthIndex !== null ? scoped.nth(nthIndex) : scoped;
    }
  }

  if (
    element.containerSelector &&
    !rawSelector.includes('>>') &&
    !rawSelector.startsWith(element.containerSelector)
  ) {
    return root.locator(element.containerSelector).locator(rawSelector);
  }

  return root.locator(rawSelector);
}

/**
 * Checks an individual element baseline.
 */
async function checkSingleElement(
  page: Page,
  browserName: string,
  element: ElementBaseline,
  defaultTimeoutMs: number
): Promise<SingleElementOutcome> {
  const timeout = element.timeoutMs ?? defaultTimeoutMs;
  const checkMode = element.check || 'visible';
  const isMultiple = element.multiple === true;

  // If element is transient and has a configured trigger selector, try opening it if not yet visible
  if (element.triggeredBy) {
    try {
      const initialLoc = resolveElementLocator(page, element);
      const alreadyVisible = await initialLoc.first().isVisible().catch(() => false);
      if (!alreadyVisible) {
        const triggerLoc = element.frame
          ? page.frameLocator(element.frame).locator(element.triggeredBy)
          : page.locator(element.triggeredBy);
        if ((await triggerLoc.count()) > 0) {
          await triggerLoc.first().click({ timeout: 3000 }).catch(() => {});
        }
      }
    } catch {
      // Ignore trigger failure and let the assertion report accurately
    }
  }

  // Resolve locator: frame-scoped and/or container-scoped
  const locator = resolveElementLocator(page, element);

  if (element.optional) {
    // Optional element: check presence/visibility without failing if absent
    let present = true;
    try {
      if (checkMode === 'attached') {
        const count = await locator.count();
        if (count === 0) {
          present = false;
          test.info().annotations.push({
            type: 'optional-element-absent',
            description: `[${browserName}] Optional element "${element.name}" (${element.selector}) was not attached.`,
          });
        }
      } else {
        const isVisible = await locator.first().isVisible({ timeout });
        if (!isVisible) {
          present = false;
          test.info().annotations.push({
            type: 'optional-element-absent',
            description: `[${browserName}] Optional element "${element.name}" (${element.selector}) was not visible.`,
          });
        }
      }
    } catch {
      present = false;
      test.info().annotations.push({
        type: 'optional-element-timeout',
        description: `[${browserName}] Optional element "${element.name}" (${element.selector}) timed out.`,
      });
    }
    return {
      name: element.name,
      optional: true,
      passed: present,
    };
  }

  // 1. Presence / Visibility check on first matched element
  const step1Message =
    checkMode === 'attached'
      ? `[${browserName}] Expected element "${element.name}" (selector: "${element.selector}") to be attached to the DOM.`
      : `[${browserName}] Expected element "${element.name}" (selector: "${element.selector}") to be visible.`;

  if (checkMode === 'attached') {
    await expect.soft(locator.first(), step1Message).toBeAttached({ timeout });
  } else {
    await expect.soft(locator.first(), step1Message).toBeVisible({ timeout });
  }

  // 2. Multiplicity validation (multiple: true vs multiple: false)
  const count = await locator.count();
  if (isMultiple) {
    // When multiple: true, assert count >= 1 and verify first match
    expect
      .soft(
        count,
        `[${browserName}] Expected selector "${element.selector}" for "${element.name}" to match at least 1 element, but matched 0 elements.`
      )
      .toBeGreaterThanOrEqual(1);
  } else {
    // When multiple: false (strict mode), must fail if matched > 1 with clear message
    if (count > 1) {
      expect
        .soft(
          count,
          `[${browserName}] Expected selector "${element.selector}" for "${element.name}" to match exactly 1 element, but matched ${count} elements.`
        )
        .toBe(1);
    }
  }

  // 3. Text content validation if expectText: true
  let hasText = true;
  if (element.expectText) {
    const textPromise = locator
      .first()
      .innerText({ timeout })
      .then((t) => t.trim().length > 0)
      .catch(() => false);
    hasText = await textPromise;
    expect
      .soft(
        hasText,
        `[${browserName}] Expected element "${element.name}" (selector: "${element.selector}") to contain non-empty text.`
      )
      .toBe(true);
  }

  const failedStep1 = test.info().errors.some((e) => e.message?.includes(step1Message));
  const failedStep2 = isMultiple ? count < 1 : count !== 1;
  const failedStep3 = Boolean(element.expectText && !hasText);

  return {
    name: element.name,
    optional: false,
    passed: !(failedStep1 || failedStep2 || failedStep3),
  };
}

/**
 * Inspects a watched container for unexpected extra elements.
 * Reports any findings as test annotations (non-failing).
 */
async function checkWatchedContainer(
  page: Page,
  browserName: string,
  pageConfig: PageConfig
): Promise<void> {
  if (!pageConfig.watchedContainer) return;

  try {
    const container = page.locator(pageConfig.watchedContainer);
    const exists = await container.count();
    if (exists === 0) return;

    // Collect child tag names or count
    const childCount = await container.locator('> *').count();
    test.info().annotations.push({
      type: 'watched-container-info',
      description: `[${browserName}] Watched container "${pageConfig.watchedContainer}" contains ${childCount} direct children.`,
    });
  } catch (err: any) {
    test.info().annotations.push({
      type: 'watched-container-error',
      description: `[${browserName}] Error inspecting watched container: ${err?.message || String(err)}`,
    });
  }
}

/**
 * Executes the complete baseline element verification for a given page configuration.
 */
export async function runElementCheck(options: ElementCheckOptions): Promise<void> {
  const { page, browserName, pageConfig, context } = options;
  const settings = getSettings();
  const startTime = Date.now();
  const timestamp = new Date().toISOString();
  const browserProject = test.info().project.name || browserName;
  const browserVersion = (context || page.context()).browser()?.version() || 'unknown';

  // 1. Set explicit test timeout from settings (defaults to 60,000ms)
  test.setTimeout(settings.timeouts.testTimeoutMs || 60000);

  // 2. PAGE filter check: If PAGE=<name> was set and this page is not selected, skip
  const activePages = getActivePages();
  const isActive = activePages.some(
    (p) => p.id.toLowerCase() === pageConfig.id.toLowerCase()
  );
  if (!isActive) {
    test.skip(
      true,
      `[${browserName}] Page "${pageConfig.id}" skipped by PAGE="${process.env.PAGE}" filter.`
    );
    return;
  }

  // 3. Authentication Check & Preflight:
  // If the page requires authentication, verify that the storageState file exists and is valid.
  // If not found or expired, write skipped element-check result and skip immediately with test.skip.
  if (pageConfig.requiresAuth) {
    const preflight = checkAuthStatePreflight(pageConfig, browserName);
    if (preflight.shouldSkip) {
      const skippedReason = preflight.skipReason || `[${browserName}] Skipped "${pageConfig.name}"`;
      saveElementCheckResult(
        {
          schemaVersion: DASHBOARD_SCHEMA_VERSION,
          page: pageConfig.id,
          browser: browserProject,
          browserVersion,
          status: 'skipped',
          missing: [],
          optionalMissing: [],
          skippedReason,
          durationMs: Math.max(0, Date.now() - startTime),
        },
        timestamp
      );
      test.skip(true, skippedReason);
      return;
    }

    const authJson = preflight.authStateJson;

    // Apply saved cookies and localStorage to page context before navigation
    if (Array.isArray(authJson?.cookies) && authJson.cookies.length > 0) {
      await page.context().addCookies(authJson.cookies);
    }
    if (Array.isArray(authJson?.origins)) {
      for (const origin of authJson.origins) {
        if (Array.isArray(origin.localStorage) && origin.localStorage.length > 0) {
          await page.addInitScript((items) => {
            for (const item of items) {
              try {
                window.localStorage.setItem(item.name, item.value);
              } catch {
                // Ignore origin access restrictions before navigation
              }
            }
          }, origin.localStorage);
        }
      }
    }
  }

  // 4. Navigate to page URL, waiting strictly for 'load' event (avoiding networkidle)
  try {
    await page.goto(pageConfig.url, {
      waitUntil: 'load',
      timeout: settings.timeouts.navigationMs || 30000,
    });
  } catch (err: any) {
    saveElementCheckResult(
      {
        schemaVersion: DASHBOARD_SCHEMA_VERSION,
        page: pageConfig.id,
        mode: pageConfig.mode,
        browser: browserProject,
        browserVersion,
        status: 'failed',
        missing: pageConfig.elements.filter((e) => !e.optional).map((e) => e.name),
        optionalMissing: pageConfig.elements.filter((e) => e.optional).map((e) => e.name),
        durationMs: Math.max(0, Date.now() - startTime),
      },
      timestamp
    );
    throw err;
  }

  // 4b. Post-load mode verification:
  // If in auth mode, verify session is active. If expired, record 'auth_expired' and fail/skip clearly.
  const activeMode = pageConfig.mode || (pageConfig.requiresAuth ? 'auth' : 'public');
  const modeVerif = await verifyPageMode(page, page.context(), activeMode);
  if (!modeVerif.verified) {
    const expiredReason = modeVerif.reason || `Session verification failed for mode "${activeMode}"`;
    test.info().annotations.push({
      type: 'auth-verification-failure',
      description: `[${browserName}] ${expiredReason}`,
    });

    if (modeVerif.status === 'auth_expired') {
      saveElementCheckResult(
        {
          schemaVersion: DASHBOARD_SCHEMA_VERSION,
          page: pageConfig.id,
          mode: pageConfig.mode,
          browser: browserProject,
          browserVersion,
          status: 'auth_expired',
          missing: pageConfig.elements.filter((e) => !e.optional).map((e) => e.name),
          optionalMissing: [],
          skippedReason: 'Auth expired: session token expired or rejected by server',
          durationMs: Math.max(0, Date.now() - startTime),
        },
        timestamp
      );
      expect.soft(false, `[${browserName}] Auth expired on "${pageConfig.name}": ${expiredReason}`).toBe(true);
      return;
    }
  }

  // 5. Run all element checks concurrently via Promise.all
  // Even if 5+ elements fail/time out (10s each), running them in parallel ensures
  // the entire test completes in ~10s and does not hit the test timeout.
  const defaultTimeoutMs = settings.timeouts.defaultElementMs || 10000;
  const outcomes = await Promise.all(
    pageConfig.elements.map((element) =>
      checkSingleElement(page, browserName, element, defaultTimeoutMs)
    )
  );

  // 6. Report watched-container observations as non-failing annotations
  await checkWatchedContainer(page, browserName, pageConfig);

  // 7. Write element-check result JSON to results/<page>/<browser>/elements-<timestamp>.json
  const missing = outcomes
    .filter((o) => !o.optional && !o.passed)
    .map((o) => o.name);
  const optionalMissing = outcomes
    .filter((o) => o.optional && !o.passed)
    .map((o) => o.name);
  const hasFailed = missing.length > 0 || test.info().errors.length > 0;

  try {
    const resolvedMode = resolveResultMode(pageConfig.id, pageConfig.mode);
    const targetDir = resultsDir(pageConfig.id, browserProject, resolvedMode);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    const failShotPath = path.join(targetDir, 'element-failed.png');
    if (hasFailed) {
      await page.screenshot({ path: failShotPath, fullPage: false });
    } else if (fs.existsSync(failShotPath)) {
      fs.unlinkSync(failShotPath);
    }
  } catch {
    // Non-fatal if page is closed or screenshot fails
  }

  saveElementCheckResult(
    {
      schemaVersion: DASHBOARD_SCHEMA_VERSION,
      page: pageConfig.id,
      mode: pageConfig.mode,
      browser: browserProject,
      browserVersion,
      status: hasFailed ? 'failed' : 'passed',
      missing,
      optionalMissing,
      durationMs: Math.max(0, Date.now() - startTime),
    },
    timestamp
  );
}
