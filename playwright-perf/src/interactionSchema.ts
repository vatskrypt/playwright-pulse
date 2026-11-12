/** Shared wire contract. No browser, filesystem, or Node imports: Pulse may consume these types. */
export const ELEMENT_SCHEMA_VERSION = 1 as const;

/** Origin and pathname never change. Query exceptions name the only mutable keys. */
export interface UrlPolicy {
  allowHashChanges: boolean;
  allowedQueryParameters: readonly string[];
}
export const DEFAULT_URL_POLICY: Readonly<UrlPolicy> = Object.freeze({
  allowHashChanges: false,
  allowedQueryParameters: Object.freeze([]),
});

interface StepTarget {
  target: string;
  /** Outer-to-inner iframe selectors; empty means the main document. */
  framePath?: string[];
  timeoutMs?: number;
  description?: string;
}
export type InteractionStep = StepTarget & (
  | { action: 'hover' | 'click' | 'focus' | 'scrollIntoView' }
  | { action: 'fill'; value: string }
  | { action: 'waitFor'; state: 'visible' | 'attached' | 'hidden' }
);

export type VisibilityState = 'visible' | 'hidden' | 'detached' | 'unknown';
export type DiscoveryState = 'initial' | 'interaction-required' | 'delayed' | 'unknown';
export type ApprovalStatus = 'approved' | 'unapproved';

/** Optional on legacy data; mandatory on normalized canonical records. */
export interface ElementInteractionMetadata {
  elementSchemaVersion: typeof ELEMENT_SCHEMA_VERSION;
  id: string;
  pageId: string;
  mode: 'public' | 'auth';
  interactionPath: InteractionStep[];
  expectedState: 'visible' | 'attached';
  initialVisibility: VisibilityState;
  discoveryState: DiscoveryState;
  approvalStatus: ApprovalStatus;
  selectorCandidates: string[];
  framePath: string[];
  urlPolicy: UrlPolicy;
  /** Migration is not proof that a path can be replayed. */
  pathValidation: 'not-validated' | 'validated' | 'failed';
  reviewReasons: string[];
}

export function validateInteractionPath(value: unknown): asserts value is InteractionStep[] {
  if (!Array.isArray(value)) throw new Error('interactionPath must be an array');
  for (const [index, step] of value.entries()) {
    const fail = (message: string): never => { throw new Error(`interactionPath[${index}]: ${message}`); };
    if (!step || typeof step !== 'object') fail('expected an interaction step');
    if (!['hover', 'click', 'focus', 'fill', 'scrollIntoView', 'waitFor'].includes(step.action)) fail('unsupported action');
    if (typeof step.target !== 'string' || !step.target.trim()) fail('target must be a non-empty selector');
    if (step.framePath !== undefined && (!Array.isArray(step.framePath) || step.framePath.some((s: unknown) => typeof s !== 'string' || !s.trim()))) fail('framePath must contain non-empty selectors');
    if (step.timeoutMs !== undefined && (!Number.isFinite(step.timeoutMs) || step.timeoutMs <= 0)) fail('timeoutMs must be positive and finite');
    if (step.action === 'fill' && typeof step.value !== 'string') fail('fill requires a string value');
    if (step.action === 'waitFor' && !['visible', 'attached', 'hidden'].includes(step.state)) fail('waitFor requires visible, attached, or hidden state');
  }
}

export function validateUrlPolicy(value: unknown): asserts value is UrlPolicy {
  const policy = value as UrlPolicy;
  if (!policy || typeof policy.allowHashChanges !== 'boolean' ||
      !Array.isArray(policy.allowedQueryParameters) ||
      policy.allowedQueryParameters.some(key => typeof key !== 'string' || !key.trim())) {
    throw new Error('urlPolicy requires allowHashChanges and allowedQueryParameters');
  }
  if (Object.keys(policy).some(key => !['allowHashChanges', 'allowedQueryParameters'].includes(key))) {
    throw new Error('urlPolicy cannot relax origin or pathname restrictions');
  }
}
