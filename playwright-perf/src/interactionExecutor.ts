/**
 * @file src/interactionExecutor.ts
 * Reusable Variant-Aware Interaction Executor for Stage 2.
 *
 * Responsibilities:
 * 1. Opens correct page variant (isolated anonymous or authenticated context).
 * 2. Waits for relevant UI readiness via explicit conditions (no arbitrary sleeps).
 * 3. Confirms element is visible and enabled.
 * 4. Executes action: Click, Fill, Press, Select option, Check/uncheck, Slider, Tab switch, Menu, Modal open/close.
 * 5. Verifies expected observable result (state changes, modal visibility, value changes, class toggles).
 * 6. Records execution duration, success/failure, and fine-grained error details.
 * 7. Distinguishes interaction failure from application failure, locator failure, and authentication failure.
 * 8. Captures screenshot and Playwright trace on failure.
 * 9. Cleans up / restores state before next interaction.
 */

import path from 'node:path';
import fs from 'node:fs';
import { expect, type Browser, type BrowserContext, type Page, type Locator } from '@playwright/test';
import { getVariantConfig, type PageVariantType } from './variantInteractionConfig.ts';
import { resolveActualPageState } from './variantStateResolver.ts';
import type { DiscoveredCandidate } from './variantInteractionScanner.ts';
import { assertProductionExecutionAllowed } from './productionGuard.ts';

export type InteractionActionType =
  | 'click'
  | 'fill'
  | 'press'
  | 'select'
  | 'check'
  | 'uncheck'
  | 'slider'
  | 'tab-switch'
  | 'menu-expand'
  | 'modal-open'
  | 'modal-close';

export type FailureCategory =
  | 'authentication-failure'
  | 'application-failure'
  | 'locator-failure'
  | 'interaction-failure'
  | 'verification-failure'
  | 'unknown';

export interface ExpectedObservableResult {
  type: 'state-change' | 'value-change' | 'visibility-change' | 'class-change' | 'custom';
  selector?: string;
  expectedState?: 'visible' | 'hidden' | 'checked' | 'unchecked';
  expectedValue?: string | number | RegExp;
  expectedClass?: string;
  timeoutMs?: number;
}

export interface ExecutableInteraction {
  id: string;
  pageId: string;
  variant: PageVariantType;
  action: InteractionActionType;
  locator: string;
  accessibleName?: string;
  inputPayload?: string | number | boolean;
  expectedResult: ExpectedObservableResult;
  timeoutMs?: number;
}

export interface InteractionExecutionOutcome {
  id: string;
  pageId: string;
  variant: PageVariantType;
  action: InteractionActionType;
  status: 'passed' | 'failed' | 'blocked';
  durationMs: number;
  expected: string;
  observed: string;
  errorCategory?: FailureCategory;
  errorMessage?: string;
  screenshotPath?: string;
  tracePath?: string;
  timestamp: string;
}

/**
 * Resolves a locator string or role description against the Page.
 */
export function resolveTargetLocator(page: Page, candidateLocator: string): Locator {
  // If candidate is a standard role or testId expression, evaluate safely
  if (candidateLocator.startsWith("page.getByTestId('")) {
    const testId = candidateLocator.slice(18, -2);
    return page.getByTestId(testId);
  }
  if (candidateLocator.startsWith("page.getByLabel('")) {
    const label = candidateLocator.slice(17, -2);
    return page.getByLabel(label);
  }
  if (candidateLocator.startsWith("page.getByPlaceholder('")) {
    const ph = candidateLocator.slice(24, -2);
    return page.getByPlaceholder(ph);
  }
  if (candidateLocator.startsWith("page.getByRole(")) {
    const match = candidateLocator.match(/page\.getByRole\('([^']+)'(?:,\s*\{\s*name:\s*'([^']+)'\s*\})?\)/);
    if (match) {
      const role = match[1];
      const name = match[2];
      return name ? page.getByRole(role as any, { name }) : page.getByRole(role as any);
    }
  }
  // Fallback to CSS / direct locator
  return page.locator(candidateLocator);
}

/**
 * Executes a single validated interaction in an isolated environment.
 */
export async function executeValidatedInteraction(
  browser: Browser,
  interaction: ExecutableInteraction,
  options?: { artifactDir?: string; timeoutMs?: number }
): Promise<InteractionExecutionOutcome> {
  const started = Date.now();
  const config = getVariantConfig(interaction.pageId, interaction.variant);
  const timeout = options?.timeoutMs ?? interaction.timeoutMs ?? 10000;
  const artifactDir = options?.artifactDir ?? path.resolve(process.cwd(), 'results', 'interactions', 'artifacts');
  fs.mkdirSync(artifactDir, { recursive: true });

  const artifactPrefix = path.join(
    artifactDir,
    `${interaction.pageId}-${interaction.variant}-${interaction.id}-${Date.now()}`
  );

  let context: BrowserContext | null = null;
  let page: Page | null = null;
  let status: 'passed' | 'failed' | 'blocked' = 'failed';
  let observed = 'unknown';
  let errorCategory: FailureCategory | undefined;
  let errorMessage: string | undefined;
  let screenshotPath: string | undefined;
  let tracePath: string | undefined;

  try {
    if (!config) {
      status = 'blocked';
      errorCategory = 'application-failure';
      throw new Error(`Configuration not found for ${interaction.pageId} (${interaction.variant})`);
    }

    assertProductionExecutionAllowed(config.url);

    // 1. Open context with credentials or anonymous isolation
    if (interaction.variant === 'authenticated') {
      const authPath = config.storageStatePath ? path.resolve(config.storageStatePath) : null;
      if (!authPath || !fs.existsSync(authPath)) {
        status = 'blocked';
        errorCategory = 'authentication-failure';
        throw new Error(`Auth state file missing: ${authPath}`);
      }
      context = await browser.newContext({
        storageState: authPath,
        viewport: { width: 1280, height: 720 },
      });
    } else {
      context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
      });
    }

    // Start Playwright Tracing
    await context.tracing.start({ screenshots: true, snapshots: true });
    page = await context.newPage();

    // 2. Navigate and wait for explicit readiness
    let navResponse: any = null;
    try {
      navResponse = await page.goto(config.url, { waitUntil: 'domcontentloaded', timeout });
    } catch (err) {
      status = 'blocked';
      errorCategory = 'application-failure';
      throw new Error(`Page navigation failed: ${err instanceof Error ? err.message : String(err)}`);
    }

    if (navResponse && navResponse.status() >= 400) {
      status = 'blocked';
      errorCategory = 'application-failure';
      throw new Error(`HTTP ${navResponse.status()} received when loading ${config.url}`);
    }

    // Explicit state resolution
    const actualState = await resolveActualPageState(page, context, config.expectedState);
    if (actualState.isBlocked || (interaction.variant === 'authenticated' && actualState.state !== 'authenticated')) {
      status = 'blocked';
      errorCategory = 'authentication-failure';
      throw new Error(`Authentication check failed: ${actualState.reason || 'Not in authenticated state'}`);
    }

    // 3. Locate Target Element and confirm visible and enabled
    const target = resolveTargetLocator(page, interaction.locator).first();
    try {
      await target.waitFor({ state: 'attached', timeout: Math.min(timeout, 5000) });
    } catch {
      errorCategory = 'locator-failure';
      throw new Error(`Locator not attached within timeout: ${interaction.locator}`);
    }

    const isVisible = await target.isVisible().catch(() => false);
    if (!isVisible) {
      errorCategory = 'locator-failure';
      throw new Error(`Target element is not visible: ${interaction.locator}`);
    }

    const isEnabled = await target.isEnabled().catch(() => true);
    if (!isEnabled) {
      errorCategory = 'interaction-failure';
      throw new Error(`Target element is disabled: ${interaction.locator}`);
    }

    // 4. Execute the specific action
    try {
      switch (interaction.action) {
        case 'click':
        case 'tab-switch':
        case 'menu-expand':
        case 'modal-open':
        case 'modal-close':
          await target.click({ timeout: 5000 });
          break;

        case 'fill': {
          const val = String(interaction.inputPayload ?? 'SYNTHETIC_TEXT');
          await target.fill(val, { timeout: 5000 });
          break;
        }

        case 'press': {
          const key = String(interaction.inputPayload ?? 'Enter');
          await target.press(key, { timeout: 5000 });
          break;
        }

        case 'select': {
          const opt = String(interaction.inputPayload ?? '');
          await target.selectOption(opt, { timeout: 5000 });
          break;
        }

        case 'check':
          await target.check({ timeout: 5000 });
          break;

        case 'uncheck':
          await target.uncheck({ timeout: 5000 });
          break;

        case 'slider': {
          const num = typeof interaction.inputPayload === 'number' ? interaction.inputPayload : 50;
          await target.fill(String(num), { timeout: 5000 });
          await target.dispatchEvent('input');
          await target.dispatchEvent('change');
          break;
        }

        default:
          await target.click({ timeout: 5000 });
      }
    } catch (err) {
      errorCategory = 'interaction-failure';
      throw new Error(`Action '${interaction.action}' execution failed: ${err instanceof Error ? err.message : String(err)}`);
    }

    // 5. Verify Expected Observable Result
    const er = interaction.expectedResult;
    try {
      if (er.type === 'visibility-change' && er.selector) {
        const verifyLoc = resolveTargetLocator(page, er.selector).first();
        if (er.expectedState === 'hidden') {
          await verifyLoc.waitFor({ state: 'hidden', timeout: er.timeoutMs ?? 3000 });
          observed = 'Element became hidden';
        } else {
          await verifyLoc.waitFor({ state: 'visible', timeout: er.timeoutMs ?? 3000 });
          observed = 'Element became visible';
        }
      } else if (er.type === 'value-change') {
        const expectedVal = er.expectedValue;
        if (expectedVal instanceof RegExp) {
          await expect(target).toHaveValue(expectedVal, { timeout: er.timeoutMs ?? 3000 });
        } else if (expectedVal !== undefined) {
          await expect(target).toHaveValue(String(expectedVal), { timeout: er.timeoutMs ?? 3000 });
        }
        observed = 'Value updated successfully';
      } else if (er.type === 'state-change') {
        if (er.expectedState === 'checked') {
          await expect(target).toBeChecked({ timeout: er.timeoutMs ?? 3000 });
          observed = 'Checked state verified';
        } else if (er.expectedState === 'unchecked') {
          await expect(target).not.toBeChecked({ timeout: er.timeoutMs ?? 3000 });
          observed = 'Unchecked state verified';
        }
      } else if (er.type === 'class-change' && er.expectedClass) {
        await expect(target).toHaveClass(new RegExp(er.expectedClass), { timeout: er.timeoutMs ?? 3000 });
        observed = `Class updated to include ${er.expectedClass}`;
      } else {
        // Default verification: element remains interactive or intact without DOM crash
        await expect(target).toBeAttached({ timeout: 2000 });
        observed = 'Action executed and document remained healthy';
      }

      status = 'passed';
    } catch (err) {
      errorCategory = 'verification-failure';
      throw new Error(`Verification condition not met: ${err instanceof Error ? err.message : String(err)}`);
    }
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : String(err);
    if (!errorCategory) errorCategory = 'unknown';

    // Capture failure artifact traces and screenshots
    if (page && !page.isClosed()) {
      screenshotPath = `${artifactPrefix}.png`;
      await page.screenshot({ path: screenshotPath, fullPage: false }).catch(() => {
        screenshotPath = undefined;
      });
    }
  } finally {
    if (context) {
      if (status !== 'passed') {
        tracePath = `${artifactPrefix}.zip`;
        await context.tracing.stop({ path: tracePath }).catch(() => {
          tracePath = undefined;
        });
      } else {
        await context.tracing.stop().catch(() => {});
      }
      await context.close().catch(() => {});
    }
  }

  return {
    id: interaction.id,
    pageId: interaction.pageId,
    variant: interaction.variant,
    action: interaction.action,
    status,
    durationMs: Date.now() - started,
    expected: JSON.stringify(interaction.expectedResult),
    observed,
    errorCategory: status === 'passed' ? undefined : errorCategory,
    errorMessage,
    screenshotPath,
    tracePath,
    timestamp: new Date().toISOString(),
  };
}
