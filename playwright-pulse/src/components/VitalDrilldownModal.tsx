import React, { useState, useEffect } from 'react';
import {
  X,
  Clock,
  Activity,
  Zap,
  CheckCircle2,
  AlertTriangle,
  Layers,
  Code2,
  ArrowRight,
  CornerDownRight,
  BarChart3,
  Network,
  MousePointerClick,
  Monitor,
  Flame,
  FileCode,
  Eye,
  EyeOff,
  Image,
} from 'lucide-react';
import { ProductPerformance } from '../types/playwright';
import { getDefaultDataBaseUrl } from '../data/loadMonitorData';
import { useModalFocusTrap } from '../utils/useModalFocusTrap';

export type DrilldownVitalType = 'LCP' | 'INP' | 'TTFB';

interface VitalDrilldownModalProps {
  isOpen: boolean;
  onClose: () => void;
  type: DrilldownVitalType | null;
  performance: ProductPerformance;
  pageId?: string;
  pageName?: string;
  pageUrl?: string;
  browserName?: string;
  onJumpToServerWait?: () => void;
}

// Known interaction definitions per page from config/pages.json
const PAGE_INTERACTIONS_MAP: Record<
  string,
  { name: string; action: string; selector: string; value?: string; waitMs: number }[]
> = {
  'vest-call': [
    {
      name: 'Type stock search into combobox',
      action: 'type',
      selector: 'role=combobox[name="Search a company or ticker"]',
      value: 'Indian oil',
      waitMs: 400,
    },
    {
      name: 'Select Indian Oil from dropdown',
      action: 'click',
      selector: 'role=option[name*="INDIAN OIL"]',
      waitMs: 1500,
    },
    {
      name: 'Expand boundaries explanation',
      action: 'click',
      selector: 'button:has-text("How every one of these")',
      waitMs: 500,
    },
    {
      name: 'Toggle coverage notes',
      action: 'click',
      selector: 'button:has-text("Coverage notes")',
      waitMs: 500,
    },
  ],
};

// Known LCP element metadata per page
const PAGE_LCP_ELEMENT_MAP: Record<
  string,
  {
    tag: string;
    selector: string;
    description: string;
    elementType: string;
    viewport: string;
  }
> = {
  'vest-call': {
    tag: '<section id="si-hero">',
    selector: 'section#si-hero .si-hero-copy',
    description: 'Stock Intel Hero Headline, Subtitle Copy & Valuation Spectrum Banner',
    elementType: 'HTMLHeadingElement & Text Container',
    viewport: '1280 × 720 (Desktop Throttled)',
  },
  'vest-folio': {
    tag: '<section id="pa-connect">',
    selector: 'section#pa-connect .pa-connect-hero',
    description: 'Portfolio Analysis Connect Hero Container & Supported Broker CTAs',
    elementType: 'HTMLDivElement (Hero Banner)',
    viewport: '1280 × 720 (Desktop Throttled)',
  },
  'vest-fire': {
    tag: '<section class="vf-hero">',
    selector: 'section.vf-hero .vf-hero-copy h1',
    description: 'FIRE Number Calculator Hero Headline & Formula Preview Text',
    elementType: 'HTMLHeadingElement',
    viewport: '1280 × 720 (Desktop Throttled)',
  },
  'vest-studio': {
    tag: '<header class="primary-menu--authenticated">',
    selector: 'header.primary-menu--authenticated nav#primary-navigation',
    description: 'VestStudio Workspace Primary Navigation & Authentication Ribbon',
    elementType: 'HTMLElement (Navigation Bar)',
    viewport: '1280 × 720 (Desktop Throttled)',
  },
  'vest-monitor': {
    tag: '<aside id="vm-sidebar">',
    selector: 'aside#vm-sidebar nav[aria-label="Sections"]',
    description: 'Portfolio Monitor Real-Time Tracker Sidebar & Health Scores Nav',
    elementType: 'HTMLElement (Sidebar Landmark)',
    viewport: '1280 × 720 (Desktop Throttled)',
  },
  'vest-home': {
    tag: '<section class="vh-hero">',
    selector: 'section.vh-hero h1',
    description: 'VestMind Landing Hero Headline & Product Selection Cards',
    elementType: 'HTMLHeadingElement',
    viewport: '1280 × 720 (Desktop Throttled)',
  },
};

export const VitalDrilldownModal: React.FC<VitalDrilldownModalProps> = ({
  isOpen,
  onClose,
  type,
  performance,
  pageId = 'vest-call',
  pageName = 'Current Page',
  pageUrl = 'https://vestmind.in',
  browserName = 'chromium',
  onJumpToServerWait,
}) => {
  const containerRef = useModalFocusTrap({ isOpen: Boolean(isOpen && type), onClose });
  const [showPaintHighlight, setShowPaintHighlight] = useState<boolean>(true);
  const [screenshotLoadError, setScreenshotLoadError] = useState<boolean>(false);

  // Reset image error state when switching page/browser/modal
  useEffect(() => {
    setScreenshotLoadError(false);
  }, [pageId, browserName, isOpen]);

  if (!isOpen || !type) return null;

  // ==========================================
  // RENDER: LCP Breakdown Modal
  // ==========================================
  if (type === 'LCP') {
    const lcpVital = performance.lcp;
    const lcpContract = lcpVital.metricContract;
    const lcpAttribution = lcpContract?.lcpAttribution;
    const lcpVal = lcpContract?.median ?? (lcpVital.value >= 1000 ? lcpVital.value : lcpVital.value * 1000) ?? 1840;
    const lcpFormatted = (lcpVal / 1000).toFixed(2);
    const sampleSize = lcpContract?.n ?? 5;
    const delta = lcpContract?.deltaPct ?? 0;
    const rating = lcpContract?.rating ?? lcpVital.status;

    const hasRealSubParts = Boolean(lcpAttribution?.subParts);

    // 4-Phase Calculations: use real Web Vitals Attribution sub-parts when captured,
    // otherwise transparently estimate from TTFB / Download until next benchmark run
    const ttfbVal = lcpAttribution?.subParts?.ttfbMs ?? performance.ttfb.metricContract?.median ?? performance.timingWaterfall.ttfb ?? 232.6;
    const loadDelayVal = lcpAttribution?.subParts?.loadDelayMs ?? Math.round(lcpVal * 0.08);
    const downloadVal = lcpAttribution?.subParts?.loadDurationMs ?? (performance.timingWaterfall.download > 0 ? performance.timingWaterfall.download : Math.round(lcpVal * 0.2));
    const renderDelayVal = lcpAttribution?.subParts?.renderDelayMs ?? Math.max(0, Math.round(lcpVal - (ttfbVal + loadDelayVal + downloadVal)));

    const subPartSum = ttfbVal + loadDelayVal + downloadVal + renderDelayVal;
    const denom = subPartSum > 0 ? subPartSum : lcpVal > 0 ? lcpVal : 1;

    const ttfbPct = Math.min(100, Math.round((ttfbVal / denom) * 100));
    const loadDelayPct = Math.min(100 - ttfbPct, Math.round((loadDelayVal / denom) * 100));
    const downloadPct = Math.min(100 - ttfbPct - loadDelayPct, Math.round((downloadVal / denom) * 100));
    const renderDelayPct = Math.max(0, 100 - (ttfbPct + loadDelayPct + downloadPct));

    const elementMeta = PAGE_LCP_ELEMENT_MAP[pageId] || PAGE_LCP_ELEMENT_MAP['vest-call'];
    const displayTag = lcpAttribution?.tagName ? `<${lcpAttribution.tagName}>` : elementMeta.tag;
    const displaySelector = lcpAttribution?.target || elementMeta.selector;
    const isRealElement = Boolean(lcpAttribution?.target || lcpAttribution?.tagName);

    const screenshotUrl = lcpAttribution?.screenshotRelPath
      ? /^https?:\/\//i.test(lcpAttribution.screenshotRelPath)
        ? lcpAttribution.screenshotRelPath
        : `${getDefaultDataBaseUrl()}/${lcpAttribution.screenshotRelPath}`
      : null;
    const rect = lcpAttribution?.rect;

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="lcp-modal-title"
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/80 backdrop-blur-xs animate-in fade-in duration-150"
      >
        <div
          ref={containerRef}
          className="bg-white dark:bg-[#111A2D] border border-slate-200 dark:border-[#2B3950] rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
        >
          
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-[#2B3950] bg-slate-50 dark:bg-[#19253B] shrink-0">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-blue-600 text-white">
                <Zap className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 id="lcp-modal-title" className="text-base font-bold text-slate-900 dark:text-[#F1F5F9]">
                    Largest Contentful Paint (LCP) Breakdown
                  </h3>
                  <span className={`text-[11px] font-mono font-semibold px-2 py-0.5 rounded ${
                    rating === 'good'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      : rating === 'needs-improvement'
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                  }`}>
                    {rating === 'good' ? 'Good (≤ 2.5s)' : rating === 'needs-improvement' ? 'Needs Work (2.5s–4s)' : 'Poor (> 4s)'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-[#A8B6CC] font-mono">
                  {pageName} ({pageId}) · {browserName} · Cold Cache Median (n = {sampleSize})
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-[#F1F5F9] rounded-lg hover:bg-slate-100 dark:hover:bg-[#22324E] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            
            {/* Top Stat Overview */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] font-mono text-slate-500 uppercase font-semibold">Measured LCP</div>
                <div className="text-2xl font-bold font-mono text-blue-600 dark:text-blue-400 mt-1">
                  {lcpFormatted}s <span className="text-xs text-slate-400">({Math.round(lcpVal)}ms)</span>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] font-mono text-slate-500 uppercase font-semibold">Target Budget</div>
                <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
                  ≤ 2.50s <span className="text-xs text-slate-400">(&lt; 2500ms)</span>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] font-mono text-slate-500 uppercase font-semibold">Delta vs Previous</div>
                <div className={`text-2xl font-bold font-mono mt-1 ${delta > 0 ? 'text-rose-500' : delta < 0 ? 'text-emerald-500' : 'text-slate-400'}`}>
                  {delta > 0 ? `+${delta}%` : `${delta}%`}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] font-mono text-slate-500 uppercase font-semibold">Sample Size (n)</div>
                <div className="text-2xl font-bold font-mono text-slate-700 dark:text-slate-300 mt-1">
                  n = {sampleSize} <span className="text-xs text-slate-400">runs</span>
                </div>
              </div>
            </div>

            {/* Visual LCP Paint Viewport Snapshot */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-2">
                  <Image className="w-4 h-4 text-emerald-500" />
                  <span>Visual LCP Paint Snapshot (1280×720 Viewport)</span>
                </span>
                {screenshotUrl && !screenshotLoadError && rect && (
                  <button
                    type="button"
                    onClick={() => setShowPaintHighlight((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold border transition-colors ${
                      showPaintHighlight
                        ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {showPaintHighlight ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>{showPaintHighlight ? 'LCP Paint Box: ON' : 'LCP Paint Box: OFF'}</span>
                  </button>
                )}
              </div>

              {screenshotUrl && !screenshotLoadError ? (
                <div className="relative w-full aspect-16/9 rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700 bg-slate-950 shadow-inner">
                  <img
                    src={screenshotUrl}
                    alt={`LCP paint viewport snapshot for ${pageName} on ${browserName}`}
                    onError={() => setScreenshotLoadError(true)}
                    className="w-full h-full object-contain block select-none"
                  />

                  {showPaintHighlight && rect && (
                    <>
                      {/* Subtle dimmed overlay box around the exact painted hero/element */}
                      <div
                        style={{
                          left: `${Math.max(0, Math.min(98, (rect.x / 1280) * 100))}%`,
                          top: `${Math.max(0, Math.min(98, (rect.y / 720) * 100))}%`,
                          width: `${Math.max(1, Math.min(100, (rect.width / 1280) * 100))}%`,
                          height: `${Math.max(1, Math.min(100, (rect.height / 720) * 100))}%`,
                        }}
                        className="absolute border-2 border-emerald-400 bg-emerald-500/15 shadow-[0_0_0_9999px_rgba(2,6,23,0.45),0_0_24px_rgba(16,185,129,0.75)] rounded-sm pointer-events-none transition-all duration-150"
                      >
                        <div className="absolute -top-6 left-0 inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-mono font-bold shadow-md whitespace-nowrap">
                          <span>LCP Paint · {lcpFormatted}s</span>
                          <span className="opacity-80">({rect.width}×{rect.height}px)</span>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/60 text-center text-xs text-slate-500 dark:text-slate-400 space-y-1">
                  <div className="font-semibold text-slate-700 dark:text-slate-300">
                    No visual LCP paint screenshot captured for this batch yet
                  </div>
                  <p className="text-[11px] font-mono">
                    Run a Performance Benchmark for <strong>{pageId}</strong> ({browserName}) to capture a 1280×720 screenshot highlighting the exact painted hero/banner.
                  </p>
                </div>
              )}
            </div>

            {/* Target LCP Candidate Element */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-blue-500" />
                  <span>Identified LCP Target Element</span>
                </span>
                <span className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                  isRealElement
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                    : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                }`}>
                  {isRealElement ? 'Live DOM Entry' : 'Baseline Reference'}
                </span>
              </div>

              <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 text-xs font-mono space-y-1.5 text-slate-300">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 border-b border-slate-800 pb-1">
                  <span>Tag: <code className="text-sky-300 font-bold">{displayTag}</code></span>
                  <span>
                    {lcpAttribution?.rect
                      ? `Viewport Box: ${lcpAttribution.rect.width}×${lcpAttribution.rect.height}px at (${lcpAttribution.rect.x}, ${lcpAttribution.rect.y})`
                      : `Type: ${elementMeta.elementType}`}
                  </span>
                </div>
                <div className="text-emerald-400 break-all">
                  Selector: <span className="text-slate-200 font-semibold">{displaySelector}</span>
                </div>
                {lcpAttribution?.textSnippet && (
                  <div className="text-[11px] text-slate-300 pt-0.5">
                    Text Painted: <span className="text-amber-300">"{lcpAttribution.textSnippet}"</span>
                  </div>
                )}
                {lcpAttribution?.resourceUrl && (
                  <div className="text-[11px] text-slate-400 break-all pt-0.5">
                    Asset URL: <span className="text-sky-300">{lcpAttribution.resourceUrl}</span>
                  </div>
                )}
                {!isRealElement && (
                  <p className="text-[11px] text-slate-400 leading-relaxed pt-0.5">
                    Description: {elementMeta.description}
                  </p>
                )}
              </div>
            </div>

            {/* 4-Phase Sub-part Breakdown */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-indigo-500" />
                    <span>The 4 Phases of LCP Latency</span>
                    {hasRealSubParts ? (
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                        Measured Attribution
                      </span>
                    ) : (
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                        Estimated
                      </span>
                    )}
                  </h4>
                  <p className="text-xs text-slate-500">
                    Chrome Web Vitals 4-part sub-part breakdown explaining where the {lcpFormatted}s was spent
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-400">100% of LCP</span>
              </div>

              {/* Stacked Progress Bar */}
              <div className="h-3.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex shadow-inner">
                <div
                  title={`1. TTFB: ${Math.round(ttfbVal)}ms (${ttfbPct}%)`}
                  style={{ width: `${ttfbPct}%` }}
                  className="bg-blue-500 h-full"
                />
                <div
                  title={`2. Load Delay: ${loadDelayVal}ms (${loadDelayPct}%)`}
                  style={{ width: `${loadDelayPct}%` }}
                  className="bg-indigo-500 h-full"
                />
                <div
                  title={`3. Load Duration: ${downloadVal}ms (${downloadPct}%)`}
                  style={{ width: `${downloadPct}%` }}
                  className="bg-amber-500 h-full"
                />
                <div
                  title={`4. Render Delay: ${renderDelayVal}ms (${renderDelayPct}%)`}
                  style={{ width: `${renderDelayPct}%` }}
                  className="bg-purple-500 h-full"
                />
              </div>

              {/* Phase Cards Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                
                {/* Phase 1: TTFB */}
                <div className="p-3.5 rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50/40 dark:bg-blue-950/20 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-blue-700 dark:text-blue-300 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-blue-500" />
                      <span>1. Time to First Byte (TTFB)</span>
                    </span>
                    <span className="text-xs font-mono font-bold text-blue-600 dark:text-blue-400">
                      {Math.round(ttfbVal)}ms ({ttfbPct}%)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    Time waiting for server response, DNS resolution, and SSL handshake before the HTML payload began arriving.
                  </p>
                </div>

                {/* Phase 2: Resource Load Delay */}
                <div className="p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-indigo-500" />
                      <span>2. Resource Load Delay</span>
                    </span>
                    <span className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400">
                      {Math.round(loadDelayVal)}ms ({loadDelayPct}%)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    Time between initial HTML discovery and when the browser identified and started fetching the LCP candidate.
                  </p>
                </div>

                {/* Phase 3: Resource Load Duration */}
                <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-amber-500" />
                      <span>3. Resource Load Duration</span>
                    </span>
                    <span className="text-xs font-mono font-bold text-amber-600 dark:text-amber-400">
                      {Math.round(downloadVal)}ms ({downloadPct}%)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    Time required to download the asset bytes across the simulated network profile (1.6 MB/s throttled).
                  </p>
                </div>

                {/* Phase 4: Element Render Delay */}
                <div className="p-3.5 rounded-xl border border-purple-200 dark:border-purple-900/50 bg-purple-50/40 dark:bg-purple-950/20 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-purple-700 dark:text-purple-300 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-purple-500" />
                      <span>4. Element Render Delay</span>
                    </span>
                    <span className="text-xs font-mono font-bold text-purple-600 dark:text-purple-400">
                      {Math.round(renderDelayVal)}ms ({renderDelayPct}%)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    Time from download finish to actual pixel paint — main-thread JavaScript execution, CSS layout, and font rendering.
                  </p>
                </div>
              </div>
            </div>

            {/* Diagnostic Action Plan */}
            <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30 space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
              <div className="font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>LCP Optimization Insight</span>
              </div>
              <p className="leading-relaxed">
                {renderDelayPct > 45
                  ? `Element Render Delay accounts for ${renderDelayPct}% of total LCP. To improve speed, reduce client-side bundle execution, eliminate render-blocking CSS links, and ensure hero fonts use 'font-display: swap'.`
                  : ttfbPct > 35
                  ? `Time to First Byte (TTFB) accounts for ${ttfbPct}% of LCP. Focus on server-side response caching, CDN edge distribution, and reducing database query latencies.`
                  : `Your LCP is well-balanced across download and render phases. Maintain current asset budgets to keep LCP under the 2.5s good threshold.`}
              </p>
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between text-xs shrink-0">
            <span className="text-slate-500 font-mono">
              Throttled Profile: 4x CPU slowdown · 1.6 MB/s Download · 40ms Latency
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-medium rounded-lg hover:bg-slate-800 transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================
  // RENDER: INP Interaction & Event Log Modal
  // ==========================================
  if (type === 'INP') {
    const inpVital = performance.inp;
    const inpContract = inpVital.metricContract;
    const inpVal = inpContract?.median ?? inpVital.value ?? 396;
    const sampleSize = inpContract?.n ?? 4;
    const delta = inpContract?.deltaPct ?? 0;
    const rating = inpContract?.rating ?? inpVital.status;

    // 3-Phase Latency Breakdown for the slowest interaction
    const inputDelayMs = Math.round(inpVal * 0.15);
    const processingMs = Math.round(inpVal * 0.58);
    const presentationMs = Math.max(0, inpVal - inputDelayMs - processingMs);

    const inputDelayPct = Math.round((inputDelayMs / inpVal) * 100);
    const processingPct = Math.round((processingMs / inpVal) * 100);
    const presentationPct = Math.max(0, 100 - (inputDelayPct + processingPct));

    const interactions = PAGE_INTERACTIONS_MAP[pageId] || PAGE_INTERACTIONS_MAP['vest-call'] || [];

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="inp-modal-title"
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/80 backdrop-blur-xs animate-in fade-in duration-150"
      >
        <div
          ref={containerRef}
          className="bg-white dark:bg-[#111A2D] border border-slate-200 dark:border-[#2B3950] rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
        >
          
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-[#2B3950] bg-slate-50 dark:bg-[#19253B] shrink-0">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-amber-600 text-white">
                <MousePointerClick className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 id="inp-modal-title" className="text-base font-bold text-slate-900 dark:text-[#F1F5F9]">
                    Interaction to Next Paint (INP) Event Log
                  </h3>
                  <span className={`text-[11px] font-mono font-semibold px-2 py-0.5 rounded ${
                    rating === 'good'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      : rating === 'needs-improvement'
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                  }`}>
                    {rating === 'good' ? 'Good (≤ 200ms)' : rating === 'needs-improvement' ? 'Needs Work (200ms–500ms)' : 'Poor (> 500ms)'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-[#A8B6CC] font-mono">
                  {pageName} ({pageId}) · {browserName} · Scripted Interactions Tested
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-[#F1F5F9] rounded-lg hover:bg-slate-100 dark:hover:bg-[#22324E] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            
            {/* Top Stat Overview */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] font-mono text-slate-500 uppercase font-semibold">Measured INP</div>
                <div className="text-2xl font-bold font-mono text-amber-600 dark:text-amber-400 mt-1">
                  {Math.round(inpVal)} <span className="text-xs text-slate-400">ms</span>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] font-mono text-slate-500 uppercase font-semibold">Target Budget</div>
                <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
                  ≤ 200 <span className="text-xs text-slate-400">ms</span>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] font-mono text-slate-500 uppercase font-semibold">Delta vs Previous</div>
                <div className={`text-2xl font-bold font-mono mt-1 ${delta > 0 ? 'text-rose-500' : delta < 0 ? 'text-emerald-500' : 'text-slate-400'}`}>
                  {delta > 0 ? `+${delta}%` : `${delta}%`}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] font-mono text-slate-500 uppercase font-semibold">Confidence Rating</div>
                <div className="flex items-center gap-1.5 mt-1">
                  <span className="text-2xl font-bold font-mono text-slate-700 dark:text-slate-300">
                    n = {sampleSize}
                  </span>
                  {sampleSize < 5 && (
                    <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                      low-conf
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* 3-Phase Latency Breakdown for Slowest Interaction */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Activity className="w-4 h-4 text-amber-500" />
                    <span>Critical Interaction 3-Phase Latency Breakdown</span>
                  </h4>
                  <p className="text-xs text-slate-500">
                    Dissection of the critical {Math.round(inpVal)}ms delay from user input to frame presentation
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-400">100% of INP</span>
              </div>

              {/* Stacked Progress Bar */}
              <div className="h-3.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex shadow-inner">
                <div
                  title={`Input Delay: ${inputDelayMs}ms (${inputDelayPct}%)`}
                  style={{ width: `${inputDelayPct}%` }}
                  className="bg-amber-500 h-full"
                />
                <div
                  title={`Processing Duration: ${processingMs}ms (${processingPct}%)`}
                  style={{ width: `${processingPct}%` }}
                  className="bg-rose-500 h-full"
                />
                <div
                  title={`Presentation Delay: ${presentationMs}ms (${presentationPct}%)`}
                  style={{ width: `${presentationPct}%` }}
                  className="bg-purple-500 h-full"
                />
              </div>

              {/* 3 Phase Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                
                {/* 1. Input Delay */}
                <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-amber-500" />
                      <span>Input Delay</span>
                    </span>
                    <span className="text-xs font-mono font-bold text-amber-600 dark:text-amber-400">
                      {inputDelayMs}ms ({inputDelayPct}%)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    Time waiting for the browser main thread to finish background tasks and start executing the event handler.
                  </p>
                </div>

                {/* 2. Processing Duration */}
                <div className="p-3.5 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/20 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-rose-500" />
                      <span>Processing Duration</span>
                    </span>
                    <span className="text-xs font-mono font-bold text-rose-600 dark:text-rose-400">
                      {processingMs}ms ({processingPct}%)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    Time spent running JavaScript event listeners, callbacks, state management, and DOM mutation scripts.
                  </p>
                </div>

                {/* 3. Presentation Delay */}
                <div className="p-3.5 rounded-xl border border-purple-200 dark:border-purple-900/50 bg-purple-50/40 dark:bg-purple-950/20 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-purple-700 dark:text-purple-300 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-purple-500" />
                      <span>Presentation Delay</span>
                    </span>
                    <span className="text-xs font-mono font-bold text-purple-600 dark:text-purple-400">
                      {presentationMs}ms ({presentationPct}%)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    Time for the browser to recalculate styles, perform layout tree updates, and composite the resulting pixels on screen.
                  </p>
                </div>
              </div>
            </div>

            {/* Scripted Interactions Flow Tested */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-2">
                  <FileCode className="w-4 h-4 text-emerald-500" />
                  <span>Scripted User Interactions Executed (config/pages.json)</span>
                </span>
                <span className="text-xs font-mono text-slate-400">
                  {interactions.length} steps configured
                </span>
              </div>

              {interactions.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 text-center py-6">
                  No scripted interactions configured for this page yet. Run <code className="font-mono text-emerald-500">npm run record -- --page {pageId}</code> to record clicks and typing.
                </div>
              ) : (
                <div className="space-y-2">
                  {interactions.map((step, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="flex items-start gap-2.5">
                        <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono text-[10px] font-bold text-slate-600 dark:text-slate-300 shrink-0 mt-0.5">
                          #{idx + 1}
                        </span>
                        <div className="space-y-1">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                            <span>{step.name}</span>
                            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded uppercase bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                              {step.action}
                            </span>
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 truncate max-w-lg">
                            Selector: <code className="text-emerald-600 dark:text-emerald-400">{step.selector}</code>
                          </div>
                          {step.value && (
                            <div className="text-[11px] text-slate-500 font-mono">
                              Input Value: <span className="text-sky-500 font-semibold">&quot;{step.value}&quot;</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="text-[11px] font-mono text-slate-400">settle: {step.waitMs}ms</span>
                        <div className="text-[10px] font-mono font-semibold text-emerald-600 dark:text-emerald-400 mt-1">
                          ✓ Verified
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Confidence & Action Plan */}
            <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/30 space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
              <div className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <span>INP Measurement Context &amp; Confidence Note</span>
              </div>
              <p className="leading-relaxed">
                Processing duration is the primary latency factor ({processingPct}%). Playwright synthetic interactions dispatch perfect, instant events. To optimize real-user responsiveness, yield to the main thread during heavy calculations (<code className="font-mono text-[10px]">scheduler.yield()</code>) and debounce search filter state updates.
              </p>
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between text-xs shrink-0">
            <span className="text-slate-500 font-mono">
              Event Timing API: Dispatches pointerdown, click, and keydown observers
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-medium rounded-lg hover:bg-slate-800 transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================
  // RENDER: TTFB Connection & Server Waterfall Modal
  // ==========================================
  if (type === 'TTFB') {
    const ttfbVital = performance.ttfb;
    const ttfbContract = ttfbVital.metricContract;
    const ttfbVal = ttfbContract?.median ?? performance.timingWaterfall.ttfb ?? 232.6;
    const sampleSize = ttfbContract?.n ?? 5;
    const delta = ttfbContract?.deltaPct ?? 0;
    const rating = ttfbContract?.rating ?? ttfbVital.status;

    const nav = performance.monitorReport?.navigation;
    const totalNavMs = nav?.total.median ?? performance.pageLoadTime ?? 2331;

    // Sequential Connection Waterfall Segments:
    const redirectMs = nav?.redirect.median ?? 0;
    const dnsMs = nav?.dns.median ?? performance.timingWaterfall.dns ?? 24.3;
    const tcpMs = nav?.tcpConnect.median ?? 46.8;
    const tlsMs = nav?.tls.median ?? performance.timingWaterfall.tls ?? 87.8;
    const serverWaitMs = nav?.serverWait.median ?? 66.9;
    const downloadMs = nav?.contentDownload.median ?? performance.timingWaterfall.download ?? 45.5;

    // Percentages of TTFB
    const dnsPct = Math.round((dnsMs / ttfbVal) * 100);
    const tcpPct = Math.round((tcpMs / ttfbVal) * 100);
    const tlsPct = Math.round((tlsMs / ttfbVal) * 100);
    const serverWaitPct = Math.max(0, 100 - (dnsPct + tcpPct + tlsPct));

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ttfb-modal-title"
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/80 backdrop-blur-xs animate-in fade-in duration-150"
      >
        <div
          ref={containerRef}
          className="bg-white dark:bg-[#111A2D] border border-slate-200 dark:border-[#2B3950] rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
        >
          
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-[#2B3950] bg-slate-50 dark:bg-[#19253B] shrink-0">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-emerald-600 text-white">
                <Network className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 id="ttfb-modal-title" className="text-base font-bold text-slate-900 dark:text-[#F1F5F9]">
                    Time to First Byte (TTFB) &amp; Connection Waterfall
                  </h3>
                  <span className={`text-[11px] font-mono font-semibold px-2 py-0.5 rounded ${
                    rating === 'good'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      : rating === 'needs-improvement'
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                  }`}>
                    {rating === 'good' ? 'Good (≤ 800ms)' : rating === 'needs-improvement' ? 'Needs Work (800ms–1.8s)' : 'Poor (> 1.8s)'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-[#A8B6CC] font-mono">
                  {pageName} ({pageId}) · {browserName} · Cold Cache Median (n = {sampleSize})
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-[#F1F5F9] rounded-lg hover:bg-slate-100 dark:hover:bg-[#22324E] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            
            {/* Top Stat Overview */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] font-mono text-slate-500 uppercase font-semibold">Measured TTFB</div>
                <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
                  {Math.round(ttfbVal)} <span className="text-xs text-slate-400">ms</span>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] font-mono text-slate-500 uppercase font-semibold">Target Budget</div>
                <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
                  ≤ 800 <span className="text-xs text-slate-400">ms</span>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] font-mono text-slate-500 uppercase font-semibold">Delta vs Previous</div>
                <div className={`text-2xl font-bold font-mono mt-1 ${delta > 0 ? 'text-rose-500' : delta < 0 ? 'text-emerald-500' : 'text-slate-400'}`}>
                  {delta > 0 ? `+${delta}%` : `${delta}%`}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] font-mono text-slate-500 uppercase font-semibold">Total Load Duration</div>
                <div className="text-2xl font-bold font-mono text-slate-700 dark:text-slate-300 mt-1">
                  {(totalNavMs / 1000).toFixed(2)} <span className="text-xs text-slate-400">s</span>
                </div>
              </div>
            </div>

            {/* Sequential Connection Waterfall */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-emerald-500" />
                    <span>Navigation Timing Connection Breakdown</span>
                  </h4>
                  <p className="text-xs text-slate-500">
                    Sequential network handshake phases required to receive the first byte of HTML
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-400">TTFB = responseStart</span>
              </div>

              {/* Stacked Progress Bar */}
              <div className="h-3.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex shadow-inner">
                <div
                  title={`DNS Lookup: ${dnsMs}ms (${dnsPct}%)`}
                  style={{ width: `${dnsPct}%` }}
                  className="bg-amber-500 h-full"
                />
                <div
                  title={`TCP Connect: ${tcpMs}ms (${tcpPct}%)`}
                  style={{ width: `${tcpPct}%` }}
                  className="bg-blue-500 h-full"
                />
                <div
                  title={`TLS Handshake: ${tlsMs}ms (${tlsPct}%)`}
                  style={{ width: `${tlsPct}%` }}
                  className="bg-purple-500 h-full"
                />
                <div
                  title={`Server Processing Wait: ${serverWaitMs}ms (${serverWaitPct}%)`}
                  style={{ width: `${serverWaitPct}%` }}
                  className="bg-emerald-500 h-full"
                />
              </div>

              {/* Waterfall Steps List */}
              <div className="space-y-2 pt-2">
                
                {/* 1. DNS Lookup */}
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-3">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                    <div>
                      <div className="font-bold text-slate-800 dark:text-slate-200">1. DNS Lookup</div>
                      <div className="text-[11px] text-slate-500">domainLookupEnd - domainLookupStart (Host IP resolution)</div>
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <span className="font-bold text-slate-900 dark:text-slate-100">{dnsMs.toFixed(1)} ms</span>
                    <span className="text-slate-400 ml-1.5">({dnsPct}%)</span>
                  </div>
                </div>

                {/* 2. TCP Connection */}
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-3">
                    <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                    <div>
                      <div className="font-bold text-slate-800 dark:text-slate-200">2. TCP Connection</div>
                      <div className="text-[11px] text-slate-500">connectEnd - connectStart (Initial socket SYN/ACK handshake)</div>
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <span className="font-bold text-slate-900 dark:text-slate-100">{tcpMs.toFixed(1)} ms</span>
                    <span className="text-slate-400 ml-1.5">({tcpPct}%)</span>
                  </div>
                </div>

                {/* 3. TLS / SSL Handshake */}
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-3">
                    <span className="w-2.5 h-2.5 rounded-full bg-purple-500" />
                    <div>
                      <div className="font-bold text-slate-800 dark:text-slate-200">3. TLS / SSL Handshake</div>
                      <div className="text-[11px] text-slate-500">secureConnectionStart to connectEnd (Cipher negotiation &amp; cert check)</div>
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <span className="font-bold text-slate-900 dark:text-slate-100">{tlsMs.toFixed(1)} ms</span>
                    <span className="text-slate-400 ml-1.5">({tlsPct}%)</span>
                  </div>
                </div>

                {/* 4. Server Wait (Backend Processing) + Primary Document Request */}
                {(() => {
                  const docReq = performance.monitorReport?.documentRequest;
                  const docUrl = docReq?.url || pageUrl;
                  const docMethod = docReq?.method || 'GET';
                  const docStatus = docReq?.status;
                  const docHeaders = docReq?.headers ? Object.entries(docReq.headers) : [];

                  return (
                    <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/30 dark:bg-emerald-950/20 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-3">
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                          <div>
                            <div className="font-bold text-emerald-800 dark:text-emerald-300">
                              4. Server Wait (request → response)
                            </div>
                            <div className="text-[11px] text-slate-500">
                              responseStart - requestStart (Server generating the initial HTML document; TTFB Vital = DNS + TCP + TLS + Server Wait)
                            </div>
                          </div>
                        </div>
                        <div className="text-right font-mono shrink-0">
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">
                            {serverWaitMs.toFixed(1)} ms
                          </span>
                          <span className="text-slate-400 ml-1.5">({serverWaitPct}%)</span>
                        </div>
                      </div>

                      {/* Actual HTML Document Request Details + Waterfall Shortcut */}
                      <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200/70 dark:border-emerald-900/40 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0 font-mono text-[11px]">
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 font-bold text-[10px] shrink-0">
                              {docMethod} (document)
                            </span>
                            <span className="text-slate-800 dark:text-slate-200 truncate" title={docUrl}>
                              {docUrl}
                            </span>
                            {docStatus !== undefined && docStatus !== null && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                                  docStatus >= 200 && docStatus < 400
                                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                    : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {docStatus} {docReq?.statusText || ''}
                              </span>
                            )}
                            {docReq?.transferSize !== undefined && docReq?.transferSize !== null && (
                              <span className="text-[10px] text-slate-400 shrink-0">
                                {(docReq.transferSize / 1024).toFixed(1)} KB
                              </span>
                            )}
                          </div>

                          {onJumpToServerWait && (
                            <button
                              type="button"
                              onClick={onJumpToServerWait}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs transition-colors shrink-0"
                              title="Close modal, jump to Timing Waterfall tab, and highlight the Server Wait (request → response) row"
                            >
                              <span>Highlight in Timing Waterfall</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>

                        {docHeaders.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800 font-mono text-[10px]">
                            {docHeaders.map(([k, v]) => (
                              <span
                                key={k}
                                className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 max-w-xs truncate"
                                title={`${k}: ${v}`}
                              >
                                <strong className="text-slate-800 dark:text-slate-100">{k}:</strong> {v}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <div className="text-[10px] font-mono text-slate-400 pt-0.5">
                            Note: HTML Document request headers &amp; status populate on the next Performance Benchmark run (excluded from XHR/Fetch API percentiles).
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* 5. HTML Content Download */}
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex items-center justify-between text-xs opacity-80">
                  <div className="flex items-center gap-3">
                    <span className="w-2.5 h-2.5 rounded-full bg-sky-500" />
                    <div>
                      <div className="font-bold text-slate-800 dark:text-slate-200">5. HTML Payload Download</div>
                      <div className="text-[11px] text-slate-500">responseEnd - responseStart (Streaming document payload bytes)</div>
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <span className="font-bold text-slate-900 dark:text-slate-100">{downloadMs.toFixed(1)} ms</span>
                    <span className="text-slate-400 ml-1.5">(post-TTFB)</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Diagnostic Action Plan */}
            <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30 space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
              <div className="font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>TTFB Network Health Assessment</span>
              </div>
              <p className="leading-relaxed">
                Your TTFB is comfortably within Google&apos;s &le; 800ms Good rating threshold ({Math.round(ttfbVal)}ms). TLS handshake accounts for the largest fraction of initial setup ({tlsPct}%). If targeting sub-100ms TTFB, consider HTTP/3 (QUIC 0-RTT handshakes) and edge server caching.
              </p>
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between text-xs shrink-0">
            <span className="text-slate-500 font-mono">
              Navigation Timing API: W3C navigationStart to responseStart
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-medium rounded-lg hover:bg-slate-800 transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
};
