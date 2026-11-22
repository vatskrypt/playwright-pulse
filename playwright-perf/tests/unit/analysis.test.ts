import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateRuns, summarizeNumbers } from '../../src/analysis/aggregate.ts';
import { buildFixes, type ReplayResult } from '../../src/analysis/buildFixes.ts';
import { compareToBaseline } from '../../src/analysis/verify.ts';
import { buildObservationIndex } from '../../src/analysis/observationIndex.ts';
import type { RunResult } from '../../src/results.ts';

function makeFixtureRun(overrides: Partial<RunResult> = {}): RunResult {
  return {
    schemaVersion: 2,
    pageId: 'vest-call',
    pageName: 'VestCall',
    url: 'https://vestmind.in/stock-intel',
    browser: 'chromium',
    batchId: 'batch-fixture',
    mode: 'public',
    profileFingerprint: 'profile-fixture',
    cacheMode: 'cold',
    browserVersion: '130.0',
    runNumber: 1,
    runCount: 3,
    timestamp: '2026-11-18T10:00:00.000Z',
    throttling: { applied: true },
    settingsSnapshot: {} as any,
    metrics: {
      navigationTiming: {
        totalNavigationTimeMs: { value: 1550, unit: 'ms', status: 'measured' },
      } as any,
      webVitals: {
        lcp: { value: 1550, unit: 'ms', status: 'measured' },
        inp: { value: 256, unit: 'ms', status: 'measured' },
        cls: { value: 0.019, unit: 'score', status: 'measured' },
        ttfb: { value: 644, unit: 'ms', status: 'measured' },
        fcp: { value: 1550, unit: 'ms', status: 'measured' },
      } as any,
      networkFootprint: {
        totalWeightBytes: { value: 480000, unit: 'bytes', status: 'measured' },
      } as any,
      runtimeHealth: {} as any,
    },
    evidence: {
      meta: { throttling: { cpuRate: 4, network: {} } },
      vitalsAttribution: {
        lcp: {
          element: 'main > h1.hero',
          url: null,
          size: 12000,
          timeToFirstByte: 644,
          resourceLoadDelay: null,
          resourceLoadDuration: null,
          elementRenderDelay: 906,
        },
        inp: {
          interactionTarget: 'button#add-watchlist',
          interactionType: 'click',
          interactionName: 'add-watchlist',
          inputDelay: 12,
          processingDuration: 190,
          presentationDelay: 54,
          longAnimationFrameCount: 1,
        },
        cls: { largestShiftTarget: null, shifts: [] },
      },
      loaf: {
        frames: [
          {
            duration: 120,
            blockingDuration: 56,
            renderStart: 100,
            styleAndLayoutStart: 80,
            scripts: [
              {
                sourceURL: 'https://vestmind.in/assets/stock-intel.js',
                sourceFunctionName: 'Response.json.then',
                sourceCharPosition: 42,
                invoker: 'fetch',
                invokerType: 'promise-resolve',
                duration: 110,
                forcedStyleAndLayoutDuration: 51,
              },
            ],
          },
        ],
      },
      resources: {
        renderBlocking: [
          {
            url: 'https://vestmind.in/css/sign-in-modal.css',
            initiatorType: 'link',
            transferSize: 1100,
            durationMs: 193,
            responseEnd: 900,
          },
          {
            url: 'https://vestmind.in/css/tokens.css',
            initiatorType: 'link',
            transferSize: 2000,
            durationMs: 150,
            responseEnd: 850,
          },
        ],
        blockedUntil: 900,
        uncompressed: [],
        weakCache: [],
        hosts: [
          {
            origin: 'https://vestmind.in',
            dnsMs: 20,
            tcpMs: 191,
            tlsMs: 207,
            protocol: 'h2',
            requestCount: 12,
            hasPreconnect: false,
          },
        ],
        document: {
          url: 'https://vestmind.in/stock-intel',
          waitMs: 193,
          downloadMs: 191,
          transferSize: 10900,
          serverTiming: [],
        },
        heaviest: [],
      },
      cssCoverage: { entries: [] },
      domStats: { nodeCount: 800, maxDepth: 14, maxChildren: 12, largestSubtrees: [] },
      fonts: { fonts: [] },
      mainThread: {
        scriptDurationMs: 200,
        layoutDurationMs: 50,
        recalcStyleDurationMs: 30,
        taskDurationMs: 320,
      },
    },
    ...overrides,
  };
}

test('statistical summaries include deterministic spread, sample and conservative confidence metadata', () => {
  const summary = summarizeNumbers([1, 2, 3, 4, 5]);
  assert.equal(summary.median, 3);
  assert.equal(summary.p25, 2);
  assert.equal(summary.p75, 4);
  assert.equal(summary.iqr, 2);
  assert.equal(summary.sampleCount, 5);
  assert.equal(summary.confidence, 'moderate');
  assert.equal(summary.outlierCount, 0);
});

test('non-measured and infinite values are excluded without converting to zero', () => {
  const summary = summarizeNumbers([0, null, undefined, Number.POSITIVE_INFINITY]);
  assert.equal(summary.median, 0);
  assert.equal(summary.sampleCount, 1);
  assert.equal(summary.confidence, 'insufficient-data');
});

test('aggregateRuns computes medians and culprit frequencies', () => {
  const runs = [makeFixtureRun({ runNumber: 1 }), makeFixtureRun({ runNumber: 2 }), makeFixtureRun({ runNumber: 3 })];
  const agg = aggregateRuns(runs);

  assert.equal(agg.runCount, 3);
  assert.equal(agg.vitals.inp.median, 256);
  assert.equal(agg.culprits.inpTarget?.frequency.present, 3);
  assert.equal(agg.culprits.renderBlockingCss.length, 2);
});

test('buildFixes ranks top 5, names specific culprits, and caps overlapping CSS group savings', () => {
  const runs = [makeFixtureRun()];
  const agg = aggregateRuns(runs);
  const report = buildFixes(agg, [], buildObservationIndex(runs));

  assert.equal(report.topFive.length, 5);
  assert.ok(report.topFive[0].culprit.label.includes('stock-intel.js'));
  assert.ok(report.pageSummary.totalSavingMs <= (agg.vitals.navTotal.median ?? 3000));

  // Verify overlapping blocking-css group is not double-counted
  const cssFixes = report.topFive.filter((f) => f.group === 'blocking-css');
  assert.equal(cssFixes.length, 2);
  const sumAllTop5 = report.topFive.reduce((s, f) => s + f.saving.ms, 0);
  assert.ok(report.pageSummary.totalSavingMs < sumAllTop5);
});

test('buildFixes uses ReplayResult when confidence is not low', () => {
  const runs = [makeFixtureRun()];
  const agg = aggregateRuns(runs);
  const replay: ReplayResult[] = [
    {
      fixKey: 'render-blocking:https://vestmind.in/css/sign-in-modal.css',
      metric: 'FCP',
      baselineMedianMs: 1550,
      variantMedianMs: 1320,
      savingMs: 230,
      lowMs: 180,
      highMs: 280,
      runs: 7,
      confidence: 'high',
    },
  ];
  const report = buildFixes(agg, replay, buildObservationIndex(runs));
  const cssFix = report.topFive.find((f) => f.id === replay[0].fixKey);
  assert.equal(cssFix?.saving.method, 'measured');
  assert.equal(cssFix?.saving.ms, 230);
});

test('compareToBaseline detects fixed and improved items', () => {
  const runs = [makeFixtureRun()];
  const agg = aggregateRuns(runs);
  const report = buildFixes(agg, [], buildObservationIndex(runs));
  const baseline = [
    {
      fixId: 'old-resolved-fix',
      culpritLabel: 'old.css',
      metric: 'FCP' as const,
      metricValueMs: 1800,
      timestamp: '2026-11-17T00:00:00.000Z',
    },
    {
      fixId: report.topFive[0].id,
      culpritLabel: report.topFive[0].culprit.label,
      metric: 'INP' as const,
      metricValueMs: 320,
      timestamp: '2026-11-17T00:00:00.000Z',
    },
  ];
  const cmp = compareToBaseline(baseline, report.topFive, { FCP: 1550, INP: 256 });
  assert.equal(cmp[0].status, 'fixed');
  assert.equal(cmp[0].deltaMs, 250);
  assert.equal(cmp[1].status, 'improved');
  assert.equal(cmp[1].deltaMs, 64);
});
