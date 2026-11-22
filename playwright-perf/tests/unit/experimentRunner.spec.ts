import http from 'node:http';
import { test, expect } from '@playwright/test';
import { installResponseIntervention } from '../../src/experimentRunner.ts';
import { makeExperimentId, persistExperimentArtifact, validatePersistedExperiment, type PersistedExperiment, type ExperimentRunRecord } from '../../src/experiments.ts';
import { compareSavings } from '../../src/savings.ts';
import fs from 'node:fs/promises';
import path from 'node:path';
import { analyzeResults } from '../../scripts/analyze.ts';

test('local response intervention proves interception and preserves functional content', async ({ page }) => {
  const server = http.createServer((req, res) => {
    if (req.url === '/app.js') { res.setHeader('content-type', 'application/javascript'); res.end('window.__fixtureReady = true;'); return; }
    res.setHeader('content-type', 'text/html'); res.end('<!doctype html><script src="/app.js"></script><main id="ready">Fixture</main>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const target = `http://127.0.0.1:${port}/app.js`;
  const state = await installResponseIntervention(page, target, (body) => Buffer.from(`${body.toString()}\nwindow.__intervention = true;`));
  try {
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
    expect(state.matched).toBe(true);
    expect(state.responseChanged).toBe(true);
    await expect(page.locator('#ready')).toBeVisible();
    expect(await page.evaluate(() => Boolean((window as unknown as { __fixtureReady?: boolean }).__fixtureReady))).toBe(true);
    expect(await page.evaluate(() => Boolean((window as unknown as { __intervention?: boolean }).__intervention))).toBe(true);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
});

test('unmatched local intervention is not treated as successful', async ({ page }) => {
  const state = await installResponseIntervention(page, 'http://127.0.0.1:1/never.js', (body) => body);
  expect(state.matched).toBe(false);
  expect(state.responseChanged).toBe(false);
});

test('persists real baseline and intervention measurements from a local fixture', async ({ browser }, testInfo) => {
  const server = http.createServer((_req, res) => { res.setHeader('content-type', 'text/html'); setTimeout(() => res.end('<main id="ready">Fixture</main>'), 15); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); const port = typeof address === 'object' && address ? address.port : 0;
  const url = `http://127.0.0.1:${port}/`;
  const experimentId = makeExperimentId('fixture-fcp', url);
  const records: ExperimentRunRecord[] = [];
  try {
    for (const phase of ['baseline', 'intervention'] as const) {
      const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
      const page = await context.newPage();
      let state = { matched: phase === 'baseline', responseChanged: false };
      if (phase === 'intervention') state = await installResponseIntervention(page, url, async (body) => body);
      await page.goto(url, { waitUntil: 'load' });
      const metric = await page.evaluate(() => performance.getEntriesByType('navigation')[0]?.duration ?? null);
      records.push({ experimentId, phase, runId: `${phase}-1`, profileFingerprint: 'local-chromium-fixture', intercepted: phase === 'intervention' ? state.matched : true, responseChanged: state.responseChanged, functionalValidation: await page.locator('#ready').isVisible() ? 'passed' : 'failed', metricValue: typeof metric === 'number' && Number.isFinite(metric) ? metric : null, errors: [] });
      await context.close();
    }
    const savings = compareSavings({ findingId: 'fixture-fcp', experimentId, metric: 'navigation', unit: 'ms', baseline: records.filter(r => r.phase === 'baseline').map(r => r.metricValue!).filter((v): v is number => v !== null), intervention: records.filter(r => r.phase === 'intervention').map(r => r.metricValue!).filter((v): v is number => v !== null), evidenceRefs: ['fixture:navigation'], method: 'estimate', minSamples: 1 });
    const artifact: PersistedExperiment & { savings: typeof savings } = { schemaVersion: 1, definition: { experimentId, findingId: 'fixture-fcp', pageId: 'fixture', variant: 'public', browser: 'chromium', profileFingerprint: 'local-chromium-fixture', intervention: { type: 'resource-size', target: url, hypothesis: 'local response intervention' }, metric: 'navigation', workload: { seed: 'fixture', viewport: { width: 800, height: 600 }, cacheMode: 'cold' }, iterations: 1, warmupRuns: 0, fixtureOnly: true }, records, status: savings.status === 'simulated' ? 'simulated' : 'inconclusive', createdAt: new Date().toISOString(), savings };
    const output = testInfo.outputPath('experiment-fixture-fcp.json'); await persistExperimentArtifact(output, artifact); const loaded = JSON.parse(await fs.readFile(output, 'utf8'));
    expect(validatePersistedExperiment(loaded)).toBe(true); expect(loaded.records).toHaveLength(2); expect(loaded.savings.evidenceRefs).toContain('fixture:navigation');
  } finally { await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve())); }
});

test('analyzer consumes an isolated persisted experiment artifact', async ({ browser }, testInfo) => {
  const root = testInfo.outputPath('isolated-results');
  const runDir = path.join(root, 'public', 'fixture', 'chromium');
  await fs.mkdir(runDir, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
  const page = await context.newPage();
  const server = http.createServer((_req, res) => { res.setHeader('content-type', 'text/html'); res.end('<main>Fixture</main>'); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); const port = typeof address === 'object' && address ? address.port : 0;
  try {
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
    const nav = await page.evaluate(() => performance.getEntriesByType('navigation')[0]?.duration ?? null);
    const run = {
      schemaVersion: 2,
      batchId: 'batch-fixture',
      runId: 'run-fixture-1',
      pageId: 'fixture',
      mode: 'public',
      pageName: 'Fixture',
      url: `http://127.0.0.1:${port}/`,
      browser: 'chromium',
      browserVersion: 'local',
      profileFingerprint: 'profile-fixture',
      cacheMode: 'cold',
      runNumber: 1,
      runCount: 1,
      timestamp: new Date().toISOString(),
      throttling: { applied: false },
      settingsSnapshot: {},
      metrics: {
        navigationTiming: { totalNavigationTimeMs: { value: nav, unit: 'ms', status: 'measured' } },
        webVitals: {
          lcp: { value: nav, unit: 'ms', status: 'measured' },
          inp: { value: null, unit: 'ms', status: 'unavailable' },
          cls: { value: 0, unit: 'score', status: 'measured' },
          ttfb: { value: nav, unit: 'ms', status: 'measured' },
          fcp: { value: nav, unit: 'ms', status: 'measured' },
        },
      },
    };
    await fs.writeFile(path.join(runDir, 'run.json'), JSON.stringify(run));
    const previousResultsRoot = process.env.PLAYWRIGHT_RESULTS_ROOT;
    process.env.PLAYWRIGHT_RESULTS_ROOT = root;
    try {
      analyzeResults();
    } finally {
      if (previousResultsRoot === undefined) delete process.env.PLAYWRIGHT_RESULTS_ROOT;
      else process.env.PLAYWRIGHT_RESULTS_ROOT = previousResultsRoot;
    }
    expect(await fs.stat(path.join(runDir, 'fixes.json'))).toBeTruthy();
  } finally { await context.close(); await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve())); }
});
