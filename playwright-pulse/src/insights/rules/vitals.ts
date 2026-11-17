import type { MonitorBrowserPageReport, MonitorHistoryPoint } from '../../types/monitor';
import { humanizeMs } from '../plain';
import { THRESHOLDS, VITAL_BUDGETS, type VitalKey } from '../thresholds';
import type { Insight, InsightContext } from '../types';

function formatVital(key: VitalKey, val: number): string {
  if (key === 'cls') return val.toFixed(3);
  if (val >= 1000) return `${(val / 1000).toFixed(2)}s`;
  return `${Math.round(val)}ms`;
}

function isMeasured(metric?: { status?: string; median: number | null } | null): metric is { status: 'measured'; median: number; n: number } {
  return Boolean(metric && metric.status === 'measured' && typeof metric.median === 'number' && Number.isFinite(metric.median));
}

function getWorstLoafEntry(report: MonitorBrowserPageReport) {
  const frames = report.footprint?.mainThreadDiagnostics?.loafFrames;
  if (!frames || frames.length === 0) return null;
  const sorted = [...frames].sort((a, b) => {
    if (b.blockingDuration !== a.blockingDuration) return b.blockingDuration - a.blockingDuration;
    return b.duration - a.duration;
  });
  const worst = sorted[0];
  if (!worst) return null;
  const topScript = [...(worst.scripts ?? [])].sort((a, b) => b.duration - a.duration)[0];
  return { frame: worst, script: topScript };
}

export function vitalsRules(
  report: MonitorBrowserPageReport,
  history?: MonitorHistoryPoint[],
  context?: InsightContext
): Insight[] {
  const insights: Insight[] = [];
  const vitals = report.vitals;
  if (!vitals) return insights;

  const keys: VitalKey[] = ['lcp', 'inp', 'cls', 'fcp', 'ttfb'];

  for (const key of keys) {
    const metric = vitals[key];
    if (!isMeasured(metric)) continue;

    const budget = VITAL_BUDGETS[key];
    const value = metric.median;
    const confidence = (metric.n ?? report.runCount) < THRESHOLDS.LOW_CONFIDENCE_N ? 'low' : 'high';
    const ratio = value / budget.goodMs;

    if (value > budget.goodMs) {
      const overPct = ((value - budget.goodMs) / budget.goodMs) * 100;
      const severity = overPct > THRESHOLDS.VITAL_CRITICAL_OVER_PCT ? 'critical' : 'warning';
      const impactMs = key === 'cls' ? undefined : Math.round(value - budget.goodMs);

      if (key === 'inp') {
        const worstLoaf = getWorstLoafEntry(report);
        const scriptLabel = worstLoaf?.script
          ? `${worstLoaf.script.sourceFunctionName || worstLoaf.script.invoker || 'script'} in ${worstLoaf.script.sourceUrl || 'inline'}`
          : null;
        const loafEvidence = worstLoaf
          ? ` Worst LoAF: ${Math.round(worstLoaf.frame.duration)}ms (${Math.round(worstLoaf.frame.blockingDuration)}ms blocking)${scriptLabel ? ` from ${scriptLabel}` : ''}.`
          : '';

        insights.push({
          id: 'inp-over-budget',
          section: 'vitals',
          severity,
          title: `INP is over budget (${formatVital('inp', value)} vs ${formatVital('inp', budget.goodMs)})`,
          evidence: `Measured INP ${formatVital('inp', value)} vs ${formatVital('inp', budget.goodMs)} budget (+${overPct.toFixed(1)}%).${loafEvidence}`,
          why: 'High Interaction to Next Paint makes clicks, taps, and typing feel sluggish because the main thread is blocked before the browser can paint the next frame.',
          fix: [
            'Chunk long-running work and yield to the main thread with scheduler.yield() or setTimeout(..., 0).',
            'Virtualize or paginate large lists so fewer DOM nodes are updated per interaction.',
            'Batch DOM reads and writes to avoid forced synchronous layout.',
            'Break up heavy fetch-response handlers (e.g. Response.json().then) into smaller async tasks.',
          ],
          impactMs,
          confidence,
          plainTitle: `The page freezes for ${humanizeMs(value)} when you tap things`,
          plainWhy: 'Visitors feel a noticeable lag after clicking a button or typing because the page is busy running scripts.',
        });
      } else {
        insights.push({
          id: `${key}-over-budget`,
          section: 'vitals',
          severity,
          title: `${budget.label} is over budget (${formatVital(key, value)} vs ${formatVital(key, budget.goodMs)})`,
          evidence: `Measured ${budget.label} ${formatVital(key, value)} vs ${formatVital(key, budget.goodMs)} budget (+${overPct.toFixed(1)}%).`,
          why:
            key === 'lcp'
              ? 'Slow Largest Contentful Paint delays when the primary content becomes visible to users.'
              : key === 'cls'
                ? 'High Cumulative Layout Shift causes visible elements to jump unexpectedly while the page loads.'
                : key === 'fcp'
                  ? 'Slow First Contentful Paint leaves users staring at a blank screen longer.'
                  : 'High Time to First Byte delays every downstream resource and render step.',
          fix:
            key === 'lcp'
              ? ['Preload the LCP resource and prioritize its fetch.', 'Eliminate render-blocking CSS/JS above the fold.', 'Reduce server response time (TTFB).']
              : key === 'cls'
                ? ['Set explicit width/height or aspect-ratio on images and embeds.', 'Reserve space for async banners, charts, and skeleton loaders.']
                : key === 'fcp'
                  ? ['Inline critical CSS and defer non-critical scripts.', 'Reduce TTFB and connection setup latency.']
                  : ['Add edge/CDN caching or optimize backend query latency.', 'Enable HTTP/2 or HTTP/3 and TLS 1.3.'],
          impactMs,
          confidence,
          plainTitle: `The page freezes for ${humanizeMs(value)} when you tap things`,
          plainWhy: 'Visitors feel a noticeable lag after clicking a button or typing because the page is busy running scripts.',
        });
      }
    } else if (ratio >= THRESHOLDS.VITAL_NEAR_BUDGET_RATIO) {
      insights.push({
        id: `${key}-near-budget`,
        section: 'vitals',
        severity: 'info',
        title: `${budget.label} is close to budget (${formatVital(key, value)} vs ${formatVital(key, budget.goodMs)})`,
        evidence: `Measured ${budget.label} ${formatVital(key, value)} (${(ratio * 100).toFixed(0)}% of ${formatVital(key, budget.goodMs)} budget).`,
        why: `Although ${budget.label} still passes, it has less than 20% headroom and could regress over budget on slower devices or minor code additions.`,
        fix: [
          `Monitor ${budget.label} in CI and guard against regressions.`,
          `Trim non-essential work on the critical path to restore headroom.`,
        ],
        impactMs: key === 'cls' ? undefined : Math.round(value * 0.1),
        confidence,
      });
    }
  }

  // FCP ≈ LCP (within 20ms)
  if (isMeasured(vitals.fcp) && isMeasured(vitals.lcp)) {
    const diff = Math.abs(vitals.lcp.median - vitals.fcp.median);
    if (diff <= THRESHOLDS.FCP_LCP_CLOSE_MS) {
      const confidence = (vitals.lcp.n ?? report.runCount) < THRESHOLDS.LOW_CONFIDENCE_N ? 'low' : 'high';
      insights.push({
        id: 'fcp-equals-lcp',
        section: 'vitals',
        severity: 'info',
        title: 'FCP and LCP occur at virtually the same time',
        evidence: `FCP is ${formatVital('fcp', vitals.fcp.median)} and LCP is ${formatVital('lcp', vitals.lcp.median)} (Δ ${Math.round(diff)}ms).`,
        why: 'Nothing meaningful paints before the largest element is ready, which usually indicates a client-rendered shell or render-blocking bundle delaying first paint.',
        fix: [
          'Ship a lightweight above-the-fold HTML/CSS shell so users see immediate visual feedback.',
          'Reduce render-blocking stylesheets and synchronous scripts.',
        ],
        confidence,
      });
    }
  }

  // TTFB near or over budget -> attribute to connection setup vs server wait
  if (isMeasured(vitals.ttfb) && vitals.ttfb.median >= VITAL_BUDGETS.ttfb.goodMs * THRESHOLDS.VITAL_NEAR_BUDGET_RATIO) {
    const nav = report.navigation;
    const tcp = isMeasured(nav?.tcpConnect) ? nav.tcpConnect.median : 0;
    const tls = isMeasured(nav?.tls) ? nav.tls.median : 0;
    const serverWait = isMeasured(nav?.serverWait) ? nav.serverWait.median : 0;
    const connTotal = tcp + tls;

    if (connTotal > 0 || serverWait > 0) {
      const isConnection = connTotal > serverWait;
      const confidence = (vitals.ttfb.n ?? report.runCount) < THRESHOLDS.LOW_CONFIDENCE_N ? 'low' : 'high';
      insights.push({
        id: 'ttfb-attribution',
        section: 'vitals',
        severity: 'info',
        title: isConnection
          ? 'TTFB is dominated by connection setup (TCP + TLS)'
          : 'TTFB is dominated by server wait time',
        evidence: `TCP (${Math.round(tcp)}ms) + TLS (${Math.round(tls)}ms) = ${Math.round(connTotal)}ms vs Server Wait ${Math.round(serverWait)}ms.`,
        why: isConnection
          ? 'Network handshake overhead is larger than backend processing time.'
          : 'The backend took longer to generate the first byte than the network took to connect.',
        fix: isConnection
          ? [
              'Serve traffic over HTTP/2 or HTTP/3 with TLS 1.3.',
              'Use a CDN closer to users and add <link rel="preconnect"> for critical origins.',
            ]
          : [
              'Add response caching (CDN/edge or server-side) for repeat requests.',
              'Profile backend handlers and database queries contributing to server wait.',
            ],
        impactMs: Math.round(isConnection ? connTotal * 0.5 : serverWait * 0.5),
        confidence,
      });
    }
  }

  // Trends & chronic failure (needs >= 3 runs in history)
  const computeMedian = (nums: number[]): number => {
    const s = [...nums].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  };

  if (history && history.length >= THRESHOLDS.TREND_MIN_RUNS) {
    const sortedHistory = [...history].sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );
    const last3 = sortedHistory.slice(-3);
    const prevRuns = sortedHistory.slice(0, -1);
    const lastWindow = sortedHistory.slice(-THRESHOLDS.CHRONIC_FAILURE_WINDOW);

    for (const key of keys) {
      const budget = VITAL_BUDGETS[key];
      const confidence = (vitals[key]?.n ?? report.runCount) < THRESHOLDS.LOW_CONFIDENCE_N ? 'low' : 'high';

      // Chronic failure: >= 4 of last 6 runs over budget
      const windowVals = lastWindow
        .map((p) => p.metrics?.[key])
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      const overCount = windowVals.filter((v) => v > budget.goodMs).length;
      if (windowVals.length >= THRESHOLDS.CHRONIC_FAILURE_MIN_RUNS && overCount >= THRESHOLDS.CHRONIC_FAILURE_MIN_RUNS) {
        const isThrottled = Boolean(report.throttling?.applied);
        const profileLabel = isThrottled
          ? `under ${report.throttling.cpuSlowdownMultiplier ?? 4}x CPU throttling`
          : `on ${report.browser}`;
        const unthrottledVals = (context?.unthrottledHistory ?? [])
          .slice(-THRESHOLDS.CHRONIC_FAILURE_WINDOW)
          .map((p) => p.metrics?.[key])
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        const unthrottledOver = unthrottledVals.filter((v) => v > budget.goodMs).length;
        const hasControl = unthrottledVals.length > 0;
        const controlNote = hasControl
          ? ` Unthrottled control: ${unthrottledOver} of ${unthrottledVals.length} over budget ([${unthrottledVals.map((v) => formatVital(key, v)).join(', ')}]).`
          : '';
        const severity = !isThrottled || !hasControl || unthrottledOver > 0 ? 'critical' : 'warning';

        insights.push({
          id: `${key}-chronic-failure`,
          section: 'vitals',
          severity,
          title: `${budget.label} has been over budget in ${overCount} of ${windowVals.length} recent runs (${profileLabel})`,
          evidence: `Recent ${budget.label} runs ${profileLabel}: [${windowVals.map((v) => formatVital(key, v)).join(', ')}] vs ${formatVital(key, budget.goodMs)} budget.${controlNote}`,
          why: isThrottled
            ? `${budget.label} is consistently failing under simulated slower-phone CPU throttling.`
            : `${budget.label} is consistently failing its budget rather than experiencing a one-off spike.`,
          fix: [
            `Prioritize fixing ${budget.label} — this is a persistent baseline failure.`,
          ],
          confidence,
          plainTitle:
            key === 'inp'
              ? `Taps and clicks have been slow in ${overCount} of the last ${windowVals.length} tests`
              : `This page has been slower than target in ${overCount} of the last ${windowVals.length} tests`,
          plainWhy: isThrottled
            ? 'This test simulates a slower phone; visitors on budget phones will repeatedly feel this delay.'
            : 'This is a recurring slowdown, not a one-off blip.',
        });
      }

      // Strictly increasing last 3 runs
      const vals = last3.map((p) => p.metrics?.[key]);
      if (vals.some((v) => typeof v !== 'number' || !Number.isFinite(v))) continue;
      const [v1, v2, v3] = vals as [number, number, number];
      if (v1 < v2 && v2 < v3) {
        const rawPrev = prevRuns
          .map((p) => p.metrics?.[key])
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        const rawMedian = rawPrev.length > 0 ? computeMedian(rawPrev) : v1;
        const filteredPrev = rawPrev.filter((v) => v <= rawMedian * THRESHOLDS.TREND_OUTLIER_MULTIPLIER);
        const outliersExcluded = rawPrev.length - filteredPrev.length;
        const prevMedian = filteredPrev.length > 0 ? computeMedian(filteredPrev) : rawMedian;
        const pctChange = prevMedian > 0 ? ((v3 - prevMedian) / prevMedian) * 100 : 0;
        const outlierNote = outliersExcluded > 0 ? ` (${outliersExcluded} outlier > 3× median excluded)` : '';

        insights.push({
          id: `${key}-regressing`,
          section: 'vitals',
          severity: 'warning',
          title: `${budget.label} is regressing (+${pctChange.toFixed(1)}% vs prior median)`,
          evidence: `Last 3 runs strictly increased: ${formatVital(key, v1)} → ${formatVital(key, v2)} → ${formatVital(key, v3)} (prior median ${formatVital(key, prevMedian)}${outlierNote}).`,
          why: `Even if ${budget.label} is still within budget, a 3-run upward trend indicates a creeping performance regression.`,
          fix: [
            `Compare recent commits or bundle size changes affecting ${budget.label}.`,
            'Inspect the latest waterfall and main-thread diagnostics for newly added work.',
          ],
          impactMs: key === 'cls' ? undefined : Math.round(v3 - prevMedian),
          confidence,
        });
      }
    }
  }

  return insights;
}
