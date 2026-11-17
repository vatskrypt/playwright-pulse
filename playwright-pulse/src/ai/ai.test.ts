import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { GeminiProvider } from './providers/gemini';
import { SlidingWindowRateLimiter } from './rateLimiter';
import { buildAiPayload } from './buildPayload';
import { parseAndValidateAiOutput } from './schema';
import { applyAiGuards } from './guards';
import { explainPage } from './explain';
import { getInsights } from '../insights';
import { humanizeMs } from '../insights/plain';
import { AiProviderError, type AiProvider } from './types';
import type { MonitorBrowserPageReport, MonitorMetric } from '../types/monitor';

function m(median: number | null, status: 'measured' | 'unavailable' | 'not_measured' = 'measured', n = 2, unit = 'ms'): MonitorMetric {
  return { unit, status, median, min: median, max: median, n };
}

function buildScenarioReport(): MonitorBrowserPageReport {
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
        url: `https://vestmind.in/assets/chunk-${i}.js?token=secret123`,
        resourceType: 'script',
        status: 200,
        startOffsetMs: 100 + i * 50,
        durationMs: 120 + i * 10,
        transferSizeBytes: 30 * 1024,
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
        ],
      },
    },
    runtime: { status: 'measured', errors: [], api: { n: 5, avgMs: 120, p95Ms: 200, p99Ms: 220, errorRate: 0, p95LowConfidence: true, p99LowConfidence: true } },
    accessibility: { status: 'measured', bySeverity: { critical: 0, serious: 0, moderate: 0, minor: 0 }, violations: [] },
    elements: { status: 'passed', missing: [], total: 106, passed: 106, failed: 0 },
  };
}

test('GeminiProvider handles success, 429 with/without Retry-After, 401, timeout, and 5xx', async () => {
  const okProvider = new GeminiProvider({
    apiKey: 'test-key',
    model: 'gemini-2.5-flash',
    fetchImpl: async () =>
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"summary":"ok"}' }] } }] }), {
        status: 200,
      }),
  });
  assert.equal(await okProvider.generate({ system: 's', user: 'u', schema: {} }), '{"summary":"ok"}');

  const rateWithHeader = new GeminiProvider({
    apiKey: 'k',
    model: 'm',
    fetchImpl: async () => new Response('rate', { status: 429, headers: { 'retry-after': '12' } }),
  });
  await assert.rejects(
    () => rateWithHeader.generate({ system: 's', user: 'u', schema: {} }),
    (err: AiProviderError) => err.reason === 'rate_limited' && err.retryAfterSeconds === 12
  );

  const rateNoHeader = new GeminiProvider({
    apiKey: 'k',
    model: 'm',
    fetchImpl: async () => new Response('rate', { status: 429 }),
  });
  await assert.rejects(
    () => rateNoHeader.generate({ system: 's', user: 'u', schema: {} }),
    (err: AiProviderError) => err.reason === 'rate_limited' && err.retryAfterSeconds === undefined
  );

  const authFail = new GeminiProvider({
    apiKey: 'k',
    model: 'm',
    fetchImpl: async () => new Response('unauth', { status: 401 }),
  });
  await assert.rejects(
    () => authFail.generate({ system: 's', user: 'u', schema: {} }),
    (err: AiProviderError) => err.reason === 'auth'
  );

  const timeoutFail = new GeminiProvider({
    apiKey: 'k',
    model: 'm',
    fetchImpl: async () => {
      const e = new Error('timed out');
      e.name = 'TimeoutError';
      throw e;
    },
  });
  await assert.rejects(
    () => timeoutFail.generate({ system: 's', user: 'u', schema: {} }),
    (err: AiProviderError) => err.reason === 'timeout'
  );

  const serverFail = new GeminiProvider({
    apiKey: 'k',
    model: 'm',
    fetchImpl: async () => new Response('err', { status: 503 }),
  });
  await assert.rejects(
    () => serverFail.generate({ system: 's', user: 'u', schema: {} }),
    (err: AiProviderError) => err.reason === 'unavailable'
  );
});

test('SlidingWindowRateLimiter allows under limit, blocks over limit, and recovers', () => {
  let now = 1000;
  const limiter = new SlidingWindowRateLimiter(2, 60_000, () => now);
  assert.equal(limiter.checkAndConsume().allowed, true);
  assert.equal(limiter.checkAndConsume().allowed, true);
  const blocked = limiter.checkAndConsume();
  assert.equal(blocked.allowed, false);
  now += 61_000;
  assert.equal(limiter.checkAndConsume().allowed, true);
});

test('buildAiPayload sanitizes URLs, strips auth URLs, and includes Layer 1 insight IDs', () => {
  const report = buildScenarioReport();
  const insights = getInsights(report);

  const publicPayload = buildAiPayload({
    pageId: 'vest-call',
    pageName: 'Stock Intel',
    pageUrl: 'https://vestmind.in/stock-intel?token=secret',
    mode: 'public',
    browser: 'chromium',
    report,
    insights,
    partialBrowserView: true,
  });

  assert.equal(publicPayload.page.path, '/stock-intel');
  assert.equal(publicPayload.dataQuality.batchRuns, 2);
  assert.equal(publicPayload.dataQuality.historyRuns, 0);
  assert.equal(publicPayload.dataQuality.partialBrowserView, true);
  assert.ok(publicPayload.insights.some((i) => i.id === 'inp-over-budget'));
  assert.ok(!JSON.stringify(publicPayload).includes('secret'));

  const authPayload = buildAiPayload({
    pageId: 'vest-studio',
    pageName: 'Portfolio Studio',
    pageUrl: 'https://vestmind.in/portfolio-studio?session=abc',
    mode: 'auth',
    browser: 'chromium',
    report,
    insights,
  });
  assert.equal(authPayload.page.path, undefined);
});

test('parseAndValidateAiOutput strips code fences and caps arrays at 6', () => {
  const validIds = new Set(['inp-over-budget']);
  const wrapped = '```json\n' + JSON.stringify({
    plainSummary: 'The page freezes briefly when you tap things.',
    technicalSummary: 'INP is the main bottleneck.',
    dataCaveats: ['n=2'],
    rootCauses: [
      { insightIds: ['inp-over-budget'], plainExplanation: 'A script is busy.', hypothesis: 'Likely JSON parse', howToVerify: 'DevTools', confidence: 'medium' },
    ],
    topActions: Array.from({ length: 7 }, (_, i) => ({
      plainAction: `Break up work ${i}`,
      action: `Yield in handler ${i}`,
      insightIds: ['inp-over-budget'],
      visitorBenefit: 'Taps feel faster.',
      expectedImpact: '~20ms',
      effort: 'S',
      owner: 'developer',
    })),
  }) + '\n```';

  const parsed = parseAndValidateAiOutput(wrapped, validIds);
  assert.ok(parsed);
  assert.equal(parsed.rootCauses.length, 1);
  assert.equal(parsed.topActions.length, 6);
});

test('applyAiGuards caps confidence, drops rAF, flags unverified numbers & overclaims, and computes coverage', () => {
  const report = buildScenarioReport();
  const insights = getInsights(report);
  const payload = buildAiPayload({
    pageId: 'vest-call',
    pageName: 'Stock Intel',
    pageUrl: 'https://vestmind.in/stock-intel',
    mode: 'public',
    browser: 'chromium',
    report,
    insights,
    partialBrowserView: true,
  });

  const { output, guardNotes } = applyAiGuards(
    {
      plainSummary: 'The INP is high due to LoAF.',
      technicalSummary: 'INP is 224ms, and 1,234ms is unverified.',
      dataCaveats: [],
      rootCauses: [
        {
          insightIds: ['inp-over-budget'],
          plainExplanation: 'A script is busy.',
          hypothesis: 'Likely stock-intel.js',
          howToVerify: 'Trace',
          confidence: 'high',
        },
      ],
      topActions: [
        {
          plainAction: 'Use requestAnimationFrame',
          action: 'Use requestAnimationFrame to fix INP',
          insightIds: ['inp-over-budget'],
          visitorBenefit: 'Faster taps',
          expectedImpact: 'Reduces INP',
          effort: 'S',
          owner: 'developer',
        },
        {
          plainAction: 'Break up the script work.',
          action: 'Yield with scheduler.yield() in stock-intel.js',
          insightIds: ['inp-over-budget'],
          visitorBenefit: 'Taps respond faster.',
          expectedImpact: 'Eliminates up to 44ms',
          effort: 'S',
          owner: 'developer',
        },
      ],
      coverage: { addressedInsightIds: [], unaddressedInsightIds: [] },
    },
    payload
  );

  assert.equal(output.rootCauses[0].confidence, 'medium');
  assert.equal(output.rootCauses[0].cappedConfidence, true);
  assert.equal(output.topActions.length, 1);
  assert.equal(output.topActions[0].isEstimate, true);
  assert.deepEqual(output.summaryUnverifiedFigures, ['1,234ms']);
  assert.ok(output.coverage.unaddressedInsightIds.length > 0);
  assert.ok(guardNotes.length > 0);
});

test('explainPage caches results, respects force, deduplicates concurrent calls, and never throws', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pulse-ai-test-'));
  const report = buildScenarioReport();
  const insights = getInsights(report);
  const payload = buildAiPayload({
    pageId: 'vest-call',
    pageName: 'Stock Intel',
    pageUrl: 'https://vestmind.in/stock-intel',
    mode: 'public',
    browser: 'chromium',
    report,
    insights,
  });

  let calls = 0;
  const mockProvider: AiProvider = {
    name: 'mock-gemini',
    generate: async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 20));
      return JSON.stringify({
        plainSummary: 'The page freezes briefly when you tap things.',
        technicalSummary: 'INP is over budget.',
        dataCaveats: ['n=2'],
        rootCauses: [{ insightIds: ['inp-over-budget'], plainExplanation: 'A script is busy.', hypothesis: 'Likely stock-intel.js', howToVerify: 'Trace', confidence: 'medium' }],
        topActions: [{ plainAction: 'Break up work.', action: 'Yield in handler', insightIds: ['inp-over-budget'], visitorBenefit: 'Faster taps.', expectedImpact: '~24ms', effort: 'S', owner: 'developer' }],
      });
    },
  };

  const env = {
    GEMINI_API_KEY: 'test',
    GEMINI_MODEL: 'gemini-2.5-flash',
    PULSE_AI_CACHE_DIR: tmpDir,
  };

  // Concurrent identical calls -> 1 provider call
  const [r1, r2] = await Promise.all([
    explainPage(payload, { env, providers: [mockProvider] }),
    explainPage(payload, { env, providers: [mockProvider] }),
  ]);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(calls, 1);

  // Cache hit
  const r3 = await explainPage(payload, { env, providers: [mockProvider] });
  assert.equal(r3.ok, true);
  if (r3.ok) assert.equal(r3.meta.cached, true);
  assert.equal(calls, 1);

  // Force bypasses cache
  const r4 = await explainPage(payload, { env, providers: [mockProvider], force: true });
  assert.equal(r4.ok, true);
  if (r4.ok) assert.equal(r4.meta.cached, false);
  assert.equal(calls, 2);

  // Disabled when no key
  const disabled = await explainPage(payload, { env: {} });
  assert.equal(disabled.ok, false);
  if (!disabled.ok) assert.equal(disabled.reason, 'disabled');

  await fs.rm(tmpDir, { recursive: true, force: true });
});

test('humanizeMs formats durations cleanly', () => {
  assert.equal(humanizeMs(536), 'about half a second');
  assert.equal(humanizeMs(2720), 'about 2.7 seconds');
});
