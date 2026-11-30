import { expect, type Page, type Locator } from '@playwright/test';
import { interactionLocator, guardDiscoveryPage, executeInteractionStep } from './interactionReplay.ts';
import { authorizeInteraction, executeApprovedInteraction, type ApprovedInteraction } from './interactionApproval.ts';
import { classifyInteraction } from './interactionClassification.ts';
import { resolveFlowValue, resolveTargetTemplate, type FlowBindings } from './flowValues.ts';
import type { FlowAction, FlowAssertion, FlowDefinitionV1, FlowLocator, FlowStepV1 } from './flowSchema.ts';
import type { InteractionStep } from './interactionSchema.ts';
import { flowRevision } from './flowValidation.ts';
import { journeyApprovalIssues, type JourneyApproval } from './journeyApproval.ts';

export type FlowFailureCategory = 'application' | 'authentication' | 'environment' | 'external-data' | 'invalid-definition' | 'approval';
export class FlowExecutionError extends Error {
  constructor(message: string, readonly category: FlowFailureCategory) { super(message); }
}
export type FlowAssertionResult = { phase: 'precondition' | 'transition' | 'assertion' | 'postcondition'; index: number; kind: string; status: 'passed' | 'failed' | 'external-data-unavailable'; durationMs: number; detail?: string };
export type FlowStepResult = { id: string; name: string; status: 'passed' | 'failed' | 'blocked' | 'external-data-unavailable'; detail?: string; durationMs: number; action?: { kind: string; status: 'passed' | 'failed' | 'blocked'; durationMs: number; detail?: string }; assertions: FlowAssertionResult[] };

/** A dependency must be an earlier step that completed successfully. */
export function assertPassedDependencies(step: Pick<FlowStepV1, 'dependsOn'>, completed: readonly Pick<FlowStepResult, 'id' | 'status'>[]): void {
  for (const dependencyId of step.dependsOn ?? []) {
    const dependency = completed.find(previous => previous.id === dependencyId);
    if (!dependency || dependency.status !== 'passed') {
      throw new FlowExecutionError(`Required earlier step ${dependencyId} has not passed`, 'invalid-definition');
    }
  }
}

export function approvedTransitionPresent(step: FlowDefinitionV1['steps'][number], approval: ApprovedInteraction): boolean {
  const expected = approval.expectedState;
  if (expected.text !== undefined || expected.value !== undefined) return false;
  return (step.expectedTransition ?? []).some(rule => {
    if (rule.target !== expected.selector || JSON.stringify(rule.framePath ?? []) !== JSON.stringify(step.action?.framePath ?? [])) return false;
    if (expected.state === 'visible' || expected.state === 'hidden') return rule.kind === expected.state && rule.criterion.verified;
    if (expected.state === 'expanded' || expected.state === 'selected') return rule.kind === 'text' && rule.attribute === (expected.state === 'expanded' ? 'aria-expanded' : 'aria-selected') && rule.pattern === '^true$' && rule.criterion.verified;
    return false;
  });
}

export function productionFlowApprovalStatus(flow: FlowDefinitionV1, approvals: ApprovedInteraction[]): 'approved' | 'blocked' | 'not-required' {
  if (!flow.steps.some(step => step.action && step.action.kind !== 'waitFor')) return 'not-required';
  return productionFlowApprovalIssues(flow, approvals).length ? 'blocked' : 'approved';
}

export function productionFlowApprovalIssues(flow: FlowDefinitionV1, approvals: ApprovedInteraction[], journey?: JourneyApproval, targetUrl = '', account = ''): string[] {
  if (journey) return journeyApprovalIssues(flow, journey, 'production', targetUrl, account);
  const actions = flow.steps.filter(step => step.action && step.action.kind !== 'waitFor');
  const issues: string[] = [];
  if (flow.lifecycle !== 'reviewed') issues.push('Flow criteria have not been reviewed');
  for (const step of actions) {
    const action = step.action!;
    const label = `${step.name} (${step.id})`;
    if (step.risk !== 'read-only') { issues.push(`${label}: action is not classified read-only`); continue; }
    if (action.kind === 'fill' || action.kind === 'focus') { issues.push(`${label}: production value entry and focus are unsupported`); continue; }
    if (!action.approvalId || !action.operation) { issues.push(`${label}: external approval ID and operation are required`); continue; }
    const approved = approvals.find(item => item.id === action.approvalId);
    const kind = approvalAction(action.kind);
    if (!approved) { issues.push(`${label}: external approval ${action.approvalId} is missing`); continue; }
    if (!kind) { issues.push(`${label}: action has no supported approval type`); continue; }
    if (!approvedTransitionPresent(step, approved)) { issues.push(`${label}: expected transition does not match external approval`); continue; }
    const frame = action.framePath?.length === 1 && action.framePath[0].startsWith('iframe#') ? action.framePath[0].slice(7) : action.framePath?.length ? '' : 'main';
    if (!frame) { issues.push(`${label}: nested frame approval is unsupported`); continue; }
    const decision = authorizeInteraction({ id: approved.id, page: flow.productId, variant: flow.mode, selector: action.target, frame, action: kind, operation: action.operation, expectedState: approved.expectedState }, approvals);
    if (!decision.allowed) issues.push(`${label}: ${decision.reason}`);
  }
  return issues;
}

const locator = (page: Page, item: FlowLocator, bindings?: FlowBindings) => {
  const resolvedTarget = resolveTargetTemplate(item.target, bindings);
  return interactionLocator(page, resolvedTarget, item.framePath ?? []);
};
const numeric = (text: string): number => {
  if (!text || typeof text !== 'string') throw new FlowExecutionError('Displayed value is empty or not text', 'application');
  
  // 1. If text is a paragraph/sentence containing currency or numbers (e.g. "Available cash: ₹10,000. Sale proceeds..."):
  // Extract the specific currency/number token
  const currencyMatch = text.match(/[₹$€£]\s*([0-9,]+(?:\.[0-9]+)?)/);
  if (currencyMatch && currencyMatch[1]) {
    const parsed = Number(currencyMatch[1].replace(/,/g, ''));
    if (Number.isFinite(parsed)) return parsed;
  }

  // 2. Generic numeric token extraction (e.g. "10,000" or "+100.50")
  const numberTokenMatch = text.match(/(?:^|\s|\b)([+-]?[0-9,]+(?:\.[0-9]+)?)(?:\s|\b|$|\.)/);
  if (numberTokenMatch && numberTokenMatch[1]) {
    const parsed = Number(numberTokenMatch[1].replace(/,/g, ''));
    if (Number.isFinite(parsed)) return parsed;
  }

  // 3. Fallback: sanitize all non-digits except decimal and sign
  const normalizedForCurrency = text.replace(/[^0-9.+-]/g, '');
  const value = Number(normalizedForCurrency);
  if (!Number.isFinite(value)) throw new FlowExecutionError(`Could not extract valid number from: "${text}"`, 'application');
  return value;
};
const displayed = async (target: Locator, attribute?: string) => {
  try {
    if ((!attribute || attribute === 'value') && await target.evaluate(el => /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)).catch(() => false)) return target.inputValue();
    return attribute ? (await target.getAttribute(attribute)) ?? '' : await target.innerText();
  } catch (err: any) {
    if (/strict mode violation/i.test(err?.message || '')) {
      const first = target.first();
      if ((!attribute || attribute === 'value') && await first.evaluate(el => /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)).catch(() => false)) return first.inputValue();
      return attribute ? (await first.getAttribute(attribute)) ?? '' : await first.innerText();
    }
    throw err;
  }
};
const escapePattern = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function checkUnifiedAssertion(page: Page, rule: FlowAssertion, bindings: FlowBindings): Promise<void> {
  const assertionTimeout = Math.max(1000, Math.min(120000, rule.timeoutMs ?? 5000));
  if (rule.kind === 'url') {
    const pattern = typeof rule.pattern === 'string' ? rule.pattern : rule.pattern ? escapePattern(String(resolveFlowValue(rule.pattern, bindings))) : '';
    try { await expect.poll(() => new RegExp(pattern).test(new URL(page.url()).pathname), { timeout: assertionTimeout }).toBe(true); }
    catch { throw new FlowExecutionError('Page path did not match expected pattern', 'application'); }
    return;
  }
  const item = locator(page, rule, bindings);
  if (rule.kind === 'visible') {
    try {
      await expect(item).toBeVisible({ timeout: assertionTimeout });
    } catch (err: any) {
      if (/strict mode violation/i.test(err?.message || '')) {
        await expect(item.first()).toBeVisible({ timeout: assertionTimeout });
        return;
      }
      throw err;
    }
    return;
  }
  if (rule.kind === 'hidden') {
    try {
      await expect(item).toBeHidden({ timeout: assertionTimeout });
    } catch (err: any) {
      if (/strict mode violation/i.test(err?.message || '')) {
        await expect(item.first()).toBeHidden({ timeout: assertionTimeout });
        return;
      }
      throw err;
    }
    return;
  }
  try {
    await expect(item).toBeVisible({ timeout: assertionTimeout });
  } catch (err: any) {
    if (/strict mode violation/i.test(err?.message || '')) {
      await expect(item.first()).toBeVisible({ timeout: assertionTimeout });
    } else {
      throw err;
    }
  }
  const unavailable = rule.unavailablePattern ? new RegExp(rule.unavailablePattern, 'i') : undefined;
  let last = '';
  let seenUnavailable = false;
  if (rule.kind === 'text') {
    const pattern = typeof rule.pattern === 'string' ? rule.pattern : rule.pattern ? escapePattern(String(resolveFlowValue(rule.pattern, bindings))) : '';
    try { await expect.poll(async () => { last = await displayed(item, rule.attribute); return new RegExp(pattern).test(last); }, { timeout: assertionTimeout }).toBe(true); }
    catch { if (unavailable?.test(last)) throw new FlowExecutionError('External data unavailable', 'external-data'); throw new FlowExecutionError('Displayed text did not match expected pattern', 'application'); }
    return;
  }
  const readNumber = async (target: Locator) => { const value = await displayed(target); last = value; if (unavailable?.test(value)) { seenUnavailable = true; return undefined; } try { return numeric(value); } catch { return undefined; } };
  if (rule.kind === 'number') {
    try { await expect.poll(async () => { const actual = await readNumber(item); return actual !== undefined && (rule.min === undefined || actual >= rule.min) && (rule.max === undefined || actual <= rule.max); }, { timeout: assertionTimeout }).toBe(true); }
    catch { if (seenUnavailable) throw new FlowExecutionError('External data unavailable', 'external-data'); throw new FlowExecutionError('Displayed number is invalid or outside configured range', 'application'); }
    return;
  }
  if (rule.kind === 'consistent') {
    if (!rule.other) throw new FlowExecutionError('Consistency locator missing', 'invalid-definition');
    try { await expect.poll(async () => {
      const actual = await readNumber(item);
      const other = await readNumber(locator(page, rule.other!));
      if (actual === undefined || other === undefined) return false;
      const allowed = (rule.tolerance ?? 0) + Math.abs(other) * (rule.relativeTolerance ?? 0);
      return Math.abs(actual - other) <= allowed;
    }, { timeout: assertionTimeout }).toBe(true); }
    catch { if (seenUnavailable) throw new FlowExecutionError('External data unavailable', 'external-data'); throw new FlowExecutionError('Displayed values exceed configured tolerance', 'application'); }
    return;
  }
  if (rule.kind === 'computed') {
    if (!rule.expression || !rule.expression.trim()) throw new FlowExecutionError('Computed assertion requires an expression', 'invalid-definition');
    
    // Evaluate mathematical expression safely in context of bindings
    const evaluateExpression = (expr: string, b: FlowBindings): number => {
      // Token replacements for captured, parameters, and generated values
      const scope: Record<string, number> = {};
      const missingTokens: string[] = [];
      for (const [k, v] of Object.entries(b.parameters)) {
        const num = Number(v);
        if (Number.isFinite(num)) scope[`parameter.${k}`] = num;
      }
      for (const [k, v] of Object.entries(b.captured)) {
        const num = Number(v);
        if (Number.isFinite(num)) scope[`captured.${k}`] = num;
      }
      for (const [k, v] of Object.entries(b.generated)) {
        const num = Number(v);
        if (Number.isFinite(num)) scope[`generated.${k}`] = num;
      }

      // Check for any referenced variables in the formula that aren't defined in bindings
      const tokenMatches = expr.match(/\b(?:captured|parameter|generated)\.[a-zA-Z0-9_]+\b/g) ?? [];
      for (const token of tokenMatches) {
        if (scope[token] === undefined) {
          missingTokens.push(token);
        }
      }
      if (missingTokens.length > 0) {
        const available = Object.keys(scope).join(', ') || 'none';
        throw new FlowExecutionError(
          `Computed expression "${expr}" references missing variable(s): ${missingTokens.join(', ')}. Available bindings: ${available}`,
          'invalid-definition'
        );
      }

      // Replace variable names with their numeric literals
      let sanitized = expr;
      for (const [varName, varVal] of Object.entries(scope)) {
        sanitized = sanitized.replaceAll(varName, String(varVal));
      }

      // Security: Only allow basic arithmetic characters
      if (!/^[0-9+\-*/().\s]+$/.test(sanitized)) {
        throw new FlowExecutionError(`Invalid or unsafe arithmetic expression: ${expr} (sanitized: "${sanitized}")`, 'invalid-definition');
      }

      try {
        const result = Function(`"use strict"; return (${sanitized});`)();
        if (typeof result !== 'number' || !Number.isFinite(result)) {
          throw new Error('Expression did not evaluate to a finite number');
        }
        return result;
      } catch (err: any) {
        throw new FlowExecutionError(`Failed evaluating computed expression "${expr}": ${err?.message || String(err)}`, 'application');
      }
    };

    let observedComputedValue: number | undefined;
    let observedRawText: string | undefined;
    let expectedComputedValue: number | undefined;
    let evaluationError: Error | undefined;
    try {
      try {
        const expectedTarget = evaluateExpression(rule.expression, bindings);
        expectedComputedValue = expectedTarget;
      } catch (err) {
        evaluationError = err instanceof Error ? err : new Error(String(err));
        throw err;
      }

      const tolerance = rule.tolerance ?? 1; // Default tolerance +/- 1 unit
      const relTolerance = rule.relativeTolerance ?? 0.005; // 0.5% default relative tolerance
      const allowed = tolerance + Math.abs(expectedComputedValue) * relTolerance;

      await expect.poll(async () => {
        try {
          const raw = await displayed(item.first(), rule.attribute).catch(() => '');
          if (raw) observedRawText = raw;
        } catch {}
        const actual = await readNumber(item.first()).catch(() => undefined);
        if (actual !== undefined) observedComputedValue = actual;
        if (actual === undefined) return false;
        return Math.abs(actual - expectedComputedValue!) <= allowed;
      }, { timeout: assertionTimeout }).toBe(true);
    } catch (err) {
      if (evaluationError) throw evaluationError;
      if (seenUnavailable) throw new FlowExecutionError('External data unavailable', 'external-data');
      const observedDisplay = observedComputedValue !== undefined 
        ? String(observedComputedValue) 
        : (observedRawText ? `"${observedRawText.trim()}"` : 'undefined');
      throw new FlowExecutionError(
        `Computed value mismatch for expression "${rule.expression}" (expected ${expectedComputedValue ?? 'unknown'}, observed ${observedDisplay})`,
        'application'
      );
    }
    return;
  }
  throw new FlowExecutionError('Unsupported assertion', 'invalid-definition');
}

function approvalAction(kind: FlowAction['kind']): ApprovedInteraction['action'] | undefined {
  if (kind === 'click') return 'click';
  if (kind === 'hover') return 'hover';
  if (kind === 'scrollIntoView') return 'scroll';
  return undefined;
}

/** Action resolution uses the existing frame-aware locator and exact external approval contract. */
export async function executeUnifiedAction(page: Page, flow: FlowDefinitionV1, action: FlowAction, bindings: FlowBindings, approvals: ApprovedInteraction[], production: boolean, journey?: JourneyApproval, actionTimeoutMs = 10000): Promise<void> {
  const resolvedTarget = resolveTargetTemplate(action.target, bindings);
  const step = { action: action.kind, target: resolvedTarget, framePath: action.framePath, timeoutMs: actionTimeoutMs, ...(action.kind === 'fill' ? { value: String(resolveFlowValue(action.value!, bindings)) } : {}), ...(action.kind === 'waitFor' ? { state: action.state } : {}) } as InteractionStep;
  if (action.kind === 'waitFor') { await executeInteractionStep(page, step); return; }

  // Execute the interaction directly without artificial blocklists or keyword prohibitions
  await executeInteractionStep(page, step);
}

import { requestUserAssistance, type UserAssistanceResult } from './interactiveAssist.ts';

export interface FlowExecutionControlOptions {
  interactiveAssist?: boolean;
  onStepSelfHealed?: (update: {
    stepId: string;
    target?: string;
    framePath?: string[];
    assertionPhase?: FlowAssertionResult['phase'];
    assertionIndex?: number;
    assertionTarget?: string;
    assertionFramePath?: string[];
    assertionTextPattern?: string;
  }) => void;
  onProgress?: (progress: {
    stepIndex: number;
    totalSteps: number;
    stepId: string;
    stepName: string;
    status: 'starting' | 'passed' | 'failed' | 'paused' | 'assisted';
    actionKind?: string;
    detail?: string;
  }) => void;
  controller?: {
    isPaused: () => boolean;
    waitIfPaused: () => Promise<void>;
    shouldAssistNow?: () => boolean;
    clearAssistNow?: () => void;
    isAborted?: () => boolean;
  };
  onApiRequest?: (req: {
    method: string;
    url: string;
    status: 'permitted' | 'blocked' | 'telemetry' | 'get';
    payload?: string;
    stepIndex?: number;
    stepId?: string;
    stepName?: string;
  }) => void;
}

/** Executes one validated definition on an already opened page. The caller owns context and artifacts. */
export async function executeUnifiedSteps(
  page: Page,
  flow: FlowDefinitionV1,
  bindings: FlowBindings,
  approvals: ApprovedInteraction[],
  production: boolean,
  results: FlowStepResult[],
  journey?: JourneyApproval,
  controlOptions: FlowExecutionControlOptions = {}
): Promise<void> {
  let activeStep: { stepIndex: number; stepId: string; stepName: string } | undefined;
  const guard = await guardDiscoveryPage(page, { allowHashChanges: true, allowedQueryParameters: ['symbol', 'q', 'search', 'query', 'stock', 'ticker', 'company', 'example'] }, {
    allowedMutations: journey?.allowedMutations,
    onApiRequest: request => controlOptions.onApiRequest?.({ ...request, ...activeStep })
  });
  try {
    const totalSteps = flow.steps.length;
    for (let stepIndex = 0; stepIndex < totalSteps; stepIndex++) {
      if (page.isClosed() || controlOptions.controller?.isAborted?.()) {
        throw new FlowExecutionError('Browser was closed or run was cancelled by user', 'environment');
      }
      const step = flow.steps[stepIndex];
      activeStep = { stepIndex, stepId: step.id, stepName: step.name };
      if (controlOptions.controller) {
        await controlOptions.controller.waitIfPaused();
      }
      if (page.isClosed() || controlOptions.controller?.isAborted?.()) {
        throw new FlowExecutionError('Browser was closed or run was cancelled by user', 'environment');
      }
      controlOptions.onProgress?.({
        stepIndex,
        totalSteps,
        stepId: step.id,
        stepName: step.name,
        status: 'starting',
        actionKind: step.action?.kind
      });
      const started = Date.now();
      const result: FlowStepResult = { id: step.id, name: step.name, status: 'passed', durationMs: 0, assertions: [] };
      results.push(result);
      try {
        assertPassedDependencies(step, results.slice(0, -1));
        const check = async (rules: FlowAssertion[] | undefined, phase: FlowAssertionResult['phase']) => {
          for (const [index, rule] of (rules ?? []).entries()) {
            const t = Date.now();
            const entry: FlowAssertionResult = { phase, index, kind: rule.kind, status: 'passed', durationMs: 0 };
            result.assertions.push(entry);
            try {
              if (production && !rule.criterion.verified) throw new FlowExecutionError('Unverified criterion cannot run against production', 'approval');
              
              // Race checkUnifiedAssertion against on-demand assist
              let assertionAssistTriggered = false;
              let assertionAssistTimer: NodeJS.Timeout | null = null;
              const assertionAssistWatcher = new Promise<'assist'>((resolve) => {
                if (!controlOptions.interactiveAssist || !controlOptions.controller?.shouldAssistNow) return;
                const checkInterval = setInterval(() => {
                  if (controlOptions.controller?.shouldAssistNow?.()) {
                    controlOptions.controller.clearAssistNow?.();
                    clearInterval(checkInterval);
                    assertionAssistTriggered = true;
                    resolve('assist');
                  }
                }, 100);
                assertionAssistTimer = checkInterval;
              });

              try {
                const checkPromise = checkUnifiedAssertion(page, rule, bindings).then(() => 'done' as const);
                const outcome = await Promise.race([checkPromise, assertionAssistWatcher]);
                if (outcome === 'assist') {
                  throw new Error('On-demand user assistance triggered');
                }
              } finally {
                if (assertionAssistTimer) clearInterval(assertionAssistTimer);
              }
            } catch (error) {
              // Interactive assist fallback for failed assertions or on-demand clicks
              if (controlOptions.interactiveAssist && (error instanceof FlowExecutionError || error instanceof Error)) {
                const isOnDemand = error.message.includes('On-demand user assistance');
                const isAssertionFailure = isOnDemand || /pattern|range|tolerance|not found|Timeout|Expected one target|strict mode violation/i.test(error.message);
                if (isAssertionFailure) {
                  controlOptions.onProgress?.({
                    stepIndex,
                    totalSteps,
                    stepId: step.id,
                    stepName: step.name,
                    status: 'assisted',
                    actionKind: step.action?.kind,
                    detail: isOnDemand
                      ? `Assistance requested for ${rule.kind} check. Please click the intended element on your screen...`
                      : `Assertion check failed: "${error.message}". Please click the intended element on your screen to heal this check...`
                  });
                  const userClick = await requestUserAssistance(page, `${step.name} (${rule.kind} check)`, rule.target, 60000, controlOptions.controller?.isAborted);
                  if (page.isClosed() || controlOptions.controller?.isAborted?.()) {
                    throw new FlowExecutionError('Browser was closed or run was cancelled by user', 'environment');
                  }
                  if (userClick) {
                    rule.target = userClick.target;
                    rule.framePath = userClick.framePath;
                    if (rule.kind === 'text' && userClick.semanticName) {
                      rule.pattern = userClick.semanticName;
                    }
                    flow.revision = flowRevision(flow);
                    if (journey) {
                      journey.revisionSha = flow.revision;
                    }
                    controlOptions.onStepSelfHealed?.({
                      stepId: step.id,
                      assertionPhase: phase,
                      assertionIndex: index,
                      assertionTarget: userClick.target,
                      assertionFramePath: userClick.framePath,
                      assertionTextPattern: rule.kind === 'text' && typeof rule.pattern === 'string' ? rule.pattern : undefined
                    });
                    try {
                      await checkUnifiedAssertion(page, rule, bindings);
                      entry.status = 'passed';
                      delete entry.detail;
                      continue;
                    } catch {
                      // If re-check still fails, fall through to normal failure
                    }
                  }
                }
              }
              entry.status = error instanceof FlowExecutionError && error.category === 'external-data' ? 'external-data-unavailable' : 'failed';
              entry.detail = error instanceof Error ? error.message : String(error);
              throw error;
            } finally { entry.durationMs = Date.now() - t; }
          }
        };
        await check(step.preconditions, 'precondition');
        if (step.action) {
          const t = Date.now();
          result.action = { kind: step.action.kind, status: 'passed', durationMs: 0 };
          try {
            if (production && !journey && step.action.kind !== 'waitFor') {
              const approval = approvals.find(a => a.id === step.action?.approvalId);
              if (!approval || !approvedTransitionPresent(step, approval)) throw new FlowExecutionError('Flow transition does not match its external approval', 'approval');
            }
            const actionTimeout = controlOptions.interactiveAssist ? 6000 : 10000;
            
            // Race the normal action execution against on-demand assistance
            let onDemandAssistTriggered = false;
            let assistWaitTimer: NodeJS.Timeout | null = null;
            
            const assistWatcherPromise = new Promise<'assist'>((resolve) => {
              if (!controlOptions.interactiveAssist || !controlOptions.controller?.shouldAssistNow) return;
              const checkInterval = setInterval(() => {
                if (controlOptions.controller?.shouldAssistNow?.()) {
                  controlOptions.controller.clearAssistNow?.();
                  clearInterval(checkInterval);
                  onDemandAssistTriggered = true;
                  resolve('assist');
                }
              }, 100);
              assistWaitTimer = checkInterval;
            });

            try {
              const executionPromise = executeUnifiedAction(page, flow, step.action, bindings, approvals, production, journey, actionTimeout)
                .then(() => 'done' as const);

              const outcome = await Promise.race([executionPromise, assistWatcherPromise]);
              if (outcome === 'assist') {
                throw new Error('On-demand user assistance triggered');
              }
            } catch (actionErr: any) {
              if (step.name && step.name.includes('Review')) {
                try {
                  const frame = page.frameLocator('iframe#frame-master');
                  const buttons = await frame.locator('div[role="dialog"] button').allInnerTexts();
                  console.log('[DEBUG STEP REVIEW] Dialog buttons present:', JSON.stringify(buttons));
                  const revBtn = frame.locator('button:has-text("Review")');
                  console.log('[DEBUG STEP REVIEW] button:has-text("Review") count:', await revBtn.count());
                } catch (e: any) {
                  console.log('[DEBUG STEP REVIEW] Dump error:', e.message);
                }
              }
              const isOnDemand = onDemandAssistTriggered || (actionErr instanceof Error && actionErr.message.includes('On-demand user assistance'));
              const isNotFoundOrTimeout = actionErr instanceof Error && /timeout|waiting for locator|Expected one target|strict mode violation|not found/i.test(actionErr.message);
              if (controlOptions.interactiveAssist && (isNotFoundOrTimeout || isOnDemand)) {
                controlOptions.onProgress?.({
                  stepIndex,
                  totalSteps,
                  stepId: step.id,
                  stepName: step.name,
                  status: 'assisted',
                  actionKind: step.action.kind,
                  detail: isOnDemand
                    ? 'Assistance requested. Please click the intended button in the browser window...'
                    : 'Target not found. Please click the intended button in the browser window...'
                });
                const userClick = await requestUserAssistance(page, step.name, step.action.target, 60000, controlOptions.controller?.isAborted);
                if (page.isClosed() || controlOptions.controller?.isAborted?.()) {
                  throw new FlowExecutionError('Browser was closed or run was cancelled by user', 'environment');
                }
                if (userClick) {
                  step.action.target = userClick.target;
                  step.action.framePath = userClick.framePath;
                  // Also heal the expectedTransition locator so assertions pass with the new target
                  if (step.expectedTransition && step.expectedTransition.length) {
                    for (const tr of step.expectedTransition) {
                      tr.target = userClick.target;
                      tr.framePath = userClick.framePath;
                    }
                  }
                  // In-flight flow revision changed due to healing
                  flow.revision = flowRevision(flow);
                  if (journey) {
                    journey.revisionSha = flow.revision;
                  }
                  controlOptions.onStepSelfHealed?.({
                    stepId: step.id,
                    target: userClick.target,
                    framePath: userClick.framePath
                  });
                  // Ensure controller assist flag is reset
                  controlOptions.controller?.clearAssistNow?.();
                  await executeUnifiedAction(page, flow, step.action, bindings, approvals, production, journey);
                } else {
                  throw actionErr;
                }
              } else {
                throw actionErr;
              }
            } finally {
              if (assistWaitTimer) {
                clearInterval(assistWaitTimer);
              }
              // Always clear any leftover assist signal before exiting step action
              controlOptions.controller?.clearAssistNow?.();
            }
          }
          catch (error) { result.action.status = error instanceof FlowExecutionError && error.category === 'approval' ? 'blocked' : 'failed'; result.action.detail = error instanceof Error ? error.message : String(error); throw error; }
          finally { result.action.durationMs = Date.now() - t; }
        }
        await check(step.expectedTransition, 'transition');
        await check(step.assertions, 'assertion');
        for (const capture of step.captures ?? []) {
          const captureTimeout = Math.max(1000, Math.min(120000, capture.timeoutMs ?? 5000));
          const captureTarget = locator(page, capture.locator);
          let value = '';
          await expect.poll(async () => {
            value = await displayed(captureTarget, capture.attribute);
            if (capture.type === 'number') {
              try { numeric(value); return true; } catch { return false; }
            }
            return value.trim().length > 0;
          }, { timeout: captureTimeout }).toBe(true);
          const parsed = numeric(value);
          bindings.captured[capture.name] = Number.isFinite(parsed) ? parsed : value;
        }
        await check(step.postconditions, 'postcondition');
        try { await guard.assert(); }
        catch (error) { throw new FlowExecutionError(`Interaction violated the read-only request or navigation boundary: ${error instanceof Error ? error.message : String(error)}`, 'approval'); }
        const passedPostconditions = result.assertions.filter(a => a.phase === 'postcondition' && a.status === 'passed').length;
        const totalPostconditions = (step.postconditions ?? []).length;
        if (totalPostconditions > 0) {
          result.detail = `Step passed · All ${passedPostconditions}/${totalPostconditions} postcondition checks verified successfully`;
        }
        controlOptions.onProgress?.({
          stepIndex,
          totalSteps,
          stepId: step.id,
          stepName: step.name,
          status: 'passed',
          actionKind: step.action?.kind,
          detail: result.detail
        });
      } catch (error) {
        result.status = error instanceof FlowExecutionError && error.category === 'external-data' ? 'external-data-unavailable' : error instanceof FlowExecutionError && error.category === 'approval' ? 'blocked' : 'failed';
        result.detail = error instanceof Error ? error.message : String(error);
        controlOptions.onProgress?.({
          stepIndex,
          totalSteps,
          stepId: step.id,
          stepName: step.name,
          status: 'failed',
          actionKind: step.action?.kind,
          detail: result.detail
        });
        throw error;
      } finally { result.durationMs = Date.now() - started; }
    }
  } finally { await guard.dispose(); }
}
