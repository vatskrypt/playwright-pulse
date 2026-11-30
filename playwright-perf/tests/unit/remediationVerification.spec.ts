import { test, expect } from '@playwright/test';
import { validateFlowDefinition } from '../../src/flowValidation.ts';
import { convertRecordingToFlow } from '../../src/recordingToFlow.ts';
import type { FlowDefinitionV1 } from '../../src/flowSchema.ts';

const products = [{ id: 'vest-fire', modes: ['public', 'auth'] }];

test('DEF-01: circular dependency and forward dependency are rejected with explicit codes', () => {
  const flow: any = {
    schemaVersion: 1,
    id: 'dependency-check',
    revision: '',
    productId: 'vest-fire',
    name: 'Dependency Check',
    description: 'Verify circular and forward dependency detection',
    mode: 'public',
    source: 'manual',
    lifecycle: 'draft',
    parameters: [],
    generators: [],
    steps: [
      { id: 'step-1', name: 'Step 1', risk: 'read-only', dependsOn: ['step-1'], assertions: [{ kind: 'visible', target: '#target', criterion: { source: 'user-defined', verified: true } }] },
      { id: 'step-2', name: 'Step 2', risk: 'read-only', dependsOn: ['step-3'], assertions: [{ kind: 'visible', target: '#target', criterion: { source: 'user-defined', verified: true } }] },
      { id: 'step-3', name: 'Step 3', risk: 'read-only', dependsOn: ['step-1'], assertions: [{ kind: 'visible', target: '#target', criterion: { source: 'user-defined', verified: true } }] }
    ]
  };

  const validation = validateFlowDefinition(flow, products);
  expect(validation.valid).toBe(false);
  expect(validation.errors.some(e => e.code === 'circular-dependency')).toBe(true);
  expect(validation.errors.some(e => e.code === 'invalid-dependency')).toBe(true);
});

test('DEF-03: recording conversion derives semantic name from selector if accessible name is blank', () => {
  const conversion = convertRecordingToFlow({
    flowId: 'anonymous-conversion',
    productId: 'vest-fire',
    mode: 'public',
    name: 'Anon Test',
    description: 'Test anonymous conversion',
    recordingId: 'rec-anon',
    interactions: [
      { name: '', action: 'click', selector: '#nav-filter-button', timestampMs: 100 },
      { name: ' ', action: 'click', selector: '.search-input-box', timestampMs: 200 }
    ]
  }, products);

  expect(conversion.flow.steps[0].name).toBe('Interact with nav-filter-button');
  expect(conversion.flow.steps[1].name).toBe('Interact with search-input-box');
});
