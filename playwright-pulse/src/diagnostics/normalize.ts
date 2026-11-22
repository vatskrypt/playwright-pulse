export type Availability = 'measured' | 'unavailable' | 'not_measured' | 'unsupported' | 'insufficient';
export type SavingsMethod = 'measured' | 'upper-bound' | 'estimate' | 'not-quantified';

export interface NormalizedMetric { value: number | null; availability: Availability; reason?: string; }
export interface NormalizedFinding {
  id: string; title: string; metric: string; culprit: string; status: string; confidence: string;
  evidenceRefs: string[]; nextAction: string; savings: { value: number | null; method: SavingsMethod; valid: boolean; status?: string };
  rank: number;
}
export interface DiagnosticsPage {
  pageId: string; pageName: string; variant: 'public' | 'auth'; browser: string; profileFingerprint?: string;
  batchId?: string; measuredAt?: string; batchQuality: string; freshness: 'fresh' | 'stale' | 'unknown';
  metrics: Record<'LCP' | 'INP' | 'CLS' | 'TTFB', NormalizedMetric>; findings: NormalizedFinding[]; coverage: string[];
}

const metric = (raw: unknown): NormalizedMetric => {
  if (!raw || typeof raw !== 'object') return { value: null, availability: 'not_measured', reason: 'Metric not present in source data' };
  const r = raw as { median?: unknown; value?: unknown; status?: string; reason?: string };
  const value = typeof r.median === 'number' ? r.median : typeof r.value === 'number' ? r.value : null;
  if (value === null) return { value: null, availability: (r.status as Availability) || 'unavailable', reason: r.reason || 'No valid measurement' };
  return { value, availability: r.status === 'measured' || !r.status ? 'measured' : (r.status as Availability), reason: r.reason };
};

export function normalizeDiagnostics(raw: any): DiagnosticsPage {
  const variant: 'public' | 'auth' = raw.variant === 'auth' || raw.mode === 'auth' ? 'auth' : 'public';
  const sourceFindings = Array.isArray(raw.findings) ? raw.findings : Array.isArray(raw.topFive) ? raw.topFive : [];
  const findings = sourceFindings.map((f: any, index: number): NormalizedFinding => {
    const method = f.savings?.method;
    const validMethod: SavingsMethod = method === 'measured' || method === 'upper-bound' || method === 'estimate' ? method : 'not-quantified';
    const value = validMethod === 'not-quantified' || typeof f.savings?.ms !== 'number' ? null : f.savings.ms;
    return { id: String(f.id || `finding-${index}`), title: String(f.title || 'Unsupported finding'), metric: String(f.metric || 'unknown'), culprit: String(f.culprit?.label || f.culprit || 'Culprit unavailable'), status: String(f.status || 'needs-investigation'), confidence: String(f.attribution?.confidence || 'unknown'), evidenceRefs: Array.isArray(f.evidence?.references) ? f.evidence.references.map((e: any) => String(e.observationId || e.reference || e)) : f.evidenceRef ? [String(f.evidenceRef)] : [], nextAction: String(f.how || f.nextAction || 'Investigate the supporting evidence'), savings: { value, method: validMethod, valid: validMethod !== 'not-quantified', status: f.savingsResult?.status }, rank: index + 1 };
  });
  const generatedAt = typeof raw.generatedAt === 'string' ? Date.parse(raw.generatedAt) : NaN;
  return { pageId: String(raw.pageId || raw.id || 'unknown'), pageName: String(raw.pageName || raw.name || raw.pageId || 'Unknown page'), variant, browser: String(raw.browser || raw.profile?.browser || 'unknown'), profileFingerprint: raw.profileFingerprint || raw.profile?.fingerprint, batchId: raw.batchId || raw.batch?.id, measuredAt: raw.generatedAt || raw.timestamp, batchQuality: String(raw.batchQuality || raw.batch?.state || 'unknown'), freshness: Number.isFinite(generatedAt) ? (Date.now() - generatedAt < 86_400_000 ? 'fresh' : 'stale') : 'unknown', metrics: { LCP: metric(raw.metrics?.lcp || raw.vitals?.lcp), INP: metric(raw.metrics?.inp || raw.vitals?.inp), CLS: metric(raw.metrics?.cls || raw.vitals?.cls), TTFB: metric(raw.metrics?.ttfb || raw.vitals?.ttfb) }, findings, coverage: Array.isArray(raw.coverageGaps) ? raw.coverageGaps.map(String) : [] };
}
