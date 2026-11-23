/**
 * @file src/dashboardValidator.ts
 *
 * Plain TypeScript runtime validator for the dashboard contract files (BACKEND.md / INTEGRATION.md):
 * - reports/dashboard/index.json
 * - reports/dashboard/pages/<id>.json
 * - reports/dashboard/history/<id>.json
 *
 * Enforces:
 * 1. Schema versioning (schemaVersion === 1).
 * 2. Metric honesty (fallbacks only when status === "unavailable", never in median/min/max/deltaPct,
 *    never faked or filled for "not_measured").
 * 3. URL and credential redaction (no query strings '?', no embedded credentials).
 * 4. Section status and reason contracts.
 * 5. History time series contains strictly numeric or null medians (no fallback objects).
 * 6. Top-level bundle consistency between index, pages, and history.
 *
 * Pure TypeScript — no external schema dependencies.
 */

import {
  DASHBOARD_SCHEMA_VERSION,
  type MetricStatus,
  type A11yImpact,
  type LcpAttributionRecord,
  type DocumentRequestRecord,
} from './results.ts';

export type BrowserProject = 'chromium' | 'chromium-unthrottled' | 'firefox' | 'webkit';
export const VALID_BROWSERS: BrowserProject[] = [
  'chromium',
  'chromium-unthrottled',
  'firefox',
  'webkit',
];

// ============================================================================
// DASHBOARD CONTRACT TYPES
// ============================================================================

export interface DashboardMetric {
  unit: string;
  status: MetricStatus;
  reason?: string;
  median: number | null;
  min: number | null;
  max: number | null;
  n: number;
  previousMedian?: number | null;
  deltaPct?: number | null;
  rating?: string;
  lcpAttribution?: LcpAttributionRecord;
  fallback?: {
    value: number;
    from: 'chromium';
  };
}

export interface DashboardFootprint {
  status: MetricStatus;
  reason?: string;
  weight: DashboardMetric;
  requests: DashboardMetric;
  jsBytes: DashboardMetric;
  jsPctOfTransfer: DashboardMetric;
  imagesBytes: DashboardMetric;
  imagesPctOfTransfer: DashboardMetric;
  cssFontBytes: DashboardMetric;
  cssFontPctOfTransfer: DashboardMetric;
  redirectCount: DashboardMetric;
  statusDistribution: {
    status: MetricStatus;
    reason?: string;
    '2xx': number | null;
    '3xx': number | null;
    '4xx': number | null;
    '5xx': number | null;
  };
  slowRequests: {
    url: string;
    ms: number;
  }[];
  resourceWaterfall?: {
    url: string;
    resourceType: string;
    status: number | null;
    startOffsetMs: number;
    durationMs: number;
    transferSizeBytes: number | null;
    renderBlockingCandidate: boolean;
  }[];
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

export interface RuntimeErrorAggregate {
  type: 'pageerror' | 'console' | 'requestfailed';
  message: string;
  count: number;
}

export interface DashboardApiCall {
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

export interface DashboardRuntime {
  status: MetricStatus;
  reason?: string;
  errors: RuntimeErrorAggregate[];
  api: {
    status: MetricStatus;
    reason?: string;
    n: number;
    avgMs: number | null;
    p95Ms: number | null;
    p99Ms: number | null;
    errorRate: number | null;
    p95LowConfidence: boolean;
    p99LowConfidence: boolean;
    calls?: DashboardApiCall[];
  };
}

export interface DashboardAccessibility {
  status: MetricStatus;
  reason?: string;
  bySeverity: {
    critical: number | null;
    serious: number | null;
    moderate: number | null;
    minor: number | null;
  };
  violations: {
    id: string;
    impact: A11yImpact;
    description: string;
    wcagTags: string[];
    selectors: string[];
    affectedNodes?: Array<{
      selector: string;
      html?: string;
      failureSummary?: string;
      contrast?: { ratio: number; requiredRatio: number; foreground: string; background: string };
    }>;
  }[];
}

export interface DashboardElements {
  interactionResults?: import('./results').ElementCheckRunResult['interactionResults'];
  status: 'passed' | 'failed' | 'skipped' | 'not_measured' | 'auth_expired';
  missing: string[];
  missingDetails?: { name: string; selector?: string }[];
  screenshotRelPath?: string;
  optionalMissing?: string[];
  skippedReason?: string;
  reason?: string;
}

export interface DashboardBrowserPageEntry {
  browser: BrowserProject;
  browserVersion: string;
  throttling: {
    applied: boolean;
    reason?: string;
  };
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
  warmCache: false;
  vitals: {
    lcp: DashboardMetric;
    inp: DashboardMetric;
    cls: DashboardMetric;
    fcp: DashboardMetric;
    ttfb: DashboardMetric;
  };
  navigation: Record<string, DashboardMetric>;
  documentRequest?: DocumentRequestRecord;
  footprint: DashboardFootprint;
  runtime: DashboardRuntime;
  accessibility: DashboardAccessibility;
  elements: DashboardElements;
}

export interface DashboardLighthouseMetrics {
  lcp: number | null;
  fcp: number | null;
  cls: number | null;
  tbt: number | null;
  speedIndex: number | null;
}

export interface DashboardLighthouseAudit {
  performanceScore: number | null;
  accessibilityScore: number | null;
  bestPracticesScore: number | null;
  seoScore: number | null;
  metrics: DashboardLighthouseMetrics;
}

export interface DashboardPageVariantEntry {
  mode: 'public' | 'auth';
  requiresAuth: boolean;
  url: string;
  lighthouse?: DashboardLighthouseAudit;
  elements?: {
    name: string;
    selector: string;
    check?: string;
    optional?: boolean;
    expectText?: boolean;
    timeoutMs?: number;
    frame?: string;
    triggeredBy?: string;
    multiple?: boolean;
  }[];
  browsers: Record<BrowserProject, DashboardBrowserPageEntry>;
}

export interface DashboardPageFile {
  schemaVersion: number;
  generatedAt: string;
  pageId: string;
  pageName: string;
  url: string;
  requiresAuth: boolean;
  lighthouse?: DashboardLighthouseAudit;
  elements?: {
    name: string;
    selector: string;
    check?: string;
    optional?: boolean;
    expectText?: boolean;
    timeoutMs?: number;
    frame?: string;
    triggeredBy?: string;
    multiple?: boolean;
  }[];
  browsers: Record<BrowserProject, DashboardBrowserPageEntry>;
  variants?: Partial<Record<'public' | 'auth', DashboardPageVariantEntry>>;
}

export interface DashboardHistoryPoint {
  batchId: string;
  timestamp: string;
  browser: BrowserProject;
  mode?: 'public' | 'auth';
  runCount: number;
  metrics: {
    lcp: number | null;
    inp: number | null;
    cls: number | null;
    fcp: number | null;
    ttfb: number | null;
    totalNavMs: number | null;
    weight: number | null;
    requests: number | null;
    apiAvgMs: number | null;
  };
}

export interface DashboardHistoryFile {
  schemaVersion: number;
  generatedAt: string;
  pageId: string;
  status: MetricStatus;
  reason?: string;
  points: DashboardHistoryPoint[];
}

export interface DashboardIndexFile {
  schemaVersion: number;
  generatedAt: string;
  batchId: string;
  sample?: boolean;
  pages: {
    id: string;
    name: string;
    url: string;
    requiresAuth: boolean;
    supportedModes?: ('public' | 'auth')[];
  }[];
  browsers: BrowserProject[];
  runsPerPage: number;
  notes: string[];
}

export interface DashboardBundle {
  index: DashboardIndexFile;
  pages: Record<string, DashboardPageFile>;
  history: Record<string, DashboardHistoryFile>;
}

// ============================================================================
// VALIDATION ERROR CLASS
// ============================================================================

export class DashboardContractValidationError extends Error {
  constructor(
    public readonly file: string,
    public readonly path: string,
    public readonly violation: string,
    public readonly actualValue?: unknown
  ) {
    const valueDetail =
      actualValue !== undefined ? ` (received: ${JSON.stringify(actualValue)})` : '';
    super(
      `[Dashboard Contract Validation Error] in "${file}" at "${path}": ${violation}${valueDetail}`
    );
    this.name = 'DashboardContractValidationError';
  }
}

// ============================================================================
// VALIDATION HELPERS
// ============================================================================

const VALID_METRIC_STATUSES: MetricStatus[] = ['measured', 'unavailable', 'not_measured', 'unsupported', 'failed', 'skipped', 'invalid'];
const VALID_ELEMENTS_STATUSES = ['passed', 'failed', 'skipped', 'not_measured', 'auth_expired'];
const VALID_A11Y_IMPACTS: A11yImpact[] = ['critical', 'serious', 'moderate', 'minor'];
const VALID_RUNTIME_ERROR_TYPES = ['pageerror', 'console', 'requestfailed'];

function fail(file: string, path: string, violation: string, actualValue?: unknown): never {
  throw new DashboardContractValidationError(file, path, violation, actualValue);
}

function assert(
  condition: boolean,
  file: string,
  path: string,
  violation: string,
  actualValue?: unknown
): asserts condition {
  if (!condition) {
    fail(file, path, violation, actualValue);
  }
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function assertIsoDate(val: unknown, file: string, path: string): void {
  assert(
    typeof val === 'string' && val.length > 0 && !Number.isNaN(Date.parse(val)),
    file,
    path,
    'Must be a valid ISO 8601 date string',
    val
  );
}

function assertRedactedUrl(url: unknown, file: string, path: string): void {
  assert(typeof url === 'string' && url.length > 0, file, path, 'Must be a non-empty URL string', url);
  assert(
    !url.includes('?'),
    file,
    path,
    'URL must be redacted (query strings containing potential tokens or sensitive params are forbidden)',
    url
  );
  assert(
    !/:\/\/[^@]+@/.test(url),
    file,
    path,
    'URL must be redacted (embedded credentials user:pass@ are forbidden)',
    url
  );
}

function assertRedactedMessage(text: unknown, file: string, path: string): void {
  if (typeof text !== 'string') return;
  assert(
    !/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(text),
    file,
    path,
    'Message contains an unredacted JWT',
    text
  );
  assert(
    !/Bearer\s+(?!\[REDACTED\])[A-Za-z0-9._~+/-]{10,}/i.test(text),
    file,
    path,
    'Message contains an unredacted Bearer token',
    text
  );
}

// ============================================================================
// METRIC HONESTY VALIDATION
// ============================================================================

export function validateDashboardMetric(
  metric: unknown,
  file: string,
  path: string
): asserts metric is DashboardMetric {
  assert(isPlainObject(metric), file, path, 'Metric must be an object', metric);

  assert(typeof metric.unit === 'string', file, `${path}.unit`, 'Unit must be a string', metric.unit);
  assert(
    typeof metric.status === 'string' &&
      VALID_METRIC_STATUSES.includes(metric.status as MetricStatus),
    file,
    `${path}.status`,
    `Status must be one of ${JSON.stringify(VALID_METRIC_STATUSES)}`,
    metric.status
  );
  assert(
    typeof metric.n === 'number' && Number.isInteger(metric.n) && metric.n >= 0,
    file,
    `${path}.n`,
    'Sample count n must be a non-negative integer',
    metric.n
  );

  const status = metric.status as MetricStatus;

  if (status === 'measured') {
    assert(
      typeof metric.median === 'number' && Number.isFinite(metric.median),
      file,
      `${path}.median`,
      'Median must be a finite number when status is "measured"',
      metric.median
    );
    assert(
      typeof metric.min === 'number' && Number.isFinite(metric.min),
      file,
      `${path}.min`,
      'Min must be a finite number when status is "measured"',
      metric.min
    );
    assert(
      typeof metric.max === 'number' && Number.isFinite(metric.max),
      file,
      `${path}.max`,
      'Max must be a finite number when status is "measured"',
      metric.max
    );
    assert(
      metric.fallback === undefined,
      file,
      `${path}.fallback`,
      'Fallback is strictly forbidden when status is "measured" (honest metrics only apply fallbacks to "unavailable")',
      metric.fallback
    );
  } else if (status === 'unavailable') {
    assert(
      metric.median === null,
      file,
      `${path}.median`,
      'Median must be null when status is "unavailable"',
      metric.median
    );
    assert(
      metric.min === null,
      file,
      `${path}.min`,
      'Min must be null when status is "unavailable"',
      metric.min
    );
    assert(
      metric.max === null,
      file,
      `${path}.max`,
      'Max must be null when status is "unavailable"',
      metric.max
    );
    assert(
      metric.deltaPct === null || metric.deltaPct === undefined,
      file,
      `${path}.deltaPct`,
      'deltaPct must be null or undefined when status is "unavailable"',
      metric.deltaPct
    );
    assert(
      typeof metric.reason === 'string' && metric.reason.trim().length > 0,
      file,
      `${path}.reason`,
      'A non-empty reason is required when status is "unavailable"',
      metric.reason
    );

    if (metric.fallback !== undefined) {
      assert(
        isPlainObject(metric.fallback),
        file,
        `${path}.fallback`,
        'Fallback must be an object { value, from: "chromium" }',
        metric.fallback
      );
      assert(
        typeof metric.fallback.value === 'number' && Number.isFinite(metric.fallback.value),
        file,
        `${path}.fallback.value`,
        'Fallback value must be a finite number',
        metric.fallback.value
      );
      assert(
        metric.fallback.from === 'chromium',
        file,
        `${path}.fallback.from`,
        'Fallback source must be "chromium"',
        metric.fallback.from
      );
    }
  } else if (status === 'not_measured' || status === 'unsupported' || status === 'failed' || status === 'skipped' || status === 'invalid') {
    assert(
      metric.median === null,
      file,
      `${path}.median`,
      'Median must be null when metric is not measured',
      metric.median
    );
    assert(
      metric.min === null,
      file,
      `${path}.min`,
      'Min must be null when metric is not measured',
      metric.min
    );
    assert(
      metric.max === null,
      file,
      `${path}.max`,
      'Max must be null when metric is not measured',
      metric.max
    );
    assert(
      metric.deltaPct === null || metric.deltaPct === undefined,
      file,
      `${path}.deltaPct`,
      'deltaPct must be null or undefined when metric is not measured',
      metric.deltaPct
    );
    assert(
      metric.fallback === undefined,
      file,
      `${path}.fallback`,
      'Fallback is strictly forbidden when metric is not measured',
      metric.fallback
    );
    assert(
      typeof metric.reason === 'string' && metric.reason.trim().length > 0,
      file,
      `${path}.reason`,
      'A non-empty reason is required when metric is not measured',
      metric.reason
    );
  }
}

// ============================================================================
// SECTION VALIDATORS
// ============================================================================

export function validateDashboardFootprint(
  footprint: unknown,
  file: string,
  path: string
): asserts footprint is DashboardFootprint {
  assert(isPlainObject(footprint), file, path, 'Footprint must be an object', footprint);
  assert(
    VALID_METRIC_STATUSES.includes(footprint.status as MetricStatus),
    file,
    `${path}.status`,
    `Status must be one of ${JSON.stringify(VALID_METRIC_STATUSES)}`,
    footprint.status
  );

  const metricKeys = [
    'weight',
    'requests',
    'jsBytes',
    'jsPctOfTransfer',
    'imagesBytes',
    'imagesPctOfTransfer',
    'cssFontBytes',
    'cssFontPctOfTransfer',
    'redirectCount',
  ] as const;

  for (const k of metricKeys) {
    validateDashboardMetric(footprint[k], file, `${path}.${k}`);
  }

  assert(
    isPlainObject(footprint.statusDistribution),
    file,
    `${path}.statusDistribution`,
    'statusDistribution must be an object',
    footprint.statusDistribution
  );
  assert(
    VALID_METRIC_STATUSES.includes(footprint.statusDistribution.status as MetricStatus),
    file,
    `${path}.statusDistribution.status`,
    `Status must be one of ${JSON.stringify(VALID_METRIC_STATUSES)}`,
    footprint.statusDistribution.status
  );

  const statusDistStatus = footprint.statusDistribution.status as MetricStatus;
  for (const code of ['2xx', '3xx', '4xx', '5xx'] as const) {
    const val = footprint.statusDistribution[code];
    if (statusDistStatus === 'measured') {
      assert(
        val === null || (typeof val === 'number' && Number.isInteger(val) && val >= 0),
        file,
        `${path}.statusDistribution.${code}`,
        'Status count must be a non-negative integer or null when measured',
        val
      );
    } else {
      assert(
        val === null,
        file,
        `${path}.statusDistribution.${code}`,
        'Status count must be null when status is not "measured"',
        val
      );
    }
  }

  assert(
    Array.isArray(footprint.slowRequests),
    file,
    `${path}.slowRequests`,
    'slowRequests must be an array',
    footprint.slowRequests
  );
  footprint.slowRequests.forEach((req, idx) => {
    assert(isPlainObject(req), file, `${path}.slowRequests[${idx}]`, 'Item must be an object', req);
    assertRedactedUrl(req.url, file, `${path}.slowRequests[${idx}].url`);
    assert(
      typeof req.ms === 'number' && Number.isFinite(req.ms) && req.ms >= 0,
      file,
      `${path}.slowRequests[${idx}].ms`,
      'Duration ms must be a non-negative finite number',
      req.ms
    );
  });
}

export function validateDashboardRuntime(
  runtime: unknown,
  file: string,
  path: string
): asserts runtime is DashboardRuntime {
  assert(isPlainObject(runtime), file, path, 'Runtime must be an object', runtime);
  assert(
    VALID_METRIC_STATUSES.includes(runtime.status as MetricStatus),
    file,
    `${path}.status`,
    `Status must be one of ${JSON.stringify(VALID_METRIC_STATUSES)}`,
    runtime.status
  );

  assert(Array.isArray(runtime.errors), file, `${path}.errors`, 'errors must be an array', runtime.errors);
  runtime.errors.forEach((err, idx) => {
    assert(isPlainObject(err), file, `${path}.errors[${idx}]`, 'Item must be an object', err);
    assert(
      typeof err.type === 'string' && VALID_RUNTIME_ERROR_TYPES.includes(err.type),
      file,
      `${path}.errors[${idx}].type`,
      `Error type must be one of ${JSON.stringify(VALID_RUNTIME_ERROR_TYPES)}`,
      err.type
    );
    assert(
      typeof err.message === 'string',
      file,
      `${path}.errors[${idx}].message`,
      'Error message must be a string',
      err.message
    );
    assertRedactedMessage(err.message, file, `${path}.errors[${idx}].message`);
    assert(
      typeof err.count === 'number' && Number.isInteger(err.count) && err.count >= 0,
      file,
      `${path}.errors[${idx}].count`,
      'Error count must be a non-negative integer',
      err.count
    );
  });

  assert(isPlainObject(runtime.api), file, `${path}.api`, 'api must be an object', runtime.api);
  assert(
    VALID_METRIC_STATUSES.includes(runtime.api.status as MetricStatus),
    file,
    `${path}.api.status`,
    `Status must be one of ${JSON.stringify(VALID_METRIC_STATUSES)}`,
    runtime.api.status
  );
  assert(
    typeof runtime.api.n === 'number' && Number.isInteger(runtime.api.n) && runtime.api.n >= 0,
    file,
    `${path}.api.n`,
    'API call sample count n must be a non-negative integer',
    runtime.api.n
  );
  assert(
    typeof runtime.api.p95LowConfidence === 'boolean',
    file,
    `${path}.api.p95LowConfidence`,
    'p95LowConfidence must be a boolean',
    runtime.api.p95LowConfidence
  );
  assert(
    typeof runtime.api.p99LowConfidence === 'boolean',
    file,
    `${path}.api.p99LowConfidence`,
    'p99LowConfidence must be a boolean',
    runtime.api.p99LowConfidence
  );

  const apiStatus = runtime.api.status as MetricStatus;
  for (const numKey of ['avgMs', 'p95Ms', 'p99Ms', 'errorRate'] as const) {
    const val = runtime.api[numKey];
    if (apiStatus === 'measured') {
      assert(
        val === null || (typeof val === 'number' && Number.isFinite(val)),
        file,
        `${path}.api.${numKey}`,
        'Must be a finite number or null when measured',
        val
      );
    } else {
      assert(
        val === null,
        file,
        `${path}.api.${numKey}`,
        'Must be null when status is not "measured"',
        val
      );
    }
  }

  if (Array.isArray(runtime.api.calls)) {
    runtime.api.calls.forEach((c: any, cIdx: number) => {
      assert(isPlainObject(c), file, `${path}.api.calls[${cIdx}]`, 'Call must be an object', c);
      assert(typeof c.url === 'string', file, `${path}.api.calls[${cIdx}].url`, 'Call URL must be a string', c.url);
      assertRedactedUrl(c.url, file, `${path}.api.calls[${cIdx}].url`);
      assert(typeof c.method === 'string', file, `${path}.api.calls[${cIdx}].method`, 'Method must be a string', c.method);
      assert(
        c.status === null || (typeof c.status === 'number' && Number.isInteger(c.status)),
        file,
        `${path}.api.calls[${cIdx}].status`,
        'Status must be an integer or null',
        c.status
      );
      assert(
        c.durationMs === null || (typeof c.durationMs === 'number' && Number.isFinite(c.durationMs)),
        file,
        `${path}.api.calls[${cIdx}].durationMs`,
        'Duration must be a finite number or null',
        c.durationMs
      );
      assert(typeof c.failed === 'boolean', file, `${path}.api.calls[${cIdx}].failed`, 'Failed must be a boolean', c.failed);
    });
  }
}

export function validateDashboardAccessibility(
  a11y: unknown,
  file: string,
  path: string
): asserts a11y is DashboardAccessibility {
  assert(isPlainObject(a11y), file, path, 'Accessibility must be an object', a11y);
  assert(
    VALID_METRIC_STATUSES.includes(a11y.status as MetricStatus),
    file,
    `${path}.status`,
    `Status must be one of ${JSON.stringify(VALID_METRIC_STATUSES)}`,
    a11y.status
  );

  assert(
    isPlainObject(a11y.bySeverity),
    file,
    `${path}.bySeverity`,
    'bySeverity must be an object',
    a11y.bySeverity
  );
  const a11yStatus = a11y.status as MetricStatus;
  for (const sev of ['critical', 'serious', 'moderate', 'minor'] as const) {
    const val = a11y.bySeverity[sev];
    if (a11yStatus === 'measured') {
      assert(
        val === null || (typeof val === 'number' && Number.isInteger(val) && val >= 0),
        file,
        `${path}.bySeverity.${sev}`,
        'Severity violation count must be a non-negative integer or null when measured',
        val
      );
    } else {
      assert(
        val === null,
        file,
        `${path}.bySeverity.${sev}`,
        'Severity violation count must be null when status is not "measured"',
        val
      );
    }
  }

  assert(
    Array.isArray(a11y.violations),
    file,
    `${path}.violations`,
    'violations must be an array',
    a11y.violations
  );
  a11y.violations.forEach((v, idx) => {
    assert(isPlainObject(v), file, `${path}.violations[${idx}]`, 'Item must be an object', v);
    assert(typeof v.id === 'string' && v.id.length > 0, file, `${path}.violations[${idx}].id`, 'id must be non-empty string', v.id);
    assert(
      typeof v.impact === 'string' && VALID_A11Y_IMPACTS.includes(v.impact as A11yImpact),
      file,
      `${path}.violations[${idx}].impact`,
      `impact must be one of ${JSON.stringify(VALID_A11Y_IMPACTS)}`,
      v.impact
    );
    assert(
      typeof v.description === 'string',
      file,
      `${path}.violations[${idx}].description`,
      'description must be a string',
      v.description
    );
    assert(
      Array.isArray(v.wcagTags),
      file,
      `${path}.violations[${idx}].wcagTags`,
      'wcagTags must be an array of strings',
      v.wcagTags
    );
    assert(
      Array.isArray(v.selectors),
      file,
      `${path}.violations[${idx}].selectors`,
      'selectors must be an array of strings',
      v.selectors
    );
  });
}

export function validateDashboardElements(
  elements: unknown,
  file: string,
  path: string
): asserts elements is DashboardElements {
  assert(isPlainObject(elements), file, path, 'Elements must be an object', elements);
  assert(
    typeof elements.status === 'string' && VALID_ELEMENTS_STATUSES.includes(elements.status),
    file,
    `${path}.status`,
    `Status must be one of ${JSON.stringify(VALID_ELEMENTS_STATUSES)}`,
    elements.status
  );
  assert(
    Array.isArray(elements.missing),
    file,
    `${path}.missing`,
    'missing must be an array of element names',
    elements.missing
  );
  if (elements.optionalMissing !== undefined) {
    assert(
      Array.isArray(elements.optionalMissing),
      file,
      `${path}.optionalMissing`,
      'optionalMissing must be an array of element names',
      elements.optionalMissing
    );
  }
  if (elements.status === 'skipped') {
    const hasReason =
      (typeof elements.skippedReason === 'string' && elements.skippedReason.trim().length > 0) ||
      (typeof elements.reason === 'string' && elements.reason.trim().length > 0);
    assert(
      hasReason,
      file,
      `${path}.skippedReason`,
      'When elements check status is "skipped", skippedReason or reason must be provided',
      elements
    );
  }
}

// ============================================================================
// BROWSER ENTRY VALIDATOR
// ============================================================================

export function validateDashboardBrowserPageEntry(
  entry: unknown,
  file: string,
  path: string
): asserts entry is DashboardBrowserPageEntry {
  assert(isPlainObject(entry), file, path, 'Browser page entry must be an object', entry);
  assert(
    typeof entry.browser === 'string' && VALID_BROWSERS.includes(entry.browser as BrowserProject),
    file,
    `${path}.browser`,
    `Browser must be one of ${JSON.stringify(VALID_BROWSERS)}`,
    entry.browser
  );
  assert(
    typeof entry.browserVersion === 'string',
    file,
    `${path}.browserVersion`,
    'browserVersion must be a string',
    entry.browserVersion
  );

  assert(
    isPlainObject(entry.throttling),
    file,
    `${path}.throttling`,
    'throttling must be an object',
    entry.throttling
  );
  assert(
    typeof entry.throttling.applied === 'boolean',
    file,
    `${path}.throttling.applied`,
    'throttling.applied must be a boolean',
    entry.throttling.applied
  );

  assert(
    typeof entry.runCount === 'number' && Number.isInteger(entry.runCount) && entry.runCount >= 0,
    file,
    `${path}.runCount`,
    'runCount must be a non-negative integer',
    entry.runCount
  );

  if (entry.interactionCoverage !== undefined) {
    const coverage = entry.interactionCoverage;
    assert(isPlainObject(coverage), file, `${path}.interactionCoverage`, 'Interaction coverage must be an object', coverage);
    for (const key of ['configuredCount', 'executedCount', 'successfulCount', 'failedCount', 'runCount'] as const) {
      assert(typeof coverage[key] === 'number' && Number.isInteger(coverage[key]) && coverage[key] >= 0, file, `${path}.interactionCoverage.${key}`, `${key} must be a non-negative integer`, coverage[key]);
    }
    assert(Array.isArray(coverage.interactions), file, `${path}.interactionCoverage.interactions`, 'Interactions must be an array', coverage.interactions);
    coverage.interactions.forEach((item, index) => {
      const itemPath = `${path}.interactionCoverage.interactions[${index}]`;
      assert(isPlainObject(item), file, itemPath, 'Interaction summary must be an object', item);
      assert(typeof item.id === 'string' && item.id.length > 0, file, `${itemPath}.id`, 'id must be a non-empty string', item.id);
      assert(typeof item.name === 'string' && item.name.length > 0, file, `${itemPath}.name`, 'name must be a non-empty string', item.name);
      assert(typeof item.action === 'string' && item.action.length > 0, file, `${itemPath}.action`, 'action must be a non-empty string', item.action);
      assert(['Passed', 'Failed', 'Blocked'].includes(item.status as string), file, `${itemPath}.status`, 'Invalid interaction status', item.status);
      assert(item.eventTimingMs === null || (typeof item.eventTimingMs === 'number' && Number.isFinite(item.eventTimingMs) && item.eventTimingMs >= 0), file, `${itemPath}.eventTimingMs`, 'Event timing must be null or a non-negative finite number', item.eventTimingMs);
      assert(typeof item.sampleCount === 'number' && Number.isInteger(item.sampleCount) && item.sampleCount >= 0, file, `${itemPath}.sampleCount`, 'sampleCount must be a non-negative integer', item.sampleCount);
      for (const key of ['minMs', 'maxMs'] as const) {
        assert(item[key] === null || (typeof item[key] === 'number' && Number.isFinite(item[key]) && item[key] >= 0), file, `${itemPath}.${key}`, `${key} must be null or a non-negative finite number`, item[key]);
      }
    });
  }

  if (entry.lastRunAt !== null) {
    assertIsoDate(entry.lastRunAt, file, `${path}.lastRunAt`);
  }

  assert(
    entry.warmCache === false,
    file,
    `${path}.warmCache`,
    'warmCache must be false for cold baseline runs (BACKEND.md)',
    entry.warmCache
  );

  // Vitals
  assert(isPlainObject(entry.vitals), file, `${path}.vitals`, 'vitals must be an object', entry.vitals);
  for (const vitalKey of ['lcp', 'inp', 'cls', 'fcp', 'ttfb'] as const) {
    validateDashboardMetric(entry.vitals[vitalKey], file, `${path}.vitals.${vitalKey}`);
  }

  // Navigation
  assert(
    isPlainObject(entry.navigation),
    file,
    `${path}.navigation`,
    'navigation must be an object',
    entry.navigation
  );
  for (const [navKey, navMetric] of Object.entries(entry.navigation)) {
    validateDashboardMetric(navMetric, file, `${path}.navigation.${navKey}`);
  }

  // Subsections
  validateDashboardFootprint(entry.footprint, file, `${path}.footprint`);
  validateDashboardRuntime(entry.runtime, file, `${path}.runtime`);
  validateDashboardAccessibility(entry.accessibility, file, `${path}.accessibility`);
  validateDashboardElements(entry.elements, file, `${path}.elements`);
}

// ============================================================================
// FILE VALIDATORS
// ============================================================================

export function validateDashboardPageFile(
  pageFile: unknown,
  filePath = 'pages/<id>.json'
): asserts pageFile is DashboardPageFile {
  assert(isPlainObject(pageFile), filePath, 'root', 'Page file must be an object', pageFile);
  assert(
    pageFile.schemaVersion === DASHBOARD_SCHEMA_VERSION,
    filePath,
    'schemaVersion',
    `schemaVersion must be ${DASHBOARD_SCHEMA_VERSION}`,
    pageFile.schemaVersion
  );
  assertIsoDate(pageFile.generatedAt, filePath, 'generatedAt');
  assert(
    typeof pageFile.pageId === 'string' && pageFile.pageId.trim().length > 0,
    filePath,
    'pageId',
    'pageId must be a non-empty string',
    pageFile.pageId
  );
  assert(
    typeof pageFile.pageName === 'string' && pageFile.pageName.trim().length > 0,
    filePath,
    'pageName',
    'pageName must be a non-empty string',
    pageFile.pageName
  );
  assertRedactedUrl(pageFile.url, filePath, 'url');
  assert(
    typeof pageFile.requiresAuth === 'boolean',
    filePath,
    'requiresAuth',
    'requiresAuth must be a boolean',
    pageFile.requiresAuth
  );

  assert(isPlainObject(pageFile.browsers), filePath, 'browsers', 'browsers must be an object', pageFile.browsers);

  for (const browserKey of VALID_BROWSERS) {
    assert(
      browserKey in pageFile.browsers,
      filePath,
      `browsers.${browserKey}`,
      `Missing required browser entry for "${browserKey}"`
    );
    validateDashboardBrowserPageEntry(pageFile.browsers[browserKey], filePath, `browsers.${browserKey}`);
  }

  if (pageFile.variants !== undefined) {
    assert(isPlainObject(pageFile.variants), filePath, 'variants', 'variants must be an object', pageFile.variants);
    for (const modeKey of ['public', 'auth'] as const) {
      const variantEntry = pageFile.variants[modeKey];
      if (!variantEntry) continue;
      const vp = `variants.${modeKey}`;
      assert(isPlainObject(variantEntry), filePath, vp, `${vp} must be an object`, variantEntry);
      assertRedactedUrl(variantEntry.url, filePath, `${vp}.url`);
      assert(
        typeof variantEntry.requiresAuth === 'boolean',
        filePath,
        `${vp}.requiresAuth`,
        `${vp}.requiresAuth must be a boolean`,
        variantEntry.requiresAuth
      );
      assert(
        isPlainObject(variantEntry.browsers),
        filePath,
        `${vp}.browsers`,
        `${vp}.browsers must be an object`,
        variantEntry.browsers
      );
      for (const browserKey of VALID_BROWSERS) {
        assert(
          browserKey in variantEntry.browsers,
          filePath,
          `${vp}.browsers.${browserKey}`,
          `Missing required browser entry for "${browserKey}" in ${vp}`
        );
        validateDashboardBrowserPageEntry(
          variantEntry.browsers[browserKey],
          filePath,
          `${vp}.browsers.${browserKey}`
        );
      }
    }
  }
}

export function validateDashboardHistoryFile(
  historyFile: unknown,
  filePath = 'history/<id>.json'
): asserts historyFile is DashboardHistoryFile {
  assert(isPlainObject(historyFile), filePath, 'root', 'History file must be an object', historyFile);
  assert(
    historyFile.schemaVersion === DASHBOARD_SCHEMA_VERSION,
    filePath,
    'schemaVersion',
    `schemaVersion must be ${DASHBOARD_SCHEMA_VERSION}`,
    historyFile.schemaVersion
  );
  assertIsoDate(historyFile.generatedAt, filePath, 'generatedAt');
  assert(
    typeof historyFile.pageId === 'string' && historyFile.pageId.trim().length > 0,
    filePath,
    'pageId',
    'pageId must be a non-empty string',
    historyFile.pageId
  );
  assert(
    VALID_METRIC_STATUSES.includes(historyFile.status as MetricStatus),
    filePath,
    'status',
    `Status must be one of ${JSON.stringify(VALID_METRIC_STATUSES)}`,
    historyFile.status
  );

  assert(
    Array.isArray(historyFile.points),
    filePath,
    'points',
    'points must be an array',
    historyFile.points
  );

  const expectedMetricKeys = [
    'lcp',
    'inp',
    'cls',
    'fcp',
    'ttfb',
    'totalNavMs',
    'weight',
    'requests',
    'apiAvgMs',
  ] as const;

  historyFile.points.forEach((point, idx) => {
    const pointPath = `points[${idx}]`;
    assert(isPlainObject(point), filePath, pointPath, 'History point must be an object', point);
    assert(
      typeof point.batchId === 'string' && point.batchId.length > 0,
      filePath,
      `${pointPath}.batchId`,
      'batchId must be non-empty string',
      point.batchId
    );
    assertIsoDate(point.timestamp, filePath, `${pointPath}.timestamp`);
    assert(
      typeof point.browser === 'string' && VALID_BROWSERS.includes(point.browser as BrowserProject),
      filePath,
      `${pointPath}.browser`,
      `Browser must be one of ${JSON.stringify(VALID_BROWSERS)}`,
      point.browser
    );
    assert(
      typeof point.runCount === 'number' && Number.isInteger(point.runCount) && point.runCount >= 0,
      filePath,
      `${pointPath}.runCount`,
      'runCount must be a non-negative integer',
      point.runCount
    );

    assert(
      isPlainObject(point.metrics),
      filePath,
      `${pointPath}.metrics`,
      'metrics must be an object',
      point.metrics
    );
    for (const mk of expectedMetricKeys) {
      const val = point.metrics[mk];
      assert(
        val === null || (typeof val === 'number' && Number.isFinite(val)),
        filePath,
        `${pointPath}.metrics.${mk}`,
        'Metric value in history must be strictly a finite number or null (no fallback objects permitted in time series)',
        val
      );
    }
  });
}

export function validateDashboardIndexFile(
  indexFile: unknown,
  filePath = 'index.json'
): asserts indexFile is DashboardIndexFile {
  assert(isPlainObject(indexFile), filePath, 'root', 'Index file must be an object', indexFile);
  assert(
    indexFile.schemaVersion === DASHBOARD_SCHEMA_VERSION,
    filePath,
    'schemaVersion',
    `schemaVersion must be ${DASHBOARD_SCHEMA_VERSION}`,
    indexFile.schemaVersion
  );
  assertIsoDate(indexFile.generatedAt, filePath, 'generatedAt');
  assert(
    typeof indexFile.batchId === 'string' && indexFile.batchId.length > 0,
    filePath,
    'batchId',
    'batchId must be a non-empty string',
    indexFile.batchId
  );
  if (indexFile.sample !== undefined) {
    assert(
      typeof indexFile.sample === 'boolean',
      filePath,
      'sample',
      'sample flag must be a boolean',
      indexFile.sample
    );
  }

  assert(Array.isArray(indexFile.pages), filePath, 'pages', 'pages must be an array', indexFile.pages);
  assert(indexFile.pages.length > 0, filePath, 'pages', 'pages array must not be empty');
  indexFile.pages.forEach((p, idx) => {
    assert(isPlainObject(p), filePath, `pages[${idx}]`, 'Item must be an object', p);
    assert(
      typeof p.id === 'string' && p.id.trim().length > 0,
      filePath,
      `pages[${idx}].id`,
      'id must be a non-empty string',
      p.id
    );
    assert(
      typeof p.name === 'string' && p.name.trim().length > 0,
      filePath,
      `pages[${idx}].name`,
      'name must be a non-empty string',
      p.name
    );
    assertRedactedUrl(p.url, filePath, `pages[${idx}].url`);
    assert(
      typeof p.requiresAuth === 'boolean',
      filePath,
      `pages[${idx}].requiresAuth`,
      'requiresAuth must be a boolean',
      p.requiresAuth
    );
  });

  assert(
    Array.isArray(indexFile.browsers),
    filePath,
    'browsers',
    'browsers must be an array',
    indexFile.browsers
  );
  for (const b of indexFile.browsers) {
    assert(
      typeof b === 'string' && VALID_BROWSERS.includes(b as BrowserProject),
      filePath,
      'browsers',
      `Browser must be one of ${JSON.stringify(VALID_BROWSERS)}`,
      b
    );
  }

  assert(
    typeof indexFile.runsPerPage === 'number' &&
      Number.isInteger(indexFile.runsPerPage) &&
      indexFile.runsPerPage > 0,
    filePath,
    'runsPerPage',
    'runsPerPage must be a positive integer',
    indexFile.runsPerPage
  );

  assert(Array.isArray(indexFile.notes), filePath, 'notes', 'notes must be an array of strings', indexFile.notes);
}

// ============================================================================
// TOP-LEVEL BUNDLE VALIDATOR
// ============================================================================

export function validateDashboardBundle(bundle: unknown): asserts bundle is DashboardBundle {
  assert(isPlainObject(bundle), 'DashboardBundle', 'root', 'Bundle must be an object', bundle);
  assert(isPlainObject(bundle.index), 'DashboardBundle', 'index', 'index must be an object', bundle.index);
  assert(isPlainObject(bundle.pages), 'DashboardBundle', 'pages', 'pages must be an object', bundle.pages);
  assert(isPlainObject(bundle.history), 'DashboardBundle', 'history', 'history must be an object', bundle.history);

  // 1. Validate index file
  validateDashboardIndexFile(bundle.index, 'reports/dashboard/index.json');

  // 2. Validate all pages
  const indexPageIds = new Set(bundle.index.pages.map((p) => p.id));
  const emittedPageIds = new Set(Object.keys(bundle.pages));
  const emittedHistoryIds = new Set(Object.keys(bundle.history));

  for (const pageId of indexPageIds) {
    assert(
      emittedPageIds.has(pageId),
      'DashboardBundle',
      `pages.${pageId}`,
      `Index lists page "${pageId}" but no pages/${pageId}.json was provided in bundle`
    );
    assert(
      emittedHistoryIds.has(pageId),
      'DashboardBundle',
      `history.${pageId}`,
      `Index lists page "${pageId}" but no history/${pageId}.json was provided in bundle`
    );
  }

  for (const [pageId, pageFile] of Object.entries(bundle.pages)) {
    assert(
      indexPageIds.has(pageId),
      'DashboardBundle',
      `pages.${pageId}`,
      `pages/${pageId}.json exists in bundle but is not declared in index.json pages list`
    );
    validateDashboardPageFile(pageFile, `reports/dashboard/pages/${pageId}.json`);
  }

  // 3. Validate all history files
  for (const [pageId, historyFile] of Object.entries(bundle.history)) {
    assert(
      indexPageIds.has(pageId),
      'DashboardBundle',
      `history.${pageId}`,
      `history/${pageId}.json exists in bundle but is not declared in index.json pages list`
    );
    validateDashboardHistoryFile(historyFile, `reports/dashboard/history/${pageId}.json`);
  }
}
