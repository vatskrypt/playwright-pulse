import fs from 'node:fs';
import path from 'node:path';
import { attachValidatedDiagnostics } from './diagnosticsAggregate.ts';
import type { DiagnosticStatus, DiagnosticsPayload } from './diagnosticsPublishing.ts';
import type { ObservationRecord } from './analysis/observationIndex.ts';
import type { BatchState } from './batchIntegrity.ts';

export interface EnrichmentResult<T> { output: T; status: 'attached' | 'metrics-only' | 'invalid' | 'missing'; reasons: string[]; }

export function enrichAggregateFromAnalysis<T extends Record<string, unknown>>(aggregate: T, options: { analysisFile: string; batchId: string; pageId: string; mode: 'public' | 'auth'; browser: string; profileFingerprint: string | null; batchQuality: BatchState | undefined; observations: ObservationRecord[] }): EnrichmentResult<T> {
  if (options.batchQuality !== 'passed') return { output: aggregate, status: 'invalid', reasons: [`batch is not publishable (${options.batchQuality ?? 'unknown'})`] };
  if (!fs.existsSync(options.analysisFile)) return { output: aggregate, status: 'missing', reasons: ['analysis artifact not found'] };
  let raw: unknown;
  try { raw = JSON.parse(fs.readFileSync(options.analysisFile, 'utf8')); } catch { return { output: aggregate, status: 'invalid', reasons: ['analysis artifact is malformed JSON'] }; }
  if (!raw || typeof raw !== 'object') return { output: aggregate, status: 'invalid', reasons: ['analysis artifact is not an object'] };
  const report = raw as { pageId?: string; browser?: string; batchId?: string | null; mode?: 'public' | 'auth'; profileFingerprint?: string | null; topFive?: Array<Record<string, unknown>>; more?: Array<Record<string, unknown>> };
  if (report.batchId !== options.batchId || report.pageId !== options.pageId || report.browser !== options.browser || (report.mode && report.mode !== options.mode) || (report.profileFingerprint ?? null) !== options.profileFingerprint) return { output: aggregate, status: 'invalid', reasons: ['analysis artifact identity does not match requested context'] };
  const findings = [...(report.topFive ?? []), ...(report.more ?? [])].map((f, index) => ({
    id: String(f.id), rank: index + 1, priority: typeof f.priority === 'string' ? f.priority : undefined,
    status: (f.status === 'actionable' ? 'actionable' : 'needs-investigation') as DiagnosticStatus, metric: String(f.metric ?? 'unknown'),
    culprit: typeof f.culprit === 'object' && f.culprit !== null && 'label' in f.culprit ? String((f.culprit as { label?: unknown }).label) : String(f.culprit ?? 'Culprit unavailable'),
    confidence: f.attribution && typeof f.attribution === 'object' && 'confidence' in f.attribution ? ((f.attribution as { confidence?: 'high' | 'medium' | 'low' }).confidence ?? 'low') : 'low',
    evidence: f.evidence && typeof f.evidence === 'object' && 'references' in f.evidence ? (f.evidence as { references?: unknown[] }).references?.map((e) => typeof e === 'object' && e !== null ? e as never : { category: String(e) }) ?? [] : f.evidenceRef ? [{ category: String(f.evidenceRef) }] : [],
  }));
  const candidate: DiagnosticsPayload = { schemaVersion: 1, batchId: options.batchId, batchQuality: options.batchQuality, pageId: options.pageId, mode: options.mode, browser: options.browser, profileFingerprint: options.profileFingerprint, measuredAt: new Date().toISOString(), sampleCount: 1, findings, coverageGaps: [], missingDataReasons: [], analysisExclusions: [] };
  const attached = attachValidatedDiagnostics(aggregate, candidate, options.observations);
  if (attached.validation.kind === 'invalid-identity' || attached.validation.kind === 'invalid-savings') return { output: aggregate, status: 'invalid', reasons: attached.validation.reasons };
  return { output: attached.target, status: attached.validation.kind === 'metrics-only' ? 'metrics-only' : 'attached', reasons: attached.validation.reasons };
}

export function analysisArtifactPath(root: string, mode: string, pageId: string, browser: string): string { return path.join(root, mode, pageId, browser, 'fixes.json'); }
