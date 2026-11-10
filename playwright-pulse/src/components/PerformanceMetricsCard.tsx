import React, { useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Minus,
  HelpCircle,
  Flame,
  Play,
  Square,
  Info,
  X,
  ExternalLink,
} from 'lucide-react';
import { ProductPerformance, WebVitalDetail } from '../types/playwright';
import { MonitorMetric } from '../types/monitor';
import { VitalDrilldownModal, DrilldownVitalType } from './VitalDrilldownModal';

const VITAL_INFO_GUIDE: Record<
  string,
  { definition: string; tip: string }
> = {
  LCP: {
    definition:
      'Largest Contentful Paint measures perceived loading speed — the time it takes for the largest visual element (hero image, heading, or banner) to finish rendering on screen.',
    tip: 'A fast LCP gives visitors immediate confidence that the page is usable.',
  },
  INP: {
    definition:
      'Interaction to Next Paint measures overall page responsiveness to user clicks, taps, and keyboard inputs throughout the entire session lifecycle.',
    tip: 'Requires scripted user actions in pages.json (clicks, inputs, modal triggers) to record interactive latency.',
  },
  CLS: {
    definition:
      'Cumulative Layout Shift measures visual stability — checking whether visible elements unexpectedly shift or jump while loading or interacting.',
    tip: 'A low CLS score prevents frustrating mis-clicks caused by late-loading images, fonts, or banners.',
  },
  TTFB: {
    definition:
      'Time to First Byte measures server response time and network latency, from initial navigation request until the very first byte of HTML arrives.',
    tip: 'Indicates backend server execution speed, CDN caching efficiency, and DNS/SSL handshake latency.',
  },
  FCP: {
    definition:
      'First Contentful Paint measures perceived launch speed — the exact moment the browser renders the very first piece of DOM content (text, image, or canvas).',
    tip: 'Provides immediate visual confirmation that the website is alive and responding.',
  },
};

interface PerformanceMetricsCardProps {
  performance: ProductPerformance;
  browserName?: string;
  pageId?: string;
  pageName?: string;
  pageUrl?: string;
  onRunVitals?: (runs: number, warmCache: boolean) => void;
  runsCount?: number;
  onChangeRunsCount?: (runs: number) => void;
  warmCache?: boolean;
  onToggleWarmCache?: () => void;
  onAbortTest?: () => void;
  onJumpToServerWait?: () => void;
  isTestRunning?: boolean;
}

export const PerformanceMetricsCard: React.FC<PerformanceMetricsCardProps> = ({
  performance,
  browserName = 'selected browser',
  pageId = 'vest-call',
  pageName = 'Current Page',
  pageUrl = 'https://vestmind.in',
  onRunVitals,
  runsCount = 5,
  onChangeRunsCount,
  warmCache = false,
  onToggleWarmCache,
  onAbortTest,
  onJumpToServerWait,
  isTestRunning = false,
}) => {
  const [activeVitalInfo, setActiveVitalInfo] = useState<string | null>(null);
  const [activeDrilldown, setActiveDrilldown] = useState<DrilldownVitalType | null>(null);

  const renderVitalCard = (
    title: string,
    keyLabel: string,
    vital: WebVitalDetail,
    goodText: string
  ) => {
    const metric: MonitorMetric | undefined = vital.metricContract;
    const metricStatus =
      metric?.status ??
      (Number.isNaN(vital.value) ? 'not_measured' : 'measured');
    const isMeasured =
      metricStatus === 'measured' &&
      metric?.median !== null &&
      !Number.isNaN(vital.value);
    const isUnavailable = metricStatus === 'unavailable';
    const isNotMeasured = metricStatus === 'not_measured';

    const hasFallback = Boolean(isUnavailable && metric?.fallback);
    const fallbackValue = metric?.fallback?.value;

    const sampleSize = metric?.n ?? 0;
    // Per INTEGRATION.md / BACKEND.md: flag low confidence for small sample sizes
    const isLowConfidence = isMeasured && sampleSize > 0 && sampleSize < 5;
    const isRightAligned = keyLabel === 'TTFB' || keyLabel === 'FCP';
    const vitalGuide = VITAL_INFO_GUIDE[keyLabel];

    // Status badges: 3 states per INTEGRATION.md:
    let statusBadge: React.ReactNode;
    if (isMeasured) {
      if (vital.status === 'good') {
        statusBadge = (
          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800/60 font-mono">
            Good
          </span>
        );
      } else if (vital.status === 'needs-improvement') {
        statusBadge = (
          <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-800/60 font-mono">
            Needs Work
          </span>
        );
      } else {
        statusBadge = (
          <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 px-2 py-0.5 rounded border border-rose-200 dark:border-rose-800/60 font-mono">
            Poor
          </span>
        );
      }
    } else if (isUnavailable) {
      statusBadge = (
        <span
          title={metric?.reason || `Unavailable in ${browserName}`}
          className="text-[11px] font-mono font-medium text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700"
        >
          Unavailable
        </span>
      );
    } else {
      statusBadge = (
        <span
          title={metric?.reason || 'Not measured'}
          className="text-[11px] font-mono font-medium text-slate-500 dark:text-slate-400 bg-slate-100/70 dark:bg-slate-800/60 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-800"
        >
          Not measured
        </span>
      );
    }

    const isRegression = vital.trend > 0;
    const hasTrend =
      isMeasured &&
      typeof metric?.deltaPct === 'number' &&
      metric.deltaPct !== 0;

    // Display primary value
    let displayValueNode: React.ReactNode;

    if (isMeasured) {
      const val = metric?.median ?? vital.value;
      const formatted =
        vital.unit === ''
          ? Number(val).toFixed(3)
          : val >= 1000
          ? (val / 1000).toFixed(2)
          : Math.round(val);
      const displayUnit = vital.unit === '' ? '' : val >= 1000 ? 's' : 'ms';
      displayValueNode = (
        <div className="flex items-baseline gap-1.5">
          <span className="text-3xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatted}
          </span>
          {displayUnit && (
            <span className="text-sm font-mono text-slate-500 dark:text-slate-400">
              {displayUnit}
            </span>
          )}
        </div>
      );
    } else if (isUnavailable) {
      if (hasFallback && fallbackValue !== undefined && fallbackValue !== null) {
        const fbFormatted =
          vital.unit === ''
            ? Number(fallbackValue).toFixed(3)
            : fallbackValue >= 1000
            ? (fallbackValue / 1000).toFixed(2)
            : Math.round(fallbackValue);
        const fbUnit =
          vital.unit === '' ? '' : fallbackValue >= 1000 ? 's' : 'ms';

        displayValueNode = (
          <div className="flex flex-col">
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-bold font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {fbFormatted}
              </span>
              <span className="text-xs font-mono text-slate-500">{fbUnit}</span>
              <span
                title="Chromium fallback reference. Never included in this browser's stats."
                className="text-xs font-mono font-semibold text-amber-600 dark:text-amber-400 ml-1 cursor-help"
              >
                †chromium
              </span>
            </div>
            <span className="text-[10px] font-mono text-slate-400">
              (fallback reference only)
            </span>
          </div>
        );
      } else {
        displayValueNode = (
          <div className="flex flex-col py-1">
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Not available in {browserName}</span>
            </span>
          </div>
        );
      }
    } else {
      // not_measured
      displayValueNode = (
        <div className="flex flex-col py-1">
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Minus className="w-3.5 h-3.5" />
            <span>Not measured</span>
          </span>
        </div>
      );
    }

    const descriptionText = isUnavailable
      ? metric?.reason || `Metric is not supported by ${browserName}.`
      : isNotMeasured
      ? metric?.reason ||
        'Metric was not triggered or configured during this run.'
      : vital.description;

    const isDrilldownAvailable = keyLabel === 'LCP' || keyLabel === 'INP' || keyLabel === 'TTFB';

    return (
      <div
        className={`relative bg-white dark:bg-slate-900 border rounded-xl p-4 flex flex-col justify-between shadow-xs transition-all ${
          isDrilldownAvailable
            ? 'border-slate-200 dark:border-slate-800 hover:border-indigo-500/80 dark:hover:border-indigo-500/80 hover:shadow-md cursor-pointer group'
            : 'border-slate-200 dark:border-slate-800'
        }`}
        onClick={() => {
          if (isDrilldownAvailable) {
            setActiveDrilldown(keyLabel as DrilldownVitalType);
          }
        }}
        onMouseLeave={() => setActiveVitalInfo(null)}
      >
        <div>
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 font-mono uppercase tracking-wider">
                {keyLabel}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveVitalInfo((prev) => (prev === keyLabel ? null : keyLabel));
                }}
                onMouseEnter={() => setActiveVitalInfo(keyLabel)}
                title={`What is ${keyLabel} (${title})?`}
                className={`p-0.5 rounded transition-colors ${
                  activeVitalInfo === keyLabel
                    ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Info className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              {isDrilldownAvailable && (
                <span className="text-[10px] font-mono font-medium text-indigo-600 dark:text-indigo-400 group-hover:underline flex items-center gap-0.5 mr-0.5">
                  <span>Report</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </span>
              )}
              {statusBadge}
            </div>
          </div>

          {activeVitalInfo === keyLabel && (
            <div
              className={`absolute ${
                isRightAligned ? 'right-2' : 'left-2'
              } top-10 z-40 w-72 sm:w-80 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-xs space-y-2.5 text-slate-700 dark:text-slate-300`}
            >
              <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-slate-100">
                  <Info className="w-3.5 h-3.5 text-indigo-500" />
                  <span>
                    {keyLabel} — {title}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveVitalInfo(null)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <p className="leading-relaxed text-slate-700 dark:text-slate-200">
                {vitalGuide?.definition}
              </p>

              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 space-y-1">
                <div className="font-semibold text-[10px] text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  Measurement &amp; Run Context
                </div>
                <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                  {descriptionText}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] border-t border-slate-100 dark:border-slate-800">
                <div>
                  <span className="text-slate-400">Target Budget:</span>{' '}
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400 font-mono">
                    &le; {goodText}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Sample Count:</span>{' '}
                  <span className="font-semibold text-slate-700 dark:text-slate-300 font-mono">
                    {isMeasured ? `n = ${sampleSize}` : 'N/A'}
                  </span>
                </div>
              </div>

              {vitalGuide?.tip && (
                <p className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium pt-0.5">
                  💡 {vitalGuide.tip}
                </p>
              )}
            </div>
          )}

          <div className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1">
            {title}
          </div>

          <div className="flex items-baseline justify-between gap-2 mb-2 min-h-[38px]">
            {displayValueNode}

            {/* Trend if measured */}
            {hasTrend && (
              <div
                className={`flex items-center text-xs font-mono tabular-nums ml-auto ${
                  isRegression
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {isRegression ? (
                  <ArrowUpRight className="w-3.5 h-3.5" />
                ) : (
                  <ArrowDownRight className="w-3.5 h-3.5" />
                )}
                <span>{Math.abs(metric?.deltaPct ?? vital.trend)}%</span>
              </div>
            )}
          </div>
        </div>

        <div>
          {/* Phase breakdown if available and measured */}
          {isMeasured && vital.breakdown && vital.breakdown.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80 mb-2">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Phase Breakdown
              </div>
              <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                {vital.breakdown.map((part, i) => (
                  <div
                    key={i}
                    title={`${part.label}: ${part.value} (${part.percentage}%)`}
                    style={{ width: `${part.percentage}%` }}
                    className={`${
                      i === 0
                        ? 'bg-blue-500'
                        : i === 1
                        ? 'bg-indigo-500'
                        : i === 2
                        ? 'bg-emerald-500'
                        : 'bg-amber-500'
                    }`}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Sample count badge & low-confidence warning */}
          <div className="flex items-center justify-between text-[11px] font-mono pt-1.5 border-t border-slate-100 dark:border-slate-800/60">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 dark:text-slate-400">
                {isMeasured ? `n = ${sampleSize}` : 'lab budget:'}
              </span>
              {isLowConfidence && (
                <span
                  title="Low confidence: fewer than 5 sample runs recorded"
                  className="px-1.5 py-0.2 rounded text-[10px] bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-800 font-semibold"
                >
                  low-conf
                </span>
              )}
            </div>
            <span className="text-slate-400 dark:text-slate-500">
              &le; {goodText}
            </span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          className="relative"
          onMouseLeave={() =>
            setActiveVitalInfo((prev) => (prev === 'cwv-suite' ? null : prev))
          }
        >
          <div className="flex items-center gap-1.5">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Core Web Vitals &amp; Performance Budget
            </h2>
            <button
              type="button"
              onClick={() =>
                setActiveVitalInfo((prev) =>
                  prev === 'cwv-suite' ? null : 'cwv-suite'
                )
              }
              onMouseEnter={() => setActiveVitalInfo('cwv-suite')}
              title="What is Core Web Vitals & Performance Budget?"
              className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
            >
              <Info className="w-4 h-4" />
            </button>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
            Lab Cold-Cache Medians · 5 Vitals · Phase 3 CWV &amp; INP
          </span>

          {activeVitalInfo === 'cwv-suite' && (
            <div className="absolute left-0 top-full mt-2 z-40 w-80 sm:w-96 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-xs space-y-2 text-slate-700 dark:text-slate-300">
              <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800">
                <span className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Play className="w-3.5 h-3.5 text-emerald-500 fill-current" />
                  <span>Performance Benchmark Suite</span>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveVitalInfo(null)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="leading-relaxed">
                <strong>Phase 3 CWV &amp; INP Audit:</strong> Launches Playwright to record the 5 official Google Web Vitals (LCP, INP, CLS, TTFB, FCP) under reproducible CDP throttled network and CPU conditions.
              </p>
              <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                <li><strong>Lab Medians:</strong> Runs {runsCount} samples and computes the median to filter out erratic CPU or network spikes.</li>
                <li><strong>Run Count (RUNS):</strong> Configurable from 1 to 10 runs (default: 5 runs for statistically confident baselines).</li>
                <li><strong>Run Benchmark:</strong> Executes <code className="font-mono text-[10px]">npm run test:perf</code> and refreshes this dashboard.</li>
              </ul>
            </div>
          )}
        </div>

        {/* Inline Benchmark Controls: Warm Cache Toggle, Run Count (1-10), and Run Performance Benchmark Button */}
        {onRunVitals && (
          <div className="flex flex-wrap items-center gap-2">
            {/* Warm Cache Switch with hoverable (i) info */}
            {onToggleWarmCache && (
              <div
                className="relative inline-flex items-center"
                onMouseLeave={() =>
                  setActiveVitalInfo((prev) =>
                    prev === 'cache-mode' ? null : prev
                  )
                }
              >
                <button
                  type="button"
                  role="switch"
                  aria-checked={warmCache}
                  disabled={isTestRunning}
                  onClick={onToggleWarmCache}
                  title="Toggle WARM_CACHE=1 vs Cold Baseline (WARM_CACHE=0)"
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono rounded-l-lg border transition-colors ${
                    warmCache
                      ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 font-semibold'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Flame
                    className={`w-3.5 h-3.5 ${
                      warmCache
                        ? 'text-amber-500 fill-amber-500'
                        : 'text-slate-400'
                    }`}
                  />
                  <span>{warmCache ? 'Warm Cache (1)' : 'Cold Cache (0)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveVitalInfo((prev) =>
                      prev === 'cache-mode' ? null : 'cache-mode'
                    )
                  }
                  onMouseEnter={() => setActiveVitalInfo('cache-mode')}
                  title="What is Cold Cache and Warm Cache?"
                  className={`p-1.5 text-xs border-y border-r rounded-r-lg transition-colors ${
                    warmCache
                      ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                  }`}
                >
                  <Info className="w-3.5 h-3.5" />
                </button>

                {activeVitalInfo === 'cache-mode' && (
                  <div className="absolute right-0 top-full mt-2 z-40 w-80 sm:w-88 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-xs space-y-2.5 text-slate-700 dark:text-slate-300">
                    <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800">
                      <span className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <Flame className="w-3.5 h-3.5 text-amber-500" />
                        <span>Cold Cache vs. Warm Cache</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveVitalInfo(null)}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="space-y-2">
                      <div className="p-2 rounded-lg bg-blue-50/60 dark:bg-blue-950/40 border border-blue-200/60 dark:border-blue-900/40">
                        <div className="font-bold text-blue-900 dark:text-blue-200 flex items-center gap-1 mb-0.5">
                          <span>❄️ Cold Cache (0) — First-Time Visitor</span>
                        </div>
                        <p className="text-[11px] leading-relaxed text-blue-800 dark:text-blue-300">
                          The browser launches with a completely clean, empty cache. Every image, script, stylesheet, and API response downloads across the network from scratch. Evaluates the worst-case first-load experience (Google CWV benchmark standard).
                        </p>
                      </div>

                      <div className="p-2 rounded-lg bg-amber-50/60 dark:bg-amber-950/40 border border-amber-200/60 dark:border-amber-900/40">
                        <div className="font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1 mb-0.5">
                          <span>🔥 Warm Cache (1) — Returning Visitor</span>
                        </div>
                        <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                          Static assets (scripts, fonts, CSS) are already stored in local browser memory/disk cache. Only dynamic API payloads are fetched. Tests repeat-visit speed and validates browser caching headers.
                        </p>
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Currently active: <strong className="font-mono text-slate-800 dark:text-slate-200">{warmCache ? 'WARM_CACHE=1 (Warm Cache)' : 'WARM_CACHE=0 (Cold Baseline)'}</strong>
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Run Count Input (1-10) */}
            {onChangeRunsCount && (
              <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1 text-xs font-mono">
                <label
                  htmlFor="inline-runs-count"
                  className="text-slate-500 dark:text-slate-400 text-[11px]"
                >
                  RUNS:
                </label>
                <input
                  id="inline-runs-count"
                  type="number"
                  min={1}
                  max={10}
                  disabled={isTestRunning}
                  value={runsCount}
                  onChange={(e) =>
                    onChangeRunsCount(
                      Math.max(1, Math.min(10, Number(e.target.value) || 1))
                    )
                  }
                  className="w-10 bg-transparent text-slate-900 dark:text-slate-100 font-bold text-center focus:outline-none"
                />
              </div>
            )}

            {isTestRunning && onAbortTest ? (
              <button
                type="button"
                onClick={onAbortTest}
                title="Abort currently running benchmark immediately (Ctrl+C)"
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg shadow-xs bg-rose-600 hover:bg-rose-700 text-white transition-colors whitespace-nowrap shrink-0 animate-pulse"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Abort Run (Ctrl+C)</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isTestRunning}
                onClick={() => onRunVitals(runsCount, warmCache)}
                title={`PAGE=<selectedPage> RUNS=${runsCount} WARM_CACHE=${warmCache ? 1 : 0} npm run test:perf && npm run emit-dashboard`}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg shadow-xs transition-colors whitespace-nowrap shrink-0 ${
                  isTestRunning
                    ? 'bg-amber-600 text-white animate-pulse'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                <Play
                  className={`w-3.5 h-3.5 fill-current ${
                    isTestRunning ? 'animate-spin' : ''
                  }`}
                />
                <span>
                  {isTestRunning
                    ? 'Running Benchmark…'
                    : 'Run Performance Benchmark'}
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3">
        {renderVitalCard(
          'Largest Contentful Paint',
          'LCP',
          performance.lcp,
          '< 2.5s'
        )}
        {renderVitalCard(
          'Interaction to Next Paint',
          'INP',
          performance.inp,
          '< 200ms'
        )}
        {renderVitalCard(
          'Cumulative Layout Shift',
          'CLS',
          performance.cls,
          '< 0.10'
        )}
        {renderVitalCard(
          'Time to First Byte',
          'TTFB',
          performance.ttfb,
          '< 800ms'
        )}
        {renderVitalCard(
          'First Contentful Paint',
          'FCP',
          performance.fcp,
          '< 1.8s'
        )}
      </div>

      {/* Fallback Marker Legend & Status Explanation */}
      <div className="flex items-center justify-between flex-wrap gap-2 text-xs font-mono px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-2">
          <span className="font-bold text-amber-600 dark:text-amber-400">
            †chromium
          </span>
          <span>
            = Fallback reference from Chromium throttled run on the same page.
            Fallbacks are reference labels only and never enter this
            browser&apos;s statistics, cross-browser deltas, or regression
            history.
          </span>
        </div>
        <div className="text-[11px] text-slate-400">
          Statuses: <code>measured</code> · <code>unavailable</code> ·{' '}
          <code>not_measured</code>
        </div>
      </div>

      {/* Vital Drilldown Modals (LCP, INP, TTFB) */}
      <VitalDrilldownModal
        isOpen={Boolean(activeDrilldown)}
        onClose={() => setActiveDrilldown(null)}
        type={activeDrilldown}
        performance={performance}
        pageId={pageId}
        pageName={pageName}
        pageUrl={pageUrl}
        browserName={browserName}
        onJumpToServerWait={
          onJumpToServerWait
            ? () => {
                setActiveDrilldown(null);
                onJumpToServerWait();
              }
            : undefined
        }
      />
    </div>
  );
};
