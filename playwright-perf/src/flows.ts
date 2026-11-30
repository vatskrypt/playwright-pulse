import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { chromium, expect, type Page } from '@playwright/test';
import { getPageById, checkAuthStatePreflight } from './config.ts';
import { assertProductionExecutionAllowed } from './productionGuard.ts';
import { executeApprovedInteraction, loadInteractionApprovals } from './interactionApproval.ts';
import { flowRevision, flowProductsFromPages, validateFlowDefinition } from './flowValidation.ts';
import { bindFlowValues } from './flowValues.ts';
import { resolveFlowValue } from './flowValues.ts';
import { executeUnifiedSteps, FlowExecutionError, productionFlowApprovalIssues, type FlowStepResult } from './unifiedFlowExecution.ts';
import { isVestMindProductionUrl } from './productionGuard.ts';
import { captureFunctionalSnapshot, installTemporalMonitor, type FunctionalStateSnapshot } from './discover/discovery.ts';
import type { FlowDefinitionV1 } from './flowSchema.ts';
import { readJourneyApprovals, journeyApprovalIssues, journeyAccountScope, isMutationPermitted, type JourneyApproval } from './journeyApproval.ts';

export type FlowCheck = { kind: 'visible' | 'hidden' | 'text' | 'number' | 'consistent'; frame?: string; selector: string; attribute?: string; pattern?: string; min?: number; max?: number; otherSelector?: string; tolerance?: number; relativeTolerance?: number; unavailablePattern?: string };
export type FlowStep = { id: string; name: string; action?: 'click'; selector?: string; frame?: string; approvalId?: string; operation?: string; checks: FlowCheck[] };
export type FlowDefinition = { id: string; name: string; mode: 'public' | 'auth'; productId: string; blockedWhen?: { selector: string; reason: string }[]; actions: FlowStep[] };
export type FlowApiRequest = {
  timestamp: string;
  method: string;
  url: string;
  status: 'permitted' | 'blocked' | 'telemetry' | 'get';
  payload?: string;
  stepIndex?: number;
  stepId?: string;
  stepName?: string;
};

export type FlowRun = { id: string; flowId: string; productId: string; startedAt: string; finishedAt: string; durationMs?: number; status: 'passed' | 'failed' | 'blocked' | 'external-data-unavailable' | 'invalid-definition'; category?: 'application' | 'authentication' | 'environment' | 'external-data' | 'invalid-definition' | 'approval'; reason?: string; definitionRevision?: string; definition?: FlowDefinition | FlowDefinitionV1; runtimeParameters?: Record<string, string>; domSnapshot?: FunctionalStateSnapshot[]; steps: ({ id: string; name: string; status: 'passed' | 'failed' | 'blocked' | 'external-data-unavailable'; detail?: string; durationMs?: number; action?: FlowStepResult['action']; assertions?: FlowStepResult['assertions'] })[]; apiRequests?: FlowApiRequest[]; screenshot?: string; trace?: string };
export type AnyFlowDefinition = FlowDefinition | FlowDefinitionV1;
export const isUnifiedFlow = (flow: AnyFlowDefinition): flow is FlowDefinitionV1 => !('actions' in flow);

const repo = path.resolve(import.meta.dirname, '..');
const results = path.join(repo, 'results', 'flows');
const safeId = (id: string) => /^[a-z0-9][a-z0-9-]*$/.test(id);
const publicInput = (value: unknown): string => {
  if (!['string','number','boolean'].includes(typeof value) || typeof value === 'string' && (value.length > 80 || /(?:password|otp|token|secret|account|phone|email|address|\b\d{10,16}\b|@)/i.test(value))) return '[redacted]';
  return `${typeof value}:sha256:${createHash('sha256').update(String(value)).digest('hex').slice(0, 12)}`;
};

/** Compatibility gate for the existing dashboard format until Stage 1C supplies a v1 executor. */
export function validateLegacyFlowForExecution(flow: FlowDefinition): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  if (!safeId(flow.id) || !safeId(flow.productId) || !['public', 'auth'].includes(flow.mode) || !flow.name?.trim()) errors.push('Invalid flow identity');
  if (!Array.isArray(flow.actions) || !flow.actions.length) return [...errors, 'Flow has no steps'];
  for (const step of flow.actions) {
    if (!safeId(step.id) || ids.has(step.id)) errors.push(`Invalid or duplicate step ID: ${step.id}`);
    ids.add(step.id);
    if (!step.name?.trim()) errors.push(`Step ${step.id} needs a name`);
    if (step.action !== undefined && step.action !== 'click') errors.push(`Step ${step.id} has an unsupported action`);
    if (step.action && (!step.selector || !step.approvalId || !step.operation)) errors.push(`Step ${step.id} needs selector, approval ID and operation`);
    if (!Array.isArray(step.checks) || !step.checks.length) errors.push(`Step ${step.id} needs functional checks`);
    for (const check of step.checks ?? []) {
      if (!['visible','hidden','text','number','consistent'].includes(check.kind) || !check.selector?.trim()) errors.push(`Step ${step.id} has an invalid check`);
      if (check.kind === 'text' && !check.pattern) errors.push(`Step ${step.id} text check needs a pattern`);
      if (check.kind === 'consistent' && !check.otherSelector) errors.push(`Step ${step.id} consistency check needs another selector`);
      if (check.min !== undefined && (!Number.isFinite(check.min))) errors.push(`Step ${step.id} has an invalid minimum`);
      if (check.max !== undefined && (!Number.isFinite(check.max))) errors.push(`Step ${step.id} has an invalid maximum`);
      if (check.min !== undefined && check.max !== undefined && check.min > check.max) errors.push(`Step ${step.id} has an invalid range`);
      if (check.tolerance !== undefined && (!Number.isFinite(check.tolerance) || check.tolerance < 0)) errors.push(`Step ${step.id} has an invalid tolerance`);
      if (check.relativeTolerance !== undefined && (!Number.isFinite(check.relativeTolerance) || check.relativeTolerance < 0)) errors.push(`Step ${step.id} has an invalid relative tolerance`);
      for (const s of [check.selector, check.otherSelector, check.pattern, check.unavailablePattern, step.selector, step.operation]) if (s && /(?:javascript\s*:|\beval\s*\(|\bFunction\s*\(|\bpage\.evaluate\s*\()/i.test(s)) errors.push(`Step ${step.id} contains an executable expression`);
    }
  }
  return errors;
}

export function listFlows(dir = path.join(repo, 'config', 'flows')): AnyFlowDefinition[] {
  if (!fs.existsSync(dir)) return [];
  const ids = new Set<string>();
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).flatMap(file => {
    const data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    if (!safeId(data.productId) || file !== `${data.productId}.json` || !Array.isArray(data.flows)) throw new Error(`Invalid flow file: ${file}`);
    return data.flows.map((flow: AnyFlowDefinition) => {
      if (!safeId(flow.id) || ids.has(flow.id)) throw new Error(`Invalid or duplicate flow in ${file}`);
      ids.add(flow.id);
      if (flow.productId !== undefined && flow.productId !== data.productId) throw new Error(`Flow ${flow.id} product does not match ${file}`);
      if ('actions' in flow && (!['public', 'auth'].includes(flow.mode) || !Array.isArray(flow.actions) || !flow.actions.length)) throw new Error(`Invalid legacy flow in ${file}`);
      return { ...flow, productId: data.productId };
    });
  });
}

/** Remove only the definition. Historical run files remain available on disk. */
export function deleteFlow(flowId: string, dir = path.join(repo, 'config', 'flows')): boolean {
  if (!safeId(flowId)) return false;
  const flow = listFlows(dir).find(item => item.id === flowId);
  if (!flow) return false;
  const file = path.join(dir, `${flow.productId}.json`);
  const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { productId: string; flows: AnyFlowDefinition[] };
  data.flows = data.flows.filter(item => item.id !== flowId);
  const temporary = path.join(dir, `${flow.productId}.${process.pid}.${Date.now()}.tmp`);
  try {
    fs.writeFileSync(temporary, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
    fs.renameSync(temporary, file);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
  return true;
}

export function flowHistory(flowId: string, resultRoot = results): FlowRun[] {
  if (!safeId(flowId)) return [];
  const dir = path.join(resultRoot, flowId);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().reverse().slice(0, 10).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}

export async function blockedFlowReason(page: Page, flow: AnyFlowDefinition): Promise<string | undefined> {
  for (const condition of ('blockedWhen' in flow ? flow.blockedWhen : undefined) ?? []) {
    if (await page.locator(condition.selector).isVisible().catch(() => false)) return condition.reason;
  }
}

class ExternalDataUnavailable extends Error {}
const target = (page: Page, frame: string | undefined, selector: string) => frame ? page.frameLocator(`iframe#${frame}`).locator(selector) : page.locator(selector);
const numeric = (value: string) => {
  const number = Number(value.replace(/[₹$,%\s,]/g, ''));
  if (!value.trim() || !Number.isFinite(number)) throw new Error(`Expected a valid numeric value, got ${JSON.stringify(value.slice(0, 80))}`);
  return number;
};
export async function checkFlowRule(page: Page, rule: FlowCheck) {
  const locator = target(page, rule.frame, rule.selector);
  if (rule.kind === 'visible') return expect(locator).toBeVisible();
  if (rule.kind === 'hidden') return expect(locator).toBeHidden();
  await expect(locator).toBeVisible();
  const value = rule.attribute ? await locator.getAttribute(rule.attribute) ?? '' : await locator.innerText();
  if (rule.unavailablePattern && new RegExp(rule.unavailablePattern, 'i').test(value)) throw new ExternalDataUnavailable(`External data unavailable at ${rule.selector}`);
  if (rule.kind === 'text') {
    if (!rule.pattern || !new RegExp(rule.pattern).test(value)) throw new Error(`Text at ${rule.selector} did not match ${rule.pattern}`);
    return;
  }
  const actual = numeric(value);
  if (rule.kind === 'number') {
    if ((rule.min !== undefined && actual < rule.min) || (rule.max !== undefined && actual > rule.max)) throw new Error(`Value ${actual} outside configured range`);
    return;
  }
  if (rule.kind === 'consistent') {
    if (!rule.otherSelector) throw new Error('Consistent check needs otherSelector');
    const other = numeric(await target(page, rule.frame, rule.otherSelector).innerText());
    const allowed = (rule.tolerance ?? 0) + Math.abs(other) * (rule.relativeTolerance ?? 0);
    if (Math.abs(actual - other) > allowed) throw new Error(`Displayed values ${actual} and ${other} differ by more than ${allowed}`);
  }
}

export type FlowRunProgress = {
  stepIndex: number;
  totalSteps: number;
  stepId: string;
  stepName: string;
  status: 'starting' | 'passed' | 'failed' | 'paused';
  actionKind?: string;
  detail?: string;
};

export type RunFlowOptions = {
  pagesPath?: string;
  approvalsPath?: string;
  inputs?: Record<string, unknown>;
  headed?: boolean;
  slowMo?: number;
  interactiveAssist?: boolean;
  onStepSelfHealed?: (update: { stepId: string; target: string; framePath: string[] }) => void;
  onProgress?: (progress: FlowRunProgress) => void;
  onApiRequest?: (req: FlowApiRequest) => void;
  controller?: {
    isPaused: () => boolean;
    waitIfPaused: () => Promise<void>;
    shouldAssistNow?: () => boolean;
    clearAssistNow?: () => void;
    isAborted?: () => boolean;
    abort?: () => void;
  };
};

export async function runFlow(flowId: string, resultRoot = results, flowDir?: string, options: RunFlowOptions = {}): Promise<FlowRun> {
  const flow = listFlows(flowDir).find(f => f.id === flowId);
  if (!flow) throw new Error('Unknown flow');
  const unified = !('actions' in flow);
  if (!unified) {
    const definitionErrors = validateLegacyFlowForExecution(flow);
    if (definitionErrors.length) throw new Error(`Invalid flow definition: ${definitionErrors.join('; ')}`);
  }
  const startedAt = new Date().toISOString();
  const id = `${startedAt.replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 8)}`;
  const dir = path.join(resultRoot, flow.id);
  fs.mkdirSync(dir, { recursive: true });
  const run: FlowRun = { id, flowId, productId: flow.productId, startedAt, finishedAt: startedAt, status: 'passed', definitionRevision: unified ? (flow as FlowDefinitionV1).revision : flowRevision(flow), definition: structuredClone(flow), steps: [] };
  if (unified && options.inputs) run.runtimeParameters = Object.fromEntries(Object.entries(options.inputs).map(([name, value]) => [name, publicInput(value)]));
  let browser;
  let context;
  let page: Page | undefined;
  let traceStarted = false;
  let abortForBrowserClose: (() => void) | undefined;
  try {
    const pagesPath = options.pagesPath ?? path.join(repo, 'config', 'pages.json');
    if (unified) {
      const products = flowProductsFromPages(JSON.parse(fs.readFileSync(pagesPath, 'utf8')));
      const validation = validateFlowDefinition(flow, products);
      if (!validation.valid) throw new FlowExecutionError(`Invalid flow definition: ${validation.errors.map(e => `${e.field}: ${e.explanation}`).join('; ')}`, 'invalid-definition');
      if (!validation.executable) throw new FlowExecutionError('Flow requires reviewed functional acceptance criteria', 'invalid-definition');
    }
    const config = getPageById(flow.productId, pagesPath, flow.mode);
    const journey: JourneyApproval | undefined = unified && isVestMindProductionUrl(config.url) ? readJourneyApprovals().find(item => item.flowId === flow.id && item.targetEnv === 'production') : undefined;
    const journeyApproval = journey;
    if (unified && isVestMindProductionUrl(config.url)) {
      const issues = journey ? journeyApprovalIssues(flow as FlowDefinitionV1, journey, 'production', config.url, journeyAccountScope(config.storageState)) : productionFlowApprovalIssues(flow as FlowDefinitionV1, loadInteractionApprovals(options.approvalsPath ?? path.join(repo, 'INTERACTION_APPROVAL.json')));
      if (issues.length) throw new FlowExecutionError(`Production flow approval blocked: ${issues.join('; ')}`, 'approval');
    }
    let bindings;
    try { bindings = unified ? bindFlowValues(flow as FlowDefinitionV1, options.inputs) : undefined; }
    catch (error) { throw new FlowExecutionError(`Invalid flow input: ${error instanceof Error ? error.message : String(error)}`, 'invalid-definition'); }
    if (journey && bindings) {
      const values = Object.fromEntries((flow as FlowDefinitionV1).steps.filter(step => step.action?.kind === 'fill').map(step => [step.id, String(resolveFlowValue(step.action!.value!, bindings!))]));
      const issues = journeyApprovalIssues(flow as FlowDefinitionV1, journey, 'production', config.url, journeyAccountScope(config.storageState), values);
      if (issues.length) throw new FlowExecutionError(`Production flow approval blocked: ${issues.join('; ')}`, 'approval');
    }
    let storageState: string | undefined;
    if (flow.mode === 'auth') {
      const preflight = checkAuthStatePreflight(config, 'chromium');
      if (preflight.shouldSkip) throw new Error('AUTH: ' + preflight.skipReason);
      storageState = path.resolve(repo, config.storageState!);
      const state = JSON.parse(fs.readFileSync(storageState, 'utf8'));
      const token = state.origins?.find((o: { origin: string }) => o.origin === new URL(config.url).origin)?.localStorage?.find((x: { name: string }) => x.name === 'vestmindSSOToken' || x.name === 'portfolioPulseToken')?.value;
      if (!token) throw new Error('AUTH: Saved session has no VestMind token');
    }
    try { assertProductionExecutionAllowed(config.url); }
    catch (error) { throw new Error('BLOCKED: ' + (error instanceof Error ? error.message : String(error))); }
    const headless = options.headed ? false : process.env.HEADED === 'true' ? false : true;
    const slowMo = options.slowMo ?? (headless ? undefined : 200);
    browser = await chromium.launch({ headless, slowMo });
    abortForBrowserClose = () => options.controller?.abort?.();
    browser.once('disconnected', abortForBrowserClose);
    context = await browser.newContext({ storageState, viewport: { width: 1280, height: 720 } });
    const blockedMethods: string[] = [];
    const initialRoute = async (route: import('@playwright/test').Route) => {
      const method = route.request().method();
      const url = route.request().url();
      if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
        // If production approval permits mutations for this URL, allow or safely abort without failing initial page load
        if (journeyApproval && isMutationPermitted(method, url, config.url, journeyApproval.allowedMutations).permitted) {
          return route.continue();
        }
        // If it is telemetry or analytics, silently abort
        if (/analytics|telemetry|log|beacon|event/i.test(url)) {
          return route.abort();
        }
        blockedMethods.push(method);
        return route.abort();
      }
      return route.continue();
    };
    if (unified) await context.route('**/*', initialRoute);
    await context.tracing.start({ screenshots: true, snapshots: true });
    traceStarted = true;
    page = await context.newPage();
    page.once('close', abortForBrowserClose);
    let response;
    try { response = await page.goto(config.url, { waitUntil: 'load', timeout: 30000 }); }
    catch (error) { throw new FlowExecutionError(`Navigation unavailable: ${error instanceof Error ? error.message : String(error)}`, 'environment'); }
    if (response && response.status() >= 400) throw new FlowExecutionError(`Page returned HTTP ${response.status()}`, 'environment');
    if (blockedMethods.length) throw new FlowExecutionError(`Initial page load attempted a non-read-only request (${[...new Set(blockedMethods)].join(', ')})`, 'approval');
    if (unified) await context.unroute('**/*', initialRoute);
    const blockedReason = await blockedFlowReason(page, flow);
    if (blockedReason) throw new Error('PREREQUISITE: ' + blockedReason);
    if (flow.mode === 'auth') {
      const authLost = await page.locator('text=/sign in|log in/i').first().isVisible().catch(() => false);
      if (authLost && !page.frames().some(f => f.url().includes('/monitor/basic/'))) throw new Error('AUTH: Saved session is no longer accepted');
    }
    run.apiRequests = [];
    if (unified) {
      const approvals = loadInteractionApprovals(options.approvalsPath ?? path.join(repo, 'INTERACTION_APPROVAL.json'));
      await executeUnifiedSteps(
        page,
        flow as FlowDefinitionV1,
        bindings!,
        approvals,
        isVestMindProductionUrl(config.url),
        run.steps as FlowStepResult[],
        journey,
        {
          interactiveAssist: options.interactiveAssist ?? (headless ? false : true),
          onStepSelfHealed: options.onStepSelfHealed ? (update) => { if (update.target && update.framePath) options.onStepSelfHealed!({ stepId: update.stepId, target: update.target, framePath: update.framePath }); } : undefined,
          onProgress: options.onProgress ? (progress) => options.onProgress!({ ...progress, status: progress.status === 'assisted' ? 'starting' : progress.status }) : undefined,
          controller: options.controller,
          onApiRequest: (req) => {
            const item: FlowApiRequest = {
              timestamp: new Date().toISOString(),
              method: req.method,
              url: req.url,
              status: req.status,
              payload: req.payload,
              stepIndex: req.stepIndex,
              stepId: req.stepId,
              stepName: req.stepName
            };
            run.apiRequests!.push(item);
            options.onApiRequest?.(item);
          }
        }
      );
    } else for (const step of (flow as FlowDefinition).actions) {
      const entry: FlowRun['steps'][number] = { id: step.id, name: step.name, status: 'passed' };
      run.steps.push(entry);
      try {
        if (step.action === 'click') {
          if (!step.selector || !step.approvalId || !step.operation) throw new Error('Click action requires selector, approvalId and operation');
          const approvals = loadInteractionApprovals(path.join(repo, 'INTERACTION_APPROVAL.json'));
          const approval = approvals.find(a => a.id === step.approvalId);
          if (!approval) throw new Error(`Approval ${step.approvalId} missing`);
          const decision = await executeApprovedInteraction({ id: approval.id, page: flow.productId, variant: flow.mode, selector: step.selector, frame: step.frame ?? 'main', action: 'click', operation: step.operation, expectedState: approval.expectedState }, () => target(page!, step.frame, step.selector!).click(), approvals);
          if (!decision.allowed) throw new Error(decision.reason || 'Interaction approval denied');
        }
        for (const rule of step.checks) await checkFlowRule(page, rule);
      } catch (error) {
        entry.status = error instanceof ExternalDataUnavailable ? 'external-data-unavailable' : 'failed';
        entry.detail = error instanceof Error ? error.message : String(error);
        throw error;
      }
    }
  } catch (error) {
    run.reason = error instanceof Error ? error.message : String(error);
    run.category = error instanceof FlowExecutionError ? error.category : run.reason.startsWith('AUTH:') ? 'authentication' : /^(BLOCKED:|PREREQUISITE:)/.test(run.reason) ? 'environment' : error instanceof ExternalDataUnavailable ? 'external-data' : 'application';
    run.status = run.category === 'invalid-definition' ? 'invalid-definition' : run.category === 'external-data' ? 'external-data-unavailable' : ['authentication','environment','approval'].includes(run.category) ? 'blocked' : 'failed';
    if (run.status === 'blocked' && run.reason.startsWith('AUTH:')) run.reason = 'Blocked: authentication needed. ' + run.reason.slice(6);
    if (run.status === 'blocked' && run.reason.startsWith('PREREQUISITE:')) run.reason = 'Blocked: ' + run.reason.slice(14);
    if (run.status === 'blocked' && !run.steps.length) run.steps.push({ id: 'setup', name: 'Check flow prerequisites', status: 'blocked', detail: run.reason });
    if (page && run.status === 'failed') {
      try { await page.screenshot({ path: path.join(dir, `${id}.png`), fullPage: true }); run.screenshot = `${flow.id}/${id}.png`; } catch { /* page may have closed */ }
    }
  } finally {
    if (abortForBrowserClose) {
      page?.off('close', abortForBrowserClose);
      browser?.off('disconnected', abortForBrowserClose);
    }
    if (page && !page.isClosed()) {
      run.domSnapshot = [];
      for (const [index, frame] of page.frames().slice(0, 4).entries()) {
        try {
          await installTemporalMonitor(frame, index === 0 ? 'main' : `frame-${index}`);
          const snapshot = await captureFunctionalSnapshot(frame);
          run.domSnapshot.push({ ...snapshot, elements: snapshot.elements.slice(0, 60).filter(item => publicInput(item.selector) !== '[redacted]').map(item => ({ ...item, text: item.text && String(publicInput(item.text)), value: item.value && String(publicInput(item.value)) })) });
        } catch { /* frame may have navigated or closed */ }
      }
    }
    if (context && traceStarted) {
      if (run.status === 'failed') { try { await context.tracing.stop({ path: path.join(dir, `${id}.zip`) }); run.trace = `${flow.id}/${id}.zip`; } catch { /* browser may have closed */ } }
      else await context.tracing.stop().catch(() => {});
    }
    await context?.close();
    await browser?.close();
    run.finishedAt = new Date().toISOString();
    run.durationMs = Date.now() - new Date(startedAt).getTime();
    fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(run, null, 2));
  }
  return run;
}
