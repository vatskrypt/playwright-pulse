# Stage 6D.2D Analysis Enrichment

## Strategy

Added an explicit post-analysis enrichment function, `enrichAggregateFromAnalysis()`, which requires an analysis path and explicit batch/page/mode/browser/profile context. It reads only that artifact, rejects malformed or cross-context files, constructs the existing `DiagnosticsPayload`, and uses `attachValidatedDiagnostics()`/`validateDiagnostics()` before attaching findings.

## Matching rules

The artifact must match batch ID, page ID, browser, mode (when present), and profile fingerprint. Evidence is resolved through the supplied `ObservationRecord[]`; category-only references remain investigation-level. Invalid identity or savings outcomes leave the original aggregate unchanged with an explicit `invalid` status. Missing files return `missing`, preserving historical metrics-only aggregates.

## Files

- `src/analysisEnrichment.ts`
- `tests/unit/analysisEnrichment.spec.ts`

## Verification

- Analysis enrichment tests: **2 passed**.
- Diagnostics contract and aggregate adapter tests: **7 passed**.
- Combined offline coverage: **9 passed**.
- Valid fixture preserved existing metrics and attached backend finding rank/identity.
- Cross-batch, malformed, and missing artifacts were classified without modifying the aggregate source.

No historical batch files were rewritten and no Supabase or live publishing operation was performed. The historical batch `batch-2026-11-18T19-06-20-682Z-557ff882` remains read-only; its existing analysis artifacts do not consistently expose the full batch/profile context required for automatic attachment.

## Remaining work

Wire this explicit enrichment step into the production aggregation CLI as a documented second pass, then add publisher fixtures proving enriched output passes preflight and corrupt diagnostics produce zero transport writes.
