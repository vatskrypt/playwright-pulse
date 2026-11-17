import type { MonitorBrowserPageReport } from '../../types/monitor';
import { THRESHOLDS } from '../thresholds';
import type { Insight } from '../types';

function shortName(url: string): string {
  try {
    const u = new URL(url, 'https://example.com');
    const parts = u.pathname.split('/').filter(Boolean);
    return parts[parts.length - 1] || u.hostname;
  } catch {
    const parts = url.split('/').filter(Boolean);
    return parts[parts.length - 1] || url;
  }
}

export function filterMeaningfulFixFirst<T extends { impactMs?: number; potentialSavingsMs?: number }>(items: T[]): T[] {
  return items.filter((item) => {
    const impact = item.impactMs ?? item.potentialSavingsMs ?? 0;
    return impact >= THRESHOLDS.FIX_FIRST_MIN_IMPACT_MS;
  });
}

export function waterfallRules(report: MonitorBrowserPageReport): Insight[] {
  const insights: Insight[] = [];
  const footprint = report.footprint;
  if (!footprint || footprint.status === 'unavailable' || footprint.status === 'not_measured') {
    return insights;
  }

  const confidence = report.runCount < THRESHOLDS.LOW_CONFIDENCE_N ? 'low' : 'high';
  const waterfall = footprint.resourceWaterfall ?? [];
  const blocking = waterfall.filter((r) => r.renderBlockingCandidate);

  // Render-blocking count >= 8
  if (blocking.length >= THRESHOLDS.RENDER_BLOCKING_WARN_COUNT) {
    const slowest = [...blocking].sort((a, b) => b.durationMs - a.durationMs)[0];
    const blockingSumMs = blocking.reduce((sum, r) => sum + r.durationMs, 0);
    insights.push({
      id: 'waterfall-render-blocking-high',
      section: 'waterfall',
      severity: 'warning',
      title: `${blocking.length} render-blocking resources on critical path`,
      evidence: `${blocking.length} render-blocking resources (sum of durations ${Math.round(blockingSumMs)}ms, not wall-clock); slowest: ${shortName(slowest.url)} (${Math.round(slowest.durationMs)}ms).`,
      why: 'The browser cannot paint content until all render-blocking stylesheets and synchronous scripts finish downloading and parsing.',
      fix: [
        'Bundle small CSS files to reduce round-trips.',
        'Inline critical above-the-fold CSS and load the rest with media="print" onload or preload.',
        'Use font-display: swap and preload the primary web font.',
      ],
      impactMs: Math.round(slowest.durationMs),
      confidence,
      plainTitle: `${blocking.length} files must finish loading before the page can draw anything`,
      plainWhy: 'Visitors see a blank screen longer because the browser has to wait for all of these files before showing the first text or image.',
    });
  }

  // >= 3 render-blocking CSS files each under 20KB
  const smallBlockingCss = blocking.filter(
    (r) =>
      r.resourceType === 'stylesheet' &&
      r.transferSizeBytes !== null &&
      r.transferSizeBytes < THRESHOLDS.SMALL_BLOCKING_CSS_MAX_BYTES
  );
  if (smallBlockingCss.length >= THRESHOLDS.SMALL_BLOCKING_CSS_MIN_COUNT) {
    const names = smallBlockingCss.map((r) => shortName(r.url)).slice(0, 6).join(', ');
    const totalMs = smallBlockingCss.reduce((sum, r) => sum + r.durationMs, 0);
    insights.push({
      id: 'waterfall-small-blocking-css',
      section: 'waterfall',
      severity: 'warning',
      title: `Bundle ${smallBlockingCss.length} small render-blocking CSS files`,
      evidence: `${smallBlockingCss.length} blocking stylesheets < 20KB: ${names}${smallBlockingCss.length > 6 ? '…' : ''}.`,
      why: 'Multiple small blocking CSS files each incur network latency and parser stalls before first paint.',
      fix: [
        `Concatenate/bundle these ${smallBlockingCss.length} small CSS files into a single stylesheet or inline critical rules.`,
      ],
      impactMs: Math.round(totalMs * 0.4),
      confidence,
    });
  }

  // >= 2 blocking web fonts
  const blockingFonts = blocking.filter((r) => r.resourceType === 'font');
  if (blockingFonts.length >= THRESHOLDS.BLOCKING_FONTS_MIN_COUNT) {
    const maxFontMs = Math.max(...blockingFonts.map((f) => f.durationMs));
    insights.push({
      id: 'waterfall-blocking-fonts',
      section: 'waterfall',
      severity: 'info',
      title: `${blockingFonts.length} blocking web fonts detected`,
      evidence: `${blockingFonts.length} font files are on the render-blocking path (${blockingFonts.map((f) => shortName(f.url)).slice(0, 3).join(', ')}).`,
      why: 'Multiple blocking font weights/families delay text rendering (FOIT) and compete for early bandwidth.',
      fix: [
        'Consolidate to a single variable font or fewer font families/weights.',
        'Ensure font-display: swap is set and preload only the primary above-the-fold font.',
      ],
      impactMs: Math.round(maxFontMs * 0.5),
      confidence,
    });
  }

  // Large (> 25KB) or slow blocking (> 300ms on critical path) JS
  const largeOrSlowScripts = waterfall.filter(
    (r) =>
      r.resourceType === 'script' &&
      ((r.transferSizeBytes !== null && r.transferSizeBytes > THRESHOLDS.LARGE_JS_BYTES) ||
        (r.renderBlockingCandidate && r.durationMs > THRESHOLDS.SLOW_JS_MS))
  );
  if (largeOrSlowScripts.length > 0) {
    const worst = [...largeOrSlowScripts].sort(
      (a, b) => b.durationMs - a.durationMs || (b.transferSizeBytes ?? 0) - (a.transferSizeBytes ?? 0)
    )[0];
    const kb = worst.transferSizeBytes !== null ? `${(worst.transferSizeBytes / 1024).toFixed(1)}KB` : 'unknown size';
    const isLarge = worst.transferSizeBytes !== null && worst.transferSizeBytes > THRESHOLDS.LARGE_JS_BYTES;
    const reasonText = isLarge ? 'exceeds 25KB' : 'is render-blocking and > 300ms';
    insights.push({
      id: 'waterfall-large-slow-js',
      section: 'waterfall',
      severity: 'warning',
      title: `Large or slow script: ${shortName(worst.url)}`,
      evidence: `${shortName(worst.url)} (${kb}, ${Math.round(worst.durationMs)}ms) ${reasonText} (${largeOrSlowScripts.length} script(s) > 25KB or blocking > 300ms).`,
      why: 'Large or render-blocking JavaScript bundles take longer to download, parse, and compile on the main thread, hurting FCP, LCP, and INP.',
      fix: [
        'Split large bundles into route-level or feature-level chunks and lazy-load non-critical code.',
        'For i18n bundles, load only the active locale instead of shipping all locales.',
      ],
      impactMs: Math.round(worst.durationMs * 0.5),
      confidence,
    });
  }

  // Script request contention: >= 5 non-blocking scripts < 25KB with durations within ~15% of max
  const smallAsyncScripts = waterfall.filter(
    (r) =>
      r.resourceType === 'script' &&
      !r.renderBlockingCandidate &&
      r.transferSizeBytes !== null &&
      r.transferSizeBytes < THRESHOLDS.LARGE_JS_BYTES &&
      r.durationMs > 0
  );
  if (smallAsyncScripts.length >= THRESHOLDS.CONTENTION_MIN_SCRIPTS) {
    const sorted = [...smallAsyncScripts].sort((a, b) => a.durationMs - b.durationMs);
    let bestCluster: typeof sorted = [];
    for (let i = 0; i < sorted.length; i++) {
      let j = i;
      while (
        j + 1 < sorted.length &&
        (sorted[j + 1].durationMs - sorted[i].durationMs) / sorted[j + 1].durationMs <=
          THRESHOLDS.CONTENTION_MAX_SPREAD_RATIO
      ) {
        j++;
      }
      if (j - i + 1 > bestCluster.length) {
        bestCluster = sorted.slice(i, j + 1);
      }
    }

    if (bestCluster.length >= THRESHOLDS.CONTENTION_MIN_SCRIPTS) {
      const minD = bestCluster[0].durationMs;
      const maxD = bestCluster[bestCluster.length - 1].durationMs;
      const totalKb = bestCluster.reduce((s, r) => s + (r.transferSizeBytes ?? 0), 0) / 1024;
      const names = bestCluster.map((r) => shortName(r.url)).slice(0, 6).join(', ');
      insights.push({
        id: 'waterfall-script-contention',
        section: 'waterfall',
        severity: 'warning',
        title: `Script request contention (${bestCluster.length} small scripts queued)`,
        evidence: `${bestCluster.length} non-blocking scripts < 25KB (${totalKb.toFixed(1)}KB total: ${names}${bestCluster.length > 6 ? '…' : ''}) finished in a tight ${Math.round(minD)}–${Math.round(maxD)}ms window.`,
        why: 'Near-identical durations across many small async scripts indicate they are queuing behind each other or a busy main thread/connection rather than being individually slow.',
        fix: [
          'Bundle small scripts into one or two files to reduce request overhead.',
          'Use defer consistently and load non-critical scripts on idle or interaction.',
          'Verify HTTP/2 or HTTP/3 multiplexing is active.',
        ],
        impactMs: Math.max(20, Math.round(maxD - minD)),
        confidence,
      });
    }
  }

  // Total requests > 40
  const reqCount =
    footprint.requests?.status === 'measured' && typeof footprint.requests.median === 'number'
      ? footprint.requests.median
      : waterfall.length;
  if (reqCount > THRESHOLDS.TOTAL_REQUESTS_INFO_COUNT) {
    insights.push({
      id: 'waterfall-high-request-count',
      section: 'waterfall',
      severity: 'info',
      title: `High request count (${Math.round(reqCount)} requests)`,
      evidence: `Page made ${Math.round(reqCount)} requests (threshold ${THRESHOLDS.TOTAL_REQUESTS_INFO_COUNT}).`,
      why: 'Many small requests increase connection contention, queueing, and browser scheduling overhead.',
      fix: [
        'Bundle small assets or sprite/inline tiny icons.',
        'Verify HTTP/2 or HTTP/3 multiplexing is active so requests are not serialized.',
      ],
      confidence,
    });
  }

  return insights;
}
