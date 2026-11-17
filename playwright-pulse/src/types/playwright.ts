import type {
  MonitorBrowser,
  MonitorBrowserPageReport,
  MonitorHistoryReport,
  MonitorIndex,
  MonitorMetric,
  MonitorPageReport,
} from './monitor';

export type BrowserType = MonitorBrowser;

export type ErrorSeverity = 'critical' | 'high' | 'medium' | 'flaky';

export interface WebVitalDetail {
  value: number;
  unit: 'ms' | 's' | '';
  status: 'good' | 'needs-improvement' | 'poor';
  thresholdGood: number;
  thresholdPoor: number;
  description: string;
  trend: number; // percentage change vs last run, e.g. -4.2% (improvement) or +8.1% (regression)
  breakdown?: { label: string; value: string; percentage: number }[];
  metricContract?: MonitorMetric;
}

export interface ProductPerformance {
  lcp: WebVitalDetail; // Largest Contentful Paint
  inp: WebVitalDetail; // Interaction to Next Paint
  cls: WebVitalDetail; // Cumulative Layout Shift
  ttfb: WebVitalDetail; // Time to First Byte
  fcp: WebVitalDetail; // First Contentful Paint
  pageLoadTime: number; // in ms
  domInteractive: number; // in ms
  pageSizeKb: number;
  requestsCount: number;
  jsBundleKb: number;
  cssBundleKb: number;
  imageKb: number;
  networkBreakdown: {
    status2xx: number;
    status3xx: number;
    status4xx: number;
    status5xx: number;
    slowRequestsCount: number; // >1000ms
  };
  timingWaterfall: {
    dns: number;
    tls: number;
    ttfb: number;
    download: number;
    domProcessing: number;
    render: number;
  };
  monitorReport?: MonitorBrowserPageReport;
}

export interface NetworkCallTrace {
  id: string;
  url: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  status: number;
  durationMs: number;
  sizeKb: number;
  type: 'xhr' | 'fetch' | 'script' | 'stylesheet' | 'image' | 'font';
  failed?: boolean;
}

export interface ConsoleLogTrace {
  timestamp: string;
  level: 'error' | 'warn' | 'info';
  message: string;
  source?: string;
}

export interface PlaywrightErrorItem {
  id: string;
  testTitle: string;
  specFile: string;
  line: number;
  column: number;
  severity: ErrorSeverity;
  browser: BrowserType;
  device: string;
  errorType:
    | 'TimeoutError'
    | 'AssertionError'
    | 'NetworkError'
    | 'HydrationError'
    | 'ElementNotFound'
    | 'RuntimeError'
    | 'AccessibilityViolation';
  message: string;
  locator?: string;
  durationMs: number;
  timestamp: string;
  stackTrace: string;
  failingStep: string;
  previousStep: string;
  retries: number;
  consoleLogs: ConsoleLogTrace[];
  networkCalls: NetworkCallTrace[];
  snapshotSnippet: string;
  aiSuggestedFix?: string;
  category?: 'runtime' | 'accessibility' | 'element';
  occurrenceCount?: number;
  wcagTags?: string[];
  selectors?: string[];
  affectedNodes?: Array<{
    selector: string;
    html?: string;
    failureSummary?: string;
    contrast?: { ratio: number; requiredRatio: number; foreground: string; background: string };
  }>;
  a11yImpact?: string;
  screenshotUrl?: string;
  targetSelector?: string;
}

export interface TestSuiteSummary {
  total: number;
  passed: number;
  failed: number;
  flaky: number;
  skipped: number;
  durationSeconds: number;
  passRate: number; // percentage 0-100
  workersCount: number;
  lastRunTimestamp: string;
  commitHash: string;
  branch: string;
  environment: 'production' | 'staging' | 'canary';
}

export interface HistoricalRun {
  runId: string;
  timestamp: string;
  passRate: number;
  failedCount: number;
  lcp: number;
  ttfb: number;
  inp: number;
  durationSeconds: number;
  status: 'passed' | 'failed' | 'warning';
  browser?: MonitorBrowser;
  runCount?: number;
  cls?: number | null;
  fcp?: number | null;
  weightBytes?: number | null;
  requests?: number | null;
}

export interface PlaywrightSpecCode {
  filename: string;
  title: string;
  description: string;
  code: string;
}

export interface ProductItem {
  id: string;
  name: string;
  tagline: string;
  url: string;
  iconName: string;
  healthScore: number; // 0-100
  status: 'healthy' | 'degraded' | 'critical';
  testSummary: TestSuiteSummary;
  performance: ProductPerformance;
  errors: PlaywrightErrorItem[];
  historicalRuns: HistoricalRun[];
  playwrightSpecs: PlaywrightSpecCode[];
  baselineElements?: Array<{
    interaction?: Partial<import('../../../playwright-perf/src/interactionSchema').ElementInteractionMetadata>;
    name: string;
    selector: string;
    check?: string;
    optional?: boolean;
    expectText?: boolean;
    timeoutMs?: number;
    frame?: string;
    triggeredBy?: string;
    multiple?: boolean;
  }>;
  requiresAuth?: boolean;
  mode?: 'public' | 'auth';
  supportedModes?: Array<'public' | 'auth'>;
  isAvailableInActiveMode?: boolean;
  selectedBrowser?: MonitorBrowser;
  monitorPage?: MonitorPageReport;
  monitorReport?: MonitorBrowserPageReport;
  monitorHistory?: MonitorHistoryReport;
  monitorIndex?: MonitorIndex;
}
