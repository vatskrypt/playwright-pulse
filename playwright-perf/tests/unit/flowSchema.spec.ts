import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { flowRevision, flowProductsFromPages, validateFlowCollection, validateFlowDefinition } from '../../src/flowValidation.ts';
import { convertRecordingToFlow } from '../../src/recordingToFlow.ts';
import { bindFlowValues, resolveFlowValue } from '../../src/flowValues.ts';
import { listFlows, validateLegacyFlowForExecution, type FlowDefinition } from '../../src/flows.ts';
import type { FlowDefinitionV1 } from '../../src/flowSchema.ts';

const products = [{ id: 'vest-fire', modes: ['public','auth'] }, { id: 'vest-monitor', modes: ['public','auth'] }];
const base = (): FlowDefinitionV1 => {
  const flow: FlowDefinitionV1 = {
    schemaVersion: 1, id: 'fire-heading', revision: '', productId: 'vest-fire',
    name: 'FIRE heading', description: 'Confirm the calculator heading is visible', mode: 'public',
    source: 'manual', lifecycle: 'draft', parameters: [], generators: [],
    steps: [{ id: 'heading', name: 'Heading exists', risk: 'read-only', assertions: [
      { kind: 'visible', target: 'h1', criterion: { source: 'user-defined', verified: true } },
    ] }],
  };
  flow.revision = flowRevision(flow);
  return flow;
};
const validate = (f: FlowDefinitionV1) => { f.revision = flowRevision(f); return validateFlowDefinition(f, products); };

test('manual assertion-only flow is structurally valid and locally executable', () => {
  expect(validate(base())).toEqual({ valid: true, executable: true, errors: [], warnings: [] });
  const fixture = JSON.parse(fs.readFileSync('config/flow-examples/manual-vest-fire.json', 'utf8'));
  expect(validateFlowDefinition(fixture, products).valid).toBe(true);
  const catalog = flowProductsFromPages(JSON.parse(fs.readFileSync('config/pages.json', 'utf8')));
  expect(validateFlowDefinition(fixture, catalog).valid).toBe(true);
  expect(validateFlowCollection([fixture, fixture], catalog)[1].errors.some(e => e.code === 'duplicate-flow')).toBe(true);
});

test('required fields, version, product, duplicate steps, dependencies and revision are checked', () => {
  const f = base();
  f.productId = 'missing'; f.schemaVersion = 2 as 1;
  f.steps.push({ ...f.steps[0], dependsOn: ['future'] });
  const result = validateFlowDefinition(f, products);
  expect(result.errors.map(e => e.code)).toEqual(expect.arrayContaining(['unsupported-version','invalid-product','duplicate-step','invalid-dependency','stale-revision']));
  const missing = { ...base(), name: '' }; 
  expect(validate(missing).errors.some(e => e.field === 'name')).toBe(true);
});

test('unsupported action, locator, frame, numeric tolerance and JavaScript are rejected', () => {
  const f = base();
  f.steps[0].action = { kind: 'evaluate' as 'click', target: 'javascript:alert(1)', framePath: [''], approvalId: 'approved' };
  f.steps[0].assertions![0].tolerance = -1;
  const codes = validate(f).errors.map(e => e.code);
  expect(codes).toEqual(expect.arrayContaining(['unsupported-action','executable-expression','invalid-frame','invalid-tolerance']));
  const x = base();
  (x.steps[0] as unknown as Record<string, unknown>).script = 'alert(1)';
  expect(validate(x).errors.some(e => e.code === 'unsupported-field')).toBe(true);
});

test('parameters, generators and captures resolve only when defined and ordered', () => {
  const f = base();
  f.parameters = [{ name: 'stockSymbol', type: 'string', purpose: 'configurable', default: 'RELIANCE' }];
  f.generators = [{ name: 'sampleId', type: 'string', kind: 'uuid' }];
  f.steps[0].captures = [{ name: 'displayedSymbol', type: 'text', locator: { target: '#symbol' } }];
  f.steps.push({ id: 'search', name: 'Search stock', risk: 'read-only', action: { kind: 'fill', target: '#search', value: { kind: 'parameter', name: 'stockSymbol' } }, assertions: [
    { kind: 'text', target: '#result', pattern: { kind: 'parameter', name: 'stockSymbol' }, criterion: { source: 'user-defined', verified: true } },
    { kind: 'text', target: '#captured', pattern: { kind: 'captured', name: 'displayedSymbol' }, criterion: { source: 'business-rule', verified: true } },
  ] });
  expect(validate(f).valid).toBe(true);
  f.steps[1].action!.value = { kind: 'parameter', name: 'missing' };
  expect(validate(f).errors.some(e => e.code === 'unknown-parameter')).toBe(true);
  f.steps[1].action!.value = { kind: 'generated', name: 'sampleId' };
  expect(validate(f).valid).toBe(true);
  f.steps[0].assertions![0].pattern = { kind: 'captured', name: 'displayedSymbol' };
  expect(validate(f).errors.some(e => e.code === 'unknown-capture')).toBe(true);
});

test('one stock flow binds different symbols and resolves the same assertion reference', () => {
  const f = base();
  f.parameters = [{ name: 'stockSymbol', type: 'string', purpose: 'configurable', default: 'RELIANCE' }];
  const reference = { kind: 'parameter' as const, name: 'stockSymbol' };
  const first = bindFlowValues(f);
  const second = bindFlowValues(f, { stockSymbol: 'TCS' });
  expect(resolveFlowValue(reference, first)).toBe('RELIANCE');
  expect(resolveFlowValue(reference, second)).toBe('TCS');
  expect(() => bindFlowValues(f, { stockSymbol: 'person@example.com' })).toThrow('Sensitive');
  expect(() => bindFlowValues(f, { stockSymbol: 123 })).toThrow('type');
  expect(() => resolveFlowValue({ kind: 'captured', name: 'notCaptured' }, first)).toThrow('Unresolved');
});

test('sensitive fixed values and self-certified observations are rejected', () => {
  const f = base();
  f.parameters = [{ name: 'otp', type: 'string', purpose: 'configurable', default: 'secret token' }];
  f.steps[0].assertions![0].criterion = { source: 'observed', verified: true };
  const codes = validate(f).errors.map(e => e.code);
  expect(codes).toEqual(expect.arrayContaining(['sensitive-value','observed-unverified']));
});

test('actions need external approval references and cannot self-complete review', () => {
  const f = base();
  f.lifecycle = 'reviewed';
  f.steps[0].action = { kind: 'click', target: '#open', approvalId: 'INVALID ID' };
  f.steps[0].risk = 'state-changing';
  const result = validate(f);
  expect(result.errors.map(e => e.code)).toEqual(expect.arrayContaining(['invalid-approval-ref','review-incomplete']));
  expect(result.warnings.map(e => e.code)).toContain('unsafe-or-unreviewed');
  expect(result.executable).toBe(false);
});

test('converter preserves ordered click/type/frame and original recording', () => {
  const recorded = [
    { name: 'Open search', action: 'click', selector: '#open', timestampMs: 5 },
    { name: 'Type stock symbol', action: 'type', selector: '#stock-search', frame: 'frame-pulse', value: 'RELIANCE', timestampMs: 11, expectedState: { selector: '#result', state: 'visible' } },
  ] as const;
  const original = JSON.stringify(recorded);
  const result = convertRecordingToFlow({ flowId: 'stock-search', productId: 'vest-monitor', mode: 'auth', name: 'Stock search', description: 'Search a stock', recordingId: 'sanitized-1', interactions: recorded as never }, products);
  expect(JSON.stringify(recorded)).toBe(original);
  expect(result.flow.steps.map(s => s.action?.kind)).toEqual(['click','fill']);
  expect(result.flow.steps[1].action?.framePath).toEqual(['iframe#frame-pulse']);
  expect(result.flow.steps[1].action?.value).toEqual({ kind: 'parameter', name: 'stockSymbol' });
  expect(result.flow.parameters[0].default).toBe('RELIANCE');
  expect(result.flow.steps[1].expectedTransition?.[0].criterion).toEqual({ source: 'observed', verified: false });
  expect(result.flow.lifecycle).toBe('draft');
  expect(result.validation.executable).toBe(false);
  expect(result.issues.map(i => i.code)).toContain('missing-acceptance');
  expect(result.flow.provenance?.recordingId).toBe('sanitized-1');
});

test('converter reports unsupported and absent locators without silently dropping steps', () => {
  const interactions = [
    { name: 'Unknown', action: 'press', selector: '#x' },
    { name: 'No locator', action: 'click', selector: '' },
    { name: 'Type email', action: 'type', selector: '#email', value: 'person@example.com' },
  ];
  const result = convertRecordingToFlow({ flowId: 'review', productId: 'vest-fire', mode: 'public', name: 'Review', description: 'Review recorded actions', recordingId: 'r1', interactions }, products);
  expect(result.recordingCount).toBe(3);
  expect(result.flow.steps).toHaveLength(3);
  expect(result.issues.map(i => i.code)).toEqual(expect.arrayContaining(['unsupported-recorded-action','missing-or-sensitive-locator','sensitive-redacted']));
  expect(result.validation.errors.map(i => i.code)).toContain('review-locator');
  expect(JSON.stringify(result)).not.toContain('person@example.com');
  expect(result.flow.parameters[0].default).toBeUndefined();
});

test('panel locator is retained while a PAN field is redacted', () => {
  const result = convertRecordingToFlow({ flowId: 'panel-check', productId: 'vest-fire', mode: 'public', name: 'Panel check', description: 'Local fixture', recordingId: 'r1', interactions: [
    { name: 'Open panel', action: 'click', selector: 'role=button[name="Open panel"]' },
    { name: 'Enter PAN number', action: 'type', selector: '#pan-number', value: 'ABCDE1234F' },
  ] }, products);
  expect(result.flow.steps[0].action?.target).toBe('role=button[name="Open panel"]');
  expect(result.flow.steps[1].action?.target).toBe('[data-review-required]');
  expect(JSON.stringify(result)).not.toContain('ABCDE1234F');
});

test('legacy VestMonitor flow remains executable-format valid, and invalid flow is rejected', () => {
  const legacy = listFlows().find(f => f.id === 'vest-monitor-chat-toggle-v1')! as FlowDefinition;
  expect(validateLegacyFlowForExecution(legacy)).toEqual([]);
  const invalid = structuredClone(legacy);
  invalid.actions[1].checks[0].tolerance = -1;
  expect(validateLegacyFlowForExecution(invalid)).toContain('Step open has an invalid tolerance');
});
