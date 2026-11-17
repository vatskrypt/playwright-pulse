import React, { useState, useEffect } from 'react';
import { Layers, HardDrive, Wifi, Activity, Clock, Info, AlertCircle, ArrowUpDown, ChevronDown, ChevronRight } from 'lucide-react';
import { ProductPerformance, HistoricalRun } from '../types/playwright';
import { MonitorBrowserPageReport, MonitorHistoryReport, MonitorMetric } from '../types/monitor';
import { ApiRequestInspector } from './ApiRequestInspector';

interface PerformanceWaterfallProps {
  performance: ProductPerformance;
  historicalRuns: HistoricalRun[];
  pageReport?: MonitorBrowserPageReport;
  historyReport?: MonitorHistoryReport;
  browserName?: string;
  highlightSegment?: { key: string; token: number } | null;
}

interface SegmentDef {
  key: string;
  name: string;
  ms: number | null;
  pct: number | null;
  color: string;
  description: string;
}

export const PerformanceWaterfall: React.FC<PerformanceWaterfallProps> = ({
  performance,
  historicalRuns,
  pageReport: propPageReport,
  historyReport: propHistoryReport,
  browserName = 'chromium',
  highlightSegment = null,
}) => {
  const [activeTab, setActiveTab] = useState<'waterfall' | 'resources' | 'history'>('waterfall');
  const [apiSortBy, setApiSortBy] = useState<'timeline' | 'slowest'>('timeline');
  const [expandedCallIdx, setExpandedCallIdx] = useState<number | null>(null);
  const [highlightedKey, setHighlightedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!highlightSegment) return;
    setActiveTab('waterfall');
    setHighlightedKey(highlightSegment.key);
    const timer = setTimeout(() => {
      setHighlightedKey(null);
    }, 3800);
    return () => clearTimeout(timer);
  }, [highlightSegment]);

  const pageReport = propPageReport || performance.monitorReport;
  const nav = pageReport?.navigation;
  const footprint = pageReport?.footprint;
  const isThrottledProfile = pageReport?.throttling.applied === true;

  const getNavMetric = (key: string, ...aliases: string[]): MonitorMetric | undefined => {
    if (!nav) return undefined;
    const direct = (nav as any)[key];
    if (direct) return direct;
    for (const a of aliases) {
      if ((nav as any)[a]) return (nav as any)[a];
    }
    return undefined;
  };

  // Segment values and % of total per BACKEND.md section 3.3 and INTEGRATION.md:
  const totalNavMetric = getNavMetric('total', 'nav.total');
  const totalNavMs = totalNavMetric?.status === 'measured' ? totalNavMetric.median : null;
  const isNavMeasured = totalNavMs !== null && totalNavMs > 0;

  const rawSegments: SegmentDef[] = [
    {
      key: 'prefetchQueue',
      name: 'Pre-fetch / Queue',
      ms:
        getNavMetric('prefetchQueue', 'nav.segment.prefetchQueue')?.status ===
        'measured'
          ? getNavMetric('prefetchQueue', 'nav.segment.prefetchQueue')?.median ??
            null
          : null,
      pct:
        getNavMetric('prefetchQueuePct', 'nav.segment.prefetchQueuePct')
          ?.status === 'measured'
          ? getNavMetric('prefetchQueuePct', 'nav.segment.prefetchQueuePct')
              ?.median ?? null
          : null,
      color: 'bg-slate-400',
      description: 'Time spent in browser job queue / fetchStart',
    },
    {
      key: 'redirect',
      name: 'Redirect',
      ms:
        getNavMetric('redirect', 'nav.segment.redirect')?.status === 'measured'
          ? getNavMetric('redirect', 'nav.segment.redirect')?.median ?? null
          : null,
      pct:
        getNavMetric('redirectPct', 'nav.segment.redirectPct')?.status ===
        'measured'
          ? getNavMetric('redirectPct', 'nav.segment.redirectPct')?.median ??
            null
          : null,
      color: 'bg-purple-500',
      description: 'redirectEnd - redirectStart',
    },
    {
      key: 'dns',
      name: 'DNS Lookup',
      ms:
        getNavMetric('dns', 'nav.segment.dns')?.status === 'measured'
          ? getNavMetric('dns', 'nav.segment.dns')?.median ?? null
          : performance.timingWaterfall.dns || null,
      pct:
        getNavMetric('dnsPct', 'nav.segment.dnsPct')?.status === 'measured'
          ? getNavMetric('dnsPct', 'nav.segment.dnsPct')?.median ?? null
          : null,
      color: 'bg-sky-500',
      description: 'domainLookupEnd - domainLookupStart',
    },
    {
      key: 'tcpConnect',
      name: 'TCP Connect',
      ms:
        getNavMetric('tcpConnect', 'nav.segment.tcpConnect')?.status ===
        'measured'
          ? getNavMetric('tcpConnect', 'nav.segment.tcpConnect')?.median ?? null
          : null,
      pct:
        getNavMetric('tcpConnectPct', 'nav.segment.tcpConnectPct')?.status ===
        'measured'
          ? getNavMetric('tcpConnectPct', 'nav.segment.tcpConnectPct')?.median ??
            null
          : null,
      color: 'bg-blue-600',
      description: 'connectEnd - connectStart (excluding TLS)',
    },
    {
      key: 'tls',
      name: 'TLS Handshake',
      ms:
        getNavMetric('tls', 'nav.segment.tls')?.status === 'measured'
          ? getNavMetric('tls', 'nav.segment.tls')?.median ?? null
          : performance.timingWaterfall.tls || null,
      pct:
        getNavMetric('tlsPct', 'nav.segment.tlsPct')?.status === 'measured'
          ? getNavMetric('tlsPct', 'nav.segment.tlsPct')?.median ?? null
          : null,
      color: 'bg-indigo-600',
      description: 'connectEnd - secureConnectionStart',
    },
    {
      key: 'serverWait',
      name: 'Server Wait (request → response)',
      ms:
        getNavMetric('serverWait', 'nav.segment.serverWait')?.status ===
        'measured'
          ? getNavMetric('serverWait', 'nav.segment.serverWait')?.median ?? null
          : performance.timingWaterfall.ttfb || null,
      pct:
        getNavMetric('serverWaitPct', 'nav.segment.serverWaitPct')?.status ===
        'measured'
          ? getNavMetric('serverWaitPct', 'nav.segment.serverWaitPct')?.median ??
            null
          : null,
      color: 'bg-teal-500',
      description: 'responseStart - requestStart · TTFB Vital includes DNS+TCP+TLS',
    },
    {
      key: 'contentDownload',
      name: 'Content Download',
      ms:
        getNavMetric('contentDownload', 'nav.segment.contentDownload')?.status ===
        'measured'
          ? getNavMetric('contentDownload', 'nav.segment.contentDownload')
              ?.median ?? null
          : performance.timingWaterfall.download || null,
      pct:
        getNavMetric('contentDownloadPct', 'nav.segment.contentDownloadPct')
          ?.status === 'measured'
          ? getNavMetric('contentDownloadPct', 'nav.segment.contentDownloadPct')
              ?.median ?? null
          : null,
      color: 'bg-emerald-500',
      description: 'responseEnd - responseStart',
    },
    {
      key: 'domProcessing',
      name: 'DOM Processing & Parse',
      ms:
        getNavMetric('domProcessing', 'nav.segment.domProcessing')?.status ===
        'measured'
          ? getNavMetric('domProcessing', 'nav.segment.domProcessing')?.median ??
            null
          : performance.timingWaterfall.domProcessing || null,
      pct:
        getNavMetric('domProcessingPct', 'nav.segment.domProcessingPct')
          ?.status === 'measured'
          ? getNavMetric('domProcessingPct', 'nav.segment.domProcessingPct')
              ?.median ?? null
          : null,
      color: 'bg-amber-500',
      description: 'domComplete - responseEnd',
    },
    {
      key: 'loadEvent',
      name: 'Load Event',
      ms:
        getNavMetric('loadEvent', 'nav.segment.loadEvent')?.status === 'measured'
          ? getNavMetric('loadEvent', 'nav.segment.loadEvent')?.median ?? null
          : performance.timingWaterfall.render || null,
      pct:
        getNavMetric('loadEventPct', 'nav.segment.loadEventPct')?.status ===
        'measured'
          ? getNavMetric('loadEventPct', 'nav.segment.loadEventPct')?.median ??
            null
          : null,
      color: 'bg-rose-500',
      description: 'loadEventEnd - domComplete',
    },
  ];

  // Calculate percentages if not directly reported by contract
  const segments = rawSegments.map((seg) => {
    let computedPct = seg.pct;
    if (computedPct === null && seg.ms !== null && totalNavMs !== null && totalNavMs > 0) {
      computedPct = Number(((seg.ms / totalNavMs) * 100).toFixed(1));
    }
    return {
      ...seg,
      pct: computedPct,
    };
  });

  const domInteractiveMetric = getNavMetric(
    'domInteractive',
    'nav.milestone.domInteractive'
  );
  const domInteractiveMs =
    domInteractiveMetric?.status === 'measured'
      ? domInteractiveMetric.median
      : null;

  const firstPaintMetric = getNavMetric(
    'firstPaint',
    'nav.milestone.firstPaint'
  );
  const firstPaintMs =
    firstPaintMetric?.status === 'measured' ? firstPaintMetric.median : null;

  const cdpLayoutMetric = getNavMetric(
    'cdpLayoutDuration',
    'nav.milestone.cdpLayoutDuration'
  );
  const cdpLayoutMs =
    cdpLayoutMetric?.status === 'measured' ? cdpLayoutMetric.median : null;

  // Footprint metrics (safely guarded)
  const weightBytes =
    footprint?.weight?.status === 'measured' ? footprint.weight.median : null;
  const requestsCount =
    footprint?.requests?.status === 'measured'
      ? footprint.requests.median
      : null;
  const jsBytes =
    footprint?.jsBytes?.status === 'measured' ? footprint.jsBytes.median : null;
  const jsPct =
    footprint?.jsPctOfTransfer?.status === 'measured'
      ? footprint.jsPctOfTransfer.median
      : null;
  const imagesBytes =
    footprint?.imagesBytes?.status === 'measured'
      ? footprint.imagesBytes.median
      : null;
  const imagesPct =
    footprint?.imagesPctOfTransfer?.status === 'measured'
      ? footprint.imagesPctOfTransfer.median
      : null;
  const cssFontBytes =
    footprint?.cssFontBytes?.status === 'measured'
      ? footprint.cssFontBytes.median
      : null;
  const cssFontPct =
    footprint?.cssFontPctOfTransfer?.status === 'measured'
      ? footprint.cssFontPctOfTransfer.median
      : null;

  const status2xx = footprint?.statusDistribution?.['2xx'] ?? null;
  const status3xx = footprint?.statusDistribution?.['3xx'] ?? null;
  const status4xx = footprint?.statusDistribution?.['4xx'] ?? null;
  const status5xx = footprint?.statusDistribution?.['5xx'] ?? null;
  const slowRequests = footprint?.slowRequests || [];
  const resourceWaterfall = (footprint?.resourceWaterfall || []).filter(
    (resource) => resource.durationMs >= 0 && resource.startOffsetMs >= 0
  );
  const mainThread = footprint?.mainThreadDiagnostics;
  const resourceTimelineEnd = Math.max(
    1,
    ...resourceWaterfall.map((resource) => resource.startOffsetMs + resource.durationMs)
  );
  const resourceColor = (type: string) => {
    switch (type.toLowerCase()) {
      case 'script': return 'bg-amber-500';
      case 'stylesheet': return 'bg-sky-500';
      case 'font': return 'bg-purple-500';
      case 'image': return 'bg-emerald-500';
      case 'media': return 'bg-teal-500';
      case 'document': return 'bg-indigo-500';
      default: return 'bg-slate-400';
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs">
      {/* Header with Segmented Filter Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Navigation Diagnostics & Resource Footprint
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Native Navigation Timing segments, payload footprint, and historical batch medians
          </p>
        </div>

        {/* Interactive Segmented Switcher */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setActiveTab('waterfall')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'waterfall'
                ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-[0_0_0_1px_rgba(16,185,129,0.50),0_0_20px_-4px_rgba(16,185,129,0.45)]'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Timing Waterfall
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('resources')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'resources'
                ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-[0_0_0_1px_rgba(16,185,129,0.50),0_0_20px_-4px_rgba(16,185,129,0.45)]'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Payload & HTTP
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'history'
                ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-[0_0_0_1px_rgba(16,185,129,0.50),0_0_20px_-4px_rgba(16,185,129,0.45)]'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Run History ({historicalRuns.length} Runs)
          </button>
        </div>
      </div>

      {/* Tab 1: Timing Waterfall */}
      {activeTab === 'waterfall' && (
        <div className="pt-4 space-y-4">
          {isThrottledProfile && (
            <div
              role="note"
              className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                <strong>Throttled profile — network phases are synthetic.</strong>{' '}
                RTT-bound TCP, TLS, server wait, and download timings should not be read as real network behavior. Use the chromium-unthrottled run for diagnosis.
              </span>
            </div>
          )}
          {resourceWaterfall.length > 0 && (
            <section className="space-y-2" aria-label="Per-resource request waterfall">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">Per-resource request timeline</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Latest run · bars use measured request start offsets and durations</p>
                </div>
                <div className="flex flex-wrap gap-2 text-[10px] font-mono text-slate-500">
                  {['script', 'stylesheet', 'font', 'image'].map((type) => (
                    <span key={type} className="flex items-center gap-1"><span className={`h-2 w-2 rounded-sm ${resourceColor(type)}`} />{type}</span>
                  ))}
                  <span className="flex items-center gap-1"><AlertCircle className="h-3 w-3 text-rose-500" />blocking candidate</span>
                </div>
              </div>
              <div className="max-h-80 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-slate-800">
                {resourceWaterfall.slice(0, 75).map((resource, index) => {
                  const left = (resource.startOffsetMs / resourceTimelineEnd) * 100;
                  const width = Math.max(0.7, (resource.durationMs / resourceTimelineEnd) * 100);
                  const name = resource.url.split('/').pop()?.split('?')[0] || resource.url;
                  return (
                    <div key={`${resource.url}-${index}`} className="grid grid-cols-[minmax(90px,30%)_1fr_58px] items-center gap-2 text-[10px] font-mono">
                      <div className="flex min-w-0 items-center gap-1" title={resource.url}>
                        {resource.renderBlockingCandidate && <AlertCircle className="h-3 w-3 shrink-0 text-rose-500" aria-label="Render-blocking candidate" />}
                        <span className="truncate text-slate-600 dark:text-slate-300">{name}</span>
                      </div>
                      <div className="relative h-3 rounded-sm bg-slate-100 dark:bg-slate-800" title={`${resource.resourceType}: starts ${resource.startOffsetMs}ms, lasts ${resource.durationMs}ms`}>
                        <div
                          className={`absolute top-0 h-3 rounded-sm ${resourceColor(resource.resourceType)}`}
                          style={{ left: `${left}%`, width: `${Math.min(width, 100 - left)}%` }}
                        />
                      </div>
                      <span className="text-right tabular-nums text-slate-500">{Math.round(resource.durationMs)}ms</span>
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-between text-[10px] font-mono text-slate-400"><span>0ms</span><span>{Math.round(resourceTimelineEnd)}ms</span></div>
            </section>
          )}
          {mainThread && (
            <section className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div>
                <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">DOM processing and main-thread activity</h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Measured browser activity during the latest run. Long tasks overlap script/layout totals and are shown as responsiveness pressure, not an additive slice.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  ['Long tasks', `${Math.round(mainThread.longTaskTotalMs)}ms · ${mainThread.longTaskCount}`],
                  ['Script evaluation', mainThread.scriptEvaluationMs === null ? 'Unavailable' : `${Math.round(mainThread.scriptEvaluationMs)}ms`],
                  ['Style / layout', mainThread.styleLayoutMs === null ? 'Unavailable' : `${Math.round(mainThread.styleLayoutMs)}ms`],
                  ['Parse / other residual', mainThread.parseResidualMs === null ? 'Unavailable' : `${Math.round(mainThread.parseResidualMs)}ms`],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/60">
                    <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-slate-800 dark:text-slate-200">{value}</div>
                  </div>
                ))}
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    LoAF attribution candidates for {Number.isFinite(performance.inp.value) ? `${Math.round(performance.inp.value)}ms INP` : 'INP'}
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">Long Animation Frames</span>
                </div>
                {!mainThread.loafSupported ? (
                  <div className="rounded-md border border-dashed border-slate-200 p-2 text-[11px] text-slate-500 dark:border-slate-700">
                    Long Animation Frames are not supported by this browser. Script/handler attribution is unavailable.
                  </div>
                ) : mainThread.loafFrames.length === 0 ? (
                  <div className="rounded-md border border-dashed border-slate-200 p-2 text-[11px] text-slate-500 dark:border-slate-700">
                    No long animation frame was observed during the scripted interactions.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {mainThread.loafFrames.slice(0, 5).map((frame, frameIndex) => {
                      const topScript = [...frame.scripts].sort((a, b) => b.duration - a.duration)[0];
                      const scriptName = topScript?.sourceFunctionName || topScript?.invoker || 'anonymous handler';
                      const sourceName = topScript?.sourceUrl.split('/').pop()?.split('?')[0] || topScript?.sourceUrl || 'inline script';
                      return (
                        <div key={`${frame.startTime}-${frameIndex}`} className="grid grid-cols-[74px_1fr_auto] items-center gap-2 rounded-md bg-slate-50 px-2 py-1.5 text-[11px] dark:bg-slate-800/50">
                          <span className="font-mono font-bold text-rose-600 dark:text-rose-400">{Math.round(frame.duration)}ms frame</span>
                          <span className="min-w-0 truncate text-slate-600 dark:text-slate-300" title={topScript?.sourceUrl || scriptName}>
                            {scriptName} · {sourceName}
                          </span>
                          <span className="font-mono text-slate-400">{Math.round(frame.blockingDuration)}ms blocking{topScript?.forcedStyleAndLayoutDuration ? ` · ${Math.round(topScript.forcedStyleAndLayoutDuration)}ms layout` : ''}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          )}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between text-xs text-slate-500 dark:text-slate-400 gap-2">
            <span>
              Navigation Chain Total (loadEventEnd):{' '}
              <strong className="font-mono text-slate-900 dark:text-slate-100">
                {totalNavMs !== null ? `${totalNavMs}ms` : 'Not measured'}
              </strong>
            </span>
            <div className="flex items-center gap-3 font-mono text-[11px]">
              {domInteractiveMs !== null && (
                <span>DOM Interactive: {domInteractiveMs}ms</span>
              )}
              {firstPaintMs !== null && <span>First Paint: {firstPaintMs}ms</span>}
              {cdpLayoutMs !== null && <span>CDP Layout: {cdpLayoutMs}ms</span>}
            </div>
          </div>

          {!isNavMeasured ? (
            <div className="p-8 text-center bg-slate-50 dark:bg-slate-950/60 rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
              <Clock className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <div className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                Navigation Timings Not Measured
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mt-1 font-mono">
                {nav?.total.reason || `No navigation timing runs recorded yet for this page on ${browserName}.`}
              </p>
            </div>
          ) : (
            <>
              {/* Stacked Progress Bar */}
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Navigation phase share (proportions, separate from the request waterfall above)
              </div>
              <div className="h-4 w-full bg-slate-100 dark:bg-slate-800 rounded-md overflow-hidden flex">
                {segments.map((phase) => {
                  if (phase.ms === null || phase.ms <= 0) return null;
                  const pct = phase.pct ?? (totalNavMs ? (phase.ms / totalNavMs) * 100 : 0);
                  return (
                    <div
                      key={phase.key}
                      style={{ width: `${Math.max(1, pct)}%` }}
                      title={`${phase.name}: ${phase.ms}ms (${Math.round(pct)}% of total)`}
                      className={`${phase.color} transition-all hover:opacity-85`}
                    />
                  );
                })}
              </div>

              {/* Detailed Waterfall Rows with % of total */}
              <div className="space-y-1.5 pt-2">
                {segments.map((phase) => {
                  const isMeasured = phase.ms !== null;
                  const isHighlighted = phase.key === highlightedKey;
                  return (
                    <div
                      key={phase.key}
                      className={`flex items-center justify-between text-xs py-1.5 px-2.5 rounded transition-all duration-300 ${
                        isHighlighted
                          ? 'ring-2 ring-emerald-500 bg-emerald-50 dark:bg-emerald-950/60 shadow-sm'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-xs shrink-0 ${phase.color}`} />
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {phase.name}
                        </span>
                        {isHighlighted && (
                          <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-emerald-600 text-white animate-pulse">
                            TTFB Highlight
                          </span>
                        )}
                        <span className="text-[11px] text-slate-400 hidden sm:inline">
                          ({phase.description})
                        </span>
                      </div>
                      <div className="flex items-center gap-3 font-mono tabular-nums">
                        <span className="text-slate-400 dark:text-slate-500 min-w-[45px] text-right">
                          {phase.pct !== null ? `${phase.pct}%` : '—'}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100 min-w-[65px] text-right">
                          {isMeasured ? `${phase.ms}ms` : 'Not measured'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Tab 2: Resource Footprint & HTTP breakdown */}
      {activeTab === 'resources' && (
        <div className="pt-4 space-y-5">
          {/* API Health & Latency Percentiles from contract */}
          {pageReport?.runtime.api && (
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  API Latency Percentiles &amp; Health (XHR / Fetch)
                </span>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Sample Size: n = {pageReport.runtime.api.n}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center font-mono">
                <div className="p-2 bg-white dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-800">
                  <div className="text-[10px] text-slate-500 uppercase">Avg Latency</div>
                  <div className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    {pageReport.runtime.api.avgMs !== null ? `${pageReport.runtime.api.avgMs}ms` : '—'}
                  </div>
                </div>

                <div className="p-2 bg-white dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-center gap-1">
                    <span className="text-[10px] text-slate-500 uppercase">P95 Latency</span>
                    {pageReport.runtime.api.p95LowConfidence && (
                      <span
                        title="Low confidence: fewer than 20 samples"
                        className="px-1 py-0.2 rounded text-[9px] bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-800"
                      >
                        low-conf
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    {pageReport.runtime.api.p95Ms !== null ? `${pageReport.runtime.api.p95Ms}ms` : '—'}
                  </div>
                </div>

                <div className="p-2 bg-white dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-center gap-1">
                    <span className="text-[10px] text-slate-500 uppercase">P99 Latency</span>
                    {pageReport.runtime.api.p99LowConfidence && (
                      <span
                        title="Low confidence: fewer than 100 samples"
                        className="px-1 py-0.2 rounded text-[9px] bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-800"
                      >
                        low-conf
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    {pageReport.runtime.api.p99Ms !== null ? `${pageReport.runtime.api.p99Ms}ms` : '—'}
                  </div>
                </div>

                <div className="p-2 bg-white dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-800">
                  <div className="text-[10px] text-slate-500 uppercase">Error Rate</div>
                  <div className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    {pageReport.runtime.api.errorRate !== null ? `${(pageReport.runtime.api.errorRate * 100).toFixed(1)}%` : '0%'}
                  </div>
                </div>
              </div>

              {/* Actual Outbound API Calls Table */}
              {Array.isArray(pageReport.runtime.api.calls) && pageReport.runtime.api.calls.length > 0 && (() => {
                const apiCalls = pageReport.runtime.api.calls;
                const sortedCalls = apiSortBy === 'slowest'
                  ? [...apiCalls].sort((a, b) => (b.durationMs ?? -1) - (a.durationMs ?? -1))
                  : apiCalls;

                return (
                  <div className="pt-2">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      <span className="flex items-center gap-1.5">
                        <span>Outbound API Requests</span>
                        <span className="text-[10px] font-normal text-slate-500 font-mono">
                          ({apiCalls.length} captured in latest run)
                        </span>
                      </span>

                      <button
                        type="button"
                        onClick={() => setApiSortBy((prev) => (prev === 'timeline' ? 'slowest' : 'timeline'))}
                        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-all border ${
                          apiSortBy === 'slowest'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800 shadow-xs'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-slate-600 shadow-2xs'
                        }`}
                        title={apiSortBy === 'timeline' ? 'Click to sort by slowest latency first' : 'Click to reset to chronological timeline order'}
                      >
                        <ArrowUpDown className="w-3 h-3 text-current shrink-0" />
                        <span>{apiSortBy === 'timeline' ? 'Sort: Timeline' : 'Sort: Slowest First ↓'}</span>
                      </button>
                    </div>

                    <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                      {sortedCalls.map((call, idx) => {
                        const isExpanded = expandedCallIdx === idx;
                        const isPost = call.method === 'POST';
                        const isPutOrPatch = call.method === 'PUT' || call.method === 'PATCH';
                        const isDelete = call.method === 'DELETE';

                        const methodBadgeClass = isPost
                          ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20'
                          : isPutOrPatch
                          ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                          : isDelete
                          ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20'
                          : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20';

                        const isSuccess = call.status !== null && call.status >= 200 && call.status < 400;

                        return (
                          <div key={idx} className="transition-colors">
                            <div
                              onClick={() => setExpandedCallIdx((prev) => (prev === idx ? null : idx))}
                              className={`p-2.5 flex items-center justify-between gap-3 text-xs cursor-pointer select-none transition-colors ${
                                isExpanded
                                  ? 'bg-slate-100/80 dark:bg-slate-800/80'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="text-slate-400 shrink-0">
                                  {isExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                                  )}
                                </span>

                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold font-mono border ${methodBadgeClass} shrink-0`}
                                >
                                  {call.method}
                                </span>

                                <span
                                  title={call.url}
                                  className={`font-mono truncate ${
                                    isExpanded
                                      ? 'font-semibold text-slate-950 dark:text-white'
                                      : 'text-slate-800 dark:text-slate-200'
                                  }`}
                                >
                                  {call.url}
                                </span>

                                {call.queryParams && Object.keys(call.queryParams).length > 0 && (
                                  <span className="hidden sm:inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-mono bg-sky-50 dark:bg-sky-950 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 shrink-0">
                                    ?{Object.keys(call.queryParams).length} params
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-3 shrink-0 font-mono text-[11px]">
                                {call.status !== null ? (
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                      isSuccess
                                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                        : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                    }`}
                                  >
                                    {call.status}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                                <span className="font-semibold text-slate-700 dark:text-slate-300 min-w-[55px] text-right">
                                  {call.durationMs !== null ? `${call.durationMs}ms` : '—'}
                                </span>
                              </div>
                            </div>

                            {/* Expanded Inspector Panel */}
                            {isExpanded && <ApiRequestInspector call={call} index={idx} />}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg">
              <div className="text-xs text-slate-500 dark:text-slate-400">Total Page Weight</div>
              <div className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100">
                {weightBytes !== null ? `${(weightBytes / (1024 * 1024)).toFixed(2)} MB` : 'Not measured'}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
                {requestsCount !== null ? `${requestsCount} total requests` : 'Requests: not measured'}
              </div>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg">
              <div className="text-xs text-slate-500 dark:text-slate-400">JavaScript Bundle</div>
              <div className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100">
                {jsBytes !== null ? `${(jsBytes / 1024).toFixed(1)} KB` : 'Not measured'}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
                {jsPct !== null ? `${jsPct}% of transfer` : '—'}
              </div>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg">
              <div className="text-xs text-slate-500 dark:text-slate-400">Images & Media</div>
              <div className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100">
                {imagesBytes !== null ? `${(imagesBytes / 1024).toFixed(1)} KB` : 'Not measured'}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
                {imagesPct !== null ? `${imagesPct}% of transfer` : '—'}
              </div>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg">
              <div className="text-xs text-slate-500 dark:text-slate-400">CSS & Webfonts</div>
              <div className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100">
                {cssFontBytes !== null ? `${(cssFontBytes / 1024).toFixed(1)} KB` : 'Not measured'}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
                {cssFontPct !== null ? `${cssFontPct}% of transfer` : '—'}
              </div>
            </div>
          </div>

          {/* HTTP Status Grid */}
          <div className="pt-2">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              HTTP Response Status Distribution
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center text-xs">
              <div className="p-2 border border-slate-200 dark:border-slate-800 rounded-md">
                <div className="font-mono text-emerald-600 dark:text-emerald-400 font-bold text-base">
                  {status2xx !== null && status2xx !== undefined ? status2xx : '—'}
                </div>
                <div className="text-slate-500 dark:text-slate-400 text-[11px]">2xx Success</div>
              </div>
              <div className="p-2 border border-slate-200 dark:border-slate-800 rounded-md">
                <div className="font-mono text-blue-600 dark:text-blue-400 font-bold text-base">
                  {status3xx !== null && status3xx !== undefined ? status3xx : '—'}
                </div>
                <div className="text-slate-500 dark:text-slate-400 text-[11px]">3xx Redirect</div>
              </div>
              <div className="p-2 border border-slate-200 dark:border-slate-800 rounded-md">
                <div className="font-mono text-amber-600 dark:text-amber-400 font-bold text-base">
                  {status4xx !== null && status4xx !== undefined ? status4xx : '—'}
                </div>
                <div className="text-slate-500 dark:text-slate-400 text-[11px]">4xx Client Err</div>
              </div>
              <div className="p-2 border border-slate-200 dark:border-slate-800 rounded-md">
                <div className="font-mono text-rose-600 dark:text-rose-400 font-bold text-base">
                  {status5xx !== null && status5xx !== undefined ? status5xx : '—'}
                </div>
                <div className="text-slate-500 dark:text-slate-400 text-[11px]">5xx Server Err</div>
              </div>
              <div className="p-2 border border-slate-200 dark:border-slate-800 rounded-md">
                <div className="font-mono text-indigo-600 dark:text-indigo-400 font-bold text-base">
                  {slowRequests.length}
                </div>
                <div className="text-slate-500 dark:text-slate-400 text-[11px]">Slow &gt; 1000ms</div>
              </div>
            </div>
          </div>

          {/* Slow Requests Table (if any recorded) */}
          {slowRequests.length > 0 && (
            <div className="pt-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                Slow Requests (&gt; 1000ms)
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden text-xs">
                {slowRequests.map((req, i) => (
                  <div key={i} className="p-2 flex items-center justify-between gap-4 font-mono">
                    <span className="text-slate-700 dark:text-slate-300 truncate max-w-md">
                      {req.url}
                    </span>
                    <span className="font-bold text-amber-600 dark:text-amber-400 shrink-0">
                      {req.ms}ms
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Historical Runs Table (from history files) */}
      {activeTab === 'history' && (
        <div className="pt-4 overflow-x-auto">
          {historicalRuns.length === 0 ? (
            <div className="p-8 text-center bg-slate-50 dark:bg-slate-950/60 rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
              <Clock className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <div className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                No Historical Batches Recorded
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mt-1 font-mono">
                Historical batch medians appear here once test runs are recorded for {browserName}.
              </p>
            </div>
          ) : (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-3">Batch / Run ID</th>
                  <th className="py-2.5 px-3">Timestamp</th>
                  <th className="py-2.5 px-3 text-right">Runs (N)</th>
                  <th className="py-2.5 px-3 text-right">LCP (ms)</th>
                  <th className="py-2.5 px-3 text-right">TTFB (ms)</th>
                  <th className="py-2.5 px-3 text-right">INP (ms)</th>
                  <th className="py-2.5 px-3 text-right">Weight (KB)</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                {historicalRuns.map((run) => (
                  <tr
                    key={run.runId}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                      {run.runId}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 font-sans">
                      {run.timestamp ? new Date(run.timestamp).toLocaleString() : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
                      {run.runCount ?? '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
                      {Number.isFinite(run.lcp) ? `${Math.round(run.lcp)}` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
                      {Number.isFinite(run.ttfb) ? `${Math.round(run.ttfb)}` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
                      {Number.isFinite(run.inp) ? `${Math.round(run.inp)}` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-500 dark:text-slate-400">
                      {run.weightBytes ? `${(run.weightBytes / 1024).toFixed(1)}` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-center font-sans">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold capitalize ${
                          run.status === 'passed'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                            : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400'
                        }`}
                      >
                        {run.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
};
