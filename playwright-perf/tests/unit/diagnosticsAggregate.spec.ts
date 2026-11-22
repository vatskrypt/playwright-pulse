import { test, expect } from '@playwright/test';
import { attachValidatedDiagnostics, type DiagnosticsAggregateTarget } from '../../src/diagnosticsAggregate.ts';
import type { DiagnosticsPayload } from '../../src/diagnosticsPublishing.ts';

const it = test;

const payload = (): DiagnosticsPayload => ({ schemaVersion: 1, batchId: 'b1', batchQuality: 'passed', pageId: 'p1', mode: 'public', browser: 'chromium', profileFingerprint: 'fp', measuredAt: '2026-01-01T00:00:00Z', sampleCount: 3, coverageGaps: [], missingDataReasons: [], analysisExclusions: [], findings: [{ id: 'f1', rank: 1, status: 'actionable', metric: 'LCP', culprit: 'hero', confidence: 'high', evidence: [{ observationId: 'o1', batchId: 'b1', pageId: 'p1', mode: 'public', browser: 'chromium', profileFingerprint: 'fp', frameId: 'main', metric: 'LCP' }] }] });
const obs = [{ observationId: 'o1', batchId: 'b1', runId: 'r1', pageId: 'p1', mode: 'public', browser: 'chromium', profileFingerprint: 'fp', frameId: 'main', collector: 'vitalsAttribution', metric: 'LCP' }];
test.describe('aggregate diagnostics adapter', () => {
  it('emits validated findings in the aggregate payload', () => { const target: DiagnosticsAggregateTarget = {}; const result = attachValidatedDiagnostics(target, payload(), obs); expect(result.validation.kind).toBe('valid'); expect(result.target.diagnostics?.findings[0].id).toBe('f1'); });
  it('omits corrupt diagnostics while preserving the metrics target', () => { const p = payload(); p.pageId = 'wrong'; const target: DiagnosticsAggregateTarget = {}; const result = attachValidatedDiagnostics(target, p, obs); expect(result.validation.kind).toBe('invalid-identity'); expect(result.target.diagnostics).toBeUndefined(); });
});
