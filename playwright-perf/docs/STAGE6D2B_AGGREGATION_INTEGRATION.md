# Stage 6D.2B Aggregation Integration

## Changes

- Added `src/diagnosticsAggregate.ts`, a small adapter that validates a diagnostics candidate with `validateDiagnostics()` before attaching it to an aggregate browser entry.
- Extended `BrowserPageAggregation` in `scripts/aggregate.ts` with optional `diagnostics`, preserving historical payloads without diagnostics.
- Corrupt diagnostics are omitted from the target and returned with a structured validation outcome; valid, investigation-only, and metrics-only payloads are retained.

## Published diagnostics shape

The optional payload is `DiagnosticsPayload` from `src/diagnosticsPublishing.ts`: schema version, batch quality/ID, page/mode/browser/profile, timestamp, sample count, findings, coverage gaps, missing-data reasons, and analysis exclusions. Findings preserve backend rank, status, metric, culprit, confidence, evidence, and optional savings provenance.

## Verification

- Diagnostics publishing contract tests: **5 passed**.
- Aggregation adapter tests: **2 passed**.
- Combined offline tests: **7 passed**.
- Valid fixture findings appear in the aggregate target; wrong identity is omitted with `invalid-identity`.

No aggregation CLI invocation, transport write, Supabase operation, production browser run, or historical artifact rewrite was performed. Wiring an analysis-artifact loader into the existing aggregation execution path and publisher preflight remains Stage 6D.2C work.
