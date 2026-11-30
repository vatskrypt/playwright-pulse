import { test, expect } from '@playwright/test';
import { createJourneyApproval, journeyApprovalIssues, isMutationPermitted, validateApprovedMutation } from '../../src/journeyApproval.ts';
import { flowRevision } from '../../src/flowValidation.ts';
import type { FlowDefinitionV1 } from '../../src/flowSchema.ts';

const flow = (): FlowDefinitionV1 => {
  const definition: FlowDefinitionV1 = { schemaVersion: 1, id: 'amount-journey', revision: '', productId: 'vest-studio', name: 'Amount journey', description: '', mode: 'auth', source: 'manual', lifecycle: 'reviewed', parameters: [{ name: 'amount', type: 'string', purpose: 'configurable', default: '12000' }], generators: [], steps: [
    { id: 'amount', name: 'Enter amount', risk: 'read-only', action: { kind: 'fill', target: '#amount', value: { kind: 'parameter', name: 'amount' } }, expectedTransition: [{ kind: 'visible', target: '#amount', criterion: { source: 'user-defined', verified: true } }] },
    { id: 'next', name: 'Next', risk: 'read-only', action: { kind: 'click', target: '#next' }, expectedTransition: [{ kind: 'visible', target: '#review', criterion: { source: 'user-defined', verified: true } }] },
  ] };
  definition.revision = flowRevision(definition);
  return definition;
};

test('approved journey permits only bounded values and exact revision and target', () => {
  const definition = flow();
  const approval = createJourneyApproval(definition, 'Tester', 'https://vestmind.in/studio', '.auth/vest.json', [{ stepId: 'amount', target: '#amount', allowedType: 'numeric', minValue: 1000, maxValue: 500000 }]);
  expect(journeyApprovalIssues(definition, approval, 'production', approval.targetUrl, approval.account, { amount: '12000' })).toEqual([]);
  expect(journeyApprovalIssues(definition, approval, 'production', approval.targetUrl, approval.account, { amount: '600000' })).toContain('amount: input is outside approved numeric range');
  expect(journeyApprovalIssues({ ...definition, steps: [...definition.steps].reverse() }, approval, 'production', approval.targetUrl, approval.account)).toContain('Journey definition changed since approval');
  expect(journeyApprovalIssues(definition, approval, 'production', 'https://vestmind.in/other', approval.account)).toContain('Journey target or account differs from approval');
});

test('credential and destructive actions cannot be approved as a journey', () => {
  const definition = flow();
  definition.steps[0].action!.target = 'input[type="password"]';
  definition.revision = flowRevision(definition);
  expect(() => createJourneyApproval(definition, 'Tester', 'https://vestmind.in/studio', '.auth/vest.json', [{ stepId: 'amount', target: 'input[type="password"]', allowedType: 'enum', allowedValues: ['x'] }])).toThrow();
});

test('approved mutating requests allowlist permits matching scoped mutations and blocks unapproved/prohibited ones', () => {
  const boundary = 'https://vestmind.in/studio';
  const allowed = [
    { method: 'POST' as const, pathPattern: '/api/blueprint/**', maxCount: 2, purpose: 'Save blueprint' },
    { method: 'PUT' as const, pathPattern: '/api/v1/profile/preferences', purpose: 'Update preferences' }
  ];

  // 1. Valid matching POST within count
  const counts = new Map<string, number>();
  const res1 = isMutationPermitted('POST', 'https://vestmind.in/api/blueprint/update', boundary, allowed, counts);
  expect(res1.permitted).toBe(true);
  expect(counts.get('POST:/api/blueprint/**')).toBe(1);

  // 2. Second matching POST (within maxCount 2)
  const res2 = isMutationPermitted('POST', 'https://vestmind.in/api/blueprint/submit', boundary, allowed, counts);
  expect(res2.permitted).toBe(true);
  expect(counts.get('POST:/api/blueprint/**')).toBe(2);

  // 3. Third POST exceeds maxCount 2
  const res3 = isMutationPermitted('POST', 'https://vestmind.in/api/blueprint/submit', boundary, allowed, counts);
  expect(res3.permitted).toBe(false);
  expect(res3.reason).toContain('exceeded allowed count');

  // 4. Unapproved endpoint
  const res4 = isMutationPermitted('POST', 'https://vestmind.in/api/unknown', boundary, allowed, counts);
  expect(res4.permitted).toBe(false);
  expect(res4.reason).toContain('No matching allowed mutation found');

  // 5. Prohibited endpoint (e.g., checkout/transfer/trade/pay) fails closed even if matched
  const res5 = isMutationPermitted('POST', 'https://vestmind.in/api/blueprint/transfer', boundary, allowed, counts);
  expect(res5.permitted).toBe(false);
  expect(res5.reason).toContain('prohibited sensitive operation pattern');

  // 6. Non-mutating methods are always permitted
  expect(isMutationPermitted('GET', 'https://vestmind.in/api/data', boundary, allowed).permitted).toBe(true);

  // 7. validateApprovedMutation prevents registering prohibited mutations
  expect(() => validateApprovedMutation({ method: 'POST', pathPattern: '/api/v1/orders/trade' })).toThrow();
});
