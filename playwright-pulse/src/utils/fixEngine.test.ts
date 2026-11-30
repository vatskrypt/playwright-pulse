import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BANNED_STRINGS,
  buildFixesForPage,
  formatAiPrompt,
  validateFixCompleteness,
} from './fixEngine.ts';
import type { MonitorBrowserPageReport } from '../types/monitor.ts';
import type { Insight } from '../insights/types.ts';

function makeBrowserReport(overrides: Partial<MonitorBrowserPageReport> = {}): MonitorBrowserPageReport {
  const navMetric = { status: 'measured' as const, median: 0, min: 0, max: 0, unit: 'ms' };
  const base: MonitorBrowserPageReport = {
    browser: 'chromium',
    browserVersion: '130.0',
    runCount: 5,
    lastRunAt: '2026-11-18T10:00:00.000Z',
    warmCache: false,
    throttling: { applied: true },
    vitals: {
      lcp: { status: 'measured', median: 1550, min: 1400, max: 1700, unit: 'ms' },
      inp: { status: 'measured', median: 784, min: 650, max: 900, unit: 'ms' },
      cls: { status: 'measured', median: 0.019, min: 0.01, max: 0.03, unit: 'score' },
      ttfb: { status: 'measured', median: 644, min: 500, max: 800, unit: 'ms' },
      fcp: { status: 'measured', median: 1550, min: 1400, max: 1700, unit: 'ms' },
    },
    navigation: {
      total: { ...navMetric, median: 1550 }, prefetchQueue: navMetric, prefetchQueuePct: { ...navMetric, unit: '%' },
      redirect: navMetric, redirectPct: { ...navMetric, unit: '%' }, dns: { ...navMetric, median: 20 }, dnsPct: { ...navMetric, unit: '%' },
      tcpConnect: { ...navMetric, median: 191 }, tcpConnectPct: { ...navMetric, unit: '%' }, tls: { ...navMetric, median: 207 }, tlsPct: { ...navMetric, unit: '%' },
      serverWait: { ...navMetric, median: 193 }, serverWaitPct: { ...navMetric, unit: '%' }, contentDownload: navMetric, contentDownloadPct: { ...navMetric, unit: '%' },
      domProcessing: navMetric, domProcessingPct: { ...navMetric, unit: '%' }, loadEvent: navMetric, loadEventPct: { ...navMetric, unit: '%' },
      ttfb: navMetric, domInteractive: navMetric, firstPaint: navMetric, layoutAndPaint: navMetric, cdpLayoutDuration: navMetric,
    },
    footprint: {
      weight: { status: 'measured', median: 480000, min: 450000, max: 500000, unit: 'bytes' },
      requests: { status: 'measured', median: 42, min: 40, max: 44, unit: 'count' },
      slowRequests: [],
      statusCodes: {},
      mainThreadDiagnostics: {
      loafSupported: true,
      longTaskTotalMs: 452,
      longTaskCount: 1,
      scriptEvaluationMs: 410,
      styleLayoutMs: 51,
      parseResidualMs: null,
      loafFrames: [
        {
          startTime: 1000,
          duration: 452,
          blockingDuration: 402,
          scripts: [
            {
              sourceUrl: 'https://vestmind.in/assets/stock-intel.js',
              sourceFunctionName: 'Response.json.then',
              invoker: 'fetch',
              duration: 410,
              forcedStyleAndLayoutDuration: 51,
            },
          ],
        },
      ],
      },
    } as any,
    elements: { status: 'passed', passed: [], missing: [] } as any,
    runtime: { errors: [], api: { n: 0, avgMs: null, p95Ms: null, p99Ms: null, errorRate: null, p95LowConfidence: true, p99LowConfidence: true } },
    accessibility: { bySeverity: { critical: 0, serious: 0, moderate: 0, minor: 0 }, violations: [] },
  };
  return Object.assign(base, overrides);
}

test('banned-strings guardrail: no rule outputs banned fallback text or empty why/how', () => {
  const report = makeBrowserReport();
  const insights: Insight[] = [
    {
      id: 'extra-1',
      section: 'waterfall',
      severity: 'warning',
      title: '42 requests on first load',
      why: '',
      fix: [],
      evidence: '42 requests across 3 hosts',
      confidence: 'high',
    },
  ];
  const res = buildFixesForPage('https://vestmind.in/stock-intel', 'chromium', report, insights, new Set());
  // Insight without bespoke why/how is demoted out of Top 5
  assert.equal(res.top5.some((f) => f.id === 'insight-extra-1'), false);
  assert.equal(res.more.some((f) => f.id === 'insight-extra-1' && f.incomplete), true);

  const whys = new Set<string>();
  const hows = new Set<string>();
  for (const fix of res.top5) {
    assert.ok(fix.why.trim().length > 0);
    assert.ok(fix.how.summary.trim().length > 0);
    assert.equal(whys.has(fix.why), false, `Duplicate why in Top 5: ${fix.why}`);
    assert.equal(hows.has(fix.how.summary), false, `Duplicate how in Top 5: ${fix.how.summary}`);
    whys.add(fix.why);
    hows.add(fix.how.summary);
    const combined = `${fix.why} ${fix.how.summary}`.toLowerCase();
    for (const banned of BANNED_STRINGS) {
      assert.equal(combined.includes(banned), false, `Found banned string "${banned}" in ${fix.id}`);
    }
  }
});

test('no literal leakage: different fixture runs produce different interpolated copy', () => {
  const runA = makeBrowserReport();
  const runB = makeBrowserReport({
    vitals: {
      lcp: { status: 'measured', median: 1550, min: 1400, max: 1700, unit: 'ms' },
      inp: { status: 'measured', median: 320, min: 300, max: 350, unit: 'ms' },
      cls: { status: 'measured', median: 0.01, min: 0.01, max: 0.02, unit: 'score' },
      ttfb: { status: 'measured', median: 400, min: 350, max: 450, unit: 'ms' },
      fcp: { status: 'measured', median: 1200, min: 1100, max: 1300, unit: 'ms' },
    },
    footprint: { mainThreadDiagnostics: {
      loafSupported: true,
      longTaskTotalMs: 210,
      longTaskCount: 1,
      scriptEvaluationMs: 190,
      styleLayoutMs: 0,
      parseResidualMs: null,
      loafFrames: [
        {
          startTime: 500,
          duration: 210,
          blockingDuration: 160,
          scripts: [
            {
              sourceUrl: 'https://vestmind.in/assets/fire-calc.js',
              sourceFunctionName: 'recomputeCorpus',
              invoker: 'input',
              duration: 190,
            },
          ],
        },
      ],
    } } as any,
  });

  const resA = buildFixesForPage('https://vestmind.in/stock-intel', 'chromium', runA, [], new Set());
  const resB = buildFixesForPage('https://vestmind.in/fire-number', 'chromium', runB, [], new Set());

  assert.notEqual(resA.top5[0].title, resB.top5[0].title);
  assert.ok(resA.top5[0].why.includes('stock-intel.js'));
  assert.ok(resB.top5[0].why.includes('fire-calc.js'));
  assert.ok(!resB.top5[0].why.includes('stock-intel.js'));
});

test('missing evidence: states what is unknown instead of inventing a culprit file', () => {
  const report = makeBrowserReport({ footprint: { mainThreadDiagnostics: undefined } as any });
  const res = buildFixesForPage('https://vestmind.in/stock-intel', 'chromium', report, [], new Set());
  const inpFix = res.top5.find((f) => f.id === 'inp-over-budget');
  assert.ok(inpFix);
  assert.ok(inpFix.where[0].label.includes('not identified because the browser reported no script source'));
});

test('unattributed frames report timing and possible rendering work without assigning a script cause', () => {
  const report = makeBrowserReport();
  report.footprint.mainThreadDiagnostics!.loafFrames = [
    { startTime: 820, duration: 105, blockingDuration: 29, scripts: [] },
    { startTime: 1150, duration: 89, blockingDuration: 0, scripts: [] },
  ];
  report.footprint.mainThreadDiagnostics!.styleLayoutMs = 511;
  report.footprint.mainThreadDiagnostics!.scriptEvaluationMs = 100;
  const result = buildFixesForPage('https://vestmind.in/', 'chromium-unthrottled', report, [], new Set());
  const finding = [...result.top5, ...result.more].find(fix => fix.id === 'unattributed-loaf');
  assert.ok(finding);
  assert.match(finding.title, /lack source attribution/);
  assert.match(finding.where[0].label, /starts 820 ms/);
  assert.match(finding.why, /511 ms of style\/layout work/);
  assert.match(finding.how.summary, /Chrome performance trace/);
  assert.equal(finding.saving.high, 0);
  assert.equal(finding.why.includes('usually means inline'), false);
});

test('dedup: multiple INP findings on the same script collapse into one card with relatedFindings', () => {
  const report = makeBrowserReport(); // triggers both inp-over-budget and forced-layout-loaf on stock-intel.js
  const insights: Insight[] = [
    {
      id: 'inp-extra-1',
      section: 'loaf',
      severity: 'critical',
      title: 'Long animation frame blocks input',
      why: 'LoAF ran 452 ms on stock-intel.js',
      fix: ['Split work in stock-intel.js'],
      confidence: 'high',
      evidence: 'stock-intel.js · 452 ms',
    },
    {
      id: 'inp-extra-2',
      section: 'vitals',
      severity: 'warning',
      title: 'INP exceeded 200 ms in 5 of 5 runs',
      why: 'Every run exceeded 200 ms',
      fix: ['Yield to main thread'],
      confidence: 'high',
      evidence: 'INP 784 ms',
    },
  ];

  const res = buildFixesForPage('https://vestmind.in/stock-intel', 'chromium', report, insights, new Set());
  const inpCards = res.top5.filter((f) => f.metric === 'INP');
  assert.equal(inpCards.length, 1);
  assert.ok((inpCards[0].relatedFindings?.length ?? 0) >= 2);
});

test('12 blocking stylesheets lists all 12 without truncation and title count matches', () => {
  const twelveCss = Array.from({ length: 12 }, (_, i) => ({
    url: `https://vestmind.in/css/file-${i + 1}.css`,
    resourceType: 'stylesheet',
    durationMs: 120 + i,
    status: 200,
  }));

  const report = makeBrowserReport({
    footprint: {
      weight: { status: 'measured', median: 480000, min: 450000, max: 500000, unit: 'bytes' },
      requests: { status: 'measured', median: 42, min: 40, max: 44, unit: 'count' },
      slowRequests: twelveCss,
      resourceWaterfall: twelveCss.map((r) => ({
        url: r.url,
        resourceType: r.resourceType,
        durationMs: r.durationMs,
        status: r.status,
        startOffsetMs: 0,
        transferSizeBytes: null,
        renderBlockingCandidate: true,
      })),
      statusCodes: {},
    } as any,
  });

  const res = buildFixesForPage('https://vestmind.in/stock-intel', 'chromium', report, [], new Set());
  const cssFix = res.top5.find((f) => f.id === 'render-blocking-css');
  assert.ok(cssFix);
  assert.ok(cssFix.title.startsWith('12 stylesheets'));
  assert.equal(cssFix.where.length, 12);
  assert.equal(validateFixCompleteness(cssFix).valid, true);
});

test('formatAiPrompt includes required context, redacts auth query params, and caps at 6 KB', () => {
  const report = makeBrowserReport();
  const res = buildFixesForPage(
    'https://vestmind.in/portfolio-monitor?token=secret123',
    'chromium',
    report,
    [],
    new Set()
  );
  const prompt = formatAiPrompt(res.top5[0], true);
  assert.ok(prompt.includes('https://vestmind.in/portfolio-monitor'));
  assert.ok(!prompt.includes('secret123'));
  assert.ok(prompt.includes('Contains no auth data.'));
  assert.ok(prompt.includes('Suggest a minimal patch and explain how to verify it.'));
  assert.ok(prompt.length <= 6000);
});

test('plain-language standard: why < 30 words, steps < 15 words, snippet <= 5 lines, no Observed/Address, symptom-only demoted', () => {
  const report = makeBrowserReport();
  const insights: Insight[] = [
    {
      id: 'dom-symptom',
      section: 'navigation',
      severity: 'warning',
      title: 'DOM processing is the bottleneck',
      why: 'The browser spent 500 ms parsing DOM',
      fix: ['Trim DOM size'],
      confidence: 'low',
      evidence: '500 ms DOM processing',
    },
  ];
  const res = buildFixesForPage('https://vestmind.in/stock-intel', 'chromium', report, insights, new Set());

  // Symptom-only finding must not be in Top 5
  assert.equal(res.top5.some((f) => f.id === 'insight-dom-symptom'), false);
  assert.equal(res.more.some((f) => f.id === 'insight-dom-symptom'), true);

  for (const fix of res.top5) {
    const whyWords = fix.why.trim().split(/\s+/).length;
    assert.ok(whyWords < 30, `${fix.id} why has ${whyWords} words (must be < 30)`);
    assert.equal(/\b(Observed|Address)\b/.test(fix.why), false, `${fix.id} why contains Observed/Address`);
    assert.equal(/\b(Observed|Address)\b/.test(fix.how.summary), false, `${fix.id} how contains Observed/Address`);

    for (const step of fix.how.steps ?? []) {
      const stepWords = step.trim().split(/\s+/).length;
      assert.ok(stepWords < 15, `${fix.id} step "${step}" has ${stepWords} words (must be < 15)`);
    }
    if (fix.how.snippet) {
      const lines = fix.how.snippet.code.split('\n').length;
      assert.ok(lines <= 5, `${fix.id} snippet has ${lines} lines (must be <= 5)`);
    }
  }
});
