import { validateDiagnostics, type DiagnosticsPayload, type DiagnosticsValidation } from './diagnosticsPublishing.ts';

export interface DiagnosticsAggregateTarget { diagnostics?: DiagnosticsPayload; }

/** Attach only a validated diagnostics payload to an aggregate browser entry. */
export function attachValidatedDiagnostics<T extends DiagnosticsAggregateTarget>(target: T, candidate: DiagnosticsPayload, observations: import('./analysis/observationIndex.ts').ObservationRecord[]): { target: T; validation: DiagnosticsValidation } {
  const validation = validateDiagnostics(candidate, observations);
  if (validation.kind === 'valid' || validation.kind === 'investigation-only' || validation.kind === 'metrics-only') {
    return { target: { ...target, diagnostics: validation.payload ? { ...validation.payload, findings: validation.findings } : undefined }, validation };
  }
  return { target: { ...target, diagnostics: undefined }, validation };
}
