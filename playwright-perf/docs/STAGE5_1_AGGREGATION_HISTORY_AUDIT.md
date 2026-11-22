# Stage 5.1 — Aggregation, Analysis and History Isolation Audit

Date: 2026-11-20

Scope: read-only inspection of the saved-result pipeline. No source, configuration, historical artifact, registry, browser, network, or publication changes were made.

## A. Actual pipeline architecture

The implemented path is:

1. Playwright writes per-run JSON under `results/<mode>/<page>/<browser>/` and batch metadata under `results/batches/<batchId>/run-manifest.json` (`src/batchIntegrity.ts:79-116`, `tests/performance.spec.ts`).
2. `src/batchIntegrity.ts` validates result identity and `assertPublishable()` gates publication.
3. `scripts/aggregate.ts` discovers saved result files, builds browser/page aggregates and writes dashboard aggregate output. Its documented contract includes previous-batch comparison, but the pure analysis path is separate.
4. `scripts/analyze.ts` recursively discovers JSON result directories, optionally filters by `PULSE_BATCH_ID`, calls `aggregateRuns()`, calls `buildFixes()`, writes `fixes.json`, and appends `fixes.history.json` (`scripts/analyze.ts:76-170`).
5. `scripts/prepareDashboard.ts` requires a matching manifest and dashboard index, finds matching `fixes.json`, calls enrichment, validates diagnostics, and writes an isolated preparation directory (`scripts/prepareDashboard.ts:19-48`).
6. `src/monitoringIndex.ts` validates accepted immutable report references and identity boundaries for MonitoringIndex v1/v2.

The frontend loader/publication path was inspected only for compatibility; no frontend files were changed.

## B. Aggregation identity report

### Required identity

`(pageId, mode, browserProfile, throttlingProfile, cacheMode)`.

### Observed implementation

| Dimension | Source | Enforced in pure `aggregateRuns()` | Assessment |
|---|---|---:|---|
| Page | `RunResult.pageId` | No explicit grouping; first run is returned | Caller must group correctly; mixed pages can be silently represented by `first.pageId`. |
| Mode | `RunResult.mode` | No | `aggregateRuns()` does not reject mixed public/auth runs. |
| Browser | `RunResult.browser` | Yes, filters to `first.browser` (`src/analysis/aggregate.ts:124-128`) | Browser is separated, but mixed input is silently dropped rather than rejected. |
| Browser profile | `RunResult.profileFingerprint` | No | Distinct fingerprints can enter one aggregate. |
| Throttling | `RunResult.throttling.applied` | Boolean only (`src/analysis/aggregate.ts:124-128`) | Applied/not-applied is separated; settings/rate are not. |
| Cache | `RunResult.cacheMode`/`warmCache` | No in pure aggregate | Warm and cold records can mix unless pre-filtered by another caller. |
| Batch | `RunResult.batchId` | Only in `scripts/analyze.ts` when `PULSE_BATCH_ID` is set (`:112-116`) | Without explicit selection, files from multiple batches are loaded. |

Confirmed collision example: two runs with the same page/browser and `throttling.applied === true`, but different `mode`, `profileFingerprint`, `cacheMode`, or throttling rate, are both accepted by `aggregateRuns()` and summarized together. This is a verified isolation gap, not merely missing test coverage.

`src/profileFingerprint.ts` is used by the collector, but `aggregateRuns()` does not require or compare it. A fingerprint is therefore not an effective aggregation key at this boundary.

## C. Batch isolation report

`scripts/analyze.ts` scans all result directories recursively (`:23-33`). With `PULSE_BATCH_ID`, it loads all files in each directory and filters loaded runs by exact `run.batchId` (`:112-116`); it does not require a manifest, validate the selected manifest, or verify page/mode/profile/cache compatibility against that manifest before aggregation. Without the environment variable it analyzes the last ten files per directory, which is historical discovery rather than a current-batch guarantee.

The selected artifact identity is serialized from sets of observed batch/mode/browser/profile values (`:126-134`). In selected-batch mode, contradictory identities are rejected when the sets are not singleton or the profile is null. Page identity is not included in that contradiction check because the directory is assumed to define it.

`src/batchIntegrity.ts` does enforce exact batch/page/url/browser and metric-status checks when collecting a batch (`:53-77`, `:79-116`), and `assertPublishable()` rejects incomplete or mismatched manifests (`:127-136`). That gate protects publication, but it is not invoked by `scripts/analyze.ts` itself.

**Stale-file risk:** explicit batch filtering avoids using a different batch as a valid run, but unrelated files are still discovered and written to `analysis-exclusions.json`; no selected manifest is required. Non-explicit analysis can combine historical files from different batches by design.

## D. Statistics inventory

Implemented in `src/analysis/aggregate.ts`:

- Median, p25 and p75 (`summarizeNumbers`, `:101-107`).
- Metric-specific measured-status filtering and null preservation (`:130-136`).
- Frequency-based culprit aggregation requiring at least half of the input (`minPresent`, `:120`, `:225-229`).
- Flaky threshold flags for LCP/INP/CLS/TTFB (`:145-153`).

Implemented in `scripts/aggregate.ts`/`src/stats.ts` (separate dashboard aggregation path): min/max, p95/p99, IQR, sample classification and previous-batch fields are represented by `AggregatedMetric` (`scripts/aggregate.ts:100-145`).

Not integrated into production aggregation:

- `src/outliers.ts` provides MAD labels but has no caller outside its unit test. It labels and does not remove values.
- No aggregate-level outlier field or exclusion policy.
- No confidence classification tied to sample sufficiency/variance in `src/analysis/aggregate.ts`.
- No explicit duplicate-sample handling.
- No cache/warm-up exclusion in pure aggregation.

Null, unsupported, unavailable, failed and skipped metrics are omitted from numeric summaries rather than converted to zero. This preserves numeric integrity, but the summary does not retain a complete per-status count.

## E. Regression comparison report

The dashboard aggregation type includes `previousBatch`, but this audit did not find a full-key previous accepted baseline selector in the pure analysis path. `src/analysis/verify.ts` compares prior `fixes.history.json` entries by fix ID and metric only; it does not include page/mode/browser/profile/throttling/cache/batch in `FixBaselineEntry` (`src/analysis/verify.ts:7-45`).

Therefore, a baseline with the same fix ID can be compared across browser, profile, mode, cache, or throttling contexts. Missing current metrics are treated as unchanged (`verify.ts:42-44`), which is not a measured regression but can hide unavailable data. Failed/incomplete batch exclusion is not performed by `compareToBaseline()`.

Confirmed risks:

- Firefox/Chromium and cold/warm comparisons are possible if history IDs collide.
- A failed batch can become a history source if its fixes were written before a publication gate.
- No minimum-sample or variance requirement is applied by `compareToBaseline()`.

## F. Independent history report

`scripts/analyze.ts` writes `fixes.history.json` inside each discovered page/browser directory (`:139-170`), but `FixBaselineEntry` has no batch, mode, profile, throttling, or cache identity. The file is truncated to the last 100 records, and writes are direct `writeFileSync` calls rather than atomic updates.

The directory path provides partial page/browser partitioning, but not mode, profile fingerprint, throttling settings, cache mode, or accepted-batch status. The required property “a Firefox batch must not modify Chromium history” is partially protected by directory layout, but not guaranteed by the history record contract or by an explicit accepted-batch check.

## G. Analysis and diagnostics evidence review

`buildFixes()` produces rule-based fixes from aggregated culprit evidence (`src/analysis/buildFixes.ts:108-462`). `findingValidation.ts` rejects missing evidence for actionable findings, low-confidence actionable findings, generic unknown culprits and unsupported certainty language. This is a useful evidence gate.

Savings are attached only when a persisted `SavingsResult` is found and has status `verified`, `simulated`, or `regression` (`buildFixes.ts:503-507`). However, `scripts/analyze.ts` associates persisted savings using an evidence-reference substring or finding-ID prefix (`:132`), not a complete page/mode/browser/profile/batch identity. This is a confirmed cross-context association risk.

The current frontend/legacy recommendation rules can still generate fixes from aggregate evidence when no backend diagnostics are present; the diagnostics-authoritative path is enforced later by preparation/frontend contracts, not by `buildFixes()` alone. Unavailable metric values are not numerically summarized, but recommendation dependency checks should be reviewed per rule before treating every rule as safe.

No verified overlap cap for all recommendation savings was established in this audit; the existing unit test covers a CSS-group cap in `tests/unit/analysis.test.ts:145`.

## H. State propagation report

- Missing/invalid run JSON: excluded and recorded in `analysis-exclusions.json` (`scripts/analyze.ts:55-74`).
- Wrong selected batch: filtered out; an exclusion is added when loaded runs exist but none match (`scripts/analyze.ts:116-120`).
- Missing metrics/statuses: retained as null/unavailable through metric accessors; not converted to zero.
- Incomplete/failed batch: rejected by `assertPublishable()` and `prepareDashboard`'s manifest assessment, but `scripts/analyze.ts` can still generate analysis files without invoking that gate.
- No eligible runs: analysis prints a no-data outcome and does not write fixes (`scripts/analyze.ts:173-174`).
- Historical fallback: non-explicit analysis intentionally scans recent files; this must not be used as a current-batch report.

The main state-loss concern is the distinction between “analysis generated” and “accepted/publishable”: analysis output can exist before publication validation.

## I. Offline command review

The offline analyzer is `npm run analyze` (`tsx scripts/analyze.ts`). It reads local JSON only, does not require a browser, Supabase, or network, accepts `PULSE_BATCH_ID`, and writes `fixes.json`, `fixes.history.json`, and exclusion files. It is deterministic for the same input values except timestamps written into history/exclusion files. It can overwrite current analysis outputs and history directly. `npm run aggregate` is the separate dashboard aggregation command.

## J. Test coverage matrix

| Requirement | Status | Evidence |
|---|---|---|
| Page/mode isolation | Partial | Identity appears in results and diagnostics tests; pure aggregate does not enforce mode. |
| Browser isolation | Partial | `aggregateRuns()` filters browser; no negative mixed-profile contract test found. |
| Throttling isolation | Partial | Boolean applied filter only; no rate/settings key test. |
| Cache isolation | Missing | No pure aggregate cache key/exclusion test found. |
| Batch ID isolation | Partial | `batchIntegrity` and selected analyzer tests exist; manifest binding in analyzer missing. |
| Stale-result rejection | Partial | Exclusions are emitted, but non-explicit mode intentionally scans history. |
| Missing-result detection | Covered | `batchIntegrity.spec.ts`, preparation/integration tests. |
| Failed/incomplete exclusion | Partial | Publication gate covered; analyzer direct path not gated. |
| Median/percentiles | Covered | `tests/unit/analysis.test.ts`, `tests/aggregator.spec.ts`. |
| Outlier handling | Partial | `tests/unit/outliers.spec.ts`; no production aggregate caller. |
| Regression detection | Partial | `tests/unit/analysis.test.ts`, `verify.ts`; baseline identity is incomplete. |
| Previous accepted baseline | Missing | No full-key accepted-baseline selector identified. |
| Independent history | Missing | History entries lack full identity and atomicity. |
| Unavailable recommendation suppression | Partial | Finding validation and metric-status tests; rule-by-rule coverage incomplete. |
| Savings overlap cap | Partial | CSS-group unit coverage only. |
| Offline deterministic analysis | Partial | Offline CLI exists; history timestamps make byte output non-deterministic. |

## K. Prioritized roadmap

### 1. Strict identity and batch isolation

Likely files: `src/analysis/aggregate.ts`, `scripts/analyze.ts`, `src/results.ts`, `src/batchIntegrity.ts`.

Add a typed full aggregation key and reject mixed page/mode/profile/throttling/cache/batch inputs. Bind explicit analysis to a validated manifest and require eligible runs from that batch. Positive tests: compatible runs aggregate. Negative tests: each identity dimension and foreign batch reject. Risk: old metrics-only fixtures need additive normalization. Completion: no mixed-key aggregate is representable.

### 2. Statistics and regression classification

Likely files: `src/analysis/aggregate.ts`, `src/outliers.ts`, `src/stats.ts`, `src/analysis/verify.ts`.

Integrate outlier labels without deleting observations; add sample sufficiency/variance classification and full-key baseline selection. Preserve unavailable statuses. Completion: regression compares only compatible accepted baselines.

### 3. Independent history

Likely files: `src/analysis/verify.ts`, `scripts/analyze.ts`, history/dashboard validators.

Extend history records additively with full identity and accepted batch reference; use atomic writes and reject failed/incomplete sources. Completion: Firefox cannot alter Chromium history and repeated writes are deterministic/idempotent.

### 4. Evidence-backed recommendations

Likely files: `src/analysis/buildFixes.ts`, `src/analysis/findingValidation.ts`, `scripts/analyze.ts`, `src/savings.ts`.

Replace substring savings matching with complete evidence identity matching; require culprit/evidence per actionable rule; preserve `not-quantified` and cap overlapping savings. Completion: unsupported or cross-context savings never appear as quantified.

### 5. Offline deterministic analysis

Likely files: `scripts/analyze.ts`, test fixtures and CLI tests.

Separate read-only analysis from history mutation, accept explicit source/output paths and selected baseline, and make generated analysis deterministic. Completion: identical fixtures produce identical analysis bytes and no publication-side effects.

## L. Prompt 4 carryover

Lifecycle, LCP, INP, and frame provenance are persisted and validated before run persistence. They do not directly invalidate the aggregation identity contract. The remaining relevant gap is that aggregation treats metric availability correctly at numeric extraction but does not carry lifecycle/sample-quality evidence into a confidence classification. No collector refactor is recommended for this audit.

## M. Safety confirmation

No source or configuration files were edited. No live browser, authentication, production navigation, Supabase, deployment, registry activation, history write, or historical artifact modification occurred. The only new file is this audit document.

