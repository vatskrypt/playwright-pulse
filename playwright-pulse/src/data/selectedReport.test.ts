import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveSelectedReport } from './selectedReport';
import type { MonitorAcceptedReport, MonitorDataset, MonitorPageReport } from '../types/monitor';

const report = (pageId: string, browser: 'chromium' | 'firefox', marker: number): MonitorPageReport => ({
  pageId,
  schemaVersion: 1,
  browsers: { [browser]: { browser, metrics: { FCP: { value: marker, status: 'measured' } } } },
} as unknown as MonitorPageReport);

const reference = (pageId: string, browser: 'chromium' | 'firefox', profileFingerprint: string, batchId: string, measuredAt: string, marker: number, extras: Partial<MonitorAcceptedReport['identity']> = {}): MonitorAcceptedReport => ({
  identity: { pageId, mode: 'public', browser, profileFingerprint, batchId, measuredAt, reportPath: `/data/${batchId}.json`, diagnostics: 'available', ...extras },
  report: report(pageId, browser, marker),
});

const dataset = (): MonitorDataset => ({
  index: { schemaVersion: 2, generatedAt: '2026-01-01T00:00:00.000Z', batchId: 'index', pages: [], browsers: ['chromium', 'firefox'], runsPerPage: 1, notes: [] },
  pages: {},
  history: {},
  acceptedReports: {
    'vest-fire': [
      reference('vest-fire', 'chromium', 'profile-a', 'batch-old', '2026-01-01T00:00:00.000Z', 100, { cacheMode: 'cold', throttling: 'cold' }),
      reference('vest-fire', 'chromium', 'profile-a', 'batch-new', '2026-01-02T00:00:00.000Z', 200, { cacheMode: 'warm', throttling: 'warm' }),
      reference('vest-fire', 'firefox', 'profile-f', 'batch-firefox', '2026-01-03T00:00:00.000Z', 300),
    ],
    'vest-call': [],
  },
});

test('resolves the exact accepted profile and preserves its report identity', () => {
  const result = resolveSelectedReport(dataset(), { pageId: 'vest-fire', mode: 'public', browser: 'chromium', profileFingerprint: 'profile-a', cacheMode: 'cold', throttling: 'cold' });
  assert.equal(result.kind, 'accepted');
  if (result.kind === 'accepted') {
    assert.equal(result.identity.batchId, 'batch-old');
    assert.equal((result.report.browsers?.chromium as { metrics?: { FCP?: { value?: number } } }).metrics?.FCP?.value, 100);
  }
});

test('selects the newest matching accepted report when no profile is specified', () => {
  const result = resolveSelectedReport(dataset(), { pageId: 'vest-fire', mode: 'public', browser: 'chromium' });
  assert.equal(result.kind, 'accepted');
  if (result.kind === 'accepted') assert.equal(result.identity.batchId, 'batch-new');
});

test('selects an explicit batch and rejects an out-of-range batch', () => {
  const selected = resolveSelectedReport(dataset(), { pageId: 'vest-fire', mode: 'public', browser: 'chromium', batchId: 'batch-old' });
  assert.equal(selected.kind, 'accepted');
  if (selected.kind === 'accepted') assert.equal(selected.identity.batchId, 'batch-old');
  assert.equal(resolveSelectedReport(dataset(), { pageId: 'vest-fire', mode: 'public', browser: 'chromium', batchId: 'unknown' }).kind, 'unavailable');
});

test('rejects mismatched identity instead of falling back to another report', () => {
  for (const request of [
    { browser: 'chromium' as const, profileFingerprint: 'missing' },
    { browser: 'webkit' as const },
    { browser: 'chromium' as const, batchId: 'foreign-batch' },
    { browser: 'chromium' as const, cacheMode: 'cold' as const, throttling: 'wrong' },
  ]) {
    const result = resolveSelectedReport(dataset(), { pageId: 'vest-fire', mode: 'public', ...request });
    assert.equal(result.kind, 'unavailable');
  }
});

test('empty accepted collection is an explicit unavailable state', () => {
  assert.equal(resolveSelectedReport(dataset(), { pageId: 'vest-call', mode: 'public', browser: 'chromium' }).kind, 'unavailable');
});

test('legacy pages remain readable only when no accepted collection exists', () => {
  const legacy = dataset();
  legacy.acceptedReports = undefined;
  legacy.pages['vest-fire'] = report('vest-fire', 'chromium', 42);
  const result = resolveSelectedReport(legacy, { pageId: 'vest-fire', mode: 'public', browser: 'chromium' });
  assert.equal(result.kind, 'legacy');
});
