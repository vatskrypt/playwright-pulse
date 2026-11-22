import type { MonitorAcceptedReport, MonitorBrowserPageReport } from '../types/monitor';

export interface ComparisonMetric { left: number | null; right: number | null; unit: string; difference: number | null; status: 'measured' | 'unavailable' | 'incompatible'; }
export interface ComparisonEntry { identity: MonitorAcceptedReport['identity']; report: MonitorBrowserPageReport; label: string; metrics: Record<string, ComparisonMetric>; }
export interface ComparisonModel { pageId: string; entries: ComparisonEntry[]; reason?: string; }

const metricNames = ['lcp', 'inp', 'cls', 'fcp', 'ttfb'] as const;
function browserReport(item: MonitorAcceptedReport): MonitorBrowserPageReport | undefined {
  return item.report.variants?.[item.identity.mode]?.browsers?.[item.identity.browser] ?? item.report.browsers?.[item.identity.browser];
}
function value(report: MonitorBrowserPageReport, metric: string): { value: number | null; unit: string; status: string } {
  const raw = report.vitals?.[metric as keyof typeof report.vitals] as { median?: number | null; unit?: string; status?: string } | undefined;
  return { value: raw?.status === 'measured' && typeof raw.median === 'number' ? raw.median : null, unit: raw?.unit ?? (metric === 'cls' ? 'score' : 'ms'), status: raw?.status ?? 'unavailable' };
}
export function buildProfileComparison(pageId: string, reports: MonitorAcceptedReport[], leftBatchId?: string, rightBatchId?: string): ComparisonModel {
  const candidates = reports.filter((item) => item.identity.pageId === pageId && browserReport(item));
  if (candidates.length < 2) return { pageId, entries: [], reason: candidates.length === 0 ? 'No accepted reports are available for this page.' : 'At least two accepted reports are required.' };
  const left = candidates.find((item) => item.identity.batchId === leftBatchId) ?? candidates[0];
  const right = candidates.find((item) => item.identity.batchId === rightBatchId && item.identity.batchId !== left.identity.batchId) ?? candidates.find((item) => item.identity.batchId !== left.identity.batchId);
  if (!right) return { pageId, entries: [], reason: 'No distinct accepted report matches the comparison selection.' };
  const make = (item: MonitorAcceptedReport): ComparisonEntry => {
    const report = browserReport(item)!;
    const metrics: Record<string, ComparisonMetric> = {};
    for (const name of metricNames) { const current = value(report, name); metrics[name] = { left: current.value, right: current.value, unit: current.unit, difference: null, status: current.value === null ? 'unavailable' : 'measured' }; }
    return { identity: item.identity, report, label: `${item.identity.browser} · ${item.identity.profileFingerprint}`, metrics };
  };
  const entries = [make(left), make(right)];
  for (const name of metricNames) {
    const a = value(entries[0].report, name); const b = value(entries[1].report, name);
    const status = a.value === null || b.value === null ? 'unavailable' : a.unit !== b.unit ? 'incompatible' : 'measured';
    entries[0].metrics[name] = { left: a.value, right: b.value, unit: a.unit, difference: status === 'measured' ? b.value! - a.value! : null, status };
    entries[1].metrics[name] = entries[0].metrics[name];
  }
  return { pageId, entries };
}
