/**
 * @file src/results.ts
 * Persists raw per-run performance benchmark results to results/<page>/<browser>/<timestamp>.json.
 *
 * Implements the strict MetricValue shape from AGENTS.md:
 * { value, unit, status: "measured" | "unavailable" | "not_measured", reason? }
 */

import fs from 'node:fs';
import path from 'node:path';
import type { RunEvidence } from './collectors/evidence/types.ts';
import type { Mode, SettingsConfig } from './types.ts';
import { resolveResultMode, resultsDir } from './modeStorage.ts';
import { maskDeep } from './mask.ts';
import { getAllPageDefinitions } from './config.ts';
import type { FrameEvidence, InteractionCoverage, InteractionExecutionResult, LifecycleTiming } from './coverage.ts';

export type MetricStatus = 'measured' | 'unavailable' | 'not_measured' | 'unsupported' | 'failed' | 'skipped' | 'invalid';
export type MetricReason =
  | 'lcp-not-observed' | 'no-interaction-registered' | 'interaction-timeout'
  | 'browser-api-unsupported' | 'frame-unavailable' | 'collection-timeout'
  | 'auth-invalid' | 'collector-error' | 'invalid-metric-value' | 'not-requested'
  | 'no-observation' | 'observation-window-complete' | 'missing-evidence' | 'unknown';

export interface MetricValue {
  value: number | null;
  unit: string;
  status: MetricStatus;
  reason?: MetricReason | string;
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
export interface LcpObservationDiagnostics {
  scope: 'main-document';
  apiSupported: boolean;
  observerRegistered: boolean;
  candidateCount: number;
  latestCandidateTimestamp: number | null;
  initializedAt: number | null;
  extractedAt: number | null;
  completionReason: 'candidate-observed' | 'deadline-expired' | 'observer-registration-failed' | 'document-hidden' | 'navigation-failed';
  visibilityState: 'visible' | 'hidden' | 'prerender' | 'unknown';
  documentLifecycle: 'initial-navigation' | 'same-document' | 'reload' | 'unknown';
  error?: string;
}
export interface FrameMetricObservation {
  observationScope: 'frame';
  frameId: string;
  frameSelector: string;
  frameOrigin: string | null;
  documentId: string;
  browserProject: string;
  metricName: 'LCP' | 'CLS' | 'FCP' | 'INP' | 'TTFB';
  metric: MetricValue;
  measuredAt: string;
  apiSupported: boolean;
  collectorAvailable: boolean;
  reason?: string;
}

export interface WebVitalMetric extends MetricValue {
  rating?: VitalRating;
  crossCheckedValue?: number | null;
  lcpAttribution?: LcpAttributionRecord;
  observation?: LcpObservationDiagnostics;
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
  evidence?: RunEvidence;
  };
}

export interface PageErrorRecord {
  message: string;
  stack?: string;
  timestamp: string;
  evidence?: RunEvidence;
}

export interface ConsoleErrorRecord {
  text: string;
  location?: {
    url?: string;
    lineNumber?: number;
    columnNumber?: number;
  };
  timestamp: string;
  evidence?: RunEvidence;
}

export interface FailedRequestRecord {
  url: string;
  resourceType: string;
  method: string;
  errorText: string;
  status: number | null;
  timestamp: string;
  evidence?: RunEvidence;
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
  evidence?: RunEvidence;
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
  batchId?: string;
  runId?: string;
  schemaVersion?: number;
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
  evidence?: RunEvidence;
  warmCache?: boolean;
  cacheMode?: 'cold' | 'warm';
  throttling: {
    applied: boolean;
    reason?: string;
    profile?: any;
  };
  settingsSnapshot: SettingsConfig;
  environment?: import('./environment.ts').RunEnvironment;
  profileFingerprint?: string;
  schedule?: { seed: number; round: number; repetition: number; warmupRuns: number };
  interactionCoverage?: InteractionCoverage;
  interactionResults?: InteractionExecutionResult[];
  frames?: FrameEvidence[];
  frameMetrics?: FrameMetricObservation[];
  lifecycle?: LifecycleTiming[];
  readiness?: import('./lifecycle.ts').BoundedPhaseEvidence;
  settling?: import('./lifecycle.ts').BoundedPhaseEvidence;
  deterministicMode?: { enabled: boolean; name?: string; fixtureId?: string };
  metrics: {
    navigationTiming?: NavigationTimingMetrics;
    webVitals?: WebVitalsMetrics;
    networkFootprint?: NetworkFootprintMetrics;
    runtimeHealth?: RuntimeHealthMetrics;
    [key: string]: any;
  };
}

/** Narrow pre-save integrity gate for normal performance runs. */
export function validateRunResultForPersistence(result: RunResult): string[] {
  const errors: string[] = [];
  if (!result.batchId && !process.env.PULSE_BATCH_ID) {
    // Generate a default fallback batchId so direct CLI / manual runs succeed
    process.env.PULSE_BATCH_ID = `cli-batch-${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}`;
  }
  if (!result.runId) errors.push('missing run identity');
  if (!result.pageId || !result.url || !result.browser || !result.timestamp) errors.push('missing required run identity metadata');
  if (!result.profileFingerprint) errors.push('missing profile fingerprint');
  const metrics = result.metrics?.webVitals;
  if (!metrics) errors.push('missing web vitals payload');
  else for (const [name, metric] of Object.entries(metrics)) {
    if (!metric || !['measured', 'unavailable', 'not_measured', 'unsupported', 'failed', 'skipped', 'invalid'].includes(metric.status)) { errors.push(`invalid ${name} status`); continue; }
    if (metric.status === 'measured') {
      if (typeof metric.value !== 'number' || !Number.isFinite(metric.value)) errors.push(`${name}: measured value is not finite`);
      if (name !== 'cls' && typeof metric.value === 'number' && metric.value < 0) errors.push(`${name}: negative value`);
      if (name === 'cls' && typeof metric.value === 'number' && metric.value < 0) errors.push('cls: negative value');
    } else if (metric.value !== null) errors.push(`${name}: non-measured metric must be null`);
    if (metric.status !== 'measured' && !metric.reason) errors.push(`${name}: missing status reason`);
  }
  for (const observation of result.frameMetrics ?? []) {
    if (observation.observationScope !== 'frame' || !observation.frameId || !observation.documentId || !observation.browserProject || !observation.measuredAt) errors.push('invalid frame observation identity');
    const frameMetric = observation.metric;
    if (!frameMetric || frameMetric.status === 'measured' ? (typeof frameMetric?.value !== 'number' || !Number.isFinite(frameMetric.value) || frameMetric.value < 0) : frameMetric?.value !== null) errors.push(`invalid frame metric ${observation.metricName}`);
    if (frameMetric?.status !== 'measured' && !frameMetric?.reason) errors.push(`frame metric ${observation.metricName}: missing reason`);
  }
  for (const phase of result.lifecycle ?? []) {
    if (!Number.isFinite(phase.durationMs) || phase.durationMs < 0 || new Date(phase.startedAt).getTime() > new Date(phase.endedAt).getTime()) errors.push(`invalid lifecycle timing: ${phase.stage}`);
  }
  return errors;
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
  if (status !== 'measured') value = null;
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
  batchId?: string;
  runId?: string;
  mode?: Mode;
  pageId: string;
  pageName: string;
  url: string;
  browser: string;
  browserVersion: string;
  timestamp: string;
  evidence?: RunEvidence;
  settingsSnapshot: SettingsConfig;
  accessibility: AccessibilityMetrics;
}

/**
 * Saves a single run result to results/<pageId>/<browser>/<timestamp>.json.
 */
export function saveRunResult(result: RunResult): string {
  // Safe filename timestamp: 2026-11-07T08-55-00-000Z.json (or warm-2026-11-07T08-55-00-000Z.json)
  const validationErrors = validateRunResultForPersistence(result);
  if (validationErrors.length) throw new Error(`Run result rejected before persistence: ${maskDeep(validationErrors).join('; ')}`);
  const safeTimestamp = result.timestamp.replace(/:/g, '-');
  const isWarm = result.warmCache === true || result.cacheMode === 'warm';
  const prefix = isWarm ? 'warm-' : '';
  const mode = resolveResultMode(result.pageId, result.mode);
  const targetDir = resultsDir(result.pageId, result.browser, mode);

  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const filePath = path.join(targetDir, `${prefix}${safeTimestamp}.json`);
  const runId = result.runId || `${result.browser}-${result.pageId}-${result.runNumber}-${safeTimestamp}`;
  fs.writeFileSync(filePath, JSON.stringify(maskDeep({ ...result, mode, batchId: process.env.PULSE_BATCH_ID || result.batchId, runId, ...(result.evidence ? { evidence: { ...result.evidence, pageId: result.pageId, runId } } : {}) }), null, 2), 'utf-8');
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
  batchId?: string;
  runId?: string;
  url?: string;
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
  fs.writeFileSync(filePath, JSON.stringify(maskDeep({ ...result, mode, batchId: process.env.PULSE_BATCH_ID || result.batchId, runId: result.runId || `${result.browser}-${result.pageId}-a11y-${safeTimestamp}` }), null, 2), 'utf-8');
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
    batchId: process.env.PULSE_BATCH_ID || result.batchId,
    runId: result.runId || `${result.browser}-${result.page}-elements-${safeTimestamp}`,
    url: result.url || getAllPageDefinitions().find(d => d.id === result.page)?.variants[mode]?.url,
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


