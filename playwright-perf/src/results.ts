/**
 * @file src/results.ts
 * Persists raw per-run performance benchmark results to results/<page>/<browser>/<timestamp>.json.
 *
 * Implements the strict MetricValue shape from AGENTS.md:
 * { value, unit, status: "measured" | "unavailable" | "not_measured", reason? }
 */

import fs from 'node:fs';
import path from 'node:path';
import type { Mode, SettingsConfig } from './types.ts';
import { resolveResultMode, resultsDir } from './modeStorage.ts';
import { maskDeep } from './mask.ts';

export type MetricStatus = 'measured' | 'unavailable' | 'not_measured';

export interface MetricValue {
  value: number | null;
  unit: string;
  status: MetricStatus;
  reason?: string;
}

export interface DocumentRequestRecord {
  url: string;
  method: string;
  status: number | null;
  statusText?: string;
  transferSize?: number | null;
  bodySize?: number | null;
  headers?: Record<string, string>;
}

export interface NavigationTimingMetrics {
  totalNavigationTimeMs: MetricValue;
  documentRequest?: DocumentRequestRecord;
  segments: {
    prefetchQueue: { duration: MetricValue; percentage: MetricValue };
    redirect: { duration: MetricValue; percentage: MetricValue };
    dns: { duration: MetricValue; percentage: MetricValue };
    tcpConnect: { duration: MetricValue; percentage: MetricValue };
    tls: { duration: MetricValue; percentage: MetricValue };
    serverWait: { duration: MetricValue; percentage: MetricValue };
    contentDownload: { duration: MetricValue; percentage: MetricValue };
    domProcessing: { duration: MetricValue; percentage: MetricValue };
    loadEvent: { duration: MetricValue; percentage: MetricValue };
  };
  milestones: {
    ttfb: { duration: MetricValue; percentage: MetricValue };
    domInteractive: { duration: MetricValue; percentage: MetricValue };
    domContentLoaded?: { duration: MetricValue; percentage: MetricValue };
    firstPaint: { duration: MetricValue; percentage: MetricValue };
    layoutAndPaint: { duration: MetricValue; percentage: MetricValue };
    cdpLayoutDurationMs?: MetricValue;
  };
}

export type VitalRating = 'good' | 'needs-improvement' | 'poor';

export interface LcpElementRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LcpAttributionRecord {
  target?: string;
  tagName?: string;
  textSnippet?: string;
  resourceUrl?: string;
  size?: number;
  rect?: LcpElementRect;
  subParts?: {
    ttfbMs: number;
    loadDelayMs: number;
    loadDurationMs: number;
    renderDelayMs: number;
  };
  screenshotRelPath?: string;
}

export interface WebVitalMetric extends MetricValue {
  rating?: VitalRating;
  crossCheckedValue?: number | null;
  lcpAttribution?: LcpAttributionRecord;
}

export interface WebVitalsMetrics {
  lcp: WebVitalMetric;
  inp: WebVitalMetric;
  cls: WebVitalMetric;
  fcp: WebVitalMetric;
  ttfb: WebVitalMetric;
}

export interface SlowRequest {
  url: string;
  durationMs: number;
  resourceType: string;
  status: number | null;
}

export interface ResourceWaterfallEntry {
  url: string;
  resourceType: string;
  status: number | null;
  startOffsetMs: number;
  durationMs: number;
  transferSizeBytes: number | null;
  renderBlockingCandidate: boolean;
}

export interface ResourceCategoryFootprint {
  bytes: MetricValue;
  percentage: MetricValue;
  requestCount: MetricValue;
}

export interface StatusDistribution {
  status2xx: MetricValue;
  status3xx: MetricValue;
  status4xx: MetricValue;
  status5xx: MetricValue;
  other: MetricValue;
}

export interface CdpPerformanceMetrics {
  layoutDurationMs: MetricValue;
  scriptDurationMs: MetricValue;
  taskDurationMs: MetricValue;
}

export interface MainThreadDiagnostics {
  longTaskTotalMs: number;
  longTaskCount: number;
  scriptEvaluationMs: number | null;
  styleLayoutMs: number | null;
  parseResidualMs: number | null;
  loafSupported: boolean;
  loafFrames: Array<{
    startTime: number;
    duration: number;
    blockingDuration: number;
    scripts: Array<{
      invoker: string;
      sourceUrl: string;
      sourceFunctionName: string;
      duration: number;
      forcedStyleAndLayoutDuration: number;
    }>;
  }>;
}

export interface NetworkFootprintMetrics {
  totalRequests: MetricValue;
  totalPageWeightBytes: MetricValue;
  jsSize: ResourceCategoryFootprint;
  imagesMediaSize: ResourceCategoryFootprint;
  cssWebfontSize: ResourceCategoryFootprint;
  otherSize: ResourceCategoryFootprint;
  statusDistribution: StatusDistribution;
  redirectCount: MetricValue;
  slowRequests: SlowRequest[];
  resourceWaterfall?: ResourceWaterfallEntry[];
  slowRequestThresholdMs: number;
  cdpPerformanceMetrics: CdpPerformanceMetrics;
  mainThreadDiagnostics?: MainThreadDiagnostics;
  runHistory: {
    runNumber: number;
    runCount: number;
    timestamp: string;
  };
}

export interface PageErrorRecord {
  message: string;
  stack?: string;
  timestamp: string;
}

export interface ConsoleErrorRecord {
  text: string;
  location?: {
    url?: string;
    lineNumber?: number;
    columnNumber?: number;
  };
  timestamp: string;
}

export interface FailedRequestRecord {
  url: string;
  resourceType: string;
  method: string;
  errorText: string;
  status: number | null;
  timestamp: string;
}

export interface ApiTimingBreakdown {
  dnsMs: number | null;
  tcpMs: number | null;
  tlsMs: number | null;
  ttfbMs: number | null;
  downloadMs: number | null;
}

export interface ApiSizesBreakdown {
  requestHeadersSize: number | null;
  requestBodySize: number | null;
  responseHeadersSize: number | null;
  responseBodySize: number | null;
  transferSize: number | null;
}

export interface ApiCallRecord {
  url: string;
  method: string;
  resourceType: 'xhr' | 'fetch';
  status: number | null;
  statusText?: string;
  durationMs: number | null;
  durationStatus: 'measured' | 'unavailable';
  failed: boolean;
  timestamp: string;
  queryParams?: Record<string, string>;
  timing?: ApiTimingBreakdown;
  sizes?: ApiSizesBreakdown;
  requestHeaders?: Record<string, string>;
  responseHeaders?: Record<string, string>;
  postData?: string | null;
}

export interface RuntimeHealthMetrics {
  pageErrors: PageErrorRecord[];
  consoleErrors: ConsoleErrorRecord[];
  failedRequests: FailedRequestRecord[];
  apiCalls: {
    totalCalls: MetricValue;
    failedCalls: MetricValue;
    errorRate: MetricValue;
    averageLatencyMs: MetricValue;
    rawLatenciesMs: number[];
    sampleCount: number;
    calls: ApiCallRecord[];
  };
}

export interface RunResult {
  /** public | auth. Part of the storage path, so modes never mix. */
  mode?: Mode;
  pageId: string;
  pageName: string;
  url: string;
  browser: string;
  browserVersion: string;
  runNumber: number;
  runCount: number;
  timestamp: string;
  warmCache?: boolean;
  cacheMode?: 'cold' | 'warm';
  throttling: {
    applied: boolean;
    reason?: string;
    profile?: any;
  };
  settingsSnapshot: SettingsConfig;
  metrics: {
    navigationTiming?: NavigationTimingMetrics;
    webVitals?: WebVitalsMetrics;
    networkFootprint?: NetworkFootprintMetrics;
    runtimeHealth?: RuntimeHealthMetrics;
    [key: string]: any;
  };
}

/**
 * Creates a compliant MetricValue object.
 */
export function createMetric(
  value: number | null,
  unit: string,
  status: MetricStatus = 'measured',
  reason?: string
): MetricValue {
  return {
    value: value !== null && !Number.isNaN(value) ? Number(value.toFixed(2)) : null,
    unit,
    status: value === null || Number.isNaN(value) ? (status === 'measured' ? 'unavailable' : status) : status,
    ...(reason ? { reason } : {}),
  };
}

export type A11yImpact = 'critical' | 'serious' | 'moderate' | 'minor';

export interface A11yRuleViolation {
  id: string;
  impact: A11yImpact;
  description: string;
  help: string;
  helpUrl: string;
  wcagTags: string[];
  tags: string[];
  affectedSelectors: string[];
  affectedNodes?: Array<{
    selector: string;
    html?: string;
    failureSummary?: string;
    contrast?: {
      ratio: number;
      requiredRatio: number;
      foreground: string;
      background: string;
    };
  }>;
  nodeCount: number;
}

export interface A11yGroupedViolations {
  Critical: A11yRuleViolation[];
  Serious: A11yRuleViolation[];
  Moderate: A11yRuleViolation[];
  Minor: A11yRuleViolation[];
}

export interface A11yBrowserDiscrepancy {
  ruleId: string;
  impact: A11yImpact;
  description: string;
  presentInBrowsers: string[];
  missingInBrowsers: string[];
}

export interface AccessibilityMetrics {
  tagsUsed: string[];
  totalViolationRules: MetricValue;
  totalAffectedNodes: MetricValue;
  countsByImpact: {
    Critical: MetricValue;
    Serious: MetricValue;
    Moderate: MetricValue;
    Minor: MetricValue;
  };
  groupedByImpact: A11yGroupedViolations;
  crossBrowserDiscrepancies: {
    evaluatedBrowsers: string[];
    hasDiscrepancies: boolean;
    rules: A11yBrowserDiscrepancy[];
  };
}

export interface AccessibilityRunResult {
  mode?: Mode;
  pageId: string;
  pageName: string;
  url: string;
  browser: string;
  browserVersion: string;
  timestamp: string;
  settingsSnapshot: SettingsConfig;
  accessibility: AccessibilityMetrics;
}

/**
 * Saves a single run result to results/<pageId>/<browser>/<timestamp>.json.
 */
export function saveRunResult(result: RunResult): string {
  // Safe filename timestamp: 2026-11-07T08-55-00-000Z.json (or warm-2026-11-07T08-55-00-000Z.json)
  const safeTimestamp = result.timestamp.replace(/:/g, '-');
  const isWarm = result.warmCache === true || result.cacheMode === 'warm';
  const prefix = isWarm ? 'warm-' : '';
  const mode = resolveResultMode(result.pageId, result.mode);
  const targetDir = resultsDir(result.pageId, result.browser, mode);

  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const filePath = path.join(targetDir, `${prefix}${safeTimestamp}.json`);
  fs.writeFileSync(filePath, JSON.stringify(maskDeep({ ...result, mode }), null, 2), 'utf-8');
  console.log(
    `[Results] Saved ${isWarm ? 'WARM-CACHE ' : 'cold-cache '}run ${result.runNumber}/${result.runCount} to ${filePath}`
  );
  return filePath;
}

export const DASHBOARD_SCHEMA_VERSION = 2;

export type ElementCheckStatus = 'passed' | 'failed' | 'skipped' | 'auth_expired';

export type ElementFailureCategory =
  | 'missing_from_dom'
  | 'present_hidden'
  | 'trigger_missing'
  | 'interaction_failed'
  | 'hidden_after_interaction'
  | 'assertion_failed';

export interface DetailedElementFailure {
  diagnostics?: Awaited<ReturnType<typeof import('./verifyInteractionElement.ts').verifyInteractionElement>>;
  name: string;
  selector: string;
  category: ElementFailureCategory;
  message: string;
  triggerSelector?: string;
}

export interface ElementCheckRunResult {
  interactionResults?: Array<{ name: string; selector: string; optional: boolean } & Awaited<ReturnType<typeof import('./verifyInteractionElement.ts').verifyInteractionElement>>>;
  schemaVersion: number;
  mode?: Mode;
  page: string;
  browser: string;
  browserVersion: string;
  status: ElementCheckStatus;
  missing: string[];
  optionalMissing: string[];
  missingDetails?: DetailedElementFailure[];
  skippedReason?: string;
  durationMs: number;
}

/**
 * Saves an accessibility result to results/<pageId>/<browser>/a11y-<timestamp>.json.
 */
export function saveAccessibilityResult(result: AccessibilityRunResult): string {
  const safeTimestamp = result.timestamp.replace(/:/g, '-');
  const mode = resolveResultMode(result.pageId, result.mode);
  const targetDir = resultsDir(result.pageId, result.browser, mode);

  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const filePath = path.join(targetDir, `a11y-${safeTimestamp}.json`);
  fs.writeFileSync(filePath, JSON.stringify(maskDeep({ ...result, mode }), null, 2), 'utf-8');
  console.log(`[A11y Results] Saved accessibility report to ${filePath}`);
  return filePath;
}

/**
 * Saves an element-check result to results/<page>/<browser>/elements-<timestamp>.json.
 */
export function saveElementCheckResult(
  result: ElementCheckRunResult,
  timestamp: string = new Date().toISOString()
): string {
  const safeTimestamp = timestamp.replace(/:/g, '-');
  const mode = resolveResultMode(result.page, result.mode);
  const targetDir = resultsDir(result.page, result.browser, mode);

  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const payload: ElementCheckRunResult = {
    schemaVersion: result.schemaVersion,
    mode,
    page: result.page,
    browser: result.browser,
    browserVersion: result.browserVersion,
    status: result.status,
    missing: result.missing,
    optionalMissing: result.optionalMissing,
    ...(result.missingDetails !== undefined ? { missingDetails: result.missingDetails } : {}),
    ...(result.interactionResults !== undefined ? { interactionResults: result.interactionResults } : {}),
    ...(result.skippedReason !== undefined ? { skippedReason: result.skippedReason } : {}),
    durationMs: result.durationMs,
  };

  const filePath = path.join(targetDir, `elements-${safeTimestamp}.json`);
  fs.writeFileSync(filePath, JSON.stringify(maskDeep(payload), null, 2), 'utf-8');
  console.log(`[Element Results] Saved element check (${result.status}) to ${filePath}`);
  return filePath;
}


