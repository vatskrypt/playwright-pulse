import type { MonitorBrowserPageReport } from '../../types/monitor';
import { THRESHOLDS } from '../thresholds';
import type { Insight, InsightContext } from '../types';

export function metaRules(
  report: MonitorBrowserPageReport,
  _history?: unknown,
  context?: InsightContext
): Insight[] {
  const insights: Insight[] = [];
  const n = report.runCount ?? 0;
  const historyRuns = context?.historyRuns;

  // Sample size n < 5
  if (n > 0 && n < THRESHOLDS.LOW_CONFIDENCE_N) {
    const historyNote = typeof historyRuns === 'number' ? `; ${historyRuns} batch${historyRuns === 1 ? '' : 'es'} of history` : '';
    insights.push({
      id: 'meta-low-sample-size',
      section: 'meta',
      severity: 'info',
      title: `Low sample size (n = ${n}) — results are directional`,
      evidence: `Latest value based on ${n} run${n === 1 ? '' : 's'}${historyNote} (recommended ≥ ${THRESHOLDS.LOW_CONFIDENCE_N} runs per batch).`,
      why: 'Small sample sizes are sensitive to cold-cache variance, OS scheduling, and network jitter.',
      fix: [
        `Increase runs per page to ≥ ${THRESHOLDS.LOW_CONFIDENCE_N} in config/settings.json for higher confidence.`,
      ],
      confidence: 'low',
    });
  }

  // Throttled profile caveat
  if (report.throttling?.applied) {
    insights.push({
      id: 'meta-throttled-profile',
      section: 'meta',
      severity: 'info',
      title: `CPU/network throttled profile (${report.browser})`,
      evidence: `Run used ${report.browser} with throttling applied (${report.throttling.cpuSlowdownMultiplier ?? 4}x CPU). Values are not directly comparable to unthrottled control runs.`,
      why: 'Throttling intentionally slows CPU and network to simulate mid-tier devices; compare only against other runs using the same profile.',
      fix: ['Compare trends within this same browser profile rather than across throttled vs unthrottled tabs.'],
      confidence: 'high',
    });
  }

  // Duration sanity check: blocking duration sum > 2x total navigation
  const totalNavMs =
    report.navigation?.total?.status === 'measured' && typeof report.navigation.total.median === 'number'
      ? report.navigation.total.median
      : null;
  const waterfall = report.footprint?.resourceWaterfall ?? [];
  const blockingSumMs = waterfall
    .filter((r) => r.renderBlockingCandidate)
    .reduce((sum, r) => sum + r.durationMs, 0);
  if (totalNavMs !== null && totalNavMs > 0 && blockingSumMs > totalNavMs * THRESHOLDS.DURATION_SANITY_MULTIPLIER) {
    insights.push({
      id: 'meta-duration-sanity',
      section: 'meta',
      severity: 'info',
      title: 'Render-blocking duration sum exceeds 2× total navigation',
      evidence: `Sum of render-blocking resource durations is ${Math.round(blockingSumMs)}ms vs ${Math.round(totalNavMs)}ms total navigation (parallel requests overlap, so this sum is not wall-clock time).`,
      why: 'Summing individual request durations double-counts parallel downloads; use elapsed critical-path time for wall-clock impact.',
      fix: ['Use elapsed critical-path time rather than summed request durations when estimating savings.'],
      confidence: 'high',
    });
  }

  // Consistency check: page card shows 0% elements while passed === total (> 0)
  const total = report.elements?.total ?? 0;
  const passed = report.elements?.passed ?? 0;
  if (
    total > 0 &&
    passed === total &&
    context?.displayedElementPassPct === 0
  ) {
    insights.push({
      id: 'meta-element-pct-mismatch',
      section: 'meta',
      severity: 'info',
      title: 'Element pass-rate display mismatch (0% vs all passed)',
      evidence: `Page card displays 0% elements while ${passed}/${total} elements passed.`,
      why: 'This indicates a UI calculation or baseline-mapping bug rather than an actual missing-element failure.',
      fix: [
        'Check how element pass percentage is computed in the page card adapter.',
      ],
      confidence: 'high',
    });
  }

  // Filter caveat: UI filtered to a single browser while other browsers have data
  if (
    context?.activeBrowser &&
    context?.availableBrowsers &&
    context.availableBrowsers.length > 1
  ) {
    const others = context.availableBrowsers.filter((b) => b !== context.activeBrowser);
    insights.push({
      id: 'meta-single-browser-filter',
      section: 'meta',
      severity: 'info',
      title: `Filtered to ${context.activeBrowser} — view is partial`,
      evidence: `Showing ${context.activeBrowser} only; data is also available for ${others.join(', ')}.`,
      why: 'Single-browser insights may miss engine-specific regressions or capabilities in other browsers.',
      fix: [
        'Switch browser tabs to compare cross-browser behavior.',
      ],
      confidence: 'high',
    });
  }

  return insights;
}
