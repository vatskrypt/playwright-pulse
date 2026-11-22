/**
 * @file scripts/aggregate.ts
 * Aggregates raw per-run JSON files from results/<page>/<browser>/<timestamp>.json,
 * accessibility audits from results/<page>/<browser>/a11y-<timestamp>.json,
 * and runtime capabilities from results/capabilities/<browser>.json.
 *
 * Implements Phase 7 contract from AGENTS.md:
 * 1. Groups runs per page and browser into chronological batches (each test invocation starts at runNumber = 1).
 * 2. Computes median, min, max, sample count (n), and P95/P99 percentiles (with low-confidence flags:
 *    P95 low-confidence when n < 20; P99 low-confidence when n < 100) for the current batch.
 * 3. Compares the current batch median against that browser's previous batch median (delta, % change, direction),
 *    without pass/fail verdicts unless a budget is configured.
 * 4. Applies strict Fallback Rule (AGENTS.md Rule 3):
 *    - Fallback is ONLY applied when status === "unavailable".
 *    - Uses the chromium (throttled reference) median for the same page, marked visibly as "†chromium".
 *    - If chromium results are missing for that page, records a clear message ("no chromium reference available")
 *      instead of a silent blank.
 *    - Fallback values are NEVER mixed into the browser's own stats, previous-batch deltas, or cross-browser deltas.
 *    - "not_measured" values are NEVER filled by fallback; they remain blank ("—") with their stated reason.
 * 5. Builds a cross-browser comparison table (chromium-unthrottled, firefox, webkit vs chromium)
 *    using ONLY genuinely measured values.
 * 6. Writes reports/aggregated.json.
 */

import fs from 'node:fs';
import { publishInteractionArtifacts } from '../src/interactionArtifacts.ts';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getAllPages,
  getActivePages,
  getAllPageDefinitions,
  getSettings,
} from '../src/config.ts';
import { flattenVariant } from '../src/modes.ts';
import type { PageConfig, Mode } from '../src/types.ts';
import { resultsDir } from '../src/modeStorage.ts';
import { min, max, median, percentile, type PercentileResult } from '../src/stats.ts';
import { sampleClassification } from '../src/performanceScheduling.ts';
import {
  DASHBOARD_SCHEMA_VERSION,
  type RunResult,
  type MetricValue,
  type MetricStatus,
  type AccessibilityRunResult,
  type LcpAttributionRecord,
  type DocumentRequestRecord,
  type AccessibilityMetrics,
  type ElementCheckRunResult,
  type A11yImpact,
  type NetworkFootprintMetrics,
} from '../src/results.ts';
import type { CapabilitiesReport } from '../src/capabilities.ts';

export const BROWSER_PROJECTS = [
  'chromium',
  'chromium-unthrottled',
  'firefox',
  'webkit',
] as const;

export type BrowserProject = (typeof BROWSER_PROJECTS)[number];

/**
 * Strips credentials and query strings from URLs per BACKEND.md Rule 4.
 */
export function redactUrl(rawUrl: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  try {
    const parsed = new URL(rawUrl);
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    return parsed.toString();
  } catch {
    // Fallback for relative or non-standard URLs: strip credentials and ?query
    return rawUrl
      .replace(/\/\/[^/\s@]+@/, '//')
      .replace(/\?[^\s#]*/, '');
  }
}

/**
 * Redacts URLs (stripping query strings and credentials), Bearer tokens, and JWTs from free text.
 */
export function redactText(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';
  let out = rawText;

  // Redact any embedded http/https URLs
  out = out.replace(/https?:\/\/[^\s"'<>)+]+/gi, (match) => redactUrl(match));

  // Redact Bearer tokens and JWT-shaped strings
  out = out.replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]');
  out = out.replace(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED_JWT]');

  // Redact VEST_TOKEN if present in process.env
  const envToken = process.env.VEST_TOKEN?.trim();
  if (envToken && envToken.length > 8 && out.includes(envToken)) {
    out = out.split(envToken).join('[REDACTED]');
  }

  return out;
}

export interface BatchComparison {
  previousMedian: number | null;
  previousN: number;
  delta: number | null;
  deltaPercent: number | null;
  direction: 'up' | 'down' | 'unchanged' | 'n/a';
}

export interface FallbackInfo {
  applied: boolean;
  sourceBrowser: 'chromium';
  value: number | null;
  unit: string;
  marker: string;
  reason: string;
  missingReferenceWarning?: string;
}

export interface AggregatedMetric {
  key: string;
  label: string;
  unit: string;
  status: MetricStatus;
  reason?: string;
  rating?: string;
  n: number;
  median: number | null;
  min: number | null;
  max: number | null;
  p95: PercentileResult;
  p99: PercentileResult;
  p25: PercentileResult;
  p75: PercentileResult;
  iqr: number | null;
  sampleClassification: ReturnType<typeof sampleClassification>;
  previousBatch: BatchComparison;
  fallback?: FallbackInfo;
}

export interface ApiLatencyAggregation {
  sampleCount: number;
  totalCallsAcrossBatch: number;
  failedCallsAcrossBatch: number;
  errorRatePercent: number;
  avgMs: number | null;
  medianMs: number | null;
  minMs: number | null;
  maxMs: number | null;
  p95Ms: PercentileResult;
  p99Ms: PercentileResult;
  calls?: DashboardApiCall[];
}

export interface RuntimeErrorAggregate {
  type: 'pageerror' | 'console' | 'requestfailed';
  message: string;
  count: number;
}

export interface BrowserPageAggregation {
  pageId: string;
  pageName: string;
  browser: string;
  browserVersion: string;
  cacheMode: 'cold' | 'warm';
  throttling: {
    applied: boolean;
    reason?: string;
  };
  currentBatchRunCount: number;
  interactionCoverage?: DashboardInteractionCoverage;
  previousBatchRunCount: number;
  currentBatchTimestamps: {
    first: string;
    last: string;
  };
  metrics: Record<string, AggregatedMetric>;
  lcpAttribution?: LcpAttributionRecord;
  documentRequest?: DocumentRequestRecord;
  apiLatencySummary: ApiLatencyAggregation;
  runtimeIssuesSummary: {
    totalPageErrors: number;
    totalConsoleErrors: number;
    totalFailedRequests: number;
    samplePageErrors: string[];
    sampleConsoleErrors: string[];
    sampleFailedUrls: string[];
    aggregatedErrors: RuntimeErrorAggregate[];
  };
  slowRequestsSummary: {
    thresholdMs: number;
    count: number;
    urls: { url: string; maxDurationMs: number; resourceType: string }[];
  };
  resourceWaterfall: Array<{
    url: string;
    resourceType: string;
    status: number | null;
    startOffsetMs: number;
    durationMs: number;
    transferSizeBytes: number | null;
    renderBlockingCandidate: boolean;
  }>;
  mainThreadDiagnostics?: NonNullable<NetworkFootprintMetrics['mainThreadDiagnostics']>;
  /** Optional validated backend diagnostics; absent in historical aggregates. */
  diagnostics?: import('../src/diagnosticsPublishing.ts').DiagnosticsPayload;
}

export interface DashboardInteractionCoverage {
  configuredCount: number;
  executedCount: number;
  successfulCount: number;
  failedCount: number;
  runCount: number;
  interactions: Array<{
    id: string;
    name: string;
    action: string;
    status: 'Passed' | 'Failed' | 'Blocked';
    eventTimingMs: number | null;
    sampleCount: number;
    minMs: number | null;
    maxMs: number | null;
  }>;
}

// ============================================================================
// DASHBOARD CONTRACT TYPES & VALIDATOR (reports/dashboard/*.json per BACKEND.md)
// ============================================================================

export type {
  DashboardMetric,
  DashboardFootprint,
  DashboardRuntime,
  DashboardAccessibility,
  DashboardElements,
  DashboardBrowserPageEntry,
  DashboardPageVariantEntry,
  DashboardPageFile,
  DashboardHistoryPoint,
  DashboardHistoryFile,
  DashboardIndexFile,
  DashboardBundle,
} from '../src/dashboardValidator.ts';

export {
  DashboardContractValidationError,
  validateDashboardMetric,
  validateDashboardFootprint,
  validateDashboardRuntime,
  validateDashboardAccessibility,
  validateDashboardElements,
  validateDashboardBrowserPageEntry,
  validateDashboardPageFile,
  validateDashboardHistoryFile,
  validateDashboardIndexFile,
  validateDashboardBundle,
} from '../src/dashboardValidator.ts';

import {
  type DashboardMetric,
  type DashboardFootprint,
  type DashboardRuntime,
  type DashboardApiCall,
  type DashboardAccessibility,
  type DashboardElements,
  type DashboardBrowserPageEntry,
  type DashboardPageVariantEntry,
  type DashboardPageFile,
  type DashboardHistoryPoint,
  type DashboardHistoryFile,
  type DashboardIndexFile,
  type DashboardBundle,
  validateDashboardBundle,
} from '../src/dashboardValidator.ts';

export interface CrossBrowserCell {
  browser: string;
  status: MetricStatus | 'missing_browser_runs';
  median: number | null;
  unit: string;
  n: number;
  deltaVsChromium: number | null;
  deltaPercentVsChromium: number | null;
  directionVsChromium: 'slower' | 'faster' | 'same' | 'n/a';
  fallback?: FallbackInfo;
  reason?: string;
}

export interface CrossBrowserRow {
  metricKey: string;
  label: string;
  unit: string;
  chromiumRef: {
    present: boolean;
    status: MetricStatus | 'missing_browser_runs';
    median: number | null;
    n: number;
    reason?: string;
  };
  comparisons: {
    'chromium-unthrottled': CrossBrowserCell;
    firefox: CrossBrowserCell;
    webkit: CrossBrowserCell;
  };
}

export interface PageAggregation {
  pageId: string;
  pageName: string;
  url: string;
  requiresAuth: boolean;
  chromiumReferenceAvailable: boolean;
  chromiumMissingMessage?: string;
  browsers: Partial<Record<BrowserProject, BrowserPageAggregation>>;
  warmCacheBrowsers: Partial<Record<BrowserProject, BrowserPageAggregation>>;
  crossBrowserTable: CrossBrowserRow[];
  accessibility: Partial<Record<'chromium' | 'firefox' | 'webkit', AccessibilityRunResult>>;
}

export interface FullAggregatedReport {
  generatedAt: string;
  capabilities: Record<string, CapabilitiesReport>;
  supportedEntryTypesMatrix: {
    allObservedTypes: string[];
    byBrowser: Record<string, string[]>;
  };
  pages: PageAggregation[];
}

/**
 * Defines all metrics extracted from each RunResult in a canonical order.
 */
interface MetricDescriptor {
  key: string;
  label: string;
  category: 'webVitals' | 'navSegments' | 'navMilestones' | 'network' | 'runtime';
  defaultUnit: string;
  extract: (run: RunResult) => MetricValue & { rating?: string };
}

export const METRIC_DESCRIPTORS: MetricDescriptor[] = [
  // 1. Core Web Vitals
  {
    key: 'webVitals.lcp',
    label: 'LCP (Largest Contentful Paint)',
    category: 'webVitals',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.webVitals?.lcp ?? { value: null, unit: 'ms', status: 'not_measured', reason: 'Missing webVitals' },
  },
  {
    key: 'webVitals.inp',
    label: 'INP (Interaction to Next Paint)',
    category: 'webVitals',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.webVitals?.inp ?? { value: null, unit: 'ms', status: 'not_measured', reason: 'Missing webVitals' },
  },
  {
    key: 'webVitals.cls',
    label: 'CLS (Cumulative Layout Shift)',
    category: 'webVitals',
    defaultUnit: '',
    extract: (r) => r.metrics.webVitals?.cls ?? { value: null, unit: '', status: 'not_measured', reason: 'Missing webVitals' },
  },
  {
    key: 'webVitals.fcp',
    label: 'FCP (First Contentful Paint)',
    category: 'webVitals',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.webVitals?.fcp ?? { value: null, unit: 'ms', status: 'not_measured', reason: 'Missing webVitals' },
  },
  {
    key: 'webVitals.ttfb',
    label: 'TTFB (Time to First Byte)',
    category: 'webVitals',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.webVitals?.ttfb ?? { value: null, unit: 'ms', status: 'not_measured', reason: 'Missing webVitals' },
  },

  // 2. Navigation Timing Total & Segments
  {
    key: 'nav.total',
    label: 'Total Navigation Time (loadEventEnd)',
    category: 'navMilestones',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.navigationTiming?.totalNavigationTimeMs ?? { value: null, unit: 'ms', status: 'unavailable' },
  },
  {
    key: 'nav.segment.prefetchQueue',
    label: 'Segment: Pre-fetch / Queue',
    category: 'navSegments',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.navigationTiming?.segments.prefetchQueue.duration ?? { value: null, unit: 'ms', status: 'unavailable' },
  },
  {
    key: 'nav.segment.prefetchQueuePct',
    label: 'Segment: Pre-fetch / Queue (%)',
    category: 'navSegments',
    defaultUnit: '%',
    extract: (r) => r.metrics.navigationTiming?.segments.prefetchQueue.percentage ?? { value: null, unit: '%', status: 'unavailable' },
  },
  {
    key: 'nav.segment.redirect',
    label: 'Segment: Redirect',
    category: 'navSegments',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.navigationTiming?.segments.redirect.duration ?? { value: null, unit: 'ms', status: 'unavailable' },
  },
  {
    key: 'nav.segment.redirectPct',
    label: 'Segment: Redirect (%)',
    category: 'navSegments',
    defaultUnit: '%',
    extract: (r) => r.metrics.navigationTiming?.segments.redirect.percentage ?? { value: null, unit: '%', status: 'unavailable' },
  },
  {
    key: 'nav.segment.dns',
    label: 'Segment: DNS Lookup',
    category: 'navSegments',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.navigationTiming?.segments.dns.duration ?? { value: null, unit: 'ms', status: 'unavailable' },
  },
  {
    key: 'nav.segment.dnsPct',
    label: 'Segment: DNS Lookup (%)',
    category: 'navSegments',
    defaultUnit: '%',
    extract: (r) => r.metrics.navigationTiming?.segments.dns.percentage ?? { value: null, unit: '%', status: 'unavailable' },
  },
  {
    key: 'nav.segment.tcpConnect',
    label: 'Segment: TCP Connect',
    category: 'navSegments',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.navigationTiming?.segments.tcpConnect.duration ?? { value: null, unit: 'ms', status: 'unavailable' },
  },
  {
    key: 'nav.segment.tcpConnectPct',
    label: 'Segment: TCP Connect (%)',
    category: 'navSegments',
    defaultUnit: '%',
    extract: (r) => r.metrics.navigationTiming?.segments.tcpConnect.percentage ?? { value: null, unit: '%', status: 'unavailable' },
  },
  {
    key: 'nav.segment.tls',
    label: 'Segment: TLS Handshake',
    category: 'navSegments',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.navigationTiming?.segments.tls.duration ?? { value: null, unit: 'ms', status: 'unavailable' },
  },
  {
    key: 'nav.segment.tlsPct',
    label: 'Segment: TLS Handshake (%)',
    category: 'navSegments',
    defaultUnit: '%',
    extract: (r) => r.metrics.navigationTiming?.segments.tls.percentage ?? { value: null, unit: '%', status: 'unavailable' },
  },
  {
    key: 'nav.segment.serverWait',
    label: 'Segment: Server Wait (Request to Response)',
    category: 'navSegments',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.navigationTiming?.segments.serverWait.duration ?? { value: null, unit: 'ms', status: 'unavailable' },
  },
  {
    key: 'nav.segment.serverWaitPct',
    label: 'Segment: Server Wait (%)',
    category: 'navSegments',
    defaultUnit: '%',
    extract: (r) => r.metrics.navigationTiming?.segments.serverWait.percentage ?? { value: null, unit: '%', status: 'unavailable' },
  },
  {
    key: 'nav.segment.contentDownload',
    label: 'Segment: Content Download',
    category: 'navSegments',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.navigationTiming?.segments.contentDownload.duration ?? { value: null, unit: 'ms', status: 'unavailable' },
  },
  {
    key: 'nav.segment.contentDownloadPct',
    label: 'Segment: Content Download (%)',
    category: 'navSegments',
    defaultUnit: '%',
    extract: (r) => r.metrics.navigationTiming?.segments.contentDownload.percentage ?? { value: null, unit: '%', status: 'unavailable' },
  },
  {
    key: 'nav.segment.domProcessing',
    label: 'Segment: DOM Processing & Parse',
    category: 'navSegments',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.navigationTiming?.segments.domProcessing.duration ?? { value: null, unit: 'ms', status: 'unavailable' },
  },
  {
    key: 'nav.segment.domProcessingPct',
    label: 'Segment: DOM Processing & Parse (%)',
    category: 'navSegments',
    defaultUnit: '%',
    extract: (r) => r.metrics.navigationTiming?.segments.domProcessing.percentage ?? { value: null, unit: '%', status: 'unavailable' },
  },
  {
    key: 'nav.segment.loadEvent',
    label: 'Segment: Load Event',
    category: 'navSegments',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.navigationTiming?.segments.loadEvent.duration ?? { value: null, unit: 'ms', status: 'unavailable' },
  },
  {
    key: 'nav.segment.loadEventPct',
    label: 'Segment: Load Event (%)',
    category: 'navSegments',
    defaultUnit: '%',
    extract: (r) => r.metrics.navigationTiming?.segments.loadEvent.percentage ?? { value: null, unit: '%', status: 'unavailable' },
  },

  // 3. Navigation Milestones
  {
    key: 'nav.milestone.ttfb',
    label: 'Milestone: TTFB (responseStart)',
    category: 'navMilestones',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.navigationTiming?.milestones.ttfb.duration ?? { value: null, unit: 'ms', status: 'unavailable' },
  },
  {
    key: 'nav.milestone.domInteractive',
    label: 'Milestone: DOM Interactive',
    category: 'navMilestones',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.navigationTiming?.milestones.domInteractive.duration ?? { value: null, unit: 'ms', status: 'unavailable' },
  },
  {
    key: 'nav.milestone.domContentLoaded',
    label: 'Milestone: DOMContentLoaded',
    category: 'navMilestones',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.navigationTiming?.milestones.domContentLoaded?.duration ?? { value: null, unit: 'ms', status: 'unavailable', reason: 'domContentLoadedEventEnd unavailable' },
  },
  {
    key: 'nav.milestone.firstPaint',
    label: 'Milestone: First Paint (first-paint)',
    category: 'navMilestones',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.navigationTiming?.milestones.firstPaint.duration ?? { value: null, unit: 'ms', status: 'unavailable', reason: 'first-paint entry not emitted by engine' },
  },
  {
    key: 'nav.milestone.layoutAndPaint',
    label: 'Milestone: Layout + Paint (first-paint - responseEnd)',
    category: 'navMilestones',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.navigationTiming?.milestones.layoutAndPaint.duration ?? { value: null, unit: 'ms', status: 'unavailable', reason: 'first-paint unavailable' },
  },
  {
    key: 'nav.milestone.cdpLayoutDurationMs',
    label: 'Milestone: CDP LayoutDuration',
    category: 'navMilestones',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.navigationTiming?.milestones.cdpLayoutDurationMs ?? { value: null, unit: 'ms', status: 'unavailable', reason: 'Engine does not support Chrome DevTools Protocol' },
  },

  // 4. Network & Resource Footprint
  {
    key: 'net.totalRequests',
    label: 'Total Requests',
    category: 'network',
    defaultUnit: 'requests',
    extract: (r) => r.metrics.networkFootprint?.totalRequests ?? { value: null, unit: 'requests', status: 'not_measured', reason: 'Phase 4 collector not present in this run' },
  },
  {
    key: 'net.totalPageWeightBytes',
    label: 'Total Page Weight (Transfer)',
    category: 'network',
    defaultUnit: 'bytes',
    extract: (r) => r.metrics.networkFootprint?.totalPageWeightBytes ?? { value: null, unit: 'bytes', status: 'not_measured', reason: 'Phase 4 collector not present in this run' },
  },
  {
    key: 'net.jsBytes',
    label: 'JS Transfer Size',
    category: 'network',
    defaultUnit: 'bytes',
    extract: (r) => r.metrics.networkFootprint?.jsSize.bytes ?? { value: null, unit: 'bytes', status: 'not_measured' },
  },
  {
    key: 'net.jsPct',
    label: 'JS % of Total Transfer',
    category: 'network',
    defaultUnit: '%',
    extract: (r) => r.metrics.networkFootprint?.jsSize.percentage ?? { value: null, unit: '%', status: 'not_measured' },
  },
  {
    key: 'net.imagesMediaBytes',
    label: 'Images & Media Transfer Size',
    category: 'network',
    defaultUnit: 'bytes',
    extract: (r) => r.metrics.networkFootprint?.imagesMediaSize.bytes ?? { value: null, unit: 'bytes', status: 'not_measured' },
  },
  {
    key: 'net.imagesMediaPct',
    label: 'Images & Media % of Total Transfer',
    category: 'network',
    defaultUnit: '%',
    extract: (r) => r.metrics.networkFootprint?.imagesMediaSize.percentage ?? { value: null, unit: '%', status: 'not_measured' },
  },
  {
    key: 'net.cssWebfontBytes',
    label: 'CSS + Webfont Transfer Size',
    category: 'network',
    defaultUnit: 'bytes',
    extract: (r) => r.metrics.networkFootprint?.cssWebfontSize.bytes ?? { value: null, unit: 'bytes', status: 'not_measured' },
  },
  {
    key: 'net.cssWebfontPct',
    label: 'CSS + Webfont % of Total Transfer',
    category: 'network',
    defaultUnit: '%',
    extract: (r) => r.metrics.networkFootprint?.cssWebfontSize.percentage ?? { value: null, unit: '%', status: 'not_measured' },
  },
  {
    key: 'net.redirectCount',
    label: 'Redirect Count',
    category: 'network',
    defaultUnit: 'redirects',
    extract: (r) => r.metrics.networkFootprint?.redirectCount ?? { value: null, unit: 'redirects', status: 'not_measured' },
  },
  {
    key: 'net.status2xx',
    label: 'HTTP 2xx Responses',
    category: 'network',
    defaultUnit: 'responses',
    extract: (r) => r.metrics.networkFootprint?.statusDistribution.status2xx ?? { value: null, unit: 'responses', status: 'not_measured' },
  },
  {
    key: 'net.status3xx',
    label: 'HTTP 3xx Responses',
    category: 'network',
    defaultUnit: 'responses',
    extract: (r) => r.metrics.networkFootprint?.statusDistribution.status3xx ?? { value: null, unit: 'responses', status: 'not_measured' },
  },
  {
    key: 'net.status4xx',
    label: 'HTTP 4xx Responses',
    category: 'network',
    defaultUnit: 'responses',
    extract: (r) => r.metrics.networkFootprint?.statusDistribution.status4xx ?? { value: null, unit: 'responses', status: 'not_measured' },
  },
  {
    key: 'net.status5xx',
    label: 'HTTP 5xx Responses',
    category: 'network',
    defaultUnit: 'responses',
    extract: (r) => r.metrics.networkFootprint?.statusDistribution.status5xx ?? { value: null, unit: 'responses', status: 'not_measured' },
  },
  {
    key: 'net.cdpLayoutDurationMs',
    label: 'CDP Layout Duration (Full Run)',
    category: 'network',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.networkFootprint?.cdpPerformanceMetrics.layoutDurationMs ?? { value: null, unit: 'ms', status: 'unavailable', reason: 'Engine does not support Chrome DevTools Protocol' },
  },
  {
    key: 'net.cdpScriptDurationMs',
    label: 'CDP Script Duration (Full Run)',
    category: 'network',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.networkFootprint?.cdpPerformanceMetrics.scriptDurationMs ?? { value: null, unit: 'ms', status: 'unavailable', reason: 'Engine does not support Chrome DevTools Protocol' },
  },
  {
    key: 'net.cdpTaskDurationMs',
    label: 'CDP Task Duration (Full Run)',
    category: 'network',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.networkFootprint?.cdpPerformanceMetrics.taskDurationMs ?? { value: null, unit: 'ms', status: 'unavailable', reason: 'Engine does not support Chrome DevTools Protocol' },
  },

  // 5. Runtime & API Health
  {
    key: 'runtime.apiTotalCalls',
    label: 'API Calls (XHR/Fetch Count)',
    category: 'runtime',
    defaultUnit: 'calls',
    extract: (r) => r.metrics.runtimeHealth?.apiCalls.totalCalls ?? { value: null, unit: 'calls', status: 'not_measured', reason: 'Phase 5 collector not present in this run' },
  },
  {
    key: 'runtime.apiErrorRate',
    label: 'API Error Rate',
    category: 'runtime',
    defaultUnit: '%',
    extract: (r) => r.metrics.runtimeHealth?.apiCalls.errorRate ?? { value: null, unit: '%', status: 'not_measured', reason: 'Phase 5 collector not present in this run' },
  },
  {
    key: 'runtime.apiAverageLatencyMs',
    label: 'API Per-Run Mean Latency',
    category: 'runtime',
    defaultUnit: 'ms',
    extract: (r) => r.metrics.runtimeHealth?.apiCalls.averageLatencyMs ?? { value: null, unit: 'ms', status: 'not_measured', reason: 'Phase 5 collector not present in this run' },
  },
];

/**
 * Loads performance RunResult files for a given pageId and browser, sorted chronologically.
 * Strictly separates cold-cache runs (warmMode = false) from warm-cache runs (warmMode = true)
 * so warm-cache runs are never mixed into cold-cache statistics or comparisons.
 */
export function loadBrowserRuns(
  pageId: string,
  browser: string,
  warmMode: boolean = false,
  mode?: Mode
): RunResult[] {
  const dir = resultsDir(pageId, browser, mode);
  if (!fs.existsSync(dir)) return [];

  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json') && !f.startsWith('a11y-') && !f.startsWith('elements-'))
    .sort();

  const runs: RunResult[] = [];
  const currentBatch = process.env.PULSE_BATCH_ID;
  const omitted = (process.env.PULSE_COVERAGE_GAPS || '').split(',').includes(`performance/${browser}`);
  if (currentBatch && omitted) return [];
  for (const file of files) {
    try {
      const content = fs.readFileSync(path.join(dir, file), 'utf-8');
      const parsed = JSON.parse(content) as RunResult;
      if (currentBatch && parsed.batchId !== currentBatch) continue;
      const isWarm = parsed.warmCache === true || parsed.cacheMode === 'warm';
      if (warmMode !== isWarm) continue;
      if (parsed && parsed.metrics && parsed.metrics.navigationTiming) {
        runs.push(parsed);
      }
    } catch (_) {}
  }

  runs.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  return runs;
}

/**
 * Partitions chronological runs into all discrete execution batches.
 */
function partitionAllBatches(runs: RunResult[]): RunResult[][] {
  if (runs.length === 0) return [];

  const batches: RunResult[][] = [];
  let current: RunResult[] = [];

  for (const run of runs) {
    if (
      current.length > 0 &&
      (run.runNumber === 1 || run.runNumber <= current[current.length - 1].runNumber)
    ) {
      batches.push(current);
      current = [run];
    } else {
      current.push(run);
    }
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

/**
 * Partitions chronological runs into current and previous execution batches.
 * A new batch starts whenever `runNumber === 1` (after at least one run is in the current batch)
 * or when `runNumber <= previousRun.runNumber`.
 */
function partitionIntoBatches(runs: RunResult[]): {
  currentBatch: RunResult[];
  previousBatch: RunResult[];
} {
  const batches = partitionAllBatches(runs);
  if (batches.length === 0) {
    return { currentBatch: [], previousBatch: [] };
  }

  const currentBatch = batches[batches.length - 1] || [];
  const previousBatch = batches.length >= 2 ? batches[batches.length - 2] : [];

  return { currentBatch, previousBatch };
}

/**
 * Loads the most recent a11y-*.json file for a page and browser.
 */
export function loadLatestA11yResult(
  pageId: string,
  browser: string,
  mode?: Mode
): AccessibilityRunResult | undefined {
  if (process.env.PULSE_BATCH_ID && (process.env.PULSE_COVERAGE_GAPS || '').split(',').includes(`accessibility/${browser}`)) return undefined;
  const dir = resultsDir(pageId, browser, mode);
  if (!fs.existsSync(dir)) return undefined;

  const files = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('a11y-') && f.endsWith('.json'))
    .sort();

  for (const file of files.reverse()) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf-8')) as AccessibilityRunResult;
      if (!process.env.PULSE_BATCH_ID || parsed.batchId === process.env.PULSE_BATCH_ID) return parsed;
    } catch (_) {}
  }
  return undefined;
}

/**
 * Loads the most recent elements-*.json file for a page and browser.
 */
export function loadLatestElementCheckResult(
  pageId: string,
  browser: string,
  mode?: Mode
): { result: ElementCheckRunResult; fileTimestamp: string } | undefined {
  const dir = resultsDir(pageId, browser, mode);
  if (!fs.existsSync(dir)) return undefined;

  const files = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('elements-') && f.endsWith('.json'))
    .sort();

  for (const latestFile of files.reverse()) {
  try {
    const raw = fs.readFileSync(path.join(dir, latestFile), 'utf-8');
    const parsed = JSON.parse(raw) as ElementCheckRunResult;
    if (process.env.PULSE_BATCH_ID && parsed.batchId !== process.env.PULSE_BATCH_ID) continue;
    // Recover ISO timestamp from filename elements-YYYY-MM-DDTHH-mm-ss.sssZ.json
    const tsPart = latestFile.replace(/^elements-/, '').replace(/\.json$/, '');
    const isoTs = tsPart.replace(
      /^(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2})/,
      '$1:$2:$3'
    );
    return { result: parsed, fileTimestamp: isoTs };
  } catch (_) {
    continue;
  }
  }
  return undefined;
}

/**
 * Aggregates metrics for a single browser on a single page (before cross-browser fallback decoration).
 */
function aggregateBrowserRuns(
  pageId: string,
  pageName: string,
  browser: string,
  runs: RunResult[]
): BrowserPageAggregation | undefined {
  const { currentBatch, previousBatch } = partitionIntoBatches(runs);
  if (currentBatch.length === 0) return undefined;

  const latestRun = currentBatch[currentBatch.length - 1];
  const firstRun = currentBatch[0];

  const interactionCoverage = aggregateInteractionCoverage(currentBatch);

  const metricsMap: Record<string, AggregatedMetric> = {};

  for (const desc of METRIC_DESCRIPTORS) {
    const currentExtracted = currentBatch.map((r) => desc.extract(r));
    const measuredValues = currentExtracted
      .filter((m) => m.status === 'measured' && typeof m.value === 'number' && !Number.isNaN(m.value))
      .map((m) => m.value as number);

    // Determine primary status across the current batch
    let status: MetricStatus = 'not_measured';
    let reason: string | undefined;
    let rating: string | undefined;

    if (measuredValues.length > 0) {
      status = 'measured';
      // Take the rating from the latest measured run if present
      const latestWithRating = [...currentExtracted].reverse().find((m) => m.rating);
      rating = latestWithRating?.rating;
    } else if (currentExtracted.some((m) => m.status === 'unavailable')) {
      status = 'unavailable';
      reason = currentExtracted.find((m) => m.status === 'unavailable')?.reason;
    } else {
      status = 'not_measured';
      reason = currentExtracted.find((m) => m.reason)?.reason;
    }

    const med = median(measuredValues);
    const minVal = min(measuredValues);
    const maxVal = max(measuredValues);
    const p95 = percentile(measuredValues, 95);
    const p99 = percentile(measuredValues, 99);
    const p25 = percentile(measuredValues, 25);
    const p75 = percentile(measuredValues, 75);

    // Previous batch comparison (ONLY using genuinely measured values from that browser's previous batch)
    const prevExtracted = previousBatch.map((r) => desc.extract(r));
    const prevMeasured = prevExtracted
      .filter((m) => m.status === 'measured' && typeof m.value === 'number' && !Number.isNaN(m.value))
      .map((m) => m.value as number);
    const prevMed = median(prevMeasured);

    let delta: number | null = null;
    let deltaPercent: number | null = null;
    let direction: 'up' | 'down' | 'unchanged' | 'n/a' = 'n/a';

    if (status === 'measured' && med.value !== null && prevMed.value !== null) {
      delta = Number((med.value - prevMed.value).toFixed(4));
      if (prevMed.value !== 0) {
        deltaPercent = Number((((med.value - prevMed.value) / prevMed.value) * 100).toFixed(2));
      } else {
        deltaPercent = delta === 0 ? 0 : null;
      }
      direction = delta > 0 ? 'up' : delta < 0 ? 'down' : 'unchanged';
    }

    metricsMap[desc.key] = {
      key: desc.key,
      label: desc.label,
      unit: desc.defaultUnit,
      status,
      reason,
      rating,
      n: med.n,
      median: med.value,
      min: minVal.value,
      max: maxVal.value,
      p95,
      p99,
      p25,
      p75,
      iqr: p25.value !== null && p75.value !== null ? Number((p75.value - p25.value).toFixed(4)) : null,
      sampleClassification: sampleClassification(med.n),
      previousBatch: {
        previousMedian: prevMed.value,
        previousN: prevMed.n,
        delta,
        deltaPercent,
        direction,
      },
    };
  }

  // Aggregate raw per-call API latencies across the current batch for P95/P99 calculation
  const allApiLatencies: number[] = [];
  let totalApiCalls = 0;
  let failedApiCalls = 0;

  let totalPageErrors = 0;
  let totalConsoleErrors = 0;
  let totalFailedRequests = 0;
  const samplePageErrors = new Set<string>();
  const sampleConsoleErrors = new Set<string>();
  const sampleFailedUrls = new Set<string>();

  const slowUrlMap = new Map<string, { maxDurationMs: number; resourceType: string }>();
  const errorCountMap = new Map<string, RuntimeErrorAggregate>();
  let slowThresholdMs = 1000;

  const recordError = (type: 'pageerror' | 'console' | 'requestfailed', rawMsg: string) => {
    const cleanMsg = redactText(rawMsg);
    const mapKey = `${type}::${cleanMsg}`;
    const existing = errorCountMap.get(mapKey);
    if (existing) {
      existing.count += 1;
    } else {
      errorCountMap.set(mapKey, { type, message: cleanMsg, count: 1 });
    }
  };

  for (const run of currentBatch) {
    const rt = run.metrics.runtimeHealth;
    if (rt) {
      totalPageErrors += rt.pageErrors?.length || 0;
      for (const pe of rt.pageErrors || []) {
        samplePageErrors.add(redactText(pe.message));
        recordError('pageerror', pe.message);
      }

      totalConsoleErrors += rt.consoleErrors?.length || 0;
      for (const ce of rt.consoleErrors || []) {
        sampleConsoleErrors.add(redactText(ce.text));
        recordError('console', ce.text);
      }

      totalFailedRequests += rt.failedRequests?.length || 0;
      for (const fr of rt.failedRequests || []) {
        const cleanUrl = redactUrl(fr.url);
        const formatted = `${cleanUrl} (${redactText(fr.errorText)})`;
        sampleFailedUrls.add(formatted);
        recordError('requestfailed', `${fr.method || 'GET'} ${cleanUrl} - ${fr.errorText}`);
      }

      if (rt.apiCalls) {
        totalApiCalls += rt.apiCalls.totalCalls?.value || 0;
        failedApiCalls += rt.apiCalls.failedCalls?.value || 0;
        if (Array.isArray(rt.apiCalls.rawLatenciesMs)) {
          for (const lat of rt.apiCalls.rawLatenciesMs) {
            if (typeof lat === 'number' && !Number.isNaN(lat) && lat >= 0) {
              allApiLatencies.push(lat);
            }
          }
        }
      }
    }

    const net = run.metrics.networkFootprint;
    if (net) {
      slowThresholdMs = net.slowRequestThresholdMs || 1000;
      for (const sr of net.slowRequests || []) {
        const cleanSrUrl = redactUrl(sr.url);
        const existing = slowUrlMap.get(cleanSrUrl);
        if (!existing || sr.durationMs > existing.maxDurationMs) {
          slowUrlMap.set(cleanSrUrl, {
            maxDurationMs: sr.durationMs,
            resourceType: sr.resourceType,
          });
        }
      }
    }
  }

  const apiAvg =
    allApiLatencies.length > 0
      ? Number(
          (allApiLatencies.reduce((acc, v) => acc + v, 0) / allApiLatencies.length).toFixed(2)
        )
      : null;
  const apiMed = median(allApiLatencies);
  const apiMin = min(allApiLatencies);
  const apiMax = max(allApiLatencies);
  const apiP95 = percentile(allApiLatencies, 95);
  const apiP99 = percentile(allApiLatencies, 99);

  let lcpAttribution: LcpAttributionRecord | undefined = undefined;
  for (let idx = currentBatch.length - 1; idx >= 0; idx--) {
    const candidate = currentBatch[idx]?.metrics?.webVitals?.lcp?.lcpAttribution;
    if (candidate) {
      lcpAttribution = {
        ...candidate,
        ...(candidate.resourceUrl ? { resourceUrl: redactUrl(candidate.resourceUrl) } : {}),
      };
      break;
    }
  }

  let documentRequest: DocumentRequestRecord | undefined = undefined;
  for (let idx = currentBatch.length - 1; idx >= 0; idx--) {
    const docCandidate = currentBatch[idx]?.metrics?.navigationTiming?.documentRequest;
    if (docCandidate) {
      documentRequest = {
        ...docCandidate,
        url: redactUrl(docCandidate.url),
      };
      break;
    }
  }

  return {
    pageId,
    pageName,
    browser,
    browserVersion: latestRun.browserVersion,
    cacheMode: latestRun.warmCache === true || latestRun.cacheMode === 'warm' ? 'warm' : 'cold',
    throttling: {
      applied: latestRun.throttling.applied,
      reason: latestRun.throttling.reason,
    },
    currentBatchRunCount: currentBatch.length,
    ...(interactionCoverage ? { interactionCoverage } : {}),
    previousBatchRunCount: previousBatch.length,
    currentBatchTimestamps: {
      first: firstRun.timestamp,
      last: latestRun.timestamp,
    },
    metrics: metricsMap,
    ...(lcpAttribution ? { lcpAttribution } : {}),
    ...(documentRequest ? { documentRequest } : {}),
    apiLatencySummary: {
      sampleCount: allApiLatencies.length,
      totalCallsAcrossBatch: totalApiCalls,
      failedCallsAcrossBatch: failedApiCalls,
      errorRatePercent:
        totalApiCalls > 0 ? Number(((failedApiCalls / totalApiCalls) * 100).toFixed(2)) : 0,
      avgMs: apiAvg,
      medianMs: apiMed.value,
      minMs: apiMin.value,
      maxMs: apiMax.value,
      p95Ms: apiP95,
      p99Ms: apiP99,
      calls: (latestRun?.metrics?.runtimeHealth?.apiCalls?.calls || []).map((c) => {
        let queryParams = c.queryParams;
        if (!queryParams && c.url && c.url.includes('?')) {
          try {
            const parsedUrl = new URL(c.url);
            const extracted: Record<string, string> = {};
            for (const [k, v] of parsedUrl.searchParams.entries()) {
              const isSecret = /token|auth|password|secret|key|jwt|session/i.test(k);
              extracted[k] = isSecret ? '[REDACTED]' : v;
            }
            if (Object.keys(extracted).length > 0) {
              queryParams = extracted;
            }
          } catch (_) {
            // ignore
          }
        }

        const status = typeof c.status === 'number' ? c.status : null;
        const statusText = c.statusText || (status ? (status === 200 ? 'OK' : status === 202 ? 'Accepted' : String(status)) : undefined);

        return {
          url: redactUrl(c.url),
          method: c.method || 'GET',
          status,
          statusText,
          durationMs: typeof c.durationMs === 'number' ? c.durationMs : null,
          failed: Boolean(c.failed),
          timestamp: c.timestamp,
          queryParams,
          timing: c.timing,
          sizes: c.sizes,
          requestHeaders: c.requestHeaders,
          responseHeaders: c.responseHeaders,
          postData: c.postData,
        };
      }),
    },
    runtimeIssuesSummary: {
      totalPageErrors,
      totalConsoleErrors,
      totalFailedRequests,
      samplePageErrors: Array.from(samplePageErrors).slice(0, 5),
      sampleConsoleErrors: Array.from(sampleConsoleErrors).slice(0, 5),
      sampleFailedUrls: Array.from(sampleFailedUrls).slice(0, 5),
      aggregatedErrors: Array.from(errorCountMap.values()),
    },
    slowRequestsSummary: {
      thresholdMs: slowThresholdMs,
      count: slowUrlMap.size,
      urls: Array.from(slowUrlMap.entries()).map(([url, info]) => ({
        url: redactUrl(url),
        maxDurationMs: Number(info.maxDurationMs.toFixed(2)),
        resourceType: info.resourceType,
      })),
    },
    resourceWaterfall: (latestRun.metrics.networkFootprint?.resourceWaterfall || []).map((resource) => ({
      ...resource,
      url: redactUrl(resource.url),
    })),
    mainThreadDiagnostics: latestRun.metrics.networkFootprint?.mainThreadDiagnostics,
  };
}

function aggregateInteractionCoverage(runs: RunResult[]): DashboardInteractionCoverage | undefined {
  if (!runs.some((run) => run.interactionCoverage || run.interactionResults?.length)) return undefined;

  const configuredCount = Math.max(0, ...runs.map((run) => run.interactionCoverage?.configuredCount ?? 0));
  const groups = new Map<string, NonNullable<RunResult['interactionResults']>>();
  for (const run of runs) {
    for (const result of run.interactionResults || []) {
      const key = result.id || `${result.name}:${result.action}`;
      const group = groups.get(key) || [];
      group.push(result);
      groups.set(key, group);
    }
  }

  const interactions = Array.from(groups.entries()).map(([id, results]) => {
    const outcomes = results.map((result) => result.outcome);
    const allBlocked = outcomes.every((outcome) => outcome === 'blocked');
    const allSuccessful = outcomes.every((outcome) => outcome === 'ok');
    const status: DashboardInteractionCoverage['interactions'][number]['status'] = allBlocked
      ? 'Blocked'
      : allSuccessful
        ? 'Passed'
        : 'Failed';
    const timings = results
      .map((result) => result.observedInp)
      .filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0)
      .sort((a, b) => a - b);
    const middle = Math.floor(timings.length / 2);
    const eventTimingMs = timings.length === 0
      ? null
      : timings.length % 2 === 0
        ? Number(((timings[middle - 1] + timings[middle]) / 2).toFixed(2))
        : timings[middle];

    return {
      id,
      name: results[0].name,
      action: results[0].action,
      status,
      eventTimingMs,
      sampleCount: timings.length,
      minMs: timings.length ? timings[0] : null,
      maxMs: timings.length ? timings[timings.length - 1] : null,
    };
  });

  return {
    configuredCount,
    executedCount: interactions.filter((item) => item.status !== 'Blocked').length,
    successfulCount: interactions.filter((item) => item.status === 'Passed').length,
    failedCount: interactions.filter((item) => item.status !== 'Passed').length,
    runCount: runs.length,
    interactions,
  };
}

/**
 * Loads all capabilities reports from results/capabilities/<browser>.json.
 */
function loadCapabilities(): {
  capabilities: Record<string, CapabilitiesReport>;
  supportedEntryTypesMatrix: {
    allObservedTypes: string[];
    byBrowser: Record<string, string[]>;
  };
} {
  const capDir = path.resolve(process.cwd(), 'results/capabilities');
  const capabilities: Record<string, CapabilitiesReport> = {};
  const allTypesSet = new Set<string>();
  const byBrowser: Record<string, string[]> = {};

  if (fs.existsSync(capDir)) {
    const files = fs.readdirSync(capDir).filter((f) => f.endsWith('.json')).sort();
    for (const file of files) {
      try {
        const parsed = JSON.parse(
          fs.readFileSync(path.join(capDir, file), 'utf-8')
        ) as CapabilitiesReport;
        if (process.env.PULSE_BATCH_ID && (parsed.batchId !== process.env.PULSE_BATCH_ID || (process.env.PULSE_COVERAGE_GAPS || '').split(',').includes(`probe/${parsed.browser}`))) continue;
        capabilities[parsed.browser] = parsed;
        byBrowser[parsed.browser] = parsed.supportedEntryTypes || [];
        for (const t of parsed.supportedEntryTypes || []) {
          allTypesSet.add(t);
        }
      } catch (_) {}
    }
  }

  return {
    capabilities,
    supportedEntryTypesMatrix: {
      allObservedTypes: Array.from(allTypesSet).sort(),
      byBrowser,
    },
  };
}

/**
 * Aggregates one resolved page variant (pageId + mode) across all browser projects.
 */
function aggregatePageVariant(pageConfig: PageConfig): PageAggregation {
  const mode = pageConfig.mode;
  const browsersMap: Partial<Record<BrowserProject, BrowserPageAggregation>> = {};
  const warmCacheBrowsersMap: Partial<Record<BrowserProject, BrowserPageAggregation>> = {};

  for (const project of BROWSER_PROJECTS) {
    const runs = loadBrowserRuns(pageConfig.id, project, false, mode);
    const agg = aggregateBrowserRuns(pageConfig.id, pageConfig.name, project, runs);
    if (agg) {
      browsersMap[project] = agg;
    }

    const warmRuns = loadBrowserRuns(pageConfig.id, project, true, mode);
    const warmAgg = aggregateBrowserRuns(pageConfig.id, pageConfig.name, project, warmRuns);
    if (warmAgg) {
      warmCacheBrowsersMap[project] = warmAgg;
    }
  }

  const chromiumAgg = browsersMap.chromium;
  const chromiumReferenceAvailable = !!chromiumAgg;
  const chromiumMissingMessage = chromiumReferenceAvailable
    ? undefined
    : `Reference browser (chromium) has no recorded runs in results/${
        mode ? `${mode}/` : ''
      }${pageConfig.id}/chromium/. Fallback (†chromium) and cross-browser deltas vs chromium cannot be computed.`;

  // Apply Rule 3 Fallback ONLY for status === "unavailable" in non-chromium browsers
  for (const project of ['chromium-unthrottled', 'firefox', 'webkit'] as const) {
    const bAgg = browsersMap[project];
    if (!bAgg) continue;

    for (const desc of METRIC_DESCRIPTORS) {
      const metric = bAgg.metrics[desc.key];
      if (!metric) continue;

      if (metric.status === 'unavailable') {
        const refMetric = chromiumAgg?.metrics[desc.key];
        if (
          chromiumReferenceAvailable &&
          refMetric &&
          refMetric.status === 'measured' &&
          refMetric.median !== null
        ) {
          metric.fallback = {
            applied: true,
            sourceBrowser: 'chromium',
            value: refMetric.median,
            unit: metric.unit,
            marker: `${refMetric.median}${metric.unit ? ' ' + metric.unit : ''} †chromium`,
            reason: metric.reason || 'Metric unavailable in this browser engine',
          };
        } else {
          const missingReason = !chromiumReferenceAvailable
            ? `No chromium reference results found for page "${pageConfig.id}" (${mode || 'default'})`
            : `Chromium reference metric is also ${refMetric?.status || 'missing'}`;
          metric.fallback = {
            applied: false,
            sourceBrowser: 'chromium',
            value: null,
            unit: metric.unit,
            marker: `unavailable (no †chromium fallback: ${missingReason})`,
            reason: metric.reason || 'Metric unavailable in this browser engine',
            missingReferenceWarning: missingReason,
          };
        }
      }
    }
  }

  // Build Cross-Browser Comparison Table (using ONLY genuinely measured values for deltas)
  const crossBrowserTable: CrossBrowserRow[] = [];

  for (const desc of METRIC_DESCRIPTORS) {
    const refMetric = chromiumAgg?.metrics[desc.key];
    const chromiumRef = {
      present: !!chromiumAgg,
      status: (refMetric ? refMetric.status : 'missing_browser_runs') as
        | MetricStatus
        | 'missing_browser_runs',
      median: refMetric ? refMetric.median : null,
      n: refMetric ? refMetric.n : 0,
      reason: !chromiumAgg ? chromiumMissingMessage : refMetric?.reason,
    };

    const buildCell = (
      targetBrowser: 'chromium-unthrottled' | 'firefox' | 'webkit'
    ): CrossBrowserCell => {
      const targetAgg = browsersMap[targetBrowser];
      if (!targetAgg) {
        return {
          browser: targetBrowser,
          status: 'missing_browser_runs',
          median: null,
          unit: desc.defaultUnit,
          n: 0,
          deltaVsChromium: null,
          deltaPercentVsChromium: null,
          directionVsChromium: 'n/a',
          reason: `No runs recorded for ${targetBrowser}`,
        };
      }

      const m = targetAgg.metrics[desc.key];
      let deltaVsChromium: number | null = null;
      let deltaPercentVsChromium: number | null = null;
      let directionVsChromium: 'slower' | 'faster' | 'same' | 'n/a' = 'n/a';

      if (
        m.status === 'measured' &&
        m.median !== null &&
        chromiumRef.present &&
        chromiumRef.status === 'measured' &&
        chromiumRef.median !== null
      ) {
        deltaVsChromium = Number((m.median - chromiumRef.median).toFixed(4));
        if (chromiumRef.median !== 0) {
          deltaPercentVsChromium = Number(
            (((m.median - chromiumRef.median) / chromiumRef.median) * 100).toFixed(2)
          );
        } else {
          deltaPercentVsChromium = deltaVsChromium === 0 ? 0 : null;
        }
        directionVsChromium =
          deltaVsChromium > 0 ? 'slower' : deltaVsChromium < 0 ? 'faster' : 'same';
      }

      return {
        browser: targetBrowser,
        status: m.status,
        median: m.median,
        unit: m.unit,
        n: m.n,
        deltaVsChromium,
        deltaPercentVsChromium,
        directionVsChromium,
        fallback: m.fallback,
        reason: m.reason,
      };
    };

    crossBrowserTable.push({
      metricKey: desc.key,
      label: desc.label,
      unit: desc.defaultUnit,
      chromiumRef,
      comparisons: {
        'chromium-unthrottled': buildCell('chromium-unthrottled'),
        firefox: buildCell('firefox'),
        webkit: buildCell('webkit'),
      },
    });
  }

  // Load latest Accessibility audits for this mode
  const accessibilityMap: Partial<
    Record<'chromium' | 'firefox' | 'webkit', AccessibilityRunResult>
  > = {};
  for (const b of ['chromium', 'firefox', 'webkit'] as const) {
    const a11y = loadLatestA11yResult(pageConfig.id, b, mode);
    if (a11y) {
      accessibilityMap[b] = a11y;
    }
  }

  return {
    pageId: pageConfig.id,
    pageName: pageConfig.name,
    url: pageConfig.url,
    requiresAuth: pageConfig.requiresAuth,
    chromiumReferenceAvailable,
    chromiumMissingMessage,
    browsers: browsersMap,
    warmCacheBrowsers: warmCacheBrowsersMap,
    crossBrowserTable,
    accessibility: accessibilityMap,
  };
}

/**
 * Main aggregation entrypoint.
 */
export function runAggregation(): FullAggregatedReport {
  const pages = process.env.PULSE_BATCH_ID ? getActivePages() : getAllPages();
  const { capabilities, supportedEntryTypesMatrix } = loadCapabilities();

  const pageAggregations: PageAggregation[] = pages.map((pageConfig) =>
    aggregatePageVariant(pageConfig)
  );

  const report: FullAggregatedReport = {
    generatedAt: new Date().toISOString(),
    capabilities,
    supportedEntryTypesMatrix,
    pages: pageAggregations,
  };

  const reportsDir = path.resolve(process.cwd(), 'reports');
  if (!fs.existsSync(reportsDir)) {
    fs.mkdirSync(reportsDir, { recursive: true });
  }

  const outPath = path.join(reportsDir, 'aggregated.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf-8');
  console.log(`[Aggregator] Wrote aggregated report data to ${outPath}`);

  emitDashboardContract(report);

  return report;
}

/**
 * Converts an internal AggregatedMetric into a contract-compliant DashboardMetric.
 * Enforces BACKEND.md Rule 3:
 * - Fallback is ONLY populated in `fallback: { value, from: "chromium" }` when status === "unavailable"
 * - `median`, `min`, `max`, and `deltaPct` NEVER contain fallback values.
 */
function toDashboardMetric(
  metric: AggregatedMetric | undefined,
  defaultUnit: string,
  missingRunsReason: string
): DashboardMetric {
  if (!metric) {
    return {
      unit: defaultUnit,
      status: 'not_measured',
      reason: missingRunsReason,
      median: null,
      min: null,
      max: null,
      n: 0,
    };
  }

  if (metric.status === 'measured') {
    return {
      unit: metric.unit,
      status: 'measured',
      median: metric.median,
      min: metric.min,
      max: metric.max,
      n: metric.n,
      ...(metric.previousBatch.previousMedian !== null
        ? {
            previousMedian: metric.previousBatch.previousMedian,
            deltaPct: metric.previousBatch.deltaPercent,
          }
        : {}),
      ...(metric.rating ? { rating: metric.rating } : {}),
    };
  }

  if (metric.status === 'unavailable') {
    const hasChromiumFallback =
      metric.fallback?.applied === true &&
      typeof metric.fallback.value === 'number' &&
      !Number.isNaN(metric.fallback.value);

    return {
      unit: metric.unit,
      status: 'unavailable',
      reason: metric.reason || 'Metric unavailable in this browser engine',
      median: null,
      min: null,
      max: null,
      n: 0,
      ...(hasChromiumFallback
        ? {
            fallback: {
              value: metric.fallback!.value as number,
              from: 'chromium' as const,
            },
          }
        : {}),
    };
  }

  return {
    unit: metric.unit,
    status: 'not_measured',
    reason: metric.reason || missingRunsReason,
    median: null,
    min: null,
    max: null,
    n: 0,
  };
}

/**
 * Extracts a single batch's genuinely measured median for history time-series points.
 * Never returns fallback values.
 */
function extractBatchMeasuredMedian(
  batch: RunResult[],
  extractor: (r: RunResult) => MetricValue | undefined
): number | null {
  const vals: number[] = [];
  for (const r of batch) {
    const mv = extractor(r);
    if (mv && mv.status === 'measured' && typeof mv.value === 'number' && !Number.isNaN(mv.value)) {
      vals.push(mv.value);
    }
  }
  return median(vals).value;
}

/**
 * Builds browser entries and summary notes for a single resolved page variant (pageId + mode).
 */
function buildVariantDashboardBrowsers(
  pageConfig: PageConfig,
  pageAgg: PageAggregation | undefined,
  capabilities: Record<string, CapabilitiesReport>,
  lcpPaintDir: string,
  notes: string[]
): Record<BrowserProject, DashboardBrowserPageEntry> {
  const variantMode = pageConfig.mode || (pageConfig.requiresAuth ? 'auth' : 'public');
  const browsersRecord = {} as Record<BrowserProject, DashboardBrowserPageEntry>;

  const missingPerfBrowsers: string[] = [];
  const missingA11yBrowsers: string[] = [];
  const skippedElementBrowsers: { browser: string; reason: string }[] = [];

  for (const project of BROWSER_PROJECTS) {
    const bAgg = pageAgg?.browsers[project];
    const latestElements = loadLatestElementCheckResult(pageConfig.id, project, variantMode);
    const latestA11y =
      project !== 'chromium-unthrottled'
        ? pageAgg?.accessibility[project as 'chromium' | 'firefox' | 'webkit']
        : undefined;

    if (!bAgg) {
      missingPerfBrowsers.push(project);
    }
    if (project !== 'chromium-unthrottled' && !latestA11y) {
      missingA11yBrowsers.push(project);
    }
    if (latestElements?.result.status === 'skipped') {
      skippedElementBrowsers.push({
        browser: project,
        reason: redactText(latestElements.result.skippedReason || 'Skipped'),
      });
    }

    const browserVersion =
      bAgg?.browserVersion ||
      latestElements?.result.browserVersion ||
      latestA11y?.browserVersion ||
      capabilities[project]?.browserVersion ||
      'unknown';

    const throttling = bAgg?.throttling ??
      (project === 'chromium'
        ? { applied: true }
        : project === 'chromium-unthrottled'
        ? { applied: false, reason: 'Unthrottled Chromium control project' }
        : {
            applied: false,
            reason: 'Engine does not support Chrome DevTools Protocol',
          });

    const lastRunAt =
      bAgg?.currentBatchTimestamps.last ||
      latestA11y?.timestamp ||
      latestElements?.fileTimestamp ||
      null;

    const noPerfReason = `No performance runs recorded yet for page "${pageConfig.id}" (${variantMode}) on ${project}`;

    // 1. Vitals
    const lcpMetricOut = toDashboardMetric(bAgg?.metrics['webVitals.lcp'], 'ms', noPerfReason);
    const rawLcpShot = path.join(resultsDir(pageConfig.id, project, variantMode), 'lcp-paint.png');
    let screenshotRelPath: string | undefined = undefined;
    if (fs.existsSync(rawLcpShot)) {
      const destShotName = `${pageConfig.id}-${variantMode}-${project}.png`;
      fs.copyFileSync(rawLcpShot, path.join(lcpPaintDir, destShotName));
      screenshotRelPath = `lcp-paint/${destShotName}`;
    }
      if (bAgg?.lcpAttribution || screenshotRelPath) {
        lcpMetricOut.lcpAttribution = {
          ...(bAgg?.lcpAttribution || {}),
          ...(screenshotRelPath ? { screenshotRelPath } : {}),
        };
      }

      const vitals = {
        lcp: lcpMetricOut,
        inp: toDashboardMetric(
          bAgg?.metrics['webVitals.inp'],
          'ms',
          Array.isArray(pageConfig.interactions) && pageConfig.interactions.length > 0
            ? noPerfReason
            : 'No scripted interactions configured for this page in config/pages.json'
        ),
        cls: toDashboardMetric(bAgg?.metrics['webVitals.cls'], '', noPerfReason),
        fcp: toDashboardMetric(bAgg?.metrics['webVitals.fcp'], 'ms', noPerfReason),
        ttfb: toDashboardMetric(bAgg?.metrics['webVitals.ttfb'], 'ms', noPerfReason),
      };

      // 2. Navigation (segments with % of total + milestones)
      const navigation: Record<string, DashboardMetric> = {
        total: toDashboardMetric(bAgg?.metrics['nav.total'], 'ms', noPerfReason),
        prefetchQueue: toDashboardMetric(bAgg?.metrics['nav.segment.prefetchQueue'], 'ms', noPerfReason),
        prefetchQueuePct: toDashboardMetric(bAgg?.metrics['nav.segment.prefetchQueuePct'], '%', noPerfReason),
        redirect: toDashboardMetric(bAgg?.metrics['nav.segment.redirect'], 'ms', noPerfReason),
        redirectPct: toDashboardMetric(bAgg?.metrics['nav.segment.redirectPct'], '%', noPerfReason),
        dns: toDashboardMetric(bAgg?.metrics['nav.segment.dns'], 'ms', noPerfReason),
        dnsPct: toDashboardMetric(bAgg?.metrics['nav.segment.dnsPct'], '%', noPerfReason),
        tcpConnect: toDashboardMetric(bAgg?.metrics['nav.segment.tcpConnect'], 'ms', noPerfReason),
        tcpConnectPct: toDashboardMetric(bAgg?.metrics['nav.segment.tcpConnectPct'], '%', noPerfReason),
        tls: toDashboardMetric(bAgg?.metrics['nav.segment.tls'], 'ms', noPerfReason),
        tlsPct: toDashboardMetric(bAgg?.metrics['nav.segment.tlsPct'], '%', noPerfReason),
        serverWait: toDashboardMetric(bAgg?.metrics['nav.segment.serverWait'], 'ms', noPerfReason),
        serverWaitPct: toDashboardMetric(bAgg?.metrics['nav.segment.serverWaitPct'], '%', noPerfReason),
        contentDownload: toDashboardMetric(bAgg?.metrics['nav.segment.contentDownload'], 'ms', noPerfReason),
        contentDownloadPct: toDashboardMetric(bAgg?.metrics['nav.segment.contentDownloadPct'], '%', noPerfReason),
        domProcessing: toDashboardMetric(bAgg?.metrics['nav.segment.domProcessing'], 'ms', noPerfReason),
        domProcessingPct: toDashboardMetric(bAgg?.metrics['nav.segment.domProcessingPct'], '%', noPerfReason),
        loadEvent: toDashboardMetric(bAgg?.metrics['nav.segment.loadEvent'], 'ms', noPerfReason),
        loadEventPct: toDashboardMetric(bAgg?.metrics['nav.segment.loadEventPct'], '%', noPerfReason),
        ttfb: toDashboardMetric(bAgg?.metrics['nav.milestone.ttfb'], 'ms', noPerfReason),
        domInteractive: toDashboardMetric(bAgg?.metrics['nav.milestone.domInteractive'], 'ms', noPerfReason),
        domContentLoaded: toDashboardMetric(bAgg?.metrics['nav.milestone.domContentLoaded'], 'ms', noPerfReason),
        firstPaint: toDashboardMetric(bAgg?.metrics['nav.milestone.firstPaint'], 'ms', noPerfReason),
        layoutAndPaint: toDashboardMetric(bAgg?.metrics['nav.milestone.layoutAndPaint'], 'ms', noPerfReason),
        cdpLayoutDuration: toDashboardMetric(bAgg?.metrics['nav.milestone.cdpLayoutDurationMs'], 'ms', noPerfReason),
      };

      // 3. Footprint
      const status2xx = bAgg?.metrics['net.status2xx'];
      const status3xx = bAgg?.metrics['net.status3xx'];
      const status4xx = bAgg?.metrics['net.status4xx'];
      const status5xx = bAgg?.metrics['net.status5xx'];
      const hasStatusDist = status2xx?.status === 'measured';
      // HTTP response buckets are discrete counts. The aggregate metric uses a
      // median, which can be fractional for an even number of runs (for
      // example, 33 and 34 => 33.5). Round only at the dashboard contract
      // boundary so the statistical aggregate remains precise internally while
      // emitted status counts remain valid non-negative integers.
      const dashboardStatusCount = (metric: typeof status2xx): number =>
        Math.max(0, Math.round(metric?.median ?? 0));

      const footprint: DashboardFootprint = {
        status: bAgg ? 'measured' : 'not_measured',
        ...(!bAgg ? { reason: noPerfReason } : {}),
        weight: toDashboardMetric(bAgg?.metrics['net.totalPageWeightBytes'], 'bytes', noPerfReason),
        requests: toDashboardMetric(bAgg?.metrics['net.totalRequests'], 'requests', noPerfReason),
        jsBytes: toDashboardMetric(bAgg?.metrics['net.jsBytes'], 'bytes', noPerfReason),
        jsPctOfTransfer: toDashboardMetric(bAgg?.metrics['net.jsPct'], '%', noPerfReason),
        imagesBytes: toDashboardMetric(bAgg?.metrics['net.imagesMediaBytes'], 'bytes', noPerfReason),
        imagesPctOfTransfer: toDashboardMetric(bAgg?.metrics['net.imagesMediaPct'], '%', noPerfReason),
        cssFontBytes: toDashboardMetric(bAgg?.metrics['net.cssWebfontBytes'], 'bytes', noPerfReason),
        cssFontPctOfTransfer: toDashboardMetric(bAgg?.metrics['net.cssWebfontPct'], '%', noPerfReason),
        redirectCount: toDashboardMetric(bAgg?.metrics['net.redirectCount'], 'redirects', noPerfReason),
        statusDistribution: {
          status: hasStatusDist ? 'measured' : 'not_measured',
          ...(!hasStatusDist ? { reason: noPerfReason } : {}),
          '2xx': hasStatusDist ? dashboardStatusCount(status2xx) : null,
          '3xx': hasStatusDist ? dashboardStatusCount(status3xx) : null,
          '4xx': hasStatusDist ? dashboardStatusCount(status4xx) : null,
          '5xx': hasStatusDist ? dashboardStatusCount(status5xx) : null,
        },
        slowRequests: bAgg
          ? bAgg.slowRequestsSummary.urls.map((sr) => ({
              url: redactUrl(sr.url),
              ms: sr.maxDurationMs,
            }))
          : [],
        resourceWaterfall: bAgg?.resourceWaterfall || [],
        ...(bAgg?.mainThreadDiagnostics
          ? { mainThreadDiagnostics: bAgg.mainThreadDiagnostics }
          : {}),
      };

      // 4. Runtime
      const runtime: DashboardRuntime = bAgg
        ? {
            status: 'measured',
            errors: bAgg.runtimeIssuesSummary.aggregatedErrors,
            api: {
              status: 'measured',
              n: bAgg.apiLatencySummary.sampleCount,
              avgMs: bAgg.apiLatencySummary.avgMs,
              p95Ms: bAgg.apiLatencySummary.p95Ms.value,
              p99Ms: bAgg.apiLatencySummary.p99Ms.value,
              errorRate: bAgg.apiLatencySummary.errorRatePercent,
              p95LowConfidence: bAgg.apiLatencySummary.p95Ms.confidence === 'low',
              p99LowConfidence: bAgg.apiLatencySummary.p99Ms.confidence === 'low',
              calls: bAgg.apiLatencySummary.calls || [],
            },
          }
        : {
            status: 'not_measured',
            reason: noPerfReason,
            errors: [],
            api: {
              status: 'not_measured',
              reason: noPerfReason,
              n: 0,
              avgMs: null,
              p95Ms: null,
              p99Ms: null,
              errorRate: null,
              p95LowConfidence: true,
              p99LowConfidence: true,
              calls: [],
            },
          };

      // 5. Accessibility
      let accessibility: DashboardAccessibility;
      if (latestA11y) {
        const grouped = latestA11y.accessibility.groupedByImpact;
        const allViolations = [
          ...(grouped.Critical || []),
          ...(grouped.Serious || []),
          ...(grouped.Moderate || []),
          ...(grouped.Minor || []),
        ].map((v) => ({
          id: v.id,
          impact: v.impact,
          description: redactText(v.description),
          wcagTags: v.wcagTags || [],
          selectors: v.affectedSelectors || [],
          affectedNodes: v.affectedNodes || [],
        }));

        accessibility = {
          status: 'measured',
          bySeverity: {
            critical: latestA11y.accessibility.countsByImpact.Critical.value ?? 0,
            serious: latestA11y.accessibility.countsByImpact.Serious.value ?? 0,
            moderate: latestA11y.accessibility.countsByImpact.Moderate.value ?? 0,
            minor: latestA11y.accessibility.countsByImpact.Minor.value ?? 0,
          },
          violations: allViolations,
        };
      } else {
        const a11yReason =
          project === 'chromium-unthrottled'
            ? 'Accessibility audits do not run on chromium-unthrottled control project'
            : `No accessibility audit recorded yet for page "${pageConfig.id}" on ${project}`;
        accessibility = {
          status: 'not_measured',
          reason: a11yReason,
          bySeverity: {
            critical: null,
            serious: null,
            moderate: null,
            minor: null,
          },
          violations: [],
        };
      }

      // 6. Elements
      let elements: DashboardElements;
      if (latestElements) {
        const elRes = latestElements.result;
        const missingList = elRes.missing || [];
        let elScreenshotRelPath: string | undefined = undefined;
        let missingDetails: { name: string; selector?: string }[] | undefined = undefined;

        if (elRes.status === 'failed') {
          missingDetails = missingList.map((missingName) => {
            const matchedEl = pageConfig.elements.find((e) => e.name === missingName);
            return {
              name: missingName,
              ...(matchedEl?.selector ? { selector: matchedEl.selector } : {}),
            };
          });

          const elementFailuresDir = path.join(path.dirname(lcpPaintDir), 'element-failures');
          fs.mkdirSync(elementFailuresDir, { recursive: true });

          let sourceFailPng: string | null = null;
          const directFailPng = path.join(
            resultsDir(pageConfig.id, project, variantMode),
            'element-failed.png'
          );
          if (fs.existsSync(directFailPng)) {
            sourceFailPng = directFailPng;
          } else {
            const testResultsDir = path.resolve(process.cwd(), 'test-results');
            if (fs.existsSync(testResultsDir)) {
              const modePrefix = variantMode.slice(0, 4).toLowerCase();
              const candidates = fs
                .readdirSync(testResultsDir, { withFileTypes: true })
                .filter(
                  (d) =>
                    d.isDirectory() &&
                    d.name.toLowerCase().includes(pageConfig.id.toLowerCase()) &&
                    d.name.toLowerCase().includes(modePrefix) &&
                    d.name.toLowerCase().endsWith(`-${project.toLowerCase()}`)
                )
                .map((d) => path.join(testResultsDir, d.name, 'test-failed-1.png'))
                .filter((p) => fs.existsSync(p));
              if (candidates.length > 0) {
                sourceFailPng = candidates[candidates.length - 1];
              }
            }
          }

          if (sourceFailPng) {
            const destFailName = `${pageConfig.id}-${variantMode}-${project}.png`;
            fs.copyFileSync(sourceFailPng, path.join(elementFailuresDir, destFailName));
            elScreenshotRelPath = `element-failures/${destFailName}`;
          }
        }

        elements = {
          status: elRes.status,
          interactionResults: publishInteractionArtifacts(elRes.interactionResults),
          missing: missingList,
          ...(missingDetails && missingDetails.length > 0 ? { missingDetails } : {}),
          ...(elScreenshotRelPath ? { screenshotRelPath: elScreenshotRelPath } : {}),
          ...(Array.isArray(elRes.optionalMissing) && elRes.optionalMissing.length > 0
            ? { optionalMissing: elRes.optionalMissing }
            : {}),
          ...(elRes.skippedReason ? { skippedReason: redactText(elRes.skippedReason) } : {}),
        };
      } else {
        const elReason =
          project === 'chromium-unthrottled'
            ? 'Element baseline specs do not run on chromium-unthrottled control project'
            : `No element check result recorded yet for page "${pageConfig.id}" on ${project}`;
        elements = {
          status: 'not_measured',
          missing: [],
          reason: elReason,
        };
      }

      browsersRecord[project] = {
        browser: project,
        browserVersion,
        throttling,
        runCount: bAgg ? bAgg.currentBatchRunCount : 0,
        ...(bAgg?.interactionCoverage ? { interactionCoverage: bAgg.interactionCoverage } : {}),
        lastRunAt,
        warmCache: false,
        vitals,
        navigation,
        ...(bAgg?.documentRequest ? { documentRequest: bAgg.documentRequest } : {}),
        footprint,
        runtime,
        accessibility,
        elements,
      };
    }

  // Coverage & skip notes for index.json
  if (skippedElementBrowsers.length > 0) {
    const bList = skippedElementBrowsers.map((s) => s.browser).join(', ');
    notes.push(
      `${pageConfig.id} (${variantMode}) skipped on ${bList}: ${skippedElementBrowsers[0].reason}`
    );
  }
  if (missingPerfBrowsers.length > 0) {
    notes.push(
      `${pageConfig.id} (${variantMode}): no performance runs recorded on ${missingPerfBrowsers.join(', ')}`
    );
  }
  if (missingA11yBrowsers.length > 0) {
    notes.push(
      `${pageConfig.id} (${variantMode}): no accessibility audit recorded on ${missingA11yBrowsers.join(', ')}`
    );
  }

  return browsersRecord;
}

/**
 * Emits reports/dashboard/index.json, reports/dashboard/pages/<pageId>.json,
 * and reports/dashboard/history/<pageId>.json per BACKEND.md, preserving separate
 * public and auth variant telemetry per page.
 */
export function emitDashboardContract(report: FullAggregatedReport): {
  index: DashboardIndexFile;
  pages: Record<string, DashboardPageFile>;
  history: Record<string, DashboardHistoryFile>;
} {
  const settings = getSettings();
  const scopedPages = process.env.PULSE_BATCH_ID ? getActivePages() : getAllPages();
  const scopedIds = new Set(scopedPages.map((p) => p.id));
  const pageDefinitions = getAllPageDefinitions().filter((def) => scopedIds.has(def.id));
  const generatedAt = report.generatedAt;
  const batchId = process.env.PULSE_BATCH_ID || `batch-${generatedAt.replace(/[:.]/g, '-')}`;

  const dashDir = path.resolve(process.env.PULSE_DASHBOARD_OUTPUT_DIR ?? path.join(process.cwd(), 'reports/dashboard'));
  const pagesDir = path.join(dashDir, 'pages');
  const historyDir = path.join(dashDir, 'history');
  const lcpPaintDir = path.join(dashDir, 'lcp-paint');

  fs.mkdirSync(pagesDir, { recursive: true });
  fs.mkdirSync(historyDir, { recursive: true });
  fs.mkdirSync(lcpPaintDir, { recursive: true });

  const notes: string[] = [];
  if (process.env.PULSE_COVERAGE_GAPS) {
    for (const gap of process.env.PULSE_COVERAGE_GAPS.split(',').filter(Boolean)) notes.push(`Current batch coverage gap: ${gap}; older results are excluded from this batch's current measurements.`);
  }
  const emittedPages: Record<string, DashboardPageFile> = {};
  const emittedHistory: Record<string, DashboardHistoryFile> = {};
  const indexPages: DashboardIndexFile['pages'] = [];

  for (const def of pageDefinitions) {
    const supportedModes = Object.keys(def.variants) as Mode[];
    const variantsMap: Partial<Record<'public' | 'auth', DashboardPageVariantEntry>> = {};
    const historyPoints: DashboardHistoryPoint[] = [];

    for (const variantMode of supportedModes) {
      const variantConfig = flattenVariant(def, variantMode);
      if (!variantConfig) continue;
      const matchingReportAgg = report.pages.find(
        (p) => p.pageId === def.id && p.requiresAuth === (variantMode === 'auth')
      );
      const variantAgg =
        matchingReportAgg || aggregatePageVariant(variantConfig);

      const browsersRecord = buildVariantDashboardBrowsers(
        variantConfig,
        variantAgg,
        report.capabilities,
        lcpPaintDir,
        notes
      );

      variantsMap[variantMode] = {
        mode: variantMode,
        requiresAuth: variantMode === 'auth',
        url: redactUrl(variantConfig.url),
        elements: (variantConfig.elements || []).map((e) => ({
          interaction: { elementSchemaVersion: e.elementSchemaVersion, id: e.id, pageId: e.pageId, mode: e.mode,
            interactionPath: e.interactionPath, expectedState: e.expectedState, initialVisibility: e.initialVisibility,
            discoveryState: e.discoveryState, framePath: e.framePath, urlPolicy: e.urlPolicy,
            approvalStatus: e.approvalStatus, pathValidation: e.pathValidation, reviewReasons: e.reviewReasons },
          name: e.name,
          selector: e.selector,
          ...(e.check ? { check: e.check } : {}),
          ...(e.optional !== undefined ? { optional: e.optional } : {}),
          ...(e.expectText !== undefined ? { expectText: e.expectText } : {}),
          ...(e.timeoutMs !== undefined ? { timeoutMs: e.timeoutMs } : {}),
          ...(e.frame ? { frame: e.frame } : {}),
          ...(e.triggeredBy ? { triggeredBy: e.triggeredBy } : {}),
          ...(e.multiple !== undefined ? { multiple: e.multiple } : {}),
        })),
        browsers: browsersRecord,
      };

      for (const project of BROWSER_PROJECTS) {
        const allColdRuns = loadBrowserRuns(def.id, project, false, variantMode);
        const batches = partitionAllBatches(allColdRuns);

        batches.forEach((batch, idx) => {
          const lastInBatch = batch[batch.length - 1];
          const ts = lastInBatch.timestamp;
          const pointBatchId = `batch-${variantMode}-${idx + 1}-${ts.replace(/[:.]/g, '-')}`;

          const batchApiLatencies: number[] = [];
          for (const r of batch) {
            for (const lat of r.metrics.runtimeHealth?.apiCalls.rawLatenciesMs || []) {
              if (typeof lat === 'number' && !Number.isNaN(lat) && lat >= 0) {
                batchApiLatencies.push(lat);
              }
            }
          }
          const batchApiAvg =
            batchApiLatencies.length > 0
              ? Number(
                  (
                    batchApiLatencies.reduce((acc, v) => acc + v, 0) / batchApiLatencies.length
                  ).toFixed(2)
                )
              : null;

          historyPoints.push({
            batchId: pointBatchId,
            timestamp: ts,
            browser: project,
            mode: variantMode,
            runCount: batch.length,
            metrics: {
              lcp: extractBatchMeasuredMedian(batch, (r) => r.metrics.webVitals?.lcp),
              inp: extractBatchMeasuredMedian(batch, (r) => r.metrics.webVitals?.inp),
              cls: extractBatchMeasuredMedian(batch, (r) => r.metrics.webVitals?.cls),
              fcp: extractBatchMeasuredMedian(batch, (r) => r.metrics.webVitals?.fcp),
              ttfb: extractBatchMeasuredMedian(batch, (r) => r.metrics.webVitals?.ttfb),
              totalNavMs: extractBatchMeasuredMedian(
                batch,
                (r) => r.metrics.navigationTiming?.totalNavigationTimeMs
              ),
              weight: extractBatchMeasuredMedian(
                batch,
                (r) => r.metrics.networkFootprint?.totalPageWeightBytes
              ),
              requests: extractBatchMeasuredMedian(
                batch,
                (r) => r.metrics.networkFootprint?.totalRequests
              ),
              apiAvgMs: batchApiAvg,
            },
          });
        });
      }
    }

    const primaryMode: Mode = variantsMap.public ? 'public' : 'auth';
    const primaryVariant = variantsMap[primaryMode]!;

    const pageFile: DashboardPageFile = {
      schemaVersion: DASHBOARD_SCHEMA_VERSION,
      generatedAt,
      pageId: def.id,
      pageName: def.name,
      url: primaryVariant.url,
      requiresAuth: primaryVariant.requiresAuth,
      elements: primaryVariant.elements,
      browsers: primaryVariant.browsers,
      variants: variantsMap,
    };

    emittedPages[def.id] = pageFile;

    historyPoints.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

    const historyFile: DashboardHistoryFile = {
      schemaVersion: DASHBOARD_SCHEMA_VERSION,
      generatedAt,
      pageId: def.id,
      status: historyPoints.length > 0 ? 'measured' : 'not_measured',
      ...(historyPoints.length === 0
        ? { reason: `No performance batches recorded yet for page "${def.id}"` }
        : {}),
      points: historyPoints,
    };

    emittedHistory[def.id] = historyFile;

    indexPages.push({
      id: def.id,
      name: def.name,
      url: primaryVariant.url,
      requiresAuth: primaryVariant.requiresAuth,
      supportedModes,
    });
  }

  notes.push(
    'chromium-unthrottled runs performance benchmarks only (control group for fair comparison with firefox/webkit); element and accessibility specs run on chromium, firefox, webkit.'
  );

  const indexFile: DashboardIndexFile = {
    schemaVersion: DASHBOARD_SCHEMA_VERSION,
    generatedAt,
    batchId,
    pages: indexPages,
    browsers: [...BROWSER_PROJECTS],
    runsPerPage: process.env.RUNS ? Number(process.env.RUNS) : settings.runs || 5,
    notes,
  };

  // Preserve existing pages and history for configured pages not part of the active run scope
  const allKnownDefinitions = getAllPageDefinitions();
  for (const knownDef of allKnownDefinitions) {
    if (!emittedPages[knownDef.id]) {
      const existingPagePath = path.join(pagesDir, `${knownDef.id}.json`);
      if (fs.existsSync(existingPagePath)) {
        try {
          const raw = JSON.parse(fs.readFileSync(existingPagePath, 'utf-8'));
          if (raw && typeof raw === 'object' && raw.pageId === knownDef.id && raw.browsers) {
            emittedPages[knownDef.id] = raw;
            const primaryMode: Mode = raw.variants?.public ? 'public' : 'auth';
            const primaryVariant = raw.variants?.[primaryMode];
            indexPages.push({
              id: knownDef.id,
              name: raw.pageName || knownDef.name,
              url: primaryVariant?.url || raw.url || knownDef.variants.public?.url || knownDef.variants.auth?.url || '',
              requiresAuth: primaryVariant ? primaryVariant.requiresAuth : raw.requiresAuth ?? Boolean(knownDef.variants.auth && !knownDef.variants.public),
              supportedModes: Object.keys(knownDef.variants) as Mode[],
            });
          }
        } catch {}
      }
    }
    if (!emittedHistory[knownDef.id]) {
      const existingHistoryPath = path.join(historyDir, `${knownDef.id}.json`);
      if (fs.existsSync(existingHistoryPath)) {
        try {
          const rawH = JSON.parse(fs.readFileSync(existingHistoryPath, 'utf-8'));
          if (rawH && typeof rawH === 'object' && Array.isArray(rawH.points)) {
            emittedHistory[knownDef.id] = rawH;
          }
        } catch {}
      }
    }
  }

  const bundle: DashboardBundle = {
    index: indexFile,
    pages: emittedPages,
    history: emittedHistory,
  };

  // Validate all dashboard contract outputs before writing anything to disk.
  // If any metric honesty, schema, redaction, or structure invariant fails,
  // this throws DashboardContractValidationError and aborts before touching disk.
  validateDashboardBundle(bundle);

  // Validation succeeded: write verified files to disk
  for (const [pId, pFile] of Object.entries(emittedPages)) {
    const pageOutPath = path.join(pagesDir, `${pId}.json`);
    fs.writeFileSync(pageOutPath, JSON.stringify(pFile, null, 2), 'utf-8');
  }

  for (const [pId, hFile] of Object.entries(emittedHistory)) {
    const historyOutPath = path.join(historyDir, `${pId}.json`);
    fs.writeFileSync(historyOutPath, JSON.stringify(hFile, null, 2), 'utf-8');
  }

  const indexOutPath = path.join(dashDir, 'index.json');
  fs.writeFileSync(indexOutPath, JSON.stringify(indexFile, null, 2), 'utf-8');
  console.log(
    `[Aggregator] Validated and emitted dashboard contract files to ${dashDir} (index.json, ${pageDefinitions.length} pages/*.json, ${pageDefinitions.length} history/*.json)`
  );

  return {
    index: indexFile,
    pages: emittedPages,
    history: emittedHistory,
  };
}

/**
 * Emits complete, realistic sample mock data for frontend development (INTEGRATION.md / BACKEND.md).
 * Clearly labelled with `sample: true` in reports/dashboard/index.json.
 * Validates the full bundle with validateDashboardBundle before writing to disk.
 */
export function emitSampleDashboardContract(
  outputDir = path.resolve(process.cwd(), 'reports', 'dashboard')
): DashboardBundle {
  const dashDir = outputDir;
  const pagesDir = path.join(dashDir, 'pages');
  const historyDir = path.join(dashDir, 'history');

  fs.mkdirSync(pagesDir, { recursive: true });
  fs.mkdirSync(historyDir, { recursive: true });

  const generatedAt = new Date().toISOString();
  const allPageConfigs = getAllPages();

  const emittedPages: Record<string, DashboardPageFile> = {};
  const emittedHistory: Record<string, DashboardHistoryFile> = {};

  for (const pageConfig of allPageConfigs) {
    const browsersRecord = {} as Record<BrowserProject, DashboardBrowserPageEntry>;

    for (const project of BROWSER_PROJECTS) {
      const isChromiumRef = project === 'chromium';
      const isUnthrottled = project === 'chromium-unthrottled';
      const isFirefox = project === 'firefox';
      const isWebKit = project === 'webkit';

      // Realistic timings calibrated per engine & throttling
      const baseScale = isUnthrottled ? 0.6 : isChromiumRef ? 1.0 : isFirefox ? 0.75 : 0.8;
      const lcpVal = Number((1450 * baseScale).toFixed(1));
      const inpVal = Number((48 * baseScale).toFixed(1));
      const clsVal = Number((0.02 * baseScale).toFixed(3));
      const fcpVal = Number((680 * baseScale).toFixed(1));
      const ttfbVal = Number((180 * baseScale).toFixed(1));
      const totalNav = Number((1920 * baseScale).toFixed(1));

      // Build vitals with metric honesty:
      // WebKit/Firefox do not support certain observers natively; show authentic status + fallback
      const vitals = {
        lcp: isWebKit
          ? {
              unit: 'ms',
              status: 'unavailable' as MetricStatus,
              reason: 'WebKit does not support largest-contentful-paint entry type in PerformanceObserver',
              median: null,
              min: null,
              max: null,
              n: 0,
              fallback: { value: 1450, from: 'chromium' as const },
            }
          : {
              unit: 'ms',
              status: 'measured' as MetricStatus,
              median: lcpVal,
              min: Number((lcpVal * 0.92).toFixed(1)),
              max: Number((lcpVal * 1.08).toFixed(1)),
              n: 5,
              previousMedian: Number((lcpVal * 1.05).toFixed(1)),
              deltaPct: -4.76,
              rating: 'good',
            },
        inp: isFirefox || isWebKit
          ? {
              unit: 'ms',
              status: 'unavailable' as MetricStatus,
              reason: `${isFirefox ? 'Firefox' : 'WebKit'} does not support event timing entry type for INP`,
              median: null,
              min: null,
              max: null,
              n: 0,
              fallback: { value: 48, from: 'chromium' as const },
            }
          : {
              unit: 'ms',
              status: 'measured' as MetricStatus,
              median: inpVal,
              min: Number((inpVal * 0.88).toFixed(1)),
              max: Number((inpVal * 1.15).toFixed(1)),
              n: 5,
              previousMedian: Number((inpVal * 1.02).toFixed(1)),
              deltaPct: -1.96,
              rating: 'good',
            },
        cls: isFirefox || isWebKit
          ? {
              unit: 'score',
              status: 'unavailable' as MetricStatus,
              reason: `${isFirefox ? 'Firefox' : 'WebKit'} does not support layout-shift entry type in PerformanceObserver`,
              median: null,
              min: null,
              max: null,
              n: 0,
              fallback: { value: 0.02, from: 'chromium' as const },
            }
          : {
              unit: 'score',
              status: 'measured' as MetricStatus,
              median: clsVal,
              min: 0.01,
              max: 0.035,
              n: 5,
              previousMedian: 0.022,
              deltaPct: -9.09,
              rating: 'good',
            },
        fcp: {
          unit: 'ms',
          status: 'measured' as MetricStatus,
          median: fcpVal,
          min: Number((fcpVal * 0.94).toFixed(1)),
          max: Number((fcpVal * 1.06).toFixed(1)),
          n: 5,
          previousMedian: Number((fcpVal * 1.03).toFixed(1)),
          deltaPct: -2.91,
          rating: 'good',
        },
        ttfb: {
          unit: 'ms',
          status: 'measured' as MetricStatus,
          median: ttfbVal,
          min: Number((ttfbVal * 0.9).toFixed(1)),
          max: Number((ttfbVal * 1.1).toFixed(1)),
          n: 5,
          previousMedian: Number((ttfbVal * 1.02).toFixed(1)),
          deltaPct: -1.96,
          rating: 'good',
        },
      };

      const makeNavMetric = (ms: number, pct: number): DashboardMetric => ({
        unit: 'ms',
        status: 'measured',
        median: ms,
        min: Number((ms * 0.9).toFixed(1)),
        max: Number((ms * 1.1).toFixed(1)),
        n: 5,
      });

      const makePctMetric = (pct: number): DashboardMetric => ({
        unit: '%',
        status: 'measured',
        median: pct,
        min: Number((pct * 0.9).toFixed(1)),
        max: Number((pct * 1.1).toFixed(1)),
        n: 5,
      });

      const navigation: Record<string, DashboardMetric> = {
        'nav.total': makeNavMetric(totalNav, 100),
        'nav.segment.prefetchQueue': makeNavMetric(Number((12 * baseScale).toFixed(1)), 0.6),
        'nav.segment.prefetchQueuePct': makePctMetric(0.6),
        'nav.segment.redirect': makeNavMetric(0, 0),
        'nav.segment.redirectPct': makePctMetric(0),
        'nav.segment.dns': makeNavMetric(Number((24 * baseScale).toFixed(1)), 1.2),
        'nav.segment.dnsPct': makePctMetric(1.2),
        'nav.segment.tcpConnect': makeNavMetric(Number((42 * baseScale).toFixed(1)), 2.2),
        'nav.segment.tcpConnectPct': makePctMetric(2.2),
        'nav.segment.tls': makeNavMetric(Number((38 * baseScale).toFixed(1)), 2.0),
        'nav.segment.tlsPct': makePctMetric(2.0),
        'nav.segment.serverWait': makeNavMetric(Number((180 * baseScale).toFixed(1)), 9.4),
        'nav.segment.serverWaitPct': makePctMetric(9.4),
        'nav.segment.contentDownload': makeNavMetric(Number((210 * baseScale).toFixed(1)), 10.9),
        'nav.segment.contentDownloadPct': makePctMetric(10.9),
        'nav.segment.domProcessing': makeNavMetric(Number((1380 * baseScale).toFixed(1)), 71.9),
        'nav.segment.domProcessingPct': makePctMetric(71.9),
        'nav.segment.loadEvent': makeNavMetric(Number((34 * baseScale).toFixed(1)), 1.8),
        'nav.segment.loadEventPct': makePctMetric(1.8),
        'nav.milestone.ttfb': makeNavMetric(Number((180 * baseScale).toFixed(1)), 9.4),
        'nav.milestone.domInteractive': makeNavMetric(Number((920 * baseScale).toFixed(1)), 47.9),
        'nav.milestone.firstPaint': makeNavMetric(Number((680 * baseScale).toFixed(1)), 35.4),
        'nav.milestone.layoutAndPaint': makeNavMetric(Number((470 * baseScale).toFixed(1)), 24.5),
      };

      const footprint: DashboardFootprint = {
        status: 'measured',
        weight: { unit: 'bytes', status: 'measured', median: 1420800, min: 1410000, max: 1435000, n: 5 },
        requests: { unit: 'count', status: 'measured', median: 38, min: 38, max: 39, n: 5 },
        jsBytes: { unit: 'bytes', status: 'measured', median: 980400, min: 980000, max: 981000, n: 5 },
        jsPctOfTransfer: { unit: '%', status: 'measured', median: 69.0, min: 68.5, max: 69.5, n: 5 },
        imagesBytes: { unit: 'bytes', status: 'measured', median: 260400, min: 259000, max: 262000, n: 5 },
        imagesPctOfTransfer: { unit: '%', status: 'measured', median: 18.3, min: 18.0, max: 18.6, n: 5 },
        cssFontBytes: { unit: 'bytes', status: 'measured', median: 154000, min: 153000, max: 155000, n: 5 },
        cssFontPctOfTransfer: { unit: '%', status: 'measured', median: 10.8, min: 10.5, max: 11.0, n: 5 },
        redirectCount: { unit: 'count', status: 'measured', median: 0, min: 0, max: 0, n: 5 },
        statusDistribution: {
          status: 'measured',
          '2xx': 37,
          '3xx': 1,
          '4xx': 0,
          '5xx': 0,
        },
        slowRequests: [
          { url: 'https://vestmind.in/app.js', ms: Number((1120 * baseScale).toFixed(1)) },
          { url: 'https://vestmind.in/assets/vendor.js', ms: Number((980 * baseScale).toFixed(1)) },
        ],
      };

      const runtime: DashboardRuntime = {
        status: 'measured',
        errors: [],
        api: {
          status: 'measured',
          n: 8,
          avgMs: Number((135 * baseScale).toFixed(1)),
          p95Ms: Number((220 * baseScale).toFixed(1)),
          p99Ms: Number((265 * baseScale).toFixed(1)),
          errorRate: 0,
          p95LowConfidence: true,
          p99LowConfidence: true,
          calls: [
            {
              url: `${redactUrl(pageConfig.url)}/api/telemetry`,
              method: 'POST',
              status: 202,
              statusText: 'Accepted',
              durationMs: Number((45.2 * baseScale).toFixed(1)),
              failed: false,
              timestamp: new Date().toISOString(),
              postData: '{"event":"page_view","route":"/portfolio-studio","screen":"1280x720"}',
              timing: { dnsMs: 1.2, tcpMs: 4.8, tlsMs: 12.1, ttfbMs: 22.4, downloadMs: 4.7 },
              sizes: { requestHeadersSize: 320, requestBodySize: 84, responseHeadersSize: 190, responseBodySize: 24, transferSize: 214 },
              requestHeaders: { accept: 'application/json', 'content-type': 'application/json', origin: 'https://vestmind.in' },
              responseHeaders: { 'content-type': 'application/json', server: 'cloudflare', 'cache-control': 'no-store' },
            },
            {
              url: `${redactUrl(pageConfig.url)}/api/quotes`,
              method: 'GET',
              status: 200,
              statusText: 'OK',
              durationMs: Number((112.5 * baseScale).toFixed(1)),
              failed: false,
              timestamp: new Date().toISOString(),
              queryParams: { symbols: 'RELIANCE,TCS,INFY', interval: '1d', currency: 'INR' },
              timing: { dnsMs: 0.0, tcpMs: 0.0, tlsMs: 0.0, ttfbMs: 94.2, downloadMs: 18.3 },
              sizes: { requestHeadersSize: 310, requestBodySize: 0, responseHeadersSize: 240, responseBodySize: 4210, transferSize: 4450 },
              requestHeaders: { accept: 'application/json', origin: 'https://vestmind.in' },
              responseHeaders: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60', server: 'envoy' },
            },
            {
              url: `${redactUrl(pageConfig.url)}/api/feed`,
              method: 'GET',
              status: 200,
              statusText: 'OK',
              durationMs: Number((180.4 * baseScale).toFixed(1)),
              failed: false,
              timestamp: new Date().toISOString(),
              queryParams: { limit: '20', tag: 'market-open' },
              timing: { dnsMs: 0.0, tcpMs: 0.0, tlsMs: 0.0, ttfbMs: 145.1, downloadMs: 35.3 },
              sizes: { requestHeadersSize: 295, requestBodySize: 0, responseHeadersSize: 230, responseBodySize: 8640, transferSize: 8870 },
              requestHeaders: { accept: 'application/json' },
              responseHeaders: { 'content-type': 'application/json', 'cache-control': 'no-cache', server: 'cloudflare' },
            },
          ],
        },
      };

      const accessibility: DashboardAccessibility = {
        status: 'measured',
        bySeverity: {
          critical: 0,
          serious: 1,
          moderate: 2,
          minor: 3,
        },
        violations: [
          {
            id: 'color-contrast',
            impact: 'serious',
            description: 'Elements must have sufficient color contrast against background',
            wcagTags: ['cat.color', 'wcag2aa'],
            selectors: ['.subtle-muted-text', '.nav-secondary-item'],
          },
        ],
      };

      const elements: DashboardElements = {
        status: 'passed',
        missing: [],
        optionalMissing: [],
      };

      browsersRecord[project] = {
        browser: project,
        browserVersion: isFirefox ? '134.0' : isWebKit ? '18.2' : '132.0.6834.15',
        throttling: isChromiumRef
          ? { applied: true }
          : isUnthrottled
            ? { applied: false, reason: 'Unthrottled control group' }
            : { applied: false, reason: 'Engine does not support Chrome DevTools Protocol' },
        runCount: 5,
        lastRunAt: generatedAt,
        warmCache: false,
        vitals,
        navigation,
        documentRequest: {
          url: redactUrl(pageConfig.url),
          method: 'GET',
          status: 200,
          statusText: 'OK',
          transferSize: 18420,
          bodySize: 17910,
          headers: {
            server: 'cloudflare',
            'cache-control': 'public, max-age=0, must-revalidate',
            'content-type': 'text/html; charset=utf-8',
            'content-encoding': 'br',
          },
        },
        footprint,
        runtime,
        accessibility,
        elements,
      };
    }

    const pageFile: DashboardPageFile = {
      schemaVersion: DASHBOARD_SCHEMA_VERSION,
      generatedAt,
      pageId: pageConfig.id,
      pageName: pageConfig.name,
      url: redactUrl(pageConfig.url),
      requiresAuth: pageConfig.requiresAuth,
      browsers: browsersRecord,
    };

    emittedPages[pageConfig.id] = pageFile;

    // Build 3 representative historical batch points for charts
    const historyPoints: DashboardHistoryPoint[] = [];
    const historicalOffsetsDays = [14, 7, 0];

    historicalOffsetsDays.forEach((offset, idx) => {
      const batchDate = new Date(Date.now() - offset * 86400000).toISOString();
      const batchId = `batch-${idx + 1}-${batchDate.slice(0, 10)}`;

      for (const project of BROWSER_PROJECTS) {
        const isUnthrottled = project === 'chromium-unthrottled';
        const isFirefox = project === 'firefox';
        const isWebKit = project === 'webkit';
        const baseScale = isUnthrottled ? 0.6 : isFirefox ? 0.75 : isWebKit ? 0.8 : 1.0;
        const drift = 1 + (idx - 1) * 0.04; // slight trend across batches

        historyPoints.push({
          batchId,
          timestamp: batchDate,
          browser: project,
          runCount: 5,
          metrics: {
            lcp: isWebKit ? null : Number((1450 * baseScale * drift).toFixed(1)),
            inp: isFirefox || isWebKit ? null : Number((48 * baseScale * drift).toFixed(1)),
            cls: isFirefox || isWebKit ? null : Number((0.02 * drift).toFixed(3)),
            fcp: Number((680 * baseScale * drift).toFixed(1)),
            ttfb: Number((180 * baseScale * drift).toFixed(1)),
            totalNavMs: Number((1920 * baseScale * drift).toFixed(1)),
            weight: 1420800,
            requests: 38,
            apiAvgMs: Number((135 * baseScale * drift).toFixed(1)),
          },
        });
      }
    });

    historyPoints.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

    const historyFile: DashboardHistoryFile = {
      schemaVersion: DASHBOARD_SCHEMA_VERSION,
      generatedAt,
      pageId: pageConfig.id,
      status: 'measured',
      points: historyPoints,
    };

    emittedHistory[pageConfig.id] = historyFile;
  }

  const indexFile: DashboardIndexFile = {
    schemaVersion: DASHBOARD_SCHEMA_VERSION,
    generatedAt,
    batchId: 'sample-batch-demo',
    sample: true,
    pages: allPageConfigs.map((p) => ({
      id: p.id,
      name: p.name,
      url: redactUrl(p.url),
      requiresAuth: p.requiresAuth,
    })),
    browsers: [...BROWSER_PROJECTS],
    runsPerPage: 5,
    notes: [
      'SAMPLE / DEMO DATA ONLY: Generated with --sample flag for dashboard frontend development.',
      'Contains representative synthetic metrics across all 4 browser targets, 5 target pages, and historical batches.',
      'Run "npm run all" or "npm run report:aggregate" to replace with real test results.',
    ],
  };

  const bundle: DashboardBundle = {
    index: indexFile,
    pages: emittedPages,
    history: emittedHistory,
  };

  // Validate the generated sample bundle against the strict dashboard contract
  validateDashboardBundle(bundle);

  // Write all validated files
  for (const [pId, pFile] of Object.entries(emittedPages)) {
    const pageOutPath = path.join(pagesDir, `${pId}.json`);
    fs.writeFileSync(pageOutPath, JSON.stringify(pFile, null, 2), 'utf-8');
  }

  for (const [pId, hFile] of Object.entries(emittedHistory)) {
    const historyOutPath = path.join(historyDir, `${pId}.json`);
    fs.writeFileSync(historyOutPath, JSON.stringify(hFile, null, 2), 'utf-8');
  }

  const indexOutPath = path.join(dashDir, 'index.json');
  fs.writeFileSync(indexOutPath, JSON.stringify(indexFile, null, 2), 'utf-8');
  console.log(
    `[Aggregator] Validated and emitted SAMPLE dashboard contract files to ${dashDir} (sample: true, index.json, ${allPageConfigs.length} pages/*.json, ${allPageConfigs.length} history/*.json)`
  );

  return bundle;
}

// Run if invoked directly via tsx scripts/aggregate.ts
const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  const isSample = process.argv.slice(2).some((arg) => arg.includes('sample'));
  if (isSample) {
    emitSampleDashboardContract();
  } else {
    runAggregation();
  }
}
