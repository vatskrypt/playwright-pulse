import { test, expect } from '@playwright/test';
import { validateDiagnostics, type DiagnosticsPayload } from '../../src/diagnosticsPublishing.ts';

const it = test;

const base = (): DiagnosticsPayload => ({ schemaVersion: 1, batchId: 'b1', batchQuality: 'passed', pageId: 'home', mode: 'public', browser: 'chromium', profileFingerprint: 'p1', measuredAt: '2026-01-01T00:00:00Z', sampleCount: 3, coverageGaps: [], missingDataReasons: [], analysisExclusions: [], findings: [{ id: 'f1', rank: 1, status: 'actionable', metric: 'LCP', culprit: 'hero.css', confidence: 'high', evidence: [{ observationId: 'o1', batchId: 'b1', pageId: 'home', mode: 'public', browser: 'chromium', profileFingerprint: 'p1', frameId: 'main', metric: 'LCP' }] }] });
const observations = [{ observationId: 'o1', batchId: 'b1', runId: 'r1', pageId: 'home', mode: 'public', browser: 'chromium', profileFingerprint: 'p1', frameId: 'main', collector: 'vitalsAttribution', metric: 'LCP' }];

test.describe('diagnostics publishing contract', () => {
  it('accepts identity-compatible actionable evidence', () => expect(validateDiagnostics(base(), observations).kind).toBe('valid'));
  it('preserves historical metrics-only payloads', () => { const p = base(); p.findings = []; expect(validateDiagnostics(p).kind).toBe('metrics-only'); });
  it('downgrades category-only, missing, and low-confidence evidence', () => { const p = base(); p.findings[0].confidence = 'low'; p.findings[0].evidence = [{ category: 'waterfall' }]; const r = validateDiagnostics(p); expect(r.kind).toBe('investigation-only'); expect(r.findings[0].status).toBe('needs-investigation'); });
  it('rejects incomplete batches and duplicate identities', () => { const p = base(); p.batchQuality = 'incomplete'; expect(validateDiagnostics(p).kind).toBe('invalid-batch'); p.batchQuality = 'passed'; p.findings.push({ ...p.findings[0] }); expect(validateDiagnostics(p, observations).reasons.join()).toMatch(/duplicate/); });
  it('rejects mismatched evidence identity', () => { const p = base(); p.findings[0].evidence[0].pageId = 'other'; expect(validateDiagnostics(p, observations).kind).toBe('invalid-identity'); });
});
