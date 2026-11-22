import type { ObservationRecord } from './analysis/observationIndex.ts';
import type { SavingsResult } from './savings.ts';

export type DiagnosticStatus = 'actionable' | 'needs-investigation' | 'unsupported';
export interface DiagnosticEvidenceRef { observationId?: string; category?: string; batchId?: string | null; pageId?: string; mode?: 'public' | 'auth' | null; browser?: string; profileFingerprint?: string | null; frameId?: string; metric?: string; }
export interface DiagnosticFinding { id: string; rank: number; priority?: string; status: DiagnosticStatus; metric: string; culprit: string; confidence: 'high' | 'medium' | 'low'; evidence: DiagnosticEvidenceRef[]; savings?: SavingsResult; }
export interface DiagnosticsPayload { schemaVersion: 1; batchId: string; batchQuality: 'passed' | 'failed' | 'incomplete' | 'skipped' | 'not-run'; pageId: string; mode: 'public' | 'auth'; browser: string; profileFingerprint: string | null; measuredAt: string; sampleCount: number; findings: DiagnosticFinding[]; coverageGaps: string[]; missingDataReasons: string[]; analysisExclusions: string[]; }
export type DiagnosticsValidationKind = 'valid' | 'metrics-only' | 'investigation-only' | 'invalid-identity' | 'invalid-savings' | 'invalid-batch';
export interface DiagnosticsValidation { kind: DiagnosticsValidationKind; payload?: DiagnosticsPayload; findings: DiagnosticFinding[]; reasons: string[]; }

function same(ref: DiagnosticEvidenceRef, p: DiagnosticsPayload, observation?: ObservationRecord): string[] {
  const errors: string[] = [];
  if (ref.batchId !== undefined && ref.batchId !== null && ref.batchId !== p.batchId) errors.push('evidence batch mismatch');
  if (ref.pageId !== undefined && ref.pageId !== p.pageId) errors.push('evidence page mismatch');
  if (ref.mode !== undefined && ref.mode !== null && ref.mode !== p.mode) errors.push('evidence variant mismatch');
  if (ref.browser !== undefined && ref.browser !== p.browser) errors.push('evidence browser mismatch');
  if (ref.profileFingerprint !== undefined && ref.profileFingerprint !== null && ref.profileFingerprint !== p.profileFingerprint) errors.push('evidence profile mismatch');
  if (observation) {
    if (ref.observationId !== observation.observationId) errors.push('observation ID mismatch');
    if (observation.batchId !== p.batchId || (ref.batchId ?? observation.batchId) !== p.batchId) errors.push('observation batch mismatch');
    if (observation.pageId !== p.pageId || (ref.pageId ?? observation.pageId) !== p.pageId) errors.push('observation page mismatch');
    if ((observation.mode ?? p.mode) !== p.mode || (ref.mode ?? observation.mode) !== p.mode) errors.push('observation variant mismatch');
    if (observation.browser !== p.browser || (ref.browser ?? observation.browser) !== p.browser) errors.push('observation browser mismatch');
    if (p.profileFingerprint !== null && observation.profileFingerprint !== p.profileFingerprint) errors.push('observation profile mismatch');
    if (ref.frameId !== undefined && observation.frameId !== ref.frameId) errors.push('observation frame mismatch');
    if (ref.metric !== undefined && observation.metric !== ref.metric) errors.push('observation metric mismatch');
  }
  return errors;
}

export function validateDiagnostics(payload: DiagnosticsPayload, observations: ObservationRecord[] = []): DiagnosticsValidation {
  const reasons: string[] = [];
  if (payload.batchQuality !== 'passed') return { kind: 'invalid-batch', findings: [], reasons: ['batch is not publishable'] };
  if (!payload.batchId || !payload.pageId || !payload.browser || !Number.isInteger(payload.sampleCount) || payload.sampleCount < 1) reasons.push('missing required payload identity or sample count');
  const seen = new Set<string>();
  let identityInvalid = false;
  let savingsInvalid = false;
  const findings: DiagnosticFinding[] = [];
  for (const finding of payload.findings) {
    if (seen.has(finding.id)) { reasons.push(`duplicate finding identity: ${finding.id}`); identityInvalid = true; continue; }
    seen.add(finding.id);
    const refs = finding.evidence ?? [];
    const resolved = refs.filter(ref => ref.observationId && observations.some(o => o.observationId === ref.observationId && same(ref, payload, o).length === 0));
    if (refs.some(ref => ref.observationId) && resolved.length < refs.filter(ref => ref.observationId).length) { reasons.push(`${finding.id}: evidence identity mismatch or unresolved observation`); identityInvalid = true; }
    const categoryOnly = refs.some(ref => !ref.observationId && !!ref.category);
    const sanitized = { ...finding, evidence: refs.map(ref => ({ ...ref })), savings: finding.savings ? { ...finding.savings, evidenceRefs: [...finding.savings.evidenceRefs] } : undefined };
    if (sanitized.status === 'actionable' && (sanitized.confidence === 'low' || resolved.length === 0)) { sanitized.status = 'needs-investigation'; reasons.push(`${finding.id}: actionable finding lacks strong evidence`); }
    if (categoryOnly || refs.length === 0) reasons.push(`${finding.id}: category-level or missing evidence`);
    if (finding.savings) {
      const s = finding.savings;
      if (s.method === 'not-quantified') sanitized.savings = { ...s, difference: undefined };
      else if (!['measured', 'upper-bound', 'estimate'].includes(s.method) || (s.status === 'verified' && s.method !== 'measured') || s.findingId !== finding.id || !s.evidenceRefs.length || (s.method !== 'upper-bound' && !s.experimentId)) { reasons.push(`${finding.id}: invalid savings provenance`); savingsInvalid = true; }
    }
    findings.push(sanitized);
  }
  if (reasons.some(r => r.includes('missing required'))) identityInvalid = true;
  if (identityInvalid) return { kind: 'invalid-identity', findings, reasons };
  if (savingsInvalid) return { kind: 'invalid-savings', findings, reasons };
  if (findings.length === 0) return { kind: 'metrics-only', payload, findings, reasons };
  if (findings.every(f => f.status !== 'actionable')) return { kind: 'investigation-only', payload, findings, reasons };
  return { kind: 'valid', payload, findings, reasons };
}
