import type {
  MonitorBrowser,
  MonitorBrowserPageReport,
  MonitorHistoryPoint,
} from '../types/monitor';

export type Severity = 'critical' | 'warning' | 'info';
export type Section = 'vitals' | 'waterfall' | 'navigation' | 'loaf' | 'issues' | 'meta';

export interface Insight {
  id: string;               // stable, e.g. 'inp-over-budget'
  section: Section;
  severity: Severity;
  title: string;            // short headline
  evidence: string;         // concrete numbers from this run
  why: string;              // what it means, in plain language
  fix: string[];            // concrete, actionable steps
  impactMs?: number;        // estimated gain, used for ranking
  confidence: 'high' | 'low'; // 'low' when sample size n < 5
  plainTitle?: string;      // short non-technical headline
  plainWhy?: string;        // 1-2 sentences on visitor impact, no jargon
}

export interface InsightContext {
  activeBrowser?: MonitorBrowser;
  availableBrowsers?: MonitorBrowser[];
  /** Optional element pass-rate % shown on page card (to detect 0% vs passed===total mismatch) */
  displayedElementPassPct?: number | null;
  /** Number of historical batches available */
  historyRuns?: number;
  /** Optional unthrottled control history for contrast */
  unthrottledHistory?: MonitorHistoryPoint[];
}

export type InsightRule = (
  report: MonitorBrowserPageReport,
  history?: MonitorHistoryPoint[],
  context?: InsightContext
) => Insight | Insight[] | null;
