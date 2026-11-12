import { createHash } from 'node:crypto';
import type { ElementBaseline, ElementPrecondition, Mode, PageDefinition } from './types.ts';
import { migratePagesConfig } from './modes.ts';
import { ELEMENT_SCHEMA_VERSION, DEFAULT_URL_POLICY, validateInteractionPath, validateUrlPolicy,
  type ElementInteractionMetadata, type InteractionStep } from './interactionSchema.ts';

export type CanonicalElementBaseline = ElementBaseline & ElementInteractionMetadata;

function legacyStep(step: ElementPrecondition): InteractionStep {
  const target = { target: step.selector, ...(step.frame ? { framePath: [step.frame] } : {}),
    ...(step.timeoutMs !== undefined ? { timeoutMs: step.timeoutMs } : {}),
    ...(step.description ? { description: step.description } : {}) };
  switch (step.action) {
    case 'click': case 'hover': case 'focus': return { ...target, action: step.action };
    case 'scroll': return { ...target, action: 'scrollIntoView' };
    case 'wait_visible': return { ...target, action: 'waitFor', state: 'visible' };
    case 'wait_attached': return { ...target, action: 'waitFor', state: 'attached' };
    default: throw new Error(`Unsupported legacy precondition action: ${step.action}`);
  }
}

/** Seed once, then persist the ID. Selector edits must retain it, never recalculate it. */
export function createBaselineId(pageId: string, mode: Mode, element: ElementBaseline): string {
  const seed = [pageId, mode, element.framePath ?? (element.frame ? [element.frame] : []),
    element.containerSelector || '', element.selector.trim()];
  return `el-${createHash('sha256').update(JSON.stringify(seed)).digest('hex').slice(0, 24)}`;
}

/** Pure, lossless upgrade: keeps legacy fields so the current verifier still works. */
export function normalizeBaseline(element: ElementBaseline, pageId: string, mode: Mode): CanonicalElementBaseline {
  if (element.elementSchemaVersion !== undefined && element.elementSchemaVersion !== ELEMENT_SCHEMA_VERSION) {
    throw new Error(`Unsupported elementSchemaVersion for ${pageId}/${element.name}`);
  }
  if (element.pageId !== undefined && element.pageId !== pageId || element.mode !== undefined && element.mode !== mode) {
    throw new Error(`Element identity belongs to a different page or mode: ${element.name}`);
  }
  const legacy = element.preconditions
    ? (Array.isArray(element.preconditions) ? element.preconditions : [element.preconditions]).map(legacyStep)
    : element.triggeredBy ? [legacyStep({ action: 'click', selector: element.triggeredBy, frame: element.frame })] : [];
  const interactionPath = element.interactionPath ?? legacy;
  validateInteractionPath(interactionPath);
  if (element.interactionPath && legacy.length && JSON.stringify(interactionPath) !== JSON.stringify(legacy)) {
    throw new Error(`Conflicting interactionPath and legacy preconditions: ${element.name}`);
  }
  const expectedState = element.expectedState ?? element.check ?? 'visible';
  if (!['visible', 'attached'].includes(expectedState) || element.check && element.check !== expectedState) {
    throw new Error(`Conflicting or invalid expectedState: ${element.name}`);
  }
  const urlPolicy = element.urlPolicy ?? { ...DEFAULT_URL_POLICY, allowedQueryParameters: [] };
  validateUrlPolicy(urlPolicy);
  const id = element.id ?? createBaselineId(pageId, mode, element);
  if (typeof id !== 'string' || !id.trim()) throw new Error('Element id must be non-empty');
  const initialVisibility = element.initialVisibility ?? 'unknown';
  const discoveryState = element.discoveryState ?? (interactionPath.length ? 'interaction-required' : 'unknown');
  const approvalStatus = element.approvalStatus ?? 'approved';
  const pathValidation = element.pathValidation ?? 'not-validated';
  if (!['visible', 'hidden', 'detached', 'unknown'].includes(initialVisibility) ||
      !['initial', 'interaction-required', 'delayed', 'unknown'].includes(discoveryState) ||
      !['approved', 'unapproved'].includes(approvalStatus) ||
      !['not-validated', 'validated', 'failed'].includes(pathValidation)) throw new Error(`Invalid element metadata: ${element.name}`);
  const framePath = element.framePath ?? (element.frame ? [element.frame] : []);
  if (!Array.isArray(framePath) || framePath.some(s => typeof s !== 'string' || !s.trim())) throw new Error('Invalid element framePath');
  const selectorCandidates = element.selectorCandidates ?? [element.selector];
  const reviewReasons = element.reviewReasons ?? [];
  if (!Array.isArray(selectorCandidates) || selectorCandidates.some(s => typeof s !== 'string' || !s.trim()) ||
      !Array.isArray(reviewReasons) || reviewReasons.some(s => typeof s !== 'string')) throw new Error('Invalid selectorCandidates or reviewReasons');
  return { ...element, elementSchemaVersion: ELEMENT_SCHEMA_VERSION, id, pageId, mode,
    interactionPath: structuredClone(interactionPath), expectedState, initialVisibility, discoveryState,
    approvalStatus, pathValidation, framePath: [...framePath], urlPolicy: structuredClone(urlPolicy),
    selectorCandidates: [...new Set([element.selector, ...selectorCandidates])], reviewReasons: [...reviewReasons] };
}

/** Existing membership is approval; no new variants or candidates are promoted by migration. */
export function migrateInteractionBaselines(raw: unknown): PageDefinition[] {
  if (!Array.isArray(raw)) throw new Error('pages.json must be an array');
  return migratePagesConfig(structuredClone(raw), []).pages.map(page => {
    for (const mode of ['public', 'auth'] as const) {
      const variant = page.variants[mode];
      if (!variant) continue;
      const ids = new Set<string>();
      variant.elements = variant.elements.map(element => {
        const normalized = normalizeBaseline(element, page.id, mode);
        if (ids.has(normalized.id)) throw new Error(`Duplicate element identity in ${page.id}/${mode}: ${normalized.id}`);
        ids.add(normalized.id);
        return normalized;
      });
    }
    return page;
  });
}
