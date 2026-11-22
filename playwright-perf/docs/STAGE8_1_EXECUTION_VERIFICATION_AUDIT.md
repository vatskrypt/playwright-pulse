# Stage 8.1 — Execution Verification Audit

Date: 2026-11-20  
Scope: read-only source and fixture audit. No production navigation, Supabase access, deployment, registry activation, or source-code changes were performed.

## Executive finding

The two repositories contain the expected collection, validation, analysis, publication, and dashboard-loading layers. The configured coverage matrix is 6 pages × 2 modes × 4 monitoring browser projects = 48 theoretical cells. The matrix already classifies cells as measured-app, authenticated-visit, access-check, or unsupported, and initializes them as not-run/not-accepted.

The main release dependencies remain those recorded after Stage 7: access-check artifacts are collected separately and are not part of the accepted dashboard publication contract; exhaustive failed/skipped/stale/access-check UI coverage is incomplete; and end-to-end atomic remote publication/rollback is not demonstrated. These are not closed by the existing unit or component tests.

## 1. Entry-point inventory

| Entry point | Command/API | Source | Scope and safety | Output / status |
|---|---|---|---|---|
| Full batch | `npm run all` | `scripts/runBatch.ts` | Selected config pages/mode; production-gated; executes probe, elements, performance, accessibility | `results/`, batch manifest; verified in source, not executed here |
| Discovery batch | `npm run discover:batch` | `scripts/runBatch.ts --discovery-only` | Resolves scope and lists tests; no browser launch or measurements | Discovery plan; verified source path |
| Playwright discovery | `npm run discover` | `scripts/discover.ts` | Page/DOM discovery; production guard and interaction policy apply | Discovery reports |
| Capability probes | `npm run probe` / `test:capabilities` | `tests/capabilities.spec.ts` | Chromium, Firefox, WebKit; browser capability evidence | `results/capabilities/*.json` |
| Elements | `npm run test:elements` | `tests/elements/**` | DOM/interaction checks for configured page variants | element result artifacts |
| Performance | `npm run test:perf` | `tests/performance.spec.ts` | Chromium, unthrottled Chromium, Firefox, WebKit; cold-cache performance | performance run JSON |
| Accessibility | `npm run test:a11y` | `tests/accessibility.spec.ts` | Chromium, Firefox, WebKit | accessibility artifacts |
| Interaction check | `npm run interactions:check` | `scripts/interactionsCheck.ts` | Offline/report validation of approved interaction inventory | validation output |
| Aggregation | `npm run aggregate` | `scripts/aggregate.ts` | Explicit batch-scoped aggregation; identity checks | dashboard index/page reports |
| Analysis | `npm run analyze` | `scripts/analyze.ts` | Batch/page/mode/browser/profile-scoped analysis | `fixes.json` and findings |
| Dashboard preparation | `npm run prepare:dashboard` | `scripts/prepareDashboard.ts` | Requires `assertPublishable()` and matching index/manifest | prepared dashboard dataset |
| Local pipeline | `npm run local:pipeline` | `scripts/runLocalPipeline.ts` | Preparation then rollback-safe static sync | local dashboard `/data` |
| Monitoring index | `tsx scripts/buildMonitoringIndex.ts` | `scripts/buildMonitoringIndex.ts`, `src/monitoringIndex.ts` | Validates accepted immutable report references | monitoring-index JSON |
| Frontend static sync | `npm run sync-data` | `playwright-pulse/scripts/syncData.ts` | Local source/destination copy with validation | `public/data` |
| Frontend loader | Browser app startup | `playwright-pulse/src/data/loadMonitorData.ts` | Supabase unless `VITE_LOCAL_ONLY=true`/`localOnly=1`; otherwise static `/data` | `MonitorDataset` |
| Supabase upload | `npm run upload-supabase` | `playwright-pulse/scripts/uploadToSupabase.ts` | External write path; not run | remote snapshot |
| Frontend component fixture | `npm run test:components` | `playwright-fixture.config.ts`, `tests/component-fixture/**` | Local Chromium synthetic fixtures | component test artifacts |

Potential duplicate paths exist for batch execution (`all`, direct Playwright category scripts, and discovery). The source audit shows `runBatch.ts` is the intended batch boundary; direct category commands do not create the same batch lifecycle unless wrapped by that runner.

## 2. Configured 48-cell coverage matrix

Authoritative configuration is `config/pages.json`; browser set is `SUPPORTED_MONITORING_BROWSERS` / `coverageMatrix.ts`:

| Page | Public | Auth |
|---|---|---|
| VestStudio (`vest-studio`) | access-check/unknown (no public variant) | authenticated visit or measured-app, depending on verified storage state |
| VestMonitor (`vest-monitor`) | access-check/unknown (no public variant) | authenticated visit or measured-app, depending on verified storage state |
| VestCall (`vest-call`) | measured-app/supported | authenticated visit/unknown or measured-app depending on session and variant |
| VestFolio (`vest-folio`) | measured-app/supported | authenticated visit/unknown or measured-app depending on session and variant |
| VestFire (`vest-fire`) | measured-app/supported | authenticated visit/unknown or measured-app depending on session and variant |
| VestMind Home (`vest-home`) | measured-app/supported | unsupported (no auth variant) |

Each row is multiplied by `chromium`, `chromium-unthrottled`, `firefox`, and `webkit`. `coverageMatrix.ts` initializes every cell to `executionState: not-run` and `acceptanceState: not-accepted`; accepted references are applied only when page/mode/browser/profile match. A successful access check is represented by `accessCheckOutcome`, not by a measured-app result.

## 3. Schemas and validators

- Run results and metric statuses: `src/types.ts`, `src/results.ts`, `src/batchIntegrity.ts`, `src/metricIntegrity` tests.
- Batch manifest: `RunManifest` in `src/batchIntegrity.ts`; `classifyStep`, `assessManifest`, `assertPublishable`.
- Aggregation identity: `src/analysis/identity.ts`, `src/analysis/aggregate.ts`, `src/analysis/observationIndex.ts`.
- Findings and attribution: `src/analysis/buildFixes.ts`, `findingRules.ts`, `findingValidation.ts`, `attribution.ts`.
- Savings: `src/savings.ts`; methods include measured, upper-bound, estimate, and not-quantified with provenance/status.
- Diagnostics publication/enrichment: `src/diagnosticsAggregate.ts`, `src/diagnosticsPublishing.ts`, `src/analysisEnrichment.ts`.
- Immutable reports and monitoring registry: `src/immutableArtifacts.ts`, `src/monitoringIndex.ts`, `scripts/buildMonitoringIndex.ts`.
- Frontend contracts: `playwright-pulse/src/types/monitor.ts`, `monitorGuards.ts`, `loadMonitorData.ts`, `selectedReport.ts`.

`validateResult()` rejects wrong batch/page/URL/browser/run number, warm-cache records in cold batches, wrong throttling, absent/invalid metric statuses, non-finite or negative measured values, and evidence identity mismatches. `assertPublishable()` requires a passed manifest, all required categories, zero missing/invalid/validation errors, a matching dashboard index, and valid optional-project coverage-gap declarations.

## 4. Status and fallback audit

Backend metric statuses preserve measured, unavailable, not-measured, unsupported, failed, skipped and invalid values. Batch states include passed, failed, incomplete, skipped and not-run. Coverage additionally models blocked/unknown, accepted/not-accepted, access-check outcomes and unsupported applicability.

Frontend `MetricStatus` currently models measured/unavailable/not_measured; richer backend statuses therefore require explicit normalization or remain outside the frontend metric union. The loader rejects malformed unified indexes, unsafe paths, duplicate identities, missing accepted identity, missing reports and report identity mismatch. Explicit local-only mode bypasses Supabase and loads static `/data`.

Known risk to verify in later stages: exhaustive frontend fixtures for failed, skipped, stale, invalid, not-run and access-check states are not present, so absence of a state in a fixture must not be interpreted as proof of UI support.

## 5. Interaction and INP paths

Named interactions originate in page configuration/discovery and approved interaction artifacts. `interactionSchema.ts` validates action paths; `interactionApproval.ts` matches page, variant, selector, frame and action before execution. `collectors/interactionEvents.ts` uses Event Timing where supported and preserves unsupported/unavailable behavior. `frameWebVitals.ts` returns explicit unsupported/unavailable metrics for missing browser APIs and does not substitute TBT for INP.

Offline coverage exists in `interaction-discovery.spec.ts`, `interactionSafety.spec.ts`, `frameWebVitals.spec.ts`, `interactionArtifacts`/approval tests and local calibration/experiment fixtures. A complete six-page × four-browser interaction inventory with executed observation counts was not generated in this read-only stage.

## 6. Recommendation and seeded-fixture audit

Recommendation rules are in `src/analysis/buildFixes.ts` and cover interaction, render-blocking, server, network, payload, layout-shift, DOM and font categories. `findingRules.ts` deduplicates and deterministically ranks; `findingValidation.ts` requires evidence for actionable findings, rejects low-confidence actionable status, generic unknown culprits and unsupported certainty language. `savings.ts` requires explicit provenance/status and supports not-quantified output.

Local deterministic fixtures exist across `tests/discovery*.spec.ts`, `tests/interaction-discovery.spec.ts`, `tests/unit/experimentRunner.spec.ts`, `tests/unit/calibration.spec.ts`, and aggregation/analysis unit fixtures. No permanent D4 seeded-defect site plus machine-readable expectation file was identified during this audit; this is a planned Stage 8.4 deliverable, not an existing verified capability.

## 7. Publication and privacy blockers

Privacy masking is implemented in `src/privacy.ts` and forbids cookies, authorization/token fields, storage state, post/response bodies, DOM/HTML, screenshots/traces and account-like fields. Existing privacy tests use synthetic values.

The access-check collector (`src/accessCheck.ts`) writes separate `results/access-check/...` artifacts. It is not referenced by `prepareDashboard.ts`, the accepted monitoring index, or the frontend `MonitorPageReport` contract. Therefore access-check redirect/login presentation remains blocked by a missing publication contract.

Known Prompt 6 dependencies remain unproven: multi-file publication atomicity, rollback after failed registry activation/post-check, remote archive/latest consistency, complete publication provenance, and public/private artifact separation across the live transport path. No claim that these are resolved is made here.

## 8. Offline-versus-approval boundary

Can run offline: TypeScript checks; unit/contract tests; synthetic aggregation, analysis, enrichment, preparation and monitoring-index validation; local interaction/fixture tests; frontend Vite component tests; local-only loader tests; privacy and negative identity tests; static synchronization into temporary directories.

Requires explicit production approval and production opt-in: `npm run all` collection, direct performance/element/accessibility/capability specs targeting `vestmind.in`, authenticated session verification, access-check navigation, and any state-changing interaction. Supabase upload, registry activation, deployment, GitHub Actions execution and remote publication require separate authorization and are out of scope.

## 9. Prioritized execution plan

1. **Stage 8.2 — entry points and offline scope:** enumerate selected Playwright tests with discovery-only, compare CLI/batch metadata, and add negative invalid-scope checks without launching browsers.
2. **Stage 8.3 — measurement integrity:** run existing offline metric, lifecycle, browser-capability, interaction and INP tests; map minimum sample policies and status propagation.
3. **Stage 8.4 — seeded local website:** add a permanent local-only defect fixture and expectations; run real collectors locally, never production.
4. **Stage 8.5 — recommendation correctness:** trace every planted finding through attribution, ranking, evidence and savings provenance; add negative unrelated/fabricated recommendation assertions.
5. **Stage 8.6 — offline E2E/dashboard:** trace one synthetic accepted report through manifest → aggregate → analysis → preparation → immutable/index fixture → loader → selected report → Page Detail.
6. **Stage 8.7 — release gate:** rerun affected suites, classify defects by critical/high/medium/low, and issue separate readiness decisions for offline, local pipeline, dashboard correctness, production smoke, CI, static publication and Supabase synchronization.

## 10. Stage 8.1 verification record

Commands executed were read-only inspection commands (`Get-Content`, `rg --files`, `rg`, and PowerShell JSON parsing) against the two local repositories. No Playwright browser test, production URL, Supabase request, upload, deployment, registry activation, or source edit was performed for this stage.

## Recommended next stage

Proceed to Stage 8.2 only after review of this audit. Do not start production collection automatically.
