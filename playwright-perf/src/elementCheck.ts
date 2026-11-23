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
import {
  DASHBOARD_SCHEMA_VERSION,
  saveElementCheckResult,
  type ElementFailureCategory,
  type DetailedElementFailure,
} from './results.ts';
import type { ElementPrecondition } from './types.ts';
import { resolveResultMode, resultsDir } from './modeStorage.ts';
import { verifyPageMode } from './authVerify.ts';
import { assertProductionExecutionAllowed } from './productionGuard.ts';
import { verifyInteractionElement } from './verifyInteractionElement.ts';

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
  failureDetail?: DetailedElementFailure;
}

/**
 * Executes a single precondition action using web-first Playwright locators without arbitrary sleeps.
 */
async function executePreconditionStep(
  page: Page,
  step: ElementPrecondition,
  browserName: string
): Promise<{ success: boolean; category?: ElementFailureCategory; error?: string }> {
  const root = step.frame ? page.frameLocator(step.frame) : page;
  const target = root.locator(step.selector).first();
  const stepTimeout = step.timeoutMs || 5000;

  try {
    const isAttached = await target.evaluate((n) => Boolean(n)).catch(() => false);
    if (!isAttached) {
      // Trigger locator not found in DOM
      return {
        success: false,
        category: 'trigger_missing',
        error: `Precondition trigger "${step.selector}" is missing from DOM.`,
      };
    }

    switch (step.action) {
      case 'click':
        await target.click({ timeout: stepTimeout });
        break;
      case 'hover':
        await target.hover({ timeout: stepTimeout });
        break;
      case 'focus':
        await target.focus({ timeout: stepTimeout });
        break;
      case 'scroll':
        await target.scrollIntoViewIfNeeded({ timeout: stepTimeout });
        break;
      case 'wait_visible':
        await expect.soft(target).toBeVisible({ timeout: stepTimeout });
        break;
      case 'wait_attached':
        await expect.soft(target).toBeAttached({ timeout: stepTimeout });
        break;
      default:
        await target.click({ timeout: stepTimeout });
        break;
    }
    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      category: 'interaction_failed',
      error: `Precondition action "${step.action}" on "${step.selector}" failed: ${err?.message || String(err)}`,
    };
  }
}

/**
 * Normalizes element preconditions (single step, array of steps, or legacy triggeredBy).
 */
function resolvePreconditions(element: ElementBaseline): ElementPrecondition[] {
  if (element.preconditions) {
    return Array.isArray(element.preconditions)
      ? element.preconditions
      : [element.preconditions];
  }
  if (element.triggeredBy) {
    return [
      {
        selector: element.triggeredBy,
        action: 'click',
        frame: element.frame,
        description: `Triggered by ${element.triggeredBy}`,
      },
    ];
  }
  return [];
}

/**
 * Evaluates failure category to strictly distinguish:
 * - missing_from_dom
 * - present_hidden
 * - trigger_missing
 * - interaction_failed
 * - hidden_after_interaction
 * - assertion_failed
 */
async function categorizeElementFailure(
  page: Page,
  locator: ReturnType<typeof resolveElementLocator>,
  hadPreconditions: boolean,
  preconditionResult?: { success: boolean; category?: ElementFailureCategory; error?: string }
): Promise<ElementFailureCategory> {
  if (preconditionResult && !preconditionResult.success) {
    return preconditionResult.category || 'interaction_failed';
  }

  const count = await locator.count().catch(() => 0);
  if (count === 0) {
    return 'missing_from_dom';
  }

  const isVis = await locator.first().isVisible().catch(() => false);
  if (!isVis) {
    return hadPreconditions ? 'hidden_after_interaction' : 'present_hidden';
  }

  return 'assertion_failed';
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
  defaultTimeoutMs: number,
  preconditionResult?: { success: boolean; category?: ElementFailureCategory; error?: string }
): Promise<SingleElementOutcome> {
  const timeout = element.timeoutMs ?? defaultTimeoutMs;
  const checkMode = element.check || 'visible';
  const isMultiple = element.multiple === true;
  const preconditions = resolvePreconditions(element);

  // If independent preconditions are defined and weren't executed as a shared group:
  let executedPrecondition = preconditionResult;
  if (!executedPrecondition && preconditions.length > 0) {
    for (const step of preconditions) {
      executedPrecondition = await executePreconditionStep(page, step, browserName);
      if (!executedPrecondition.success) {
        test.info().annotations.push({
          type: 'interaction-failure',
          description: `[${browserName}] ${executedPrecondition.error} for element "${element.name}"`,
        });
        break;
      }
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
  const passed = !(failedStep1 || failedStep2 || failedStep3);

  let failureDetail: DetailedElementFailure | undefined = undefined;
  if (!passed) {
    const category = await categorizeElementFailure(
      page,
      locator,
      preconditions.length > 0,
      executedPrecondition
    );
    const triggerSel = preconditions[0]?.selector;
    failureDetail = {
      name: element.name,
      selector: element.selector,
      category,
      message:
        executedPrecondition && !executedPrecondition.success
          ? executedPrecondition.error || step1Message
          : step1Message,
      ...(triggerSel ? { triggerSelector: triggerSel } : {}),
    };
  }

  return {
    name: element.name,
    optional: false,
    passed,
    failureDetail,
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

  // 4. Navigate to the document shell. Baseline locators below provide the
  // readiness signal; waiting for every image/analytics request to reach
  // `load` needlessly delays otherwise-ready element checks.
  try {
    assertProductionExecutionAllowed(pageConfig.url);
    await page.goto(pageConfig.url, {
      waitUntil: 'domcontentloaded',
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

  // 5. Evaluate shared precondition groups first, then run checks concurrently.
  // When multiple elements share the same menu (sharedPreconditionGroup), the trigger action
  // is executed once so the menu opens, and all dependent elements are checked together.
  const defaultTimeoutMs = settings.timeouts.defaultElementMs || 10000;

  // Group elements by sharedPreconditionGroup if present
  const sharedGroups = new Map<string, ElementBaseline[]>();
  const independentElements: ElementBaseline[] = [];

  for (const el of pageConfig.elements) {
    if (el.sharedPreconditionGroup) {
      const existing = sharedGroups.get(el.sharedPreconditionGroup) || [];
      existing.push(el);
      sharedGroups.set(el.sharedPreconditionGroup, existing);
    } else {
      independentElements.push(el);
    }
  }

  const outcomes: SingleElementOutcome[] = [];
  const interactionResults: Array<{ name: string; selector: string; optional: boolean } & Awaited<ReturnType<typeof verifyInteractionElement>>> = [];
  const isolatedElements = pageConfig.elements.filter(el => el.interactionPath?.length || (el.framePath?.length ?? 0) > 1 || el.expectedState !== (el.check ?? 'visible'));
  test.setTimeout(Math.max(test.info().timeout, 30000 + isolatedElements.reduce((sum, el) => sum + 15000 +
    3 * (el.timeoutMs ?? defaultTimeoutMs) + (el.interactionPath || []).reduce((n, step) => n + 2 * (step.timeoutMs ?? 1500), 0), 0)));

  // Canonical prerequisites are executed in isolated contexts through the shared replay engine.
  // Remove these elements from the legacy same-page scheduler.
  for (const element of isolatedElements) {
    const result = await verifyInteractionElement(page, element, element.timeoutMs ?? defaultTimeoutMs,
      test.info().outputPath(`interaction-${interactionResults.length}`));
    interactionResults.push({ name: element.name, selector: element.selector, optional: Boolean(element.optional), ...result });
    if (result.status !== 'passed' && !element.optional) {
      test.info().annotations.push({
        type: 'element-interaction-failed',
        description: `[${browserName}] ${element.name}: ${result.status}: ${result.error}`,
      });
    }
    outcomes.push({ name: element.name, optional: Boolean(element.optional), passed: result.status === 'passed',
      ...(result.status !== 'passed' ? { failureDetail: { name: element.name, selector: element.selector,
        category: result.status === 'blocked' ? 'interaction_failed' as const : result.actualState === 'detached' ? 'missing_from_dom' as const : 'assertion_failed' as const,
        message: result.error || 'Verification failed', diagnostics: result } } : {}) });
    const index = independentElements.indexOf(element);
    if (index >= 0) independentElements.splice(index, 1);
    for (const [key, entries] of sharedGroups) {
      const remaining = entries.filter(entry => entry !== element);
      if (remaining.length) sharedGroups.set(key, remaining); else sharedGroups.delete(key);
    }
  }

  // 5a. Execute shared groups sequentially by group, checking elements within each group in parallel
  for (const [groupName, groupElements] of sharedGroups.entries()) {
    const representative = groupElements.find((e) => resolvePreconditions(e).length > 0);
    const preconditions = representative ? resolvePreconditions(representative) : [];

    let groupPreconditionResult: { success: boolean; category?: ElementFailureCategory; error?: string } | undefined;
    if (preconditions.length > 0) {
      for (const step of preconditions) {
        groupPreconditionResult = await executePreconditionStep(page, step, browserName);
        if (!groupPreconditionResult.success) {
          test.info().annotations.push({
            type: 'interaction-failure',
            description: `[${browserName}] Shared precondition group "${groupName}" failed: ${groupPreconditionResult.error}`,
          });
          break;
        }
      }
    }

    const groupOutcomes = await Promise.all(
      groupElements.map((el) =>
        checkSingleElement(page, browserName, el, defaultTimeoutMs, groupPreconditionResult)
      )
    );
    outcomes.push(...groupOutcomes);
  }

  // 5b. Run independent elements concurrently via Promise.all
  if (independentElements.length > 0) {
    const independentOutcomes = await Promise.all(
      independentElements.map((el) =>
        checkSingleElement(page, browserName, el, defaultTimeoutMs)
      )
    );
    outcomes.push(...independentOutcomes);
  }

  // 6. Report watched-container observations as non-failing annotations
  await checkWatchedContainer(page, browserName, pageConfig);

  // 7. Write element-check result JSON to results/<page>/<browser>/elements-<timestamp>.json
  const missing = outcomes
    .filter((o) => !o.optional && !o.passed)
    .map((o) => o.name);
  const optionalMissing = outcomes
    .filter((o) => o.optional && !o.passed)
    .map((o) => o.name);
  const missingDetails = outcomes
    .filter((o) => !o.passed && o.failureDetail)
    .map((o) => o.failureDetail!);
  const hasFailed = missing.length > 0 || test.info().errors.length > 0;

  if (pageConfig.requiresAuth) {
    const finalVerification = await verifyPageMode(page, page.context(), 'auth');
    if (!finalVerification.verified) {
      test.info().annotations.push({ type: 'auth-expired-during-run', description: finalVerification.reason || 'Authenticated UI verification failed before element persistence' });
      return;
    }
  }

  try {
    const resolvedMode = resolveResultMode(pageConfig.id, pageConfig.mode);
    const targetDir = resultsDir(pageConfig.id, browserProject, resolvedMode);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    const failShotPath = path.join(targetDir, 'element-failed.png');
    if (process.env.ENABLE_SCREENSHOTS === '1' && hasFailed) {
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
      missingDetails,
      interactionResults,
      durationMs: Math.max(0, Date.now() - startTime),
    },
    timestamp
  );
}
