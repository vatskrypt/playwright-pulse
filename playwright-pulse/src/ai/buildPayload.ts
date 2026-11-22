import { VITAL_BUDGETS, type Insight, type VitalKey } from '../insights';
import type {
  Mode,
  MonitorBrowser,
  MonitorBrowserPageReport,
  MonitorHistoryPoint,
} from '../types/monitor';

export interface AiPayload {
  page: {
    id: string;
    name: string;
    path?: string;
    mode: Mode;
    browser: MonitorBrowser;
  };
  dataQuality: {
    batchRuns: number;
    historyRuns: number;
    isPartial: boolean;
    partialBrowserView: boolean;
    unmeasuredMetrics: string[];
  };
  chronicFailures: Record<string, { overBudgetCount: number; windowSize: number }>;
  profile: {
    browser: MonitorBrowser;
    throttled: boolean;
    cpuSlowdownMultiplier?: number;
  };
  vitals: Record<
    string,
    {
      value: number | null;
      budget: number;
      unit: string;
      status: string;
      n: number;
      recentRuns?: number[];
    }
  >;
  navigation: Array<{ phase: string; ms: number; pct: number | null }>;
  resources: {
    totalRequests: number | null;
    totalKb: number | null;
    renderBlockingCount: number;
    criticalPathElapsedMs: number;
    blockingDurationSumMs: number;
    criticalPathLabel: string;
    topSlowest: Array<{
      name: string;
      type: string;
      sizeKb: number | null;
      durationMs: number;
      blocking: boolean;
    }>;
  };
  loaf: Array<{
    durationMs: number;
    blockingMs: number;
    layoutMs: number;
    source: string;
  }>;
  issues: {
    missingElementsCount: number;
    missingElementsSample: string[];
    runtimeErrorsCount: number;
    runtimeErrorsSample: string[];
    a11yViolationsCount: number;
    a11yViolationsSample: string[];
  };
  insights: Array<{
    id: string;
    severity: string;
    title: string;
    evidence: string;
    plainTitle?: string;
    plainWhy?: string;
  }>;
  projectContext?: string;
}

const MAX_PAYLOAD_CHARS = 14_000;

function sanitizePath(rawUrl: string): string {
  try {
    const u = new URL(rawUrl, 'https://example.com');
    return u.pathname || '/';
  } catch {
    return rawUrl.split('?')[0].split('#')[0] || '/';
  }
}

function sanitizeResourceName(rawUrl: string): string {
  try {
    const u = new URL(rawUrl, 'https://example.com');
    const parts = u.pathname.split('/').filter(Boolean);
    return parts[parts.length - 1] || u.hostname;
  } catch {
    const clean = rawUrl.split('?')[0].split('#')[0];
    const parts = clean.split('/').filter(Boolean);
    return parts[parts.length - 1] || 'resource';
  }
}

export interface BuildPayloadInput {
  pageId: string;
  pageName: string;
  pageUrl?: string;
  mode: Mode;
  browser: MonitorBrowser;
  report: MonitorBrowserPageReport;
  history?: MonitorHistoryPoint[];
  insights: Insight[];
  partialBrowserView?: boolean;
  projectContext?: string;
}

export function buildAiPayload(input: BuildPayloadInput): AiPayload {
  const { pageId, pageName, pageUrl, mode, browser, report, history, insights, partialBrowserView, projectContext } =
    input;

  const unmeasuredMetrics: string[] = [];
  const vitals: AiPayload['vitals'] = {};
  const keys: VitalKey[] = ['lcp', 'inp', 'cls', 'fcp', 'ttfb'];

  const sortedHistory = [...(history ?? [])]
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
    .slice(-6);

  const chronicFailures: AiPayload['chronicFailures'] = {};
  for (const key of keys) {
    const budget = VITAL_BUDGETS[key];
    const vals = sortedHistory
      .map((h) => h.metrics?.[key])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (vals.length > 0) {
      chronicFailures[key] = {
        overBudgetCount: vals.filter((v) => v > budget.goodMs).length,
        windowSize: vals.length,
      };
    }
  }

  for (const key of keys) {
    const metric = report.vitals?.[key];
    const budget = VITAL_BUDGETS[key];
    if (!metric || metric.status !== 'measured') {
      unmeasuredMetrics.push(key);
    }
    const recentRuns = sortedHistory
      .map((h) => h.metrics?.[key])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

    vitals[key] = {
      value: metric?.status === 'measured' ? metric.median : null,
      budget: budget.goodMs,
      unit: budget.unit,
      status: metric?.status ?? 'unavailable',
      n: metric?.n ?? report.runCount,
      ...(recentRuns.length > 0 ? { recentRuns } : {}),
    };
  }

  const nav = report.navigation;
  const navEntries: Array<[string, typeof nav.dns, typeof nav.dnsPct]> = nav
    ? [
        ['prefetchQueue', nav.prefetchQueue, nav.prefetchQueuePct],
        ['redirect', nav.redirect, nav.redirectPct],
        ['dns', nav.dns, nav.dnsPct],
        ['tcpConnect', nav.tcpConnect, nav.tcpConnectPct],
        ['tls', nav.tls, nav.tlsPct],
        ['serverWait', nav.serverWait, nav.serverWaitPct],
        ['contentDownload', nav.contentDownload, nav.contentDownloadPct],
        ['domProcessing', nav.domProcessing, nav.domProcessingPct],
        ['loadEvent', nav.loadEvent, nav.loadEventPct],
      ]
    : [];

  const navigation = navEntries
    .filter(([, m]) => m?.status === 'measured' && typeof m.median === 'number')
    .map(([phase, m, pct]) => ({
      phase,
      ms: Math.round((m.median as number) * 10) / 10,
      pct: pct?.status === 'measured' && typeof pct.median === 'number' ? Math.round(pct.median * 10) / 10 : null,
    }));

  const waterfall = report.footprint?.resourceWaterfall ?? [];
  const blocking = waterfall.filter((r) => r.renderBlockingCandidate);
  const criticalPathElapsedMs = Math.round(
    blocking.reduce((max, r) => Math.max(max, r.startOffsetMs + r.durationMs), 0)
  );
  const blockingDurationSumMs = Math.round(
    blocking.reduce((sum, r) => sum + r.durationMs, 0)
  );

  const topSlowest = [...waterfall]
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, 10)
    .map((r) => ({
      name: sanitizeResourceName(r.url),
      type: r.resourceType,
      sizeKb: r.transferSizeBytes !== null ? Math.round((r.transferSizeBytes / 1024) * 10) / 10 : null,
      durationMs: Math.round(r.durationMs),
      blocking: r.renderBlockingCandidate,
    }));

  const loafFrames = (report.footprint?.mainThreadDiagnostics?.loafFrames ?? [])
    .slice(0, 5)
    .map((f) => {
      const topScript = [...(f.scripts ?? [])].sort((a, b) => b.duration - a.duration)[0];
      const layoutMs = (f.scripts ?? []).reduce((s, sc) => s + (sc.forcedStyleAndLayoutDuration ?? 0), 0);
      const source = topScript
        ? `${topScript.sourceFunctionName || topScript.invoker || 'script'} (${sanitizeResourceName(topScript.sourceUrl || 'inline')})`
        : 'unknown';
      return {
        durationMs: Math.round(f.duration),
        blockingMs: Math.round(f.blockingDuration),
        layoutMs: Math.round(layoutMs),
        source,
      };
    });

  const missing = report.elements?.missing ?? [];
  const errors = report.runtime?.errors ?? [];
  const violations = report.accessibility?.violations ?? [];

  const payload: AiPayload = {
    page: {
      id: pageId,
      name: pageName,
      ...(mode === 'public' && pageUrl ? { path: sanitizePath(pageUrl) } : {}),
      mode,
      browser,
    },
    dataQuality: {
      batchRuns: report.runCount ?? 0,
      historyRuns: history?.length ?? 0,
      isPartial: Boolean(partialBrowserView),
      partialBrowserView: Boolean(partialBrowserView),
      unmeasuredMetrics,
    },
    chronicFailures,
    profile: {
      browser,
      throttled: Boolean(report.throttling?.applied),
      ...(report.throttling?.cpuSlowdownMultiplier
        ? { cpuSlowdownMultiplier: report.throttling.cpuSlowdownMultiplier }
        : {}),
    },
    vitals,
    navigation,
    resources: {
      totalRequests:
        report.footprint?.requests?.status === 'measured' ? report.footprint.requests.median : waterfall.length,
      totalKb:
        report.footprint?.weight?.status === 'measured' && typeof report.footprint.weight.median === 'number'
          ? Math.round((report.footprint.weight.median / 1024) * 10) / 10
          : null,
      renderBlockingCount: blocking.length,
      criticalPathElapsedMs,
      blockingDurationSumMs,
      criticalPathLabel: 'blockingDurationSumMs is the sum of render-blocking durations, not elapsed time',
      topSlowest,
    },
    loaf: loafFrames,
    issues: {
      missingElementsCount: missing.length,
      missingElementsSample: missing.slice(0, 3),
      runtimeErrorsCount: errors.reduce((s, e) => s + (e.count || 1), 0),
      runtimeErrorsSample: errors.slice(0, 3).map((e) => `${e.type}: ${e.message.slice(0, 120)}`),
      a11yViolationsCount: violations.length,
      a11yViolationsSample: violations
        .slice(0, 3)
        .map((v) => `${v.id} (${v.impact})${v.selectors?.[0] ? ` at ${v.selectors[0]}` : ''}`),
    },
    insights: insights.map((i) => ({
      id: i.id,
      severity: i.severity,
      title: i.title,
      evidence: i.evidence,
      ...(i.plainTitle ? { plainTitle: i.plainTitle } : {}),
      ...(i.plainWhy ? { plainWhy: i.plainWhy } : {}),
    })),
    ...(projectContext ? { projectContext } : {}),
  };

  // Enforce ~4,000 token (~14K char) budget: truncate resources first, then history
  if (JSON.stringify(payload).length > MAX_PAYLOAD_CHARS) {
    payload.resources.topSlowest = payload.resources.topSlowest.slice(0, 3);
  }
  if (JSON.stringify(payload).length > MAX_PAYLOAD_CHARS) {
    for (const key of Object.keys(payload.vitals)) {
      delete payload.vitals[key].recentRuns;
    }
  }

  return payload;
}
