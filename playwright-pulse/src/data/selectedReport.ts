import type { MonitorAcceptedReport, MonitorBrowser, MonitorDataset, MonitorPageReport, Mode } from '../types/monitor';

export interface SelectedReportRequest {
  pageId: string;
  mode: Mode;
  browser: MonitorBrowser;
  profileFingerprint?: string;
  throttling?: string;
  cacheMode?: 'cold' | 'warm';
  batchId?: string;
  timeRange?: '24h' | '7d' | '30d' | 'all';
}

export type SelectedReport =
  | { kind: 'accepted'; identity: MonitorAcceptedReport['identity']; report: MonitorPageReport }
  | { kind: 'legacy'; report: MonitorPageReport; reason: string }
  | { kind: 'unavailable'; reason: string };

function stable(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(',')}}`;
}

function browserReport(report: MonitorPageReport, request: SelectedReportRequest) {
  return report.variants?.[request.mode]?.browsers?.[request.browser] ?? report.browsers?.[request.browser];
}

function matches(reference: MonitorAcceptedReport['identity'], request: SelectedReportRequest): boolean {
  const rangeMs = request.timeRange && request.timeRange !== 'all' ? ({ '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000 }[request.timeRange]) : undefined;
  const measuredAt = Date.parse(reference.measuredAt);
  return reference.pageId === request.pageId && reference.mode === request.mode && reference.browser === request.browser
    && (request.profileFingerprint === undefined || reference.profileFingerprint === request.profileFingerprint)
    && (request.throttling === undefined || stable(reference.throttling) === stable(request.throttling))
    && (request.cacheMode === undefined || reference.cacheMode === request.cacheMode)
    && (request.batchId === undefined || reference.batchId === request.batchId)
    && (rangeMs === undefined || (Number.isFinite(measuredAt) && Date.now() - measuredAt <= rangeMs));
}

export function resolveSelectedReport(dataset: MonitorDataset, request: SelectedReportRequest): SelectedReport {
  const accepted = dataset.acceptedReports?.[request.pageId];
  if (accepted !== undefined) {
    const candidates = accepted.filter((item) => matches(item.identity, request));
    if (candidates.length === 0) return { kind: 'unavailable', reason: `No accepted report matches ${request.pageId}/${request.mode}/${request.browser}${request.profileFingerprint ? `/${request.profileFingerprint}` : ''}` };
    const selected = [...candidates].sort((a, b) => b.identity.measuredAt.localeCompare(a.identity.measuredAt) || b.identity.batchId.localeCompare(a.identity.batchId))[0];
    if (!browserReport(selected.report, request)) return { kind: 'unavailable', reason: `Accepted report has no ${request.browser} browser data` };
    return { kind: 'accepted', identity: selected.identity, report: selected.report };
  }
  const legacy = dataset.pages[request.pageId];
  if (!legacy) return { kind: 'unavailable', reason: `No report is available for ${request.pageId}` };
  if (!browserReport(legacy, request)) return { kind: 'unavailable', reason: `Legacy report has no ${request.browser} data for ${request.mode}` };
  return { kind: 'legacy', report: legacy, reason: 'Legacy report has incomplete accepted-report provenance' };
}
