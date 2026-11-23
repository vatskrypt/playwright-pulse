export const EXPECTED_SCHEMA_VERSION = 2;

export type MonitorBrowser =
  | 'chromium'
  | 'chromium-unthrottled'
  | 'firefox'
  | 'webkit';

export type MetricStatus = 'measured' | 'unavailable' | 'not_measured';

export type VitalRating = 'good' | 'needs-improvement' | 'poor';

export interface MonitorFallback {
  value: number;
  from: 'chromium';
}

export interface MonitorLcpElementRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MonitorLcpAttribution {
  target?: string;
  tagName?: string;
  textSnippet?: string;
  resourceUrl?: string;
  size?: number;
  rect?: MonitorLcpElementRect;
  subParts?: {
    ttfbMs: number;
    loadDelayMs: number;
    loadDurationMs: number;
    renderDelayMs: number;
  };
  screenshotRelPath?: string;
}

export interface MonitorMetric {
  unit: string;
  status: MetricStatus;
  reason?: string;
  median: number | null;
  min: number | null;
  max: number | null;
  /** Sample count is absent in schema-1 snapshots; absence is not zero. */
  n?: number;
  previousMedian?: number | null;
  deltaPct?: number | null;
  rating?: VitalRating;
  lcpAttribution?: MonitorLcpAttribution;
  fallback?: MonitorFallback;
}

export interface MonitorVitals {
  lcp: MonitorMetric;
  inp: MonitorMetric;
  cls: MonitorMetric;
  fcp: MonitorMetric;
  ttfb: MonitorMetric;
}

export interface MonitorNavigation {
  total: MonitorMetric;
  prefetchQueue: MonitorMetric;
  prefetchQueuePct: MonitorMetric;
  redirect: MonitorMetric;
  redirectPct: MonitorMetric;
  dns: MonitorMetric;
  dnsPct: MonitorMetric;
  tcpConnect: MonitorMetric;
  tcpConnectPct: MonitorMetric;
  tls: MonitorMetric;
  tlsPct: MonitorMetric;
  serverWait: MonitorMetric;
  serverWaitPct: MonitorMetric;
  contentDownload: MonitorMetric;
  contentDownloadPct: MonitorMetric;
  domProcessing: MonitorMetric;
  domProcessingPct: MonitorMetric;
  loadEvent: MonitorMetric;
  loadEventPct: MonitorMetric;
  ttfb: MonitorMetric;
  domInteractive: MonitorMetric;
  domContentLoaded?: MonitorMetric;
  firstPaint: MonitorMetric;
  layoutAndPaint: MonitorMetric;
  cdpLayoutDuration: MonitorMetric;
}

export interface MonitorSlowRequest {
  url: string;
  ms: number;
  status?: number;
  resourceType?: string;
}

export interface MonitorStatusDistribution {
  status?: MetricStatus;
  reason?: string;
  '2xx': number | null;
  '3xx': number | null;
  '4xx': number | null;
  '5xx': number | null;
}

export interface MonitorFootprint {
  status?: MetricStatus;
  reason?: string;
  weight: MonitorMetric;
  requests: MonitorMetric;
  jsBytes: MonitorMetric;
  jsPctOfTransfer: MonitorMetric;
  imagesBytes: MonitorMetric;
  imagesPctOfTransfer: MonitorMetric;
  cssFontBytes: MonitorMetric;
  cssFontPctOfTransfer: MonitorMetric;
  redirectCount?: MonitorMetric;
  statusDistribution: MonitorStatusDistribution;
  slowRequests: MonitorSlowRequest[];
  resourceWaterfall?: Array<{
    url: string;
    resourceType: string;
    status: number | null;
    startOffsetMs: number;
    durationMs: number;
    transferSizeBytes: number | null;
    renderBlockingCandidate: boolean;
  }>;
  mainThreadDiagnostics?: {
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
  };
}

export interface MonitorRuntimeError {
  type: string;
  message: string;
  count: number;
}

export interface MonitorApiCall {
  url: string;
  method: string;
  status: number | null;
  statusText?: string;
  durationMs: number | null;
  failed: boolean;
  timestamp?: string;
  queryParams?: Record<string, string>;
  timing?: {
    dnsMs: number | null;
    tcpMs: number | null;
    tlsMs: number | null;
    ttfbMs: number | null;
    downloadMs: number | null;
  };
  sizes?: {
    requestHeadersSize: number | null;
    requestBodySize: number | null;
    responseHeadersSize: number | null;
    responseBodySize: number | null;
    transferSize: number | null;
  };
  requestHeaders?: Record<string, string>;
  responseHeaders?: Record<string, string>;
  postData?: string | null;
}

export interface MonitorApiHealth {
  status?: MetricStatus;
  reason?: string;
  n: number;
  avgMs: number | null;
  p95Ms: number | null;
  p99Ms: number | null;
  errorRate: number | null;
  p95LowConfidence: boolean;
  p99LowConfidence: boolean;
  calls?: MonitorApiCall[];
}

export interface MonitorRuntime {
  status?: MetricStatus;
  reason?: string;
  errors: MonitorRuntimeError[];
  api: MonitorApiHealth;
}

export interface MonitorA11yViolation {
  id: string;
  impact: 'critical' | 'serious' | 'moderate' | 'minor' | string;
  description: string;
  wcagTags: string[];
  selectors: string[];
  affectedNodes?: Array<{
    selector: string;
    html?: string;
    failureSummary?: string;
    contrast?: { ratio: number; requiredRatio: number; foreground: string; background: string };
  }>;
  browserOnly?: boolean;
}

export interface MonitorAccessibility {
  status?: MetricStatus;
  reason?: string;
  bySeverity: {
    critical: number | null;
    serious: number | null;
    moderate: number | null;
    minor: number | null;
  };
  violations: MonitorA11yViolation[];
}

export type MonitorElementStatus =
  | 'passed'
  | 'failed'
  | 'skipped'
  | 'not_measured'
  | 'unavailable'
  | 'auth_expired';

export type Mode = 'public' | 'auth';

export interface MonitorElements {
  optionalMissing?: string[];
  interactionResults?: Array<{ name: string; selector: string; optional: boolean } & import('../components/InteractionDetails').InteractionResult>;
  status: MonitorElementStatus;
  missing: string[];
  missingDetails?: { name: string; selector?: string }[];
  screenshotRelPath?: string;
  skippedReason?: string;
  reason?: string;
  total?: number;
  passed?: number;
  failed?: number;
}

export interface MonitorThrottlingInfo {
  applied: boolean;
  reason?: string;
  cpuSlowdownMultiplier?: number;
  downloadThroughputKbps?: number;
  uploadThroughputKbps?: number;
  latencyMs?: number;
}

export interface MonitorDocumentRequest {
  url: string;
  method: string;
  status: number | null;
  statusText?: string;
  transferSize?: number | null;
  bodySize?: number | null;
  headers?: Record<string, string>;
}

export interface MonitorBrowserPageReport {
  browser: MonitorBrowser;
  browserVersion: string;
  throttling: MonitorThrottlingInfo;
  runCount: number;
  interactionCoverage?: {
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
  };
  lastRunAt: string | null;
  warmCache: boolean;
  vitals: MonitorVitals;
  navigation: MonitorNavigation;
  documentRequest?: MonitorDocumentRequest;
  footprint: MonitorFootprint;
  runtime: MonitorRuntime;
  accessibility: MonitorAccessibility;
  elements: MonitorElements;
  /** Optional backend-authoritative analysis payload; absent in legacy snapshots. */
  diagnostics?: {
    batchId?: string;
    profileFingerprint?: string;
    batchQuality?: string;
    findings?: unknown[];
    coverageGaps?: string[];
  };
}


export interface MonitorConfigElement {
  name: string;
  selector: string;
  check?: string;
  optional?: boolean;
  expectText?: boolean;
  timeoutMs?: number;
  frame?: string;
  triggeredBy?: string;
  multiple?: boolean;
}

export interface MonitorLighthouseMetrics {
  lcp: number | null;
  fcp: number | null;
  cls: number | null;
  tbt: number | null;
  speedIndex: number | null;
}

export interface MonitorLighthouseAudit {
  performanceScore: number | null;
  accessibilityScore: number | null;
  bestPracticesScore: number | null;
  seoScore: number | null;
  metrics: MonitorLighthouseMetrics;
}

export interface MonitorPageVariantEntry {
  mode: Mode;
  requiresAuth: boolean;
  url: string;
  lighthouse?: MonitorLighthouseAudit;
  elements?: MonitorConfigElement[];
  browsers: Partial<Record<MonitorBrowser, MonitorBrowserPageReport>>;
}

export interface MonitorPageReport {
  schemaVersion: number;
  generatedAt: string;
  pageId: string;
  pageName: string;
  url: string;
  requiresAuth: boolean;
  lighthouse?: MonitorLighthouseAudit;
  elements?: MonitorConfigElement[];
  browsers: Partial<Record<MonitorBrowser, MonitorBrowserPageReport>>;
  variants?: Partial<Record<Mode, MonitorPageVariantEntry>>;
}

export interface MonitorHistoryMetrics {
  lcp?: number | null;
  inp?: number | null;
  cls?: number | null;
  fcp?: number | null;
  ttfb?: number | null;
  total?: number | null;
  domInteractive?: number | null;
  weight?: number | null;
  requests?: number | null;
  [key: string]: number | null | undefined;
}

export interface MonitorHistoryPoint {
  batchId: string;
  timestamp: string;
  browser: MonitorBrowser;
  mode?: Mode;
  runCount?: number;
  metrics: MonitorHistoryMetrics;
}

export interface MonitorHistoryReport {
  schemaVersion: number;
  generatedAt?: string;
  pageId: string;
  status?: MetricStatus;
  reason?: string;
  points: MonitorHistoryPoint[];
}

export interface MonitorIndexPageEntry {
  id: string;
  name: string;
  url: string;
  requiresAuth: boolean;
  supportedModes?: Mode[];
}

export interface MonitorIndex {
  schemaVersion: number;
  generatedAt: string;
  batchId: string;
  sample?: boolean;
  pages: MonitorIndexPageEntry[];
  browsers: MonitorBrowser[];
  runsPerPage: number;
  notes: string[];
}

export interface MonitorDataset {
  index: MonitorIndex;
  pages: Record<string, MonitorPageReport>;
  history: Record<string, MonitorHistoryReport>;
  /** All independently accepted reports; pages is a legacy selected projection. */
  acceptedReports?: Record<string, MonitorAcceptedReport[]>;
}

export interface MonitorAcceptedReport {
  identity: {
    pageId: string; mode: Mode; browser: MonitorBrowser; profileFingerprint: string;
    throttling?: string; cacheMode?: 'cold' | 'warm'; batchId: string; measuredAt: string;
    reportPath: string; diagnostics: 'available' | 'unavailable' | 'investigation-only';
    acceptance?: { source: string; validatedAt: string };
  };
  report: MonitorPageReport;
}

export interface UnifiedMonitoringPage {
  pageId: string;
  pageName: string;
  url: string;
  mode: Mode;
  availability: 'measured' | 'unavailable' | 'incomplete';
  latestAccepted?: { batchId: string; mode: Mode; browser: MonitorBrowser; profileFingerprint: string; measuredAt: string; reportPath: string; diagnostics: 'available' | 'unavailable' | 'investigation-only'; throttling?: string; cacheMode?: 'cold' | 'warm'; acceptance?: { source: string; validatedAt: string } };
  accepted?: Array<NonNullable<UnifiedMonitoringPage['latestAccepted']>>;
}
export interface UnifiedMonitoringIndex { schemaVersion: 1 | 2; generatedAt: string; pages: UnifiedMonitoringPage[]; }
