export type VitalKey = 'lcp' | 'inp' | 'cls' | 'fcp' | 'ttfb';

export interface VitalBudget {
  label: string;
  goodMs: number;
  unit: 'ms' | 'score';
}

/**
 * Core Web Vitals budgets matching PerformanceMetricsCard & EcosystemComparison.
 */
export const VITAL_BUDGETS: Record<VitalKey, VitalBudget> = {
  lcp: { label: 'LCP', goodMs: 2500, unit: 'ms' },
  inp: { label: 'INP', goodMs: 200, unit: 'ms' },
  cls: { label: 'CLS', goodMs: 0.1, unit: 'score' },
  fcp: { label: 'FCP', goodMs: 1800, unit: 'ms' },
  ttfb: { label: 'TTFB', goodMs: 800, unit: 'ms' },
};

export const THRESHOLDS = {
  // Vitals
  VITAL_CRITICAL_OVER_PCT: 25,
  VITAL_NEAR_BUDGET_RATIO: 0.8,
  FCP_LCP_CLOSE_MS: 20,
  TREND_MIN_RUNS: 3,
  TREND_OUTLIER_MULTIPLIER: 3,
  CHRONIC_FAILURE_MIN_RUNS: 4,
  CHRONIC_FAILURE_WINDOW: 6,

  // Navigation
  NAV_PHASE_BOTTLENECK_PCT: 40,
  NAV_SMALL_DOC_BYTES: 50 * 1024,
  NAV_SLOW_DOWNLOAD_MS: 100,
  NAV_SLOW_CONNECTION_MS: 300,

  // Waterfall / Resources
  RENDER_BLOCKING_WARN_COUNT: 8,
  SMALL_BLOCKING_CSS_MAX_BYTES: 20 * 1024,
  SMALL_BLOCKING_CSS_MIN_COUNT: 3,
  BLOCKING_FONTS_MIN_COUNT: 2,
  LARGE_JS_BYTES: 25 * 1024,
  SLOW_JS_MS: 300,
  CONTENTION_MIN_SCRIPTS: 5,
  CONTENTION_MAX_SPREAD_RATIO: 0.15,
  TOTAL_REQUESTS_INFO_COUNT: 40,
  FIX_FIRST_MIN_IMPACT_MS: 20,

  // LoAF
  LOAF_MIN_DURATION_MS: 50,
  LOAF_FORCED_LAYOUT_MS: 30,
  LOAF_ANON_INLINE_MIN_COUNT: 2,
  LOAF_HEAVY_FRAME_BLOCKING_MS: 200,
  LOAF_HEAVY_FRAME_MAX: 3,

  // Meta
  LOW_CONFIDENCE_N: 5,
  DURATION_SANITY_MULTIPLIER: 2,
} as const;
