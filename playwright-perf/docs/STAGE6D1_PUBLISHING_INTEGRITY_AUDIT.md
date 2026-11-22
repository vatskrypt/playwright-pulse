# Stage 6D.1 Publishing Integrity Audit

## Executive summary

The batch manifest and `assertPublishable()` provide meaningful last-known-good protection, and `playwright-pulse/scripts/publishBatch.ts` validates the manifest before its first transport call. However, the published page payload is produced by `scripts/aggregate.ts` and does not demonstrably carry backend `fixes.json` findings, observation-level attribution, or experiment identity end to end. The frontend normalizer can consume optional diagnostics when present, but this is not proof that the publisher supplies them.

## Current data flow

| Stage | Implementation | Artifact/schema | Confirmed behavior/gap |
|---|---|---|---|
| Playwright collection | `playwright-perf/tests/performance.spec.ts`, collectors | Per-run performance JSON | Carries page, mode, browser, run/batch IDs, metrics, network and runtime evidence. |
| Batch manifest | `scripts/runBatch.ts`, `src/batchIntegrity.ts` | `results/batches/*/run-manifest.json` | `collectBatchResults`, `validateResult`, `assessManifest` validate required identity and metric status. |
| Aggregation | `playwright-perf/scripts/aggregate.ts` | `reports/dashboard/index.json`, `pages/*.json`, `history/*.json` | Builds latest compatible measurements and preserves browser/page identity; findings are not visibly merged from `fixes.json` in the inspected output. |
| Analysis | `scripts/analyze.ts`, `src/analysis/buildFixes.ts`, `observationIndex.ts` | Per-page/browser `fixes.json` | Produces ranked findings, but legacy heuristic savings and category-level references remain possible; ST4-001/ST4-002 remain open. |
| Publish validation | `playwright-pulse/scripts/publishBatch.ts` + imported `assertPublishable` | Archive/latest Supabase rows | Validates manifest/index/page IDs before network calls; archives then upserts `latest`. |
| Frontend loading | `playwright-pulse/src/data/loadMonitorData.ts` | Supabase snapshot or local JSON | Loads index/pages/history and validates schema version. |
| Normalization | `playwright-pulse/src/diagnostics/normalize.ts` | `NormalizedFinding`, `DiagnosticsPage` | Preserves null/unavailable metrics and suppresses unknown savings to `not-quantified`, but depends on optional raw diagnostics fields. |
| UI | `DiagnosticsOverview`, `EvidenceFindingsPanel` | Normalized diagnostics | Backend order is preserved when findings are present; absent findings show unavailable/investigation states. |

## Publishing entry points and guarantees

The inspected publisher is `playwright-pulse/scripts/publishBatch.ts`; no separate backend `scripts/publishBatch.ts` or `playwright-perf/scripts/uploadSupabase.ts` was found. It calls `assertPublishable()` before asset, archive, or latest writes. The test suite `playwright-pulse/scripts/publishBatch.test.ts` covers zero writes for invalid manifests and archive-then-latest ordering.

`assertPublishable()` rejects failed/incomplete steps, missing results, invalid results, wrong index batch IDs, missing required categories, and missing optional-project coverage-gap declarations. It does not validate finding evidence or savings provenance, and page payload validation only checks `pageId` correspondence. This is a confirmed P1 gap for diagnostics integrity, not a confirmed bypass of manifest gating.

## Last-known-good assessment

An invalid manifest cannot reach the first transport call. Archive failure prevents the `latest` upsert. A latest-upsert failure occurs after archive and returns an error; historical archive remains available. The publisher does not explicitly read or preserve the previous latest row itself, so transactional rollback semantics depend on Supabase/upsert behavior. This should be tested with a mocked transport before release.

## ST4-001 savings audit

`src/analysis/buildFixes.ts` can emit heuristic `estimate`/`upper-bound` values. `src/diagnostics/normalize.ts` correctly converts unknown methods or absent values to `value: null`, `method: not-quantified`, and `valid: false`. The integrity gap is upstream: aggregate/publish transformations do not prove that every finding carries method provenance or that experiment-backed results match page/profile/evidence context. Suppression should occur at the publishing transformation (or analysis output validation) before page totals are formed. Historical raw files must remain unchanged.

## Backend/frontend field comparison

| Field | Availability |
|---|---|
| Page/variant/browser | Available in run records and aggregate; frontend loads page/browser, variant may be optional. |
| Batch ID/timestamp | Available in manifest/index and run records; optional in normalized diagnostics. |
| Profile fingerprint | Present in some backend diagnostics/results; not guaranteed in aggregate page payload. |
| Metric values/status/reasons | Available and normalized with null states. |
| Finding ID/order/status/priority | Present in `fixes.json`; not proven in published page payload. |
| Culprit/confidence/evidence references | Present in analysis schema; optional frontend contract; publication propagation unverified. |
| Savings method/result | Normalizer supports labels; publisher provenance validation absent. |
| Coverage gaps/exclusions | Manifest/index supports gaps; page diagnostics propagation is optional. |

## Identity/evidence matching

`src/analysis/observationIndex.ts` provides observation lookup, but ST4-002 confirms no natural finding-to-experiment association for the existing fixture. Category-only refs (`loaf`, `waterfall`, `serverWait`) are not observation-level proof. A finding ID alone must not qualify an experiment or published savings result; batch, page, variant, browser, profile, metric, and observation identity must all match.

## Priorities

- **P0:** No confirmed manifest-gate bypass in the inspected path.
- **P1:** ST4-001 unsupported savings provenance; ST4-002 incomplete finding/experiment identity; ST5-001 incomplete published diagnostics contract.
- **P2:** ST4-003 calibration uncertainty and coverage limitations.
- **P2:** ST6-001 missing VestMind source repository (not a publisher bypass).

## Minimal Stage 6D.2 plan

1. Add a publishing-time page payload validator requiring batch/page/variant/browser/profile consistency for diagnostics.
2. Carry backend-ranked findings from validated analysis output into the aggregate/publish page payload without changing historical files.
3. Reject or downgrade findings lacking resolvable observation evidence to `needs-investigation`.
4. Suppress unsupported savings values and preserve `not-quantified`; accept experiment savings only after full context matching.
5. Include batch quality, coverage gaps, exclusions, and missing-metric reasons in the published diagnostics contract.
6. Add offline publisher tests for wrong batch/page/profile/evidence, invalid savings, missing diagnostics, archive failure, and latest-write failure.
7. Re-run the existing publisher, batch-integrity, normalization, and dashboard-validator suites without publishing live data.

No code or publishing behavior was changed in this audit.
