import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadBrowserRuns, loadLatestA11yResult, loadLatestElementCheckResult, runAggregation } from '../../scripts/aggregate.ts';

test('batch aggregation excludes stale and optional-browser results', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-aggregate-'));
  const oldCwd = process.cwd();
  const oldBatch = process.env.PULSE_BATCH_ID;
  const oldGaps = process.env.PULSE_COVERAGE_GAPS;
  try {
    fs.mkdirSync(path.join(root, 'config'));
    for (const file of ['pages.json', 'settings.json']) fs.copyFileSync(path.join(oldCwd, 'config', file), path.join(root, 'config', file));
    const dir = path.join(root, 'results', 'public', 'vest-call', 'chromium');
    const firefoxDir = path.join(root, 'results', 'public', 'vest-call', 'firefox');
    fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(firefoxDir, { recursive: true });
    const old = { batchId: 'old-batch', timestamp: '2026-01-01T00:00:00Z', metrics: { navigationTiming: {} } };
    const current = { ...old, batchId: 'current-batch', timestamp: '2026-01-02T00:00:00Z' };
    fs.writeFileSync(path.join(dir, 'old.json'), JSON.stringify(old));
    fs.writeFileSync(path.join(dir, 'current.json'), JSON.stringify(current));
    fs.writeFileSync(path.join(firefoxDir, 'current.json'), JSON.stringify(current));
    fs.writeFileSync(path.join(dir, 'a11y-old.json'), JSON.stringify({ batchId: 'old-batch' }));
    fs.writeFileSync(path.join(dir, 'elements-old.json'), JSON.stringify({ batchId: 'old-batch' }));
    process.chdir(root); process.env.PULSE_BATCH_ID = 'current-batch'; process.env.PULSE_COVERAGE_GAPS = 'performance/firefox';
    expect(loadBrowserRuns('vest-call', 'chromium', false, 'public')).toHaveLength(1);
    expect(loadBrowserRuns('vest-call', 'firefox', false, 'public')).toHaveLength(0);
    expect(loadLatestA11yResult('vest-call', 'chromium', 'public')).toBeUndefined();
    expect(loadLatestElementCheckResult('vest-call', 'chromium', 'public')).toBeUndefined();
    // The dashboard emission path is checked with no current raw results, so an old
    // result cannot be mistaken for the new batch's current measurement.
    fs.rmSync(path.join(dir, 'current.json'));
    const report = runAggregation();
    expect(report.generatedAt).toBeTruthy();
    const index = JSON.parse(fs.readFileSync(path.join(root, 'reports', 'dashboard', 'index.json'), 'utf8'));
    expect(index.batchId).toBe('current-batch');
    const page = JSON.parse(fs.readFileSync(path.join(root, 'reports', 'dashboard', 'pages', 'vest-call.json'), 'utf8'));
    expect(page.variants.public.browsers.chromium.vitals.lcp.status).toBe('not_measured');
  } finally {
    process.chdir(oldCwd);
    if (oldBatch === undefined) delete process.env.PULSE_BATCH_ID; else process.env.PULSE_BATCH_ID = oldBatch;
    if (oldGaps === undefined) delete process.env.PULSE_COVERAGE_GAPS; else process.env.PULSE_COVERAGE_GAPS = oldGaps;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
