# Stage 6D.2A Diagnostics Publishing Contract

Implemented a reusable offline validator in `src/diagnosticsPublishing.ts` without changing transport or Supabase behavior.

## Contract

`DiagnosticsPayload` carries schema version, batch quality, page/mode/browser/profile identity, measurement timestamp, sample count, ranked findings, coverage gaps, missing-data reasons, and analysis exclusions. Findings carry rank/status/priority, metric, culprit, confidence, evidence references, and optional `SavingsResult`.

## Rules

- Non-passed batches return `invalid-batch`.
- Observation references must resolve with matching batch, page, mode, browser, profile, and metric context.
- Category-only or missing evidence downgrades actionable findings to `needs-investigation`.
- Low-confidence actionable findings are downgraded.
- Duplicate finding IDs are reported.
- Savings must use a supported method, matching finding ID, evidence references, and truthful status; unsupported values are not accepted as verified savings.
- Historical payloads without findings remain valid as `metrics-only`.
- Investigation-only payloads remain valid but are classified separately.

## Verification

`tests/unit/diagnosticsPublishing.spec.ts`: **5 passed**. Covered valid evidence, historical metrics-only data, category-only/low-confidence downgrade, incomplete batches, duplicate IDs, and mismatched evidence identity.

This checkpoint does not integrate the validator into aggregation or transport. That is Stage 6D.2B work.

## Stage 6D.2A.1 hardening

Observation resolution now compares the actual `ObservationRecord` context—not only `observationId`—against batch, page, mode, browser, profile, frame, and metric. Validation returns sanitized finding/evidence/savings copies and does not mutate caller inputs. Outcome precedence is `invalid-batch`, then `invalid-identity`, then `invalid-savings`, followed by `metrics-only`, `investigation-only`, or `valid`.

Quantified savings require a supported method, matching finding ID, evidence references, and experiment identity for measured/estimate results. Category-only or unresolved evidence downgrades findings; contradictory identity is rejected. Historical metrics-only payloads remain valid.

The hardened diagnostics suite passes **5/5**. Existing batch-integrity and savings files use Playwright Test rather than Vitest and were not runnable through the Vitest command (framework mismatch); no changes were made to those suites.
