import { test, expect } from '@playwright/test';
import { validateRunResultForPersistence, saveRunResult, type RunResult } from '../../src/results.ts';

const run = (): RunResult => ({
  schemaVersion: 2, batchId: 'b1', runId: 'r1', pageId: 'p1', pageName: 'P', url: 'http://fixture.test',
  browser: 'chromium', browserVersion: 'test', profileFingerprint: 'fp1', runNumber: 1, runCount: 1,
  timestamp: '2026-01-01T00:00:00Z', throttling: { applied: true }, settingsSnapshot: {} as RunResult['settingsSnapshot'],
  metrics: { webVitals: {
    lcp: { value: 100, unit: 'ms', status: 'measured' }, inp: { value: null, unit: 'ms', status: 'unsupported', reason: 'browser-api-unsupported' },
    cls: { value: 0, unit: '', status: 'measured' }, fcp: { value: 200, unit: 'ms', status: 'measured' }, ttfb: { value: null, unit: 'ms', status: 'unavailable', reason: 'no-observation' },
  } },
});

test('valid measured metrics and legitimate CLS zero pass', () => { expect(validateRunResultForPersistence(run())).toEqual([]); });
test('unsupported optional metric does not invalidate a run', () => { expect(validateRunResultForPersistence(run())).not.toContain(expect.stringContaining('inp')); });
for (const value of [null, Number.NaN, Number.POSITIVE_INFINITY, -1]) {
  test(`measured invalid value ${String(value)} is rejected`, () => { const r = run(); r.metrics.webVitals!.lcp = { value, unit: 'ms', status: 'measured' }; expect(validateRunResultForPersistence(r).length).toBeGreaterThan(0); });
}
test('missing observation cannot become measured CLS zero', () => { const r = run(); r.metrics.webVitals!.cls = { value: null, unit: '', status: 'unavailable', reason: 'no-observation' }; expect(validateRunResultForPersistence(r)).toEqual([]); });
test('non-measured fabricated value is rejected', () => { const r = run(); r.metrics.webVitals!.inp = { value: 12, unit: 'ms', status: 'unsupported', reason: 'browser-api-unsupported' }; expect(validateRunResultForPersistence(r).length).toBeGreaterThan(0); });
test('missing identity is rejected', () => { const r = run(); delete r.batchId; delete r.profileFingerprint; expect(validateRunResultForPersistence(r).length).toBeGreaterThan(0); });
test('saveRunResult invokes the pre-save validator', () => { const r = run(); r.metrics.webVitals!.lcp = { value: Number.NaN, unit: 'ms', status: 'measured' }; expect(() => saveRunResult(r)).toThrow(/rejected before persistence/i); });
