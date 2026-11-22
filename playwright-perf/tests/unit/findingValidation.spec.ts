import { test, expect } from '@playwright/test';
import { validateFinding } from '../../src/analysis/findingValidation.ts';
import type { Fix } from '../../src/analysis/buildFixes.ts';
const base: Fix = { id: 'x', category: 'network', title: 'Investigate request', metric: 'LCP', culprit: { kind: 'request', label: 'app.js', url: 'https://example.test/app.js' }, frequency: { present: 2, total: 2 }, why: 'Observed request timing.', how: 'Compare timing in DevTools.', saving: { ms: 0, low: 0, high: 0, method: 'estimate' }, effort: 'medium', evidenceRef: 'batch=b;run=r;page=p;frame=main', status: 'needs-investigation' };
test('valid traceable finding passes validation', () => expect(validateFinding(base)).toEqual([]));
test('actionable finding without evidence is rejected', () => expect(validateFinding({ ...base, evidenceRef: undefined, status: 'actionable' })).toContain('missing evidence reference'));
test('unsupported certainty language is rejected', () => expect(validateFinding({ ...base, title: 'Guaranteed improvement' })).toContain('unsupported certainty or savings language'));
test('low-confidence finding cannot be actionable', () => expect(validateFinding({ ...base, status: 'actionable', attribution: { confidence: 'low', basis: 'overlap', limitations: [] } })).toContain('low-confidence finding cannot be actionable'));
