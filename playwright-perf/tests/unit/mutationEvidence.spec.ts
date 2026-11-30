import { expect, test } from '@playwright/test';
import { suggestApprovedMutations } from '../../src/mutationEvidence.ts';
import type { FlowDefinitionV1 } from '../../src/flowSchema.ts';
import type { FlowRun } from '../../src/flows.ts';

const flow: FlowDefinitionV1 = {
  schemaVersion: 1,
  id: 'evidence-flow',
  revision: 'current-revision',
  productId: 'vest-studio',
  name: 'Evidence flow',
  description: '',
  mode: 'auth',
  source: 'manual',
  lifecycle: 'reviewed',
  parameters: [],
  generators: [],
  steps: [{ id: 'save', name: 'Save blueprint', risk: 'state-changing', action: { kind: 'click', target: '#save' }, assertions: [] }]
};

const run = (overrides: Partial<FlowRun> = {}): FlowRun => ({
  id: 'run-1',
  flowId: flow.id,
  productId: flow.productId,
  startedAt: '2026-11-30T10:00:00.000Z',
  finishedAt: '2026-11-30T10:00:01.000Z',
  status: 'blocked',
  definitionRevision: flow.revision,
  steps: [],
  ...overrides
});

test('extracts exact mutation candidates, counts observations, and separates telemetry and prohibited requests', () => {
  const report = suggestApprovedMutations(flow, [run({ apiRequests: [
    { timestamp: '2026-11-30T10:00:00.100Z', method: 'POST', url: 'https://vestmind.in/api/learning/studio/sync?source=flow', status: 'blocked', stepIndex: 0, stepId: 'save', stepName: 'Save blueprint' },
    { timestamp: '2026-11-30T10:00:00.200Z', method: 'POST', url: 'https://vestmind.in/api/learning/studio/sync', status: 'blocked', stepIndex: 0, stepId: 'save', stepName: 'Save blueprint' },
    { timestamp: '2026-11-30T10:00:00.300Z', method: 'POST', url: 'https://vestmind.in/api/analytics/collect', status: 'telemetry' },
    { timestamp: '2026-11-30T10:00:00.400Z', method: 'DELETE', url: 'https://vestmind.in/api/account/delete', status: 'blocked' }
  ] })]);

  expect(report.candidates).toHaveLength(1);
  expect(report.candidates[0]).toMatchObject({
    mutation: { method: 'POST', pathPattern: '/api/learning/studio/sync', allowedOrigin: 'https://vestmind.in' },
    stepId: 'save',
    observedCount: 2,
    currentRevision: true
  });
  expect(report.telemetryRequests).toHaveLength(1);
  expect(report.prohibitedRequests).toHaveLength(1);
});

test('uses legacy blocked error evidence only when structured requests are absent', () => {
  const report = suggestApprovedMutations(flow, [run({
    definitionRevision: 'old-revision',
    steps: [{ id: 'save', name: 'Save blueprint', status: 'blocked', detail: 'Blocked potentially mutating request: PATCH https://vestmind.in/api/blueprint/123 (No matching allowed mutation found)' }]
  })]);

  expect(report.candidates[0]).toMatchObject({
    mutation: { method: 'PATCH', pathPattern: '/api/blueprint/123' },
    stepId: 'save',
    currentRevision: false,
    evidenceSource: 'legacy-error'
  });
});
