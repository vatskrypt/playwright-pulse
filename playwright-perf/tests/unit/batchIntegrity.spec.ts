import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assessManifest, assertPublishable, collectBatchResults, validateResult, type RunManifest } from '../../src/batchIntegrity.ts';

const step = (category: 'probe' | 'elements' | 'performance' | 'accessibility', expected = 1) => ({ category, projects: ['chromium'], requiredProjects: ['chromium'], projectResults: { chromium: { expected, passed: expected, failed: 0, skipped: 0, interrupted: 0 } }, expected, discovered: expected, passed: expected, failed: 0, skipped: 0, interrupted: 0, exitCode: 0, state: 'passed' as const });
const manifest = (): RunManifest => ({ schemaVersion: 1, batchId: 'batch-fixture', startedAt: '2026-01-01T00:00:00.000Z', endedAt: '2026-01-01T00:01:00.000Z', gitCommit: null, referenceProfile: { project: 'chromium', cpuRate: 4, network: null, cacheMode: 'cold' }, steps: [step('probe'), step('elements'), step('performance'), step('accessibility')], missingResults: [], invalidResults: [], authenticationSkips: 0, aggregationExitCode: 0, validationErrors: [], coverageGaps: [], state: 'passed' });
const result = () => ({ batchId: 'batch-fixture', runId: 'run-1', pageId: 'page-a', url: 'https://example.test/a', browser: 'chromium', runNumber: 1, cacheMode: 'cold', throttling: { applied: true }, metrics: { webVitals: Object.fromEntries(['lcp', 'inp', 'cls', 'fcp', 'ttfb'].map(name => [name, { status: 'measured', value: name === 'cls' ? 0 : 100 }])) } });
const expected = { batchId: 'batch-fixture', pageId: 'page-a', url: 'https://example.test/a', browser: 'chromium', category: 'performance' as const, runNumber: 1 };

test('zero discovery and failed required test reject publication', () => {
  const m = manifest(); m.steps[0].discovered = 0;
  expect(assessManifest(m)).toBe('incomplete');
  m.steps[0].failed = 1; m.steps[0].projectResults.chromium.failed = 1; m.steps[0].exitCode = 1; m.steps[0].state = 'failed';
  expect(assessManifest(m)).toBe('failed');
  m.state = 'failed'; expect(() => assertPublishable(m, { batchId: m.batchId })).toThrow();
});
test('authentication skips preserve publishability when public coverage passes', () => {
  const m = manifest();
  const step = m.steps[1];
  step.expected = 2; step.discovered = 2; step.passed = 1; step.skipped = 1;
  step.projectResults.chromium = { expected: 2, passed: 1, failed: 0, skipped: 1, interrupted: 0, authenticationSkips: 1 };
  step.authenticationSkips = 1;
  step.state = 'passed';
  m.authenticationSkips = 1;
  expect(assessManifest(m)).toBe('passed');
  m.state = 'passed'; expect(() => assertPublishable(m, { batchId: m.batchId })).not.toThrow();
});
test('non-authentication skips remain non-publishable', () => {
  const m = manifest();
  const step = m.steps[1];
  step.expected = 2; step.discovered = 2; step.passed = 1; step.skipped = 1;
  step.projectResults.chromium = { expected: 2, passed: 1, failed: 0, skipped: 1, interrupted: 0, authenticationSkips: 0 };
  step.state = 'skipped';
  expect(assessManifest(m)).toBe('skipped');
});
test('optional Firefox failure is publishable only with an explicit coverage gap', () => {
  const m = manifest();
  const s = m.steps[2];
  s.projects.push('firefox');
  s.projectResults.firefox = { expected: 1, passed: 0, failed: 1, skipped: 0, interrupted: 0 };
  s.expected = 2; s.discovered = 2; s.failed = 1; s.exitCode = 1;
  m.coverageGaps.push('performance/firefox: passed 0/1, failed 1, skipped 0');
  expect(assessManifest(m)).toBe('passed');
  expect(() => assertPublishable(m, { batchId: m.batchId })).not.toThrow();
  m.coverageGaps = [];
  expect(() => assertPublishable(m, { batchId: m.batchId })).toThrow(/Missing coverage gap/);
  m.coverageGaps.push('performance/firefox: passed 0/1, failed 1, skipped 0');
  s.requiredProjects.push('firefox');
  expect(assessManifest(m)).toBe('incomplete');
  expect(() => assertPublishable(m, { batchId: m.batchId })).toThrow();
});
test('missing result is detected', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-batch-'));
  try { const m = manifest(); collectBatchResults(root, m, [{ id: 'page-a', url: expected.url, mode: 'public' }], [{ id: 'page-a', url: expected.url, mode: 'public' }], 1); expect(m.missingResults.length).toBeGreaterThan(0); expect(assessManifest(m)).toBe('incomplete'); }
  finally { fs.rmSync(root, { recursive: true, force: true }); }
});
test('invalid numeric, wrong identity, and wrong profile reject', () => {
  const r = result(); r.metrics.webVitals.lcp.value = Number.NaN;
  expect(validateResult(r, expected)).toContain('invalid lcp value');
  const other = { ...result(), pageId: 'other', browser: 'firefox', throttling: { applied: false } };
  expect(validateResult(other, expected)).toEqual(expect.arrayContaining(['wrong page ID', 'wrong browser project', 'wrong throttling profile']));
  expect(validateResult({ ...result(), url: 'https://example.test/other' }, expected)).toContain('wrong page URL');
  expect(validateResult({ ...result(), evidence: { pageId: 'other', runId: 'run-1' } }, expected)).toContain('evidence identity mismatch');
});
test('duplicate run IDs and missing files are not accepted', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-batch-'));
  try {
    for (const browser of ['chromium', 'firefox']) {
      const dir = path.join(root, 'results', 'public', 'page-a', browser);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'elements-fixture.json'), JSON.stringify({ batchId: 'batch-fixture', runId: 'same-id', page: 'page-a', url: expected.url, browser, status: 'passed' }));
    }
    const m = manifest();
    m.steps[1].projects.push('firefox');
    m.steps[1].projectResults.firefox = { expected: 1, passed: 1, failed: 0, skipped: 0, interrupted: 0 };
    collectBatchResults(root, m, [], [{ id: 'page-a', url: expected.url, mode: 'public' }], 1);
    expect(m.invalidResults.some(e => e.includes('duplicate run ID'))).toBe(true);
    expect(m.missingResults.length).toBeGreaterThan(0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
test('unsupported optional metric is accepted; complete batch can publish', () => {
  const r = result(); r.metrics.webVitals.inp = { status: 'unavailable', value: null as unknown as number };
  expect(validateResult(r, expected)).toEqual([]);
  const m = manifest(); expect(assessManifest(m)).toBe('passed');
  expect(() => assertPublishable(m, { batchId: m.batchId })).not.toThrow();
  expect(() => assertPublishable(m, { batchId: 'stale-batch' })).toThrow();
});
