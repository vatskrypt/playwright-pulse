import test from 'node:test';
import assert from 'node:assert/strict';
import { getInsights, filterMeaningfulFixFirst } from './index';
import type { MonitorBrowserPageReport, MonitorHistoryPoint, MonitorMetric } from '../types/monitor';

function m(median: number | null, status: 'measured' | 'unavailable' | 'not_measured' = 'measured', n = 2, unit = 'ms'): MonitorMetric {
  return { unit, status, median, min: median, max: median, n };
}

function buildRealScenarioReport(): MonitorBrowserPageReport {
  return {
    browser: 'chromium',
    browserVersion: '130.0.0.0',
    throttling: { applied: true },
    runCount: 2,
    lastRunAt: '2026-11-17T10:00:00Z',
    warmCache: false,
    vitals: {
      lcp: m(1490, 'measured', 2),
      inp: m(224, 'measured', 2),
      cls: m(0.019, 'measured', 2, 'score'),
      fcp: m(1490, 'measured', 2),
      ttfb: m(590, 'measured', 2),
    },
    navigation: {
      total: m(1670),
      prefetchQueue: m(0),
      prefetchQueuePct: m(0, 'measured', 2, '%'),
      redirect: m(0),
      redirectPct: m(0, 'measured', 2, '%'),
      dns: m(7),
      dnsPct: m(0.4, 'measured', 2, '%'),
      tcpConnect: m(187.85),
      tcpConnectPct: m(11.2, 'measured', 2, '%'),
      tls: m(202.1),
      tlsPct: m(12.1, 'measured', 2, '%'),
      serverWait: m(192.75),
      serverWaitPct: m(11.5, 'measured', 2, '%'),
      contentDownload: m(185.8),
      contentDownloadPct: m(11.1, 'measured', 2, '%'),
      domProcessing: m(894.2),
      domProcessingPct: m(53.6, 'measured', 2, '%'),
      loadEvent: m(0.15),
      loadEventPct: m(0.01, 'measured', 2, '%'),
      ttfb: m(590),
      domInteractive: m(1400),
      domContentLoaded: m(1450),
      firstPaint: m(1490),
      layoutAndPaint: m(0),
      cdpLayoutDuration: m(12),
    },
    footprint: {
      status: 'measured',
      weight: m(469.7 * 1024, 'measured', 2, 'bytes'),
      requests: m(41, 'measured', 2, 'count'),
      jsBytes: m(200 * 1024, 'measured', 2, 'bytes'),
      jsPctOfTransfer: m(42.5, 'measured', 2, '%'),
      imagesBytes: m(50 * 1024, 'measured', 2, 'bytes'),
      imagesPctOfTransfer: m(10.6, 'measured', 2, '%'),
      cssFontBytes: m(80 * 1024, 'measured', 2, 'bytes'),
      cssFontPctOfTransfer: m(17.0, 'measured', 2, '%'),
      statusDistribution: { '2xx': 41, '3xx': 0, '4xx': 0, '5xx': 0 },
      slowRequests: [],
      resourceWaterfall: Array.from({ length: 14 }, (_, i) => ({
        url: i < 4 ? `https://vestmind.in/assets/style-${i}.css` : `https://vestmind.in/assets/chunk-${i}.js`,
        resourceType: i < 4 ? 'stylesheet' : 'script',
        status: 200,
        startOffsetMs: 100 + i * 50,
        durationMs: i === 13 ? 1599 - (100 + 13 * 50) : 120,
        transferSizeBytes: i < 4 ? 12 * 1024 : 30 * 1024,
        renderBlockingCandidate: true,
      })),
      mainThreadDiagnostics: {
        longTaskTotalMs: 900,
        longTaskCount: 5,
        scriptEvaluationMs: 500,
        styleLayoutMs: 120,
        parseResidualMs: 280,
        loafSupported: true,
        loafFrames: [
          {
            startTime: 1200,
            duration: 116,
            blockingDuration: 44,
            scripts: [
              {
                invoker: 'Promise.then',
                sourceUrl: 'https://vestmind.in/assets/stock-intel.js',
                sourceFunctionName: 'Response.json.then',
                duration: 95,
                forcedStyleAndLayoutDuration: 56,
              },
            ],
          },
          {
            startTime: 1400,
            duration: 776,
            blockingDuration: 30,
            scripts: [
              {
                invoker: 'event-listener',
                sourceUrl: 'https://vestmind.in/assets/app.js',
                sourceFunctionName: 'renderList',
                duration: 400,
                forcedStyleAndLayoutDuration: 37,
              },
            ],
          },
          {
            startTime: 2000,
            duration: 99,
            blockingDuration: 20,
            scripts: [{ invoker: 'onclick', sourceUrl: 'inline', sourceFunctionName: '', duration: 80, forcedStyleAndLayoutDuration: 0 }],
          },
          {
            startTime: 2200,
            duration: 73,
            blockingDuration: 15,
            scripts: [{ invoker: 'onclick', sourceUrl: 'inline', sourceFunctionName: '', duration: 60, forcedStyleAndLayoutDuration: 0 }],
          },
          {
            startTime: 2400,
            duration: 76,
            blockingDuration: 18,
            scripts: [{ invoker: 'onclick', sourceUrl: 'inline', sourceFunctionName: '', duration: 65, forcedStyleAndLayoutDuration: 0 }],
          },
        ],
      },
    },
    runtime: { status: 'measured', errors: [], api: { n: 5, avgMs: 120, p95Ms: 200, p99Ms: 220, errorRate: 0, p95LowConfidence: true, p99LowConfidence: true } },
    accessibility: { status: 'measured', bySeverity: { critical: 0, serious: 0, moderate: 0, minor: 0 }, violations: [] },
    elements: { status: 'passed', missing: [], total: 106, passed: 106, failed: 0 },
  };
}

test('real scenario produces expected insights', () => {
  const report = buildRealScenarioReport();
  const history: MonitorHistoryPoint[] = [
    { batchId: 'b1', timestamp: '2026-11-15T10:00:00Z', browser: 'chromium', metrics: { inp: 160 } },
    { batchId: 'b2', timestamp: '2026-11-16T10:00:00Z', browser: 'chromium', metrics: { inp: 190 } },
    { batchId: 'b3', timestamp: '2026-11-17T10:00:00Z', browser: 'chromium', metrics: { inp: 224 } },
  ];

  const insights = getInsights(report, history);
  const byId = new Map(insights.map((i) => [i.id, i]));

  // INP over budget with stock-intel.js named
  const inp = byId.get('inp-over-budget');
  assert.ok(inp, 'Expected inp-over-budget insight');
  assert.match(inp.evidence, /stock-intel\.js/);
  assert.equal(inp.confidence, 'low');

  // INP regressing
  assert.ok(byId.get('inp-regressing'), 'Expected inp-regressing insight');

  // DOM processing bottleneck
  const dom = byId.get('nav-bottleneck-domProcessing');
  assert.ok(dom, 'Expected nav-bottleneck-domProcessing insight');
  assert.match(dom.evidence, /53\.5%/);

  // Render-blocking warning
  const rb = byId.get('waterfall-render-blocking-high');
  assert.ok(rb, 'Expected waterfall-render-blocking-high insight');
  assert.equal(rb.severity, 'warning');

  // FCP ≈ LCP info
  const fcpLcp = byId.get('fcp-equals-lcp');
  assert.ok(fcpLcp, 'Expected fcp-equals-lcp insight');
  assert.equal(fcpLcp.severity, 'info');

  // Low-n info
  const lowN = byId.get('meta-low-sample-size');
  assert.ok(lowN, 'Expected meta-low-sample-size insight');
  assert.equal(lowN.severity, 'info');

  // LoAF forced layout & anonymous inline handlers
  assert.ok(byId.get('loaf-forced-layout'), 'Expected loaf-forced-layout insight');
  assert.ok(byId.get('loaf-anonymous-inline-handlers'), 'Expected loaf-anonymous-inline-handlers insight');

  // Zero issues -> no issue insights
  assert.equal(insights.filter((i) => i.section === 'issues').length, 0);
});

test('filterMeaningfulFixFirst filters out near-zero items (< 20ms)', () => {
  const filtered = filterMeaningfulFixFirst([
    { url: 'a.js', impactMs: 187 },
    { url: 'b.js', impactMs: 0 },
    { url: 'c.js', impactMs: 0 },
  ]);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].url, 'a.js');
});

test('missing or unmeasured data returns no insights and never throws', () => {
  const emptyReport: MonitorBrowserPageReport = {
    browser: 'firefox',
    browserVersion: '132.0',
    throttling: { applied: false },
    runCount: 5,
    lastRunAt: null,
    warmCache: false,
    vitals: {
      lcp: m(null, 'unavailable', 5),
      inp: m(null, 'not_measured', 5),
      cls: m(null, 'unavailable', 5, 'score'),
      fcp: m(null, 'unavailable', 5),
      ttfb: m(null, 'unavailable', 5),
    },
    navigation: {
      total: m(null, 'unavailable', 5),
      prefetchQueue: m(null, 'unavailable', 5),
      prefetchQueuePct: m(null, 'unavailable', 5, '%'),
      redirect: m(null, 'unavailable', 5),
      redirectPct: m(null, 'unavailable', 5, '%'),
      dns: m(null, 'unavailable', 5),
      dnsPct: m(null, 'unavailable', 5, '%'),
      tcpConnect: m(null, 'unavailable', 5),
      tcpConnectPct: m(null, 'unavailable', 5, '%'),
      tls: m(null, 'unavailable', 5),
      tlsPct: m(null, 'unavailable', 5, '%'),
      serverWait: m(null, 'unavailable', 5),
      serverWaitPct: m(null, 'unavailable', 5, '%'),
      contentDownload: m(null, 'unavailable', 5),
      contentDownloadPct: m(null, 'unavailable', 5, '%'),
      domProcessing: m(null, 'unavailable', 5),
      domProcessingPct: m(null, 'unavailable', 5, '%'),
      loadEvent: m(null, 'unavailable', 5),
      loadEventPct: m(null, 'unavailable', 5, '%'),
      ttfb: m(null, 'unavailable', 5),
      domInteractive: m(null, 'unavailable', 5),
      firstPaint: m(null, 'unavailable', 5),
      layoutAndPaint: m(null, 'unavailable', 5),
      cdpLayoutDuration: m(null, 'unavailable', 5),
    },
    footprint: {
      status: 'unavailable',
      weight: m(null, 'unavailable', 5, 'bytes'),
      requests: m(null, 'unavailable', 5, 'count'),
      jsBytes: m(null, 'unavailable', 5, 'bytes'),
      jsPctOfTransfer: m(null, 'unavailable', 5, '%'),
      imagesBytes: m(null, 'unavailable', 5, 'bytes'),
      imagesPctOfTransfer: m(null, 'unavailable', 5, '%'),
      cssFontBytes: m(null, 'unavailable', 5, 'bytes'),
      cssFontPctOfTransfer: m(null, 'unavailable', 5, '%'),
      statusDistribution: { '2xx': null, '3xx': null, '4xx': null, '5xx': null },
      slowRequests: [],
    },
    runtime: { status: 'unavailable', errors: [], api: { n: 0, avgMs: null, p95Ms: null, p99Ms: null, errorRate: null, p95LowConfidence: true, p99LowConfidence: true } },
    accessibility: { status: 'unavailable', bySeverity: { critical: null, serious: null, moderate: null, minor: null }, violations: [] },
    elements: { status: 'not_measured', missing: [] },
  };

  assert.deepEqual(getInsights(emptyReport), []);
  assert.deepEqual(getInsights(null), []);
});

test('throwing rule does not break getInsights and sorting order is critical > warning > info then impactMs desc', () => {
  const report = buildRealScenarioReport();
  const insights = getInsights(report, undefined, undefined, [
    () => {
      throw new Error('boom');
    },
    () => ({
      id: 'test-critical-high',
      section: 'vitals',
      severity: 'critical',
      title: 'Critical high impact',
      evidence: 'x',
      why: 'y',
      fix: ['z'],
      impactMs: 500,
      confidence: 'high',
    }),
  ]);

  assert.equal(insights[0].id, 'test-critical-high');
  const order = { critical: 0, warning: 1, info: 2 };
  for (let i = 1; i < insights.length; i++) {
    const prev = insights[i - 1];
    const curr = insights[i];
    assert.ok(order[prev.severity] <= order[curr.severity], 'Expected severity descending');
    if (prev.severity === curr.severity) {
      assert.ok((prev.impactMs ?? -1) >= (curr.impactMs ?? -1), 'Expected impactMs descending within same severity');
    }
  }
});

test('contention rule fires on 8 small scripts, 22.7KB non-blocking script does not fire large-slow-js, and chronic-failure + median work', () => {
  const report = buildRealScenarioReport();
  report.footprint.resourceWaterfall = [
    ...Array.from({ length: 8 }, (_, i) => ({
      url: `https://vestmind.in/assets/small-${i}.js`,
      resourceType: 'script',
      status: 200,
      startOffsetMs: 100,
      durationMs: 235 + (i % 3),
      transferSizeBytes: 3 * 1024,
      renderBlockingCandidate: false,
    })),
    {
      url: 'https://vestmind.in/assets/primary-menu.js',
      resourceType: 'script',
      status: 200,
      startOffsetMs: 100,
      durationMs: 448,
      transferSizeBytes: 22.7 * 1024,
      renderBlockingCandidate: false,
    },
  ];

  const history: MonitorHistoryPoint[] = [312, 280, 408, 240, 288, 536].map((inp, idx) => ({
    batchId: `b${idx}`,
    timestamp: `2026-11-1${idx}T10:00:00Z`,
    browser: 'chromium',
    metrics: { inp },
  }));

  const insights = getInsights(report, history);
  const byId = new Map(insights.map((i) => [i.id, i]));

  assert.ok(byId.get('waterfall-script-contention'), 'Expected waterfall-script-contention');
  assert.equal(byId.get('waterfall-large-slow-js'), undefined, '22.7KB non-blocking script must NOT fire large-slow-js');
  assert.ok(byId.get('inp-chronic-failure'), 'Expected inp-chronic-failure');
  const reg = byId.get('inp-regressing');
  assert.ok(reg, 'Expected inp-regressing');
  assert.match(reg.evidence, /prior median 288ms/);
});
