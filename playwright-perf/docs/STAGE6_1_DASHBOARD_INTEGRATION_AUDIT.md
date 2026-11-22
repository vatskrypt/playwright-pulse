# Stage 6.1 — Playwright Pulse dashboard integration audit

## Scope and safety

Read-only audit of `playwright-perf` and `playwright-pulse`. No production navigation, authentication, Supabase access, deployment, registry activation, or artifact modification was performed.

## Actual data flow

```text
Playwright run results
  -> results/<mode>/<page>/<browser>/*.json
  -> scripts/aggregate.ts
  -> reports/dashboard/index.json + pages/<page>.json + history/<page>.json
  -> scripts/analyze.ts -> fixes.json
  -> scripts/prepareDashboard.ts
       -> analysisEnrichment.ts / diagnosticsPublishing.ts validation
       -> isolated prepared dashboard directory
  -> scripts/syncData.ts / uploadToSupabase.ts
  -> playwright-pulse loadMonitorData.ts
       -> MonitorDataset normalization / diagnostics normalization
       -> Overview, PageView, findings and history components
```

There is also a newer backend-generated `monitoring-index.json` path:

```text
accepted artifact registry -> buildMonitoringIndex.ts -> monitoring-index.json
  -> loadUnifiedMonitoringIndex/loadUnifiedMonitoringData -> App.tsx
```

The unified path preserves independent page references, but its adapter currently synthesizes a frontend index with an empty shared `batchId`; page identity remains in each accepted report.

## Backend artifact inventory

| Concern | Authoritative source | Observed behavior |
|---|---|---|
| Current batch | `run-manifest.json`, `PULSE_BATCH_ID` | Explicit batch analysis validates manifest identity and publishable state. |
| Per-page metrics | raw `RunResult`, aggregate page JSON | Metrics retain typed status; unavailable values are not converted to zero. |
| Browser/profile | run metadata and accepted references | `pageId`, mode, browser, profile, cache and throttling are validated in aggregation/analysis. |
| Coverage | manifest steps, `missingResults`, `coverageGaps`, dashboard index | Incomplete batches are rejected by `assertPublishable`; optional gaps must be explicit. |
| Findings | `fixes.json`, enriched page output | `buildFixes()` is evidence-gated; unresolved evidence becomes investigation-only. |
| Regression | `scripts/analyze.ts`, `acceptedHistory.ts` | FCP is integrated; `regressions` is always serialized, including explicit unavailable status. |
| Diagnostics | `analysisEnrichment.ts`, `diagnosticsPublishing.ts` | Identity, batch quality, evidence and savings provenance are validated before preparation. |
| Privacy | `mask.ts`, privacy validators, preparation/publishing gates | Authenticated artifacts are subject to masking and publication checks; no bypass is present. |

## Frontend loading and component inventory

- `src/data/loadMonitorData.ts` first uses Supabase when configured unless `VITE_LOCAL_ONLY=true` (or `?localOnly=1`), then loads `/data/index.json`, `/data/pages/<id>.json`, and `/data/history/<id>.json`.
- `loadUnifiedMonitoringData()` loads `/data/monitoring-index.json` and each accepted `pages/...` reference, creating unavailable page reports when no accepted reference exists.
- `App.tsx` prefers unified loading when available and otherwise uses the legacy loader.
- `DiagnosticsOverview` maps configured products to reports and currently prefers Chromium when selecting a browser report.
- `PageView` normalizes diagnostics from the selected browser report and renders metrics, waterfall, insights and evidence findings.
- `EvidenceFindingsPanel` renders backend-ranked actionable and investigation findings, evidence and savings labels.

## Six-page coverage matrix

| Page | Mode(s) configured | Dashboard representation | Current acceptance state |
|---|---|---|---|
| vest-home | public | configured product / unified unavailable entry | Depends on accepted reference; no measured data must remain unavailable. |
| vest-call | public (auth URL also configured) | configured product / report if accepted | Historical incomplete batches must not be accepted. |
| vest-folio | public and auth URL | configured product / report if accepted | Independent batch/profile required. |
| vest-fire | public and auth URL | configured product / accepted report | VestFire is the known accepted candidate when its immutable report validates. |
| vest-studio | auth, iframe `#frame-master` | configured product / unavailable until accepted | Authentication and iframe evidence are required. |
| vest-monitor | auth, iframe `#frame-pulse` | configured product / unavailable until accepted | Authentication and iframe evidence are required. |

Configuration is not measurement: page definitions enumerate intended pages, while accepted references determine current availability.

## Data-contract map

| Dashboard feature | Backend field/source | Loader/component | Missing-data behavior |
|---|---|---|---|
| LCP/INP/CLS/FCP/TTFB | typed `MetricValue` and aggregate summaries | `loadMonitorData`, metric cards, `PageView` | Should remain unavailable/unsupported with reason; no zero substitution. |
| Waterfall/network | `networkFootprint.resourceWaterfall`, slow requests, API calls | page report adapters and waterfall components | Absent sections are unavailable. |
| Runtime errors | `runtimeHealth` | report adapters/diagnostic panels | Empty or unavailable; not a passing result. |
| Accessibility | accessibility result and dashboard sections | page report consumers | Coverage status must remain explicit. |
| Element checks | element result artifacts and manifest | dashboard contract | Failed/skipped/auth-expired states must not appear passed. |
| Statistics | median/min/max/n/P25/P75/IQR metadata | report and history consumers | Historical readers may ignore additive fields; missing values remain null. |
| Regression | `regressions` in `fixes.json` | current consumers largely tolerate additive field | Explicit unavailable/no-compatible-baseline/insufficient-evidence required. |
| Findings | `topFive`, `more`, evidence references, attribution | diagnostics normalization and findings panels | No evidence means investigation-only; no fabricated actionable fix. |
| Savings | `saving.method`, `SavingsResult`, provenance | findings components | Measured/estimate/upper-bound labels only; unsupported values not quantified. |
| Accepted history | independent hashed registry | backend analysis | Read-only lookup; not automatically promoted or merged. |

## Identity and status findings

Backend identity checks are substantially stronger than the legacy frontend report shape. The unified index supports independent accepted page references, but `loadUnifiedMonitoringData()` currently returns a synthetic frontend index with `batchId: ''`; this is truthful about independent batches but loses a convenient top-level current-batch field.

The legacy loader can still select Supabase before static data unless local-only mode is enabled. Static fallback is safe only when the loaded index and page reports pass validation. Components generally select Chromium by default; browser/profile switching must be verified across every metric and diagnostic section to ensure no stale Chromium fallback is used.

Statuses are represented in backend typed metrics and manifest states. Risk areas are adapter-level flattening, generic unavailable text without reasons, and legacy reports whose page-level summaries predate diagnostics provenance. These require regression tests rather than relaxed validation.

## History and recommendation gaps

Implemented backend capabilities include accepted-history identity, FCP regression serialization, evidence references, attribution confidence, savings provenance, and overlap caps. The frontend normalization/types do not expose every additive backend field uniformly (notably full regression metadata, P25/P75/IQR, overlap assumptions and all coverage details). These fields are therefore implemented in the backend but only partially integrated in UI consumers.

## Privacy/publication risks

The safe path is `prepareDashboard.ts` plus `assertPublishable()` and diagnostics validation. Authenticated and iframe observations must remain behind accepted, sanitized references. The main operational risk is choosing legacy static/Supabase fallback data without an explicitly validated unified index; no publication gate should be weakened to populate missing pages.

## Test inventory

Covered: aggregation identity, batch integrity, accepted-history matching, regression helper classification, diagnostics normalization, component findings behavior, local-only loading safeguards.

Partial: six-page current-data rendering, unified index browser acceptance, profile selector consistency across all charts, regression rendering, accepted-history display, authenticated iframe coverage, and complete dashboard validator-to-loader integration.

Missing: a single offline end-to-end test that starts from a validated multi-page accepted registry, loads all six reports through the actual Vite frontend, and asserts that each page retains its own batch/profile/timestamp without fallback.

## Minimal implementation plan

### Stage 6.2

1. Keep the backend-generated unified index as the only page registry; include all six configured pages with explicit unavailable entries.
2. Preserve per-page accepted references and expose page-level batch/browser/profile/timestamp in the frontend model rather than inventing a shared batch.
3. Make Overview render unavailable, incomplete, auth-blocked and not-measured states distinctly.
4. Ensure browser/profile selection scopes metrics, history, diagnostics and findings together.
5. Add one Vite/Playwright offline fixture covering one accepted page plus five unavailable pages.

### Stage 6.3

1. Expose additive statistics, regression status, diagnostics evidence and savings provenance through normalization.
2. Render regression and savings labels only from validated backend fields.
3. Add negative fixtures for stale batches, wrong profiles, invalid references, missing metrics and private artifacts.
4. Run frontend typecheck, build, unit tests and browser tests with local-only mode.

## Confirmed defects versus risks

Confirmed: legacy and unified loaders are parallel paths; unified frontend index loses a shared batch field by design; frontend normalization does not expose every backend provenance/statistics field; full six-page accepted-data browser coverage is not demonstrated.

Unverified risks: whether every deployed static handoff serves immutable report paths, whether all browser selectors update every downstream component, and whether authenticated iframe diagnostics are publishable for current batches.

## Safety confirmation

This was a read-only audit. No source files, production data, Supabase records, accepted-history files, dashboard artifacts, or deployment configuration were modified.
