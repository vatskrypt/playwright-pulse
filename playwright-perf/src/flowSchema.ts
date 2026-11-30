/** Version 1 authoring contract. Execution of this contract belongs to Stage 1C. */
export const FLOW_SCHEMA_VERSION = 1 as const;
export type FlowMode = 'public' | 'auth';
export type FlowSource = 'manual' | 'recorded' | 'ai-generated';
export type FlowRisk = 'read-only' | 'state-changing' | 'financial' | 'destructive' | 'login' | 'unknown';
export type FlowValue =
  | { kind: 'fixed'; value: string | number | boolean }
  | { kind: 'parameter'; name: string }
  | { kind: 'generated'; name: string }
  | { kind: 'captured'; name: string };
export type FlowLocator = { target: string; framePath?: string[] };
export type FlowCriterionSource = 'documented-requirement' | 'user-defined' | 'business-rule' | 'mathematical-invariant' | 'observed';
export type FlowCriterion = { source: FlowCriterionSource; reference?: string; verified: boolean };
export type FlowAssertion = FlowLocator & {
  kind: 'visible' | 'hidden' | 'text' | 'number' | 'consistent' | 'url' | 'computed';
  pattern?: string | FlowValue;
  attribute?: string;
  expression?: string; // e.g. "captured.startBalance + parameter.investmentAmount"
  min?: number; max?: number;
  other?: FlowLocator;
  tolerance?: number; relativeTolerance?: number;
  unavailablePattern?: string;
  /** Maximum time to wait for this check's target/value to settle. */
  timeoutMs?: number;
  criterion: FlowCriterion;
};
export type FlowAction = FlowLocator & {
  /** Mirrors the supported actions in interactionSchema.ts. */
  kind: 'click' | 'hover' | 'focus' | 'scrollIntoView' | 'fill' | 'waitFor';
  value?: FlowValue;
  state?: 'visible' | 'attached' | 'hidden';
  approvalId?: string;
  operation?: string;
};
export type FlowStepV1 = {
  id: string;
  name: string;
  recording?: { index: number; timestampMs?: number };
  dependsOn?: string[];
  preconditions?: FlowAssertion[];
  action?: FlowAction;
  expectedTransition?: FlowAssertion[];
  assertions?: FlowAssertion[];
  postconditions?: FlowAssertion[];
  captures?: { name: string; locator: FlowLocator; attribute?: string; type: 'text' | 'number'; timeoutMs?: number }[];
  risk: FlowRisk;
};
export type FlowParameter = {
  name: string;
  type: 'string' | 'number' | 'boolean';
  purpose: 'configurable' | 'synthetic';
  default?: string | number | boolean;
  required?: boolean;
};
export type FlowGenerator = { name: string; type: 'string' | 'number'; kind: 'uuid' | 'timestamp' | 'randomInt'; min?: number; max?: number };

export type FlowDatasetScenario = {
  id: string;
  name: string;
  description?: string;
  inputs: Record<string, string | number | boolean>;
  tags?: string[]; // e.g. ["edge-case", "boundary", "zero", "max", "decimal"]
};

export type FlowDataset = {
  id: string;
  name: string;
  scenarios: FlowDatasetScenario[];
};

export type FlowDefinitionV1 = {
  schemaVersion: typeof FLOW_SCHEMA_VERSION;
  id: string;
  revision: string;
  productId: string;
  collection?: string; // Optional collection/folder path (e.g. "Smoke Tests", "Onboarding/KYC")
  tags?: string[]; // Optional tags for search and categorization (e.g. ["p0", "regression", "auth"])
  name: string;
  description: string;
  mode: FlowMode;
  source: FlowSource;
  lifecycle: 'draft' | 'reviewed';
  provenance?: { recordingId?: string; recordingIndex?: number; note?: string };
  parameters: FlowParameter[];
  generators: FlowGenerator[];
  datasets?: FlowDataset[];
  steps: FlowStepV1[];
};
