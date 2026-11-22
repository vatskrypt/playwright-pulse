/**
 * @file src/interactions.ts
 * Declarative desktop-only interactions for INP measurement, plus legacy runner.
 */
import { expect as pwExpect, type Frame, type Locator, type Page } from '@playwright/test';
import type { InteractionConfig } from './types.ts';
import { collectEventsInWindow } from './collectors/interactionEvents.ts';
import type { InteractionExecutionResult } from './coverage.ts';
import { executeApprovedInteraction, loadInteractionApprovals, type ApprovedInteraction } from './interactionApproval.ts';
import { isVestMindProductionUrl } from './productionGuard.ts';

export const MAX_PRODUCTION_INTERACTIONS = 20;
const productionInteractionCounts = new WeakMap<Page, number>();

async function verifyExpectedState(root: Page | Frame, step: InteractionConfig) {
  if (!step.expectedState) return;
  const expected = step.expectedState;
  const target: Locator = root.locator(expected.selector || step.selector).first();
  if (expected.state === 'visible' || expected.state === 'expanded') await target.waitFor({ state: 'visible', timeout: 3000 });
  else if (expected.state === 'hidden') await target.waitFor({ state: 'hidden', timeout: 3000 });
  else if (expected.state === 'checked') await pwExpect(target).toBeChecked({ timeout: 3000 });
  else if (expected.state === 'selected') {
    const selected = await target.evaluate((element) => element instanceof HTMLOptionElement
      ? element.selected
      : element.getAttribute('aria-selected') === 'true');
    if (!selected) throw new Error('Expected the element to be selected (native option or aria-selected="true").');
  } else if (expected.state === 'expanded') await pwExpect(target).toHaveAttribute('aria-expanded', 'true', { timeout: 3000 });
  if (expected.text !== undefined) {
    const rawPattern = expected.text.trim();
    if (rawPattern) {
      // Split pattern into tokens if comma-separated (e.g. "Debt, Debt Stability Sleeve, number.number.%, ₹")
      const tokens = rawPattern.includes(',')
        ? rawPattern.split(',').map((t) => t.trim()).filter(Boolean)
        : [rawPattern];

      for (const token of tokens) {
        // Build regex for token with dynamic number placeholders (e.g. "₹.number", "number.number.%", "number%")
        if (/number/i.test(token)) {
          let pattern = token
            .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            .replace(/number(?:\.number)?/gi, '\\d+(?:[.,]\\d+)*');
          const tokenRegex = new RegExp(pattern, 'i');
          await pwExpect(target).toHaveText(tokenRegex, { timeout: 3000 });
        } else {
          // Case-insensitive token contains check
          await pwExpect(target).toContainText(new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), { timeout: 3000 });
        }
      }
    }
  }
  if (expected.value !== undefined) {
    const rawVal = String(expected.value).trim();
    // Support numeric comma formatting flexibility (e.g. 50000 matching 50,000)
    if (/^\d+$/.test(rawVal)) {
      const formattedPattern = new RegExp(`^${rawVal.replace(/(\d)(?=(\d\d)+\d$)/g, '$1,?')}$`);
      await pwExpect(target).toHaveValue(formattedPattern, { timeout: 3000 });
    } else {
      await pwExpect(target).toHaveValue(expected.value, { timeout: 3000 });
    }
  }
}

export type Interaction = {
  name: string;
  description: string;
  ready: (page: Page) => Promise<void>;
  run: (page: Page) => Promise<void>;
  expect: (page: Page) => Promise<void>;
  reset?: (page: Page) => Promise<void>;
  repeat?: number;
  settleMs?: number;
  safety: 'read-only' | 'changes-ui-state';
};

export interface InteractionSingleRun {
  ok: boolean;
  durationMs: number | null;
  inputDelayMs: number | null;
  processingMs: number | null;
  presentationMs: number | null;
  target: string | null;
  eventsRecorded: number;
}

export interface InteractionSummary {
  name: string;
  runs: InteractionSingleRun[];
  firstMs: number | null;
  medianMs: number | null;
  worstMs: number | null;
  eventsRecorded: number;
  status: 'ok' | 'no-event-recorded' | 'expect-failed' | 'selector-not-found' | 'skipped-auth';
}

export const authRequiredPages = new Set<string>(['vest-monitor', 'vest-studio']);

export const interactions: Record<string, Interaction[]> = {
  'vest-call': [
    {
      name: 'select-sample-hdfc',
      description: 'Click the HDFC Bank quick-select chip to populate the stock search.',
      safety: 'changes-ui-state',
      ready: async (page) => {
        const btn = page.getByRole('button', { name: 'HDFC Bank' }).first();
        await btn.waitFor({ state: 'visible', timeout: 5000 });
      },
      run: async (page) => {
        await page.getByRole('button', { name: 'HDFC Bank' }).first().click();
      },
      expect: async (page) => {
        const box = page.getByRole('combobox', { name: /Search a company or ticker/i }).first();
        await pwExpect(box).toHaveValue(/HDFC/i, { timeout: 3000 });
      },
      reset: async (page) => {
        const box = page.getByRole('combobox', { name: /Search a company or ticker/i }).first();
        await box.click();
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Backspace');
      },
    },
    {
      name: 'type-stock-query',
      description: 'Type a stock ticker into the search combobox using real key presses.',
      safety: 'read-only',
      ready: async (page) => {
        const box = page.getByRole('combobox', { name: /Search a company or ticker/i }).first();
        await box.waitFor({ state: 'visible', timeout: 5000 });
      },
      run: async (page) => {
        const box = page.getByRole('combobox', { name: /Search a company or ticker/i }).first();
        await box.click();
        await box.pressSequentially('TCS', { delay: 60 });
      },
      expect: async (page) => {
        const box = page.getByRole('combobox', { name: /Search a company or ticker/i }).first();
        await pwExpect(box).toHaveValue(/TCS/i, { timeout: 3000 });
      },
      reset: async (page) => {
        const box = page.getByRole('combobox', { name: /Search a company or ticker/i }).first();
        await box.click();
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Backspace');
      },
    },
    {
      name: 'select-sample-reliance',
      description: 'Click the Reliance quick-select chip to switch the selected company.',
      safety: 'changes-ui-state',
      ready: async (page) => {
        const btn = page.getByRole('button', { name: 'Reliance' }).first();
        await btn.waitFor({ state: 'visible', timeout: 5000 });
      },
      run: async (page) => {
        await page.getByRole('button', { name: 'Reliance' }).first().click();
      },
      expect: async (page) => {
        const box = page.getByRole('combobox', { name: /Search a company or ticker/i }).first();
        await pwExpect(box).toHaveValue(/Reliance/i, { timeout: 3000 });
      },
      reset: async (page) => {
        const box = page.getByRole('combobox', { name: /Search a company or ticker/i }).first();
        await box.click();
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Backspace');
      },
    },
  ],

  'vest-fire': [
    {
      name: 'type-monthly-expense',
      description: 'Type a monthly expense value into the FIRE calculator input.',
      safety: 'changes-ui-state',
      ready: async (page) => {
        const input = page.getByRole('textbox').first();
        await input.waitFor({ state: 'visible', timeout: 5000 });
      },
      run: async (page) => {
        const input = page.getByRole('textbox').first();
        await input.click();
        await input.pressSequentially('150000', { delay: 60 });
      },
      expect: async (page) => {
        const input = page.getByRole('textbox').first();
        await pwExpect(input).toHaveValue(/150000|1,50,000/, { timeout: 3000 });
      },
      reset: async (page) => {
        const input = page.getByRole('textbox').first();
        await input.click();
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Backspace');
      },
    },
    {
      name: 'type-current-corpus',
      description: 'Type a current savings corpus into the second FIRE calculator input.',
      safety: 'changes-ui-state',
      ready: async (page) => {
        const input = page.getByRole('textbox').nth(1);
        await input.waitFor({ state: 'visible', timeout: 5000 });
      },
      run: async (page) => {
        const input = page.getByRole('textbox').nth(1);
        await input.click();
        await input.pressSequentially('2500000', { delay: 60 });
      },
      expect: async (page) => {
        const input = page.getByRole('textbox').nth(1);
        await pwExpect(input).toHaveValue(/2500000|25,00,000/, { timeout: 3000 });
      },
      reset: async (page) => {
        const input = page.getByRole('textbox').nth(1);
        await input.click();
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Backspace');
      },
    },
    {
      name: 'calculate-fire-number',
      description: 'Click the primary Show my FIRE number button to compute the result.',
      safety: 'changes-ui-state',
      ready: async (page) => {
        const btn = page.getByRole('button', { name: /Show my FIRE number/i }).first();
        await btn.waitFor({ state: 'visible', timeout: 5000 });
      },
      run: async (page) => {
        await page.getByRole('button', { name: /Show my FIRE number/i }).first().click();
      },
      expect: async (page) => {
        await pwExpect(page.locator('body')).toContainText(/FIRE|Monthly|Corpus|Required/i, {
          timeout: 3000,
        });
      },
    },
  ],

  'vest-folio': [
    {
      name: 'select-broker-zerodha',
      description: 'Click the Zerodha broker option button.',
      safety: 'changes-ui-state',
      ready: async (page) => {
        const btn = page.getByRole('button', { name: 'Zerodha', exact: true }).first();
        await btn.waitFor({ state: 'visible', timeout: 5000 });
      },
      run: async (page) => {
        await page.getByRole('button', { name: 'Zerodha', exact: true }).first().click();
      },
      expect: async (page) => {
        await pwExpect(page.getByRole('button', { name: 'Zerodha', exact: true }).first()).toBeVisible({ timeout: 3000 });
      },
    },
    {
      name: 'select-broker-groww',
      description: 'Click the Groww broker option button.',
      safety: 'changes-ui-state',
      ready: async (page) => {
        const btn = page.getByRole('button', { name: 'Groww', exact: true }).first();
        await btn.waitFor({ state: 'visible', timeout: 5000 });
      },
      run: async (page) => {
        await page.getByRole('button', { name: 'Groww', exact: true }).first().click();
      },
      expect: async (page) => {
        await pwExpect(page.getByRole('button', { name: 'Groww', exact: true }).first()).toBeVisible({ timeout: 3000 });
      },
    },
    {
      name: 'select-broker-angel-one',
      description: 'Click the Angel One broker option button.',
      safety: 'changes-ui-state',
      ready: async (page) => {
        const btn = page.getByRole('button', { name: 'Angel One', exact: true }).first();
        await btn.waitFor({ state: 'visible', timeout: 5000 });
      },
      run: async (page) => {
        await page.getByRole('button', { name: 'Angel One', exact: true }).first().click();
      },
      expect: async (page) => {
        await pwExpect(page.getByRole('button', { name: 'Angel One', exact: true }).first()).toBeVisible({ timeout: 3000 });
      },
    },
  ],

  'vest-home': [
    {
      name: 'switch-tab-your-goals',
      description: 'Switch to the Your goals tab on the home page.',
      safety: 'changes-ui-state',
      ready: async (page) => {
        const tab = page.getByRole('tab', { name: /Your goals/i }).first();
        await tab.waitFor({ state: 'visible', timeout: 5000 });
      },
      run: async (page) => {
        await page.getByRole('tab', { name: /Your goals/i }).first().click();
      },
      expect: async (page) => {
        const tab = page.getByRole('tab', { name: /Your goals/i }).first();
        await pwExpect(tab).toBeVisible({ timeout: 3000 });
      },
      reset: async (page) => {
        await page.getByRole('tab', { name: /Your portfolio/i }).first().click();
      },
    },
    {
      name: 'switch-tab-the-market',
      description: 'Switch to the The market tab on the home page.',
      safety: 'changes-ui-state',
      ready: async (page) => {
        const tab = page.getByRole('tab', { name: /The market/i }).first();
        await tab.waitFor({ state: 'visible', timeout: 5000 });
      },
      run: async (page) => {
        await page.getByRole('tab', { name: /The market/i }).first().click();
      },
      expect: async (page) => {
        const tab = page.getByRole('tab', { name: /The market/i }).first();
        await pwExpect(tab).toBeVisible({ timeout: 3000 });
      },
      reset: async (page) => {
        await page.getByRole('tab', { name: /Your portfolio/i }).first().click();
      },
    },
    {
      name: 'type-investment-question',
      description: 'Type a question into the Ask about your investments input.',
      safety: 'read-only',
      ready: async (page) => {
        const box = page.getByRole('textbox', { name: /Ask about your investments/i }).first();
        await box.waitFor({ state: 'visible', timeout: 5000 });
      },
      run: async (page) => {
        const box = page.getByRole('textbox', { name: /Ask about your investments/i }).first();
        await box.click();
        await box.pressSequentially('How diversified is my portfolio?', { delay: 60 });
      },
      expect: async (page) => {
        const box = page.getByRole('textbox', { name: /Ask about your investments/i }).first();
        await pwExpect(box).toHaveValue(/diversified/i, { timeout: 3000 });
      },
      reset: async (page) => {
        const box = page.getByRole('textbox', { name: /Ask about your investments/i }).first();
        await box.click();
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Backspace');
      },
    },
  ],

  'vest-monitor': [],
  'vest-studio': [],
};

export async function runDeclarativeInteractions(
  page: Page,
  pageId: string
): Promise<InteractionSummary[]> {
  if (authRequiredPages.has(pageId)) {
    return [
      {
        name: 'auth-gate',
        runs: [],
        firstMs: null,
        medianMs: null,
        worstMs: null,
        eventsRecorded: 0,
        status: 'skipped-auth',
      },
    ];
  }

  const list = interactions[pageId] ?? [];
  const summaries: InteractionSummary[] = [];

  for (const ix of list) {
    const repeat = ix.repeat ?? 3;
    const settleMs = ix.settleMs ?? 300;
    const runs: InteractionSingleRun[] = [];
    let status: InteractionSummary['status'] = 'ok';

    for (let n = 1; n <= repeat; n += 1) {
      const startMark = `ix:start:${ix.name}:${n}`;
      const endMark = `ix:end:${ix.name}:${n}`;
      try {
        await ix.ready(page);
      } catch {
        status = 'selector-not-found';
        runs.push({
          ok: false,
          durationMs: null,
          inputDelayMs: null,
          processingMs: null,
          presentationMs: null,
          target: null,
          eventsRecorded: 0,
        });
        break;
      }

      await page.evaluate((m) => performance.mark(m), startMark);
      try {
        await ix.run(page);
        await ix.expect(page);
      } catch {
        status = 'expect-failed';
        runs.push({
          ok: false,
          durationMs: null,
          inputDelayMs: null,
          processingMs: null,
          presentationMs: null,
          target: null,
          eventsRecorded: 0,
        });
        continue;
      }

      await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0))));
      await page.waitForTimeout(settleMs);
      await page.evaluate((m) => performance.mark(m), endMark);

      const events = await collectEventsInWindow(page, startMark, endMark);
      const worst = events.slice().sort((a, b) => b.duration - a.duration)[0];

      if (!worst) {
        runs.push({
          ok: true,
          durationMs: null,
          inputDelayMs: null,
          processingMs: null,
          presentationMs: null,
          target: null,
          eventsRecorded: 0,
        });
      } else {
        runs.push({
          ok: true,
          durationMs: worst.duration,
          inputDelayMs: worst.inputDelay,
          processingMs: worst.processingDuration,
          presentationMs: worst.presentationDelay,
          target: worst.target,
          eventsRecorded: events.length,
        });
      }

      if (ix.reset) {
        await ix.reset(page).catch(() => {});
        await page.waitForTimeout(100);
      }
    }

    const totalEvents = runs.reduce((acc, r) => acc + r.eventsRecorded, 0);
    if (status === 'ok' && totalEvents === 0) {
      status = 'no-event-recorded';
    }

    const durations = runs
      .map((r) => r.durationMs)
      .filter((d): d is number => typeof d === 'number')
      .sort((a, b) => a - b);

    summaries.push({
      name: ix.name,
      runs,
      firstMs: runs[0]?.durationMs ?? null,
      medianMs: durations.length > 0 ? durations[Math.floor(durations.length / 2)] : null,
      worstMs: durations.length > 0 ? durations[durations.length - 1] : null,
      eventsRecorded: totalEvents,
      status,
    });
  }

  return summaries;
}

// Legacy runner preserved for backwards compatibility with config/pages.json
export interface InteractionRunResult {
  executedCount: number;
  steps: string[];
  results: InteractionExecutionResult[];
}

export async function runInteractions(
  page: Page,
  legacyInteractions?: InteractionConfig[],
  approvals?: ApprovedInteraction[]
): Promise<InteractionRunResult> {
  if (!legacyInteractions || !Array.isArray(legacyInteractions) || legacyInteractions.length === 0) {
    return { executedCount: 0, steps: [], results: [] };
  }

  const executedSteps: string[] = [];
  const results: InteractionExecutionResult[] = [];
  const production = isVestMindProductionUrl(page.url());
  let attemptedProductionActions = productionInteractionCounts.get(page) ?? 0;
  for (const step of legacyInteractions) {
    const interactionFrame: Frame | null = step.frame && step.frame !== 'main'
      ? page.frame({ name: step.frame }) ?? null
      : null;
    const interactionRoot: Page | Frame = interactionFrame ?? page;

    // Safety: ensure no blocking stray modal or backdrop is left open before executing this step
    try {
      const blockingDialog = interactionRoot.locator('dialog#vfw, dialog[open], [role="dialog"], .vmb-sheet.is-open').first();
      if (await blockingDialog.isVisible().catch(() => false)) {
        const closeBtn = blockingDialog.locator('button.vfw-close, [data-vfw-close], button[aria-label="Close"], button:has-text("×"), .vmb-sheet-close, [data-dismiss], button:has-text("Cancel"), button:has-text("Close")').first();
        if (await closeBtn.isVisible().catch(() => false)) {
          await closeBtn.click({ timeout: 1000 }).catch(() => {});
          await page.waitForTimeout(300);
        } else {
          await page.keyboard.press('Escape').catch(() => {});
          await page.waitForTimeout(300);
        }
      }
    } catch {}

    // Helper to execute chained interaction preconditions recursively
    const executePreconditionChain = async (currentStep: InteractionConfig, visited = new Set<string>()): Promise<void> => {
      if (currentStep.preconditionInteractionId && !visited.has(currentStep.preconditionInteractionId)) {
        visited.add(currentStep.preconditionInteractionId);
        const parentInteraction = legacyInteractions.find(
          (i) => i.approvalId === currentStep.preconditionInteractionId
        );
        if (parentInteraction) {
          await executePreconditionChain(parentInteraction, visited);
          try {
            const pFrame = parentInteraction.frame && parentInteraction.frame !== 'main' ? page.frame({ name: parentInteraction.frame }) ?? null : null;
            const pRoot = pFrame ?? page;
            const pLoc = pRoot.locator(parentInteraction.selector).first();
            await pLoc.waitFor({ state: 'visible', timeout: 3000 });
            if (parentInteraction.action === 'click') await pLoc.click({ timeout: 3000 });
            else if (parentInteraction.action === 'hover') await pLoc.hover({ timeout: 3000 });
            else if (parentInteraction.action === 'press') await page.keyboard.press(parentInteraction.value || 'Escape');
            else if (parentInteraction.action === 'type') { await pLoc.fill(''); await pLoc.pressSequentially(parentInteraction.value || '', { delay: 30 }); }
            await page.waitForTimeout(parentInteraction.waitMs ?? 300);
          } catch (pErr) {
            console.warn(`[Interactions] Chained parent precondition "${parentInteraction.name}" failed:`, pErr);
          }
        }
      }

      if (Array.isArray(currentStep.preconditions)) {
        for (const pre of currentStep.preconditions) {
          try {
            const preFrame = pre.frame && pre.frame !== 'main' ? page.frame({ name: pre.frame }) ?? null : null;
            const preRoot = preFrame ?? page;
            const preLocator = preRoot.locator(pre.selector).first();
            const count = await preLocator.count();
            if (count > 0 && await preLocator.isVisible().catch(() => false)) {
              if (pre.action === 'click') await preLocator.click({ timeout: 3000 });
              else if (pre.action === 'hover') await preLocator.hover({ timeout: 3000 });
              else if (pre.action === 'press') await page.keyboard.press(pre.value || 'Escape');
              await page.waitForTimeout(pre.waitMs ?? 300);
            }
          } catch (preErr) {
            console.warn(`[Interactions] Precondition "${pre.selector}" for step "${currentStep.name}" failed:`, preErr);
          }
        }
      }
    };

    await executePreconditionChain(step);

    const locator = interactionRoot.locator(step.selector).first();
    const startedAt = new Date().toISOString();
    const started = Date.now();
    let outcome: InteractionExecutionResult['outcome'] = 'ok';
    let failureReason: string | undefined;
    let observedInp: number | null = null;
    const eventStartMark = `pulse:interaction:start:${step.name}:${started}`;
    const eventEndMark = `pulse:interaction:end:${step.name}:${started}`;
    try {
      if (production && !step.approvalId) {
        outcome = 'blocked';
        failureReason = 'Production interaction requires an explicit approvalId.';
        results.push({ id: `${step.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`, pageId: step.pageId || '', mode: step.mode || 'public', name: step.name, action: step.action, selector: step.selector, frameId: step.frame || 'main', browser: 'unknown', startedAt, completedAt: new Date().toISOString(), automationDurationMs: 0, outcome, failureReason, observedInp: null });
        continue;
      }
      if (production && attemptedProductionActions >= MAX_PRODUCTION_INTERACTIONS) {
        outcome = 'blocked';
        failureReason = `Production interaction limit of ${MAX_PRODUCTION_INTERACTIONS} reached.`;
        results.push({ id: `${step.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`, pageId: step.pageId || '', mode: step.mode || 'public', name: step.name, action: step.action, selector: step.selector, frameId: step.frame || 'main', browser: 'unknown', startedAt, completedAt: new Date().toISOString(), automationDurationMs: 0, outcome, failureReason, observedInp: null });
        break;
      }
      if (production) {
        attemptedProductionActions += 1;
        productionInteractionCounts.set(page, attemptedProductionActions);
      }
      if (step.approvalId) {
        const approvedInput = { id: step.approvalId, page: step.pageId || '', variant: step.mode || 'public', selector: step.selector, frame: step.frame || 'main', action: step.action, operation: step.operation || '', expectedState: step.expectedState } as const;
        const beforeUrl = page.url();
        let sideEffect: string | undefined;
        const onRequest = (request: { method(): string }) => { if (request.method() !== 'GET') sideEffect = `Non-GET request observed: ${request.method()}`; };
        const onPopup = () => { sideEffect = 'Unexpected popup opened during read-only interaction.'; };
        page.on('request', onRequest);
        page.on('popup', onPopup);
        await interactionRoot.evaluate((mark) => performance.mark(mark), eventStartMark).catch(() => {});
        let decision: Awaited<ReturnType<typeof executeApprovedInteraction>>;
        try {
          decision = await executeApprovedInteraction(approvedInput, async () => {
            await locator.waitFor({ state: 'visible', timeout: 5000 });
            if (step.action === 'click') await locator.click();
            else if (step.action === 'type') { await locator.fill(''); await locator.pressSequentially(step.value || '', { delay: 30 }); }
            else if (step.action === 'press') await locator.press(step.value || 'Escape');
            else if (step.action === 'hover') await locator.hover();
            else await locator.scrollIntoViewIfNeeded();
          }, approvals ?? loadInteractionApprovals());
          // Allow asynchronous fetch/popup handlers started by the action to surface
          // before the read-only side-effect listeners are detached.
          await page.waitForTimeout(50);
        } finally {
          page.off('request', onRequest);
          page.off('popup', onPopup);
        }
        if (decision.allowed && decision.interaction?.safety === 'read-only' && (sideEffect || page.url() !== beforeUrl)) {
          outcome = 'blocked';
          failureReason = sideEffect || 'Unexpected navigation during read-only interaction.';
          throw new Error(failureReason);
        }
        if (!decision.allowed) { outcome = 'blocked'; failureReason = decision.reason; throw new Error(decision.reason); }
        await verifyExpectedState(interactionRoot, step);
        await interactionRoot.evaluate((mark) => performance.mark(mark), eventEndMark).catch(() => {});
        const eventEvidence = await collectEventsInWindow(interactionRoot, eventStartMark, eventEndMark).catch(() => []);
        observedInp = eventEvidence.length ? Math.max(...eventEvidence.map((event) => event.duration)) : null;
        if (production && eventEvidence.length === 0) {
          outcome = 'no-event-recorded';
          failureReason = 'event-timing-not-observed';
        }
        executedSteps.push(step.name);

        // If this interaction specified a closeAction (to close a modal, drawer, or dropdown), execute it now
        if (step.closeAction) {
          try {
            if (step.closeAction.action === 'press') {
              await page.keyboard.press(step.closeAction.value || 'Escape');
            } else if (step.closeAction.selector) {
              const closeCandidates = interactionRoot.locator(step.closeAction.selector);
              const count = await closeCandidates.count();
              let clicked = false;
              for (let i = 0; i < count; i++) {
                const cand = closeCandidates.nth(i);
                if (await cand.isVisible().catch(() => false)) {
                  await cand.click({ timeout: 2000 }).catch(() => {});
                  clicked = true;
                  break;
                }
              }
              if (!clicked) {
                await page.keyboard.press('Escape').catch(() => {});
              }
            }
            await page.waitForTimeout(step.closeAction.waitMs ?? 200);
          } catch (closeErr) {
            console.warn(`[Interactions] Step "${step.name}" closeAction failed:`, closeErr);
          }
        }

        if (outcome === 'no-event-recorded') {
          results.push({ id: step.approvalId, pageId: step.pageId || '', mode: step.mode || 'public', name: step.name, action: step.action, selector: step.selector, frameId: step.frame || 'main', browser: 'unknown', startedAt, completedAt: new Date().toISOString(), automationDurationMs: Date.now() - started, outcome, failureReason, expectedStateVerified: Boolean(step.expectedState), observedInp: null });
          continue;
        }

        results.push({ id: step.approvalId, pageId: step.pageId || '', mode: step.mode || 'public', name: step.name, action: step.action, selector: step.selector, frameId: step.frame || 'main', browser: 'unknown', startedAt, completedAt: new Date().toISOString(), automationDurationMs: Date.now() - started, outcome: 'ok', ...(step.expectedState ? { expectedState: JSON.stringify(step.expectedState), expectedStateVerified: true } : {}) , observedInp });
        continue;
      }
      await locator.waitFor({ state: 'visible', timeout: 5000 }).catch((error) => { outcome = 'selector-not-found'; throw error; });
      await interactionRoot.evaluate((mark) => performance.mark(mark), eventStartMark).catch(() => {});
      switch (step.action) {
        case 'click':
          await locator.click();
          break;
        case 'type':
          await locator.click().catch(() => {});
          await locator.fill('');
          await locator.pressSequentially(step.value || '', { delay: 30 });
          break;
        case 'press':
          await locator.press(step.value || 'Escape');
          break;
        case 'hover':
          await locator.hover();
          break;
        case 'scroll':
          await locator.scrollIntoViewIfNeeded();
          break;
      }
      await verifyExpectedState(interactionRoot, step);
      await interactionRoot.evaluate((mark) => performance.mark(mark), eventEndMark).catch(() => {});
      const eventEvidence = await collectEventsInWindow(interactionRoot, eventStartMark, eventEndMark).catch(() => []);
      observedInp = eventEvidence.length ? Math.max(...eventEvidence.map((event) => event.duration)) : null;
      if (eventEvidence.length === 0 && production) {
        outcome = 'no-event-recorded';
        failureReason = 'event-timing-not-observed';
      }
      executedSteps.push(step.name);

      // If this interaction specified a closeAction (to close a modal, drawer, or dropdown), execute it now
      if (step.closeAction) {
        try {
          if (step.closeAction.action === 'press') {
            await page.keyboard.press(step.closeAction.value || 'Escape');
          } else if (step.closeAction.selector) {
            const closeLocator = interactionRoot.locator(step.closeAction.selector).first();
            if (await closeLocator.isVisible().catch(() => false)) {
              await closeLocator.click({ timeout: 2000 }).catch(() => {});
            }
          }
          await page.waitForTimeout(step.closeAction.waitMs ?? 200);
        } catch (closeErr) {
          console.warn(`[Interactions] Step "${step.name}" closeAction failed:`, closeErr);
        }
      }

      await page.waitForTimeout(step.waitMs ?? 200);
    } catch (err: any) {
      if (outcome === 'ok') outcome = step.expectedState ? 'assertion-failed' : (/timeout/i.test(String(err?.message)) ? 'timeout' : 'action-failed');
      failureReason = String(err?.message || err);
      console.warn(`[Interactions] Step "${step.name}" failed: ${err?.message || err}`);
    }
      results.push({ id: `${step.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`, pageId: step.pageId || '', mode: step.mode || 'public', name: step.name, action: step.action, selector: step.selector, frameId: step.frame || 'main', browser: 'unknown', startedAt, completedAt: new Date().toISOString(), automationDurationMs: Date.now() - started, outcome, ...(failureReason ? { failureReason } : {}), ...(step.expectedState ? { expectedState: JSON.stringify(step.expectedState), expectedStateVerified: outcome === 'ok' } : {}), observedInp });
  }

  return { executedCount: executedSteps.length, steps: executedSteps, results };
}
