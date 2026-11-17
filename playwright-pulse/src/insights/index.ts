import type {
  Mode,
  MonitorBrowser,
  MonitorBrowserPageReport,
  MonitorHistoryPoint,
  MonitorHistoryReport,
  MonitorPageReport,
} from '../types/monitor';
import { issuesRules } from './rules/issues';
import { loafRules } from './rules/loaf';
import { metaRules } from './rules/meta';
import { navigationRules } from './rules/navigation';
import { vitalsRules } from './rules/vitals';
import { waterfallRules } from './rules/waterfall';
import type { Insight, InsightContext, InsightRule, Severity } from './types';

export * from './types';
export * from './thresholds';
export { filterMeaningfulFixFirst } from './rules/waterfall';

const SEVERITY_ORDER: Record<Severity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

const ALL_RULES: InsightRule[] = [
  vitalsRules,
  navigationRules,
  waterfallRules,
  loafRules,
  issuesRules,
  metaRules,
];

export function getInsights(
  report: MonitorBrowserPageReport | null | undefined,
  history?: MonitorHistoryPoint[],
  context?: InsightContext,
  extraRules: InsightRule[] = []
): Insight[] {
  if (!report) return [];

  const collected: Insight[] = [];
  const rules = extraRules.length > 0 ? [...ALL_RULES, ...extraRules] : ALL_RULES;

  for (const rule of rules) {
    try {
      const result = rule(report, history, context);
      if (!result) continue;
      if (Array.isArray(result)) {
        for (const item of result) {
          if (item) collected.push(item);
        }
      } else {
        collected.push(result);
      }
    } catch (err) {
      if (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production') {
        console.warn('[insights] Rule failed and was skipped:', err);
      }
    }
  }

  // Dedupe by id (keep first occurrence)
  const seen = new Set<string>();
  const deduped: Insight[] = [];
  for (const item of collected) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    deduped.push(item);
  }

  // Sort by severity (critical > warning > info), then impactMs descending
  deduped.sort((a, b) => {
    const sevDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return (b.impactMs ?? -1) - (a.impactMs ?? -1);
  });

  return deduped;
}

export interface GetInsightsForPageInput {
  pageReport?: MonitorPageReport | null;
  historyReport?: MonitorHistoryReport | null;
  browser: MonitorBrowser;
  mode: Mode;
  /** Pass the UI's active browser filter (undefined when 'all') */
  activeBrowserFilter?: MonitorBrowser;
}

export function getInsightsForPage(input: GetInsightsForPageInput): {
  insights: Insight[];
  browserReport: MonitorBrowserPageReport | null;
  historyPoints: MonitorHistoryPoint[];
  availableBrowsers: MonitorBrowser[];
} {
  const { pageReport, historyReport, browser, mode, activeBrowserFilter } = input;
  const browserMap = pageReport?.variants?.[mode]?.browsers ?? pageReport?.browsers ?? {};
  const browserReport = browserMap[browser] ?? null;
  const availableBrowsers = Object.keys(browserMap) as MonitorBrowser[];
  const historyPoints = (historyReport?.points ?? []).filter(
    (pt) => pt.browser === browser && (!pt.mode || pt.mode === mode)
  );

  if (!browserReport) {
    return { insights: [], browserReport: null, historyPoints, availableBrowsers };
  }

  const insights = getInsights(browserReport, historyPoints, {
    activeBrowser: activeBrowserFilter,
    availableBrowsers,
    historyRuns: historyPoints.length,
  });

  return { insights, browserReport, historyPoints, availableBrowsers };
}
