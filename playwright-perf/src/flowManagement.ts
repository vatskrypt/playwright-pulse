import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { FlowDefinitionV1, FlowAssertion } from './flowSchema.ts';
import type { FlowDefinition } from './flows.ts';
import { flowProductsFromPages, flowRevision, validateFlowDefinition, type FlowValidation } from './flowValidation.ts';
import { convertRecordingToFlow, type ConversionReport, type RecordingInput } from './recordingToFlow.ts';
import { suggestFlowChecks, type FlowSuggestionReport } from './flowSuggestions.ts';

export class FlowManagementError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 | 422 = 400, readonly validation?: FlowValidation) { super(message); }
}
type ProductFile = { productId: string; flows: (FlowDefinitionV1 | FlowDefinition)[] };
export type FlowPaths = { flowsDir: string; pagesPath: string; discoveryDir: string };
const root = path.resolve(import.meta.dirname, '..');
export const defaultFlowPaths: FlowPaths = { flowsDir: path.join(root, 'config', 'flows'), pagesPath: path.join(root, 'config', 'pages.json'), discoveryDir: path.join(root, 'reports', 'dom-discovery') };
const safeId = (value: string) => /^[a-z0-9][a-z0-9-]*$/.test(value);
const productFile = (productId: string, paths: FlowPaths) => {
  if (!safeId(productId)) throw new FlowManagementError('Invalid product ID');
  return path.join(paths.flowsDir, `${productId}.json`);
};
const catalog = (paths: FlowPaths) => flowProductsFromPages(JSON.parse(fs.readFileSync(paths.pagesPath, 'utf8')));
const readProduct = (productId: string, paths: FlowPaths): ProductFile => {
  const file = productFile(productId, paths);
  if (!fs.existsSync(file)) return { productId, flows: [] };
  const data = JSON.parse(fs.readFileSync(file, 'utf8')) as ProductFile;
  if (data.productId !== productId || !Array.isArray(data.flows)) throw new FlowManagementError('Invalid product flow file', 422);
  return data;
};
function atomicWrite(productId: string, data: ProductFile, paths: FlowPaths) {
  fs.mkdirSync(paths.flowsDir, { recursive: true });
  const file = productFile(productId, paths);
  const temporary = path.join(paths.flowsDir, `${productId}.${process.pid}.${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(temporary, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
    fs.renameSync(temporary, file);
  } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}
const revisionOf = (flow: FlowDefinitionV1 | FlowDefinition) => 'revision' in flow ? flow.revision : flowRevision(flow);
/** Keep each replaced definition outside the active product file. Run artifacts remain independent. */
function archiveRevision(flow: FlowDefinitionV1 | FlowDefinition, paths: FlowPaths) {
  const base = paths.flowsDir === defaultFlowPaths.flowsDir ? path.join(root, 'results', 'flow-revisions') : path.join(path.dirname(paths.flowsDir), 'flow-revisions');
  const directory = path.join(base, flow.id);
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, `${revisionOf(flow)}.json`);
  if (fs.existsSync(file)) return;
  const temporary = path.join(directory, `${randomUUID()}.tmp`);
  try { fs.writeFileSync(temporary, JSON.stringify(flow, null, 2) + '\n', { flag: 'wx' }); fs.renameSync(temporary, file); }
  finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}
function globalIdExists(flowId: string, paths: FlowPaths, exceptProduct?: string) {
  if (!fs.existsSync(paths.flowsDir)) return false;
  return fs.readdirSync(paths.flowsDir).filter(file => file.endsWith('.json') && file !== `${exceptProduct}.json`).some(file => {
    const data = JSON.parse(fs.readFileSync(path.join(paths.flowsDir, file), 'utf8')) as ProductFile;
    return data.flows?.some(flow => flow.id === flowId);
  });
}

/** Save a version 1 draft. A material edit always resets lifecycle review. */
export function saveManagedFlow(input: unknown, expectedRevision: string | null, paths: FlowPaths = defaultFlowPaths): { flow: FlowDefinitionV1; validation: FlowValidation; created: boolean } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new FlowManagementError('Flow object required');
  const raw = input as Record<string, unknown>;
  if (typeof raw.productId !== 'string' || typeof raw.id !== 'string' || !safeId(raw.id)) throw new FlowManagementError('Valid flow and product IDs required');
  if (!catalog(paths).some(p => p.id === raw.productId)) throw new FlowManagementError('Product does not exist in pages.json', 422);
  const data = readProduct(raw.productId, paths);
  const index = data.flows.findIndex(flow => flow.id === raw.id);
  const previous = index >= 0 ? data.flows[index] : undefined;
  if (previous && expectedRevision !== revisionOf(previous)) throw new FlowManagementError('Flow changed since it was opened; reload before saving', 409);
  if (!previous && expectedRevision !== null) throw new FlowManagementError('Flow no longer exists; reload before saving', 409);
  if (!previous && globalIdExists(raw.id, paths, raw.productId)) throw new FlowManagementError('Flow ID already exists for another product', 409);
  if (previous && 'source' in previous && raw.source !== previous.source) throw new FlowManagementError('Creation source cannot be changed', 422);
  if (previous && 'provenance' in previous && JSON.stringify(raw.provenance) !== JSON.stringify(previous.provenance)) throw new FlowManagementError('Recording provenance cannot be changed', 422);
  const flow = { ...raw, productId: raw.productId, lifecycle: 'draft', revision: '' } as FlowDefinitionV1;
  flow.revision = flowRevision(flow);
  const validation = validateFlowDefinition(flow, catalog(paths));
  // Incomplete drafts may be stored, but unsupported executable content and secrets never are.
  const fatal = validation.errors.filter(error => !['required','empty-step','review-locator','missing-criterion','unknown-parameter','unknown-capture'].includes(error.code));
  if (fatal.length) throw new FlowManagementError('Flow has unsafe or unsupported fields', 422, validation);
  if (previous && revisionOf(previous) !== flow.revision) archiveRevision(previous, paths);
  if (index >= 0) data.flows[index] = flow; else data.flows.push(flow);
  atomicWrite(raw.productId, data, paths);
  return { flow, validation, created: !previous };
}

/** Rename a saved flow without changing its steps or review state. */
export function renameManagedFlow(flowId: string, name: string, expectedRevision: string, paths: FlowPaths = defaultFlowPaths): FlowDefinitionV1 | FlowDefinition {
  if (!safeId(flowId)) throw new FlowManagementError('Invalid flow ID');
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) throw new FlowManagementError('Flow name must be between 1 and 120 characters', 422);
  const trimmed = name.trim();
  for (const product of catalog(paths)) {
    const data = readProduct(product.id, paths);
    const index = data.flows.findIndex(flow => flow.id === flowId);
    if (index < 0) continue;
    const existing = data.flows[index];
    if (revisionOf(existing) !== expectedRevision) throw new FlowManagementError('Flow changed since it was opened; reload before renaming', 409);
    if (existing.name === trimmed) return existing;
    if (data.flows.some(flow => flow.id !== flowId && flow.name.trim().toLocaleLowerCase() === trimmed.toLocaleLowerCase())) throw new FlowManagementError('A flow with this name already exists for this page', 409);
    const draft = 'actions' in existing ? legacyFlowToDraft(existing) : existing;
    const checked = { ...draft, name: trimmed, revision: '' };
    checked.revision = flowRevision(checked);
    const nameIssue = validateFlowDefinition(checked, catalog(paths)).errors.find(issue => issue.field === 'name');
    if (nameIssue) throw new FlowManagementError(nameIssue.explanation, 422);
    const renamed = 'actions' in existing ? { ...existing, name: trimmed } : { ...existing, name: trimmed, revision: flowRevision({ ...existing, name: trimmed }) };
    archiveRevision(existing, paths);
    data.flows[index] = renamed;
    atomicWrite(product.id, data, paths);
    return renamed;
  }
  throw new FlowManagementError('Flow not found', 404);
}

export function duplicateManagedFlow(flowId: string, paths: FlowPaths = defaultFlowPaths): FlowDefinitionV1 {
  if (!safeId(flowId)) throw new FlowManagementError('Invalid flow ID');
  for (const product of catalog(paths)) {
    const data = readProduct(product.id, paths);
    const found = data.flows.find(flow => flow.id === flowId);
    if (!found) continue;
    const source = 'actions' in found ? legacyFlowToDraft(found) : found;
    const copy = structuredClone(source);
    copy.id = `${product.id}-flow-${randomUUID().slice(0, 8)}`;
    copy.name = `${source.name} copy`;
    copy.source = 'manual';
    delete copy.provenance;
    copy.lifecycle = 'draft';
    for (const step of copy.steps) if (step.action) { delete step.action.approvalId; delete step.action.operation; }
    copy.revision = flowRevision(copy);
    data.flows.push(copy);
    atomicWrite(product.id, data, paths);
    return copy;
  }
  throw new FlowManagementError('Flow not found', 404);
}

export function reorderManagedFlows(productId: string, order: string[], expectedOrder: string[], paths: FlowPaths = defaultFlowPaths): string[] {
  if (!catalog(paths).some(product => product.id === productId)) throw new FlowManagementError('Product does not exist in pages.json', 422);
  if (!Array.isArray(order) || !Array.isArray(expectedOrder)) throw new FlowManagementError('Flow order arrays are required', 422);
  const data = readProduct(productId, paths);
  const current = data.flows.map(flow => flow.id);
  if (JSON.stringify(current) !== JSON.stringify(expectedOrder)) throw new FlowManagementError('Flow order changed; reload before reordering', 409);
  if (order.length !== current.length || new Set(order).size !== order.length || !order.every(id => current.includes(id))) throw new FlowManagementError('Order must contain each product flow exactly once', 422);
  data.flows.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  atomicWrite(productId, data, paths);
  return order;
}

export function deleteManagedFlow(flowId: string, expectedRevision: string, paths: FlowPaths = defaultFlowPaths): boolean {
  if (!safeId(flowId)) throw new FlowManagementError('Invalid flow ID');
  for (const product of catalog(paths)) {
    const data = readProduct(product.id, paths);
    const found = data.flows.find(flow => flow.id === flowId);
    if (!found) continue;
    if (revisionOf(found) !== expectedRevision) throw new FlowManagementError('Flow changed since it was opened; reload before deleting', 409);
    archiveRevision(found, paths);
    data.flows = data.flows.filter(flow => flow.id !== flowId);
    atomicWrite(product.id, data, paths);
    return true;
  }
  return false;
}

/** Explicit criteria review; external interaction approval remains separate. */
export function reviewManagedFlow(flowId: string, expectedRevision: string, paths: FlowPaths = defaultFlowPaths): FlowDefinitionV1 {
  if (!safeId(flowId)) throw new FlowManagementError('Invalid flow ID');
  for (const product of catalog(paths)) {
    const data = readProduct(product.id, paths);
    const index = data.flows.findIndex(flow => flow.id === flowId);
    if (index < 0) continue;
    const existing = data.flows[index];
    if ('actions' in existing) throw new FlowManagementError('Convert the legacy flow in the editor first', 422);
    if (existing.revision !== expectedRevision) throw new FlowManagementError('Flow changed since it was opened; reload before review', 409);
    const reviewed = { ...existing, lifecycle: 'reviewed' as const, revision: '' };
    reviewed.revision = flowRevision(reviewed);
    const validation = validateFlowDefinition(reviewed, catalog(paths));
    // Criteria review verifies functional acceptance criteria. External interaction approvals remain separate as documented.
    const blockingWarnings = validation.warnings.filter(w => w.code === 'missing-acceptance' || w.code === 'review-needed');
    if (!validation.valid || blockingWarnings.length) {
      const issueDetails = [
        ...validation.errors.map(e => `${e.field}: ${e.explanation}`),
        ...blockingWarnings.map(w => `${w.field}: ${w.explanation}`)
      ].join('; ');
      throw new FlowManagementError(`Resolve validation and review items before marking criteria reviewed (${issueDetails || 'Review pending'})`, 422, validation);
    }
    archiveRevision(existing, paths);
    data.flows[index] = reviewed;
    atomicWrite(product.id, data, paths);
    return reviewed;
  }
  throw new FlowManagementError('Flow not found', 404);
}

export function legacyFlowToDraft(flow: FlowDefinition): FlowDefinitionV1 {
  const frame = (value?: string) => value ? [`iframe#${value}`] : [];
  const check = (rule: FlowDefinition['actions'][number]['checks'][number]): FlowAssertion => ({
    kind: rule.kind, target: rule.selector, framePath: frame(rule.frame), ...(rule.attribute ? { attribute: rule.attribute } : {}),
    ...(rule.pattern ? { pattern: rule.pattern } : {}), ...(rule.min !== undefined ? { min: rule.min } : {}), ...(rule.max !== undefined ? { max: rule.max } : {}),
    ...(rule.otherSelector ? { other: { target: rule.otherSelector, framePath: frame(rule.frame) } } : {}),
    ...(rule.tolerance !== undefined ? { tolerance: rule.tolerance } : {}), ...(rule.relativeTolerance !== undefined ? { relativeTolerance: rule.relativeTolerance } : {}),
    ...(rule.unavailablePattern ? { unavailablePattern: rule.unavailablePattern } : {}), criterion: { source: 'user-defined', verified: true },
  });
  const draft: FlowDefinitionV1 = {
    schemaVersion: 1, id: flow.id, revision: '', productId: flow.productId, name: flow.name, description: 'Converted from an existing dashboard flow',
    mode: flow.mode, source: 'manual', lifecycle: 'draft', parameters: [], generators: [],
    steps: flow.actions.map((step, index) => ({ id: step.id, name: step.name, risk: 'read-only',
      ...(index === 0 && flow.blockedWhen?.length ? { preconditions: flow.blockedWhen.map(condition => ({ kind: 'hidden' as const, target: condition.selector, criterion: { source: 'user-defined' as const, verified: true } })) } : {}),
      ...(step.action ? { action: { kind: step.action, target: step.selector!, framePath: frame(step.frame), approvalId: step.approvalId, operation: step.operation } } : {}),
      ...(step.action ? { expectedTransition: step.checks.map(check) } : { assertions: step.checks.map(check) }),
    })),
  };
  draft.revision = flowRevision(draft);
  return draft;
}

function discoveryReport(productId: string, mode: 'public' | 'auth', paths: FlowPaths) {
  if (!safeId(productId) || !catalog(paths).some(p => p.id === productId && p.modes.includes(mode))) throw new FlowManagementError('Invalid product or mode', 422);
  const file = path.join(paths.discoveryDir, `${productId}.${mode}.json`);
  if (!fs.existsSync(file)) throw new FlowManagementError('No recording or discovery report exists for this product and mode', 404);
  // Allow up to 50MB for rich dynamic DOM discoveries and interactive recordings
  if (fs.statSync(file).size > 50_000_000) throw new FlowManagementError('Discovery report is too large', 422);
  const report = JSON.parse(fs.readFileSync(file, 'utf8')) as { recordedInteractions?: RecordingInput[]; elements?: any[]; mode?: string; discoveredAt?: string };
  if (report.mode && report.mode !== mode) throw new FlowManagementError('Discovery report mode mismatch', 422);
  return report;
}

export function listRecordings(paths: FlowPaths = defaultFlowPaths): { id: string; productId: string; mode: 'public' | 'auth'; count: number }[] {
  const found: { id: string; productId: string; mode: 'public' | 'auth'; count: number }[] = [];
  for (const product of catalog(paths)) for (const mode of product.modes) {
    if (mode !== 'public' && mode !== 'auth') continue;
    try {
      const report = discoveryReport(product.id, mode, paths);
      if (Array.isArray(report.recordedInteractions) && report.recordedInteractions.length) found.push({ id: `${product.id}.${mode}`, productId: product.id, mode, count: report.recordedInteractions.length });
    } catch (error) { if (!(error instanceof FlowManagementError && error.status === 404)) throw error; }
  }
  return found;
}

export function importRecording(recordingId: string, flowId: string, paths: FlowPaths = defaultFlowPaths): ConversionReport {
  const item = listRecordings(paths).find(recording => recording.id === recordingId);
  if (!item) throw new FlowManagementError('Recording not found', 404);
  const report = discoveryReport(item.productId, item.mode, paths);
  return convertRecordingToFlow({
    flowId,
    productId: item.productId,
    mode: item.mode,
    name: `Recorded ${item.productId} flow`,
    description: 'Imported interaction recording with automatic locator matching',
    recordingId,
    interactions: report.recordedInteractions!,
    discoveryElements: report.elements
  }, catalog(paths));
}

/** Reads only the matching saved recording. Suggestions cannot execute actions or approve checks. */
export function suggestManagedChecks(flow: FlowDefinitionV1, paths: FlowPaths = defaultFlowPaths): FlowSuggestionReport {
  if (!catalog(paths).some(product => product.id === flow.productId && product.modes.includes(flow.mode))) throw new FlowManagementError('Invalid product or mode', 422);
  const recordingId = `${flow.productId}.${flow.mode}`;
  if (flow.source !== 'recorded' || flow.provenance?.recordingId !== recordingId) return suggestFlowChecks(flow);
  try {
    const discovery = discoveryReport(flow.productId, flow.mode, paths);
    const result = suggestFlowChecks(flow, discovery.recordedInteractions ?? [], { capturedAt: discovery.discoveredAt });
    for (const observation of result.observations) {
      const matching = (discovery.elements ?? []).filter(element => element.selector === observation.action?.target || element.candidateSelectors?.some((candidate: any) => candidate.selector === observation.action?.target));
      for (const element of matching) for (const candidate of (element.candidateSelectors ?? []).slice(0, 5)) {
        if (!candidate.selector || observation.locatorCandidates.some(item => item.selector === candidate.selector)) continue;
        observation.locatorCandidates.push({ selector: candidate.selector, fragile: !candidate.isUnique || !candidate.verified, reason: `${candidate.strategy ?? 'discovery'} selector from DOM discovery` });
      }
    }
    return result;
  }
  catch (error) { if (error instanceof FlowManagementError && error.status === 404) return suggestFlowChecks(flow); throw error; }
}

export function discoverySelectors(productId: string, mode: 'public' | 'auth', paths: FlowPaths = defaultFlowPaths) {
  const report = discoveryReport(productId, mode, paths);
  const elements = report.elements ?? [];
  
  // Track seen selectors to eliminate duplicates
  const seen = new Set<string>();
  const results: Array<{ id: string; name: string; selector: string; framePath: string[]; type: string; matchCount?: number }> = [];

  for (const element of elements) {
    const rawTag = (element.tagName ?? 'element').toLowerCase();
    const framePath = typeof element.frameSelector === 'string' && element.frameSelector ? [element.frameSelector] : [];
    
    // Clean, readable label
    let friendlyName = String(
      element.accessibleName ||
      element.name ||
      element.label ||
      element.text ||
      ''
    ).trim().replace(/\s+/g, ' ');

    // Filter out unhelpful fallback labels like "Element" or empty
    if (!friendlyName || friendlyName.toLowerCase() === 'element') {
      if (element.id) friendlyName = `#${element.id}`;
      else if (element.testId) friendlyName = `[${element.testId}]`;
      else friendlyName = `<${rawTag}>`;
    }

    // Truncate excessively long labels to keep dropdowns clean
    if (friendlyName.length > 38) {
      friendlyName = friendlyName.slice(0, 35) + '...';
    }

    const candidates = (element.candidateSelectors ?? []).filter((candidate: any) => candidate.selector && (candidate.isUnique || candidate.isUniqueVisible));

    for (const candidate of candidates) {
      const sel = String(candidate.selector);
      const key = `${framePath.join('|')}::${sel}`;
      if (seen.has(key)) continue;
      seen.add(key);

      results.push({
        id: String(element.id ?? sel),
        name: friendlyName,
        selector: sel,
        framePath,
        type: rawTag,
        matchCount: candidate.matchCount ?? (candidate.isUnique ? 1 : undefined)
      });
    }
  }

  // Rank: elements in nested frames (like iframe#frame-master) or with explicit unique IDs first
  return results.slice(0, 200);
}
