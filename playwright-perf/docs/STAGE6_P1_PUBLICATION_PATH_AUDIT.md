# Stage 6.P1 Publication Path Audit

Status: read-only audit; no collection, registry activation, synchronization, remote request, or source-code change was performed.

## 1. Current architecture

The implemented path is:

`runBatch.ts` → batch results and `run-manifest.json` → `aggregate.ts`/`emit-dashboard` → `reports/dashboard/index.json` and page/history files → `prepareDashboard.ts` → `playwright-pulse/scripts/syncData.ts` (static) or `publishBatch.ts`/`uploadToSupabase.ts` (remote) → frontend `/data` or Supabase snapshot loading.

The repository has no backend `publishBatch.ts` or `uploadToSupabase.ts`; those equivalents are in `playwright-pulse/scripts/`. The workflow is `.github/workflows/perf-audit.yml`; `.github/workflows/perf-audit-offline.yml` is verification-only.

## 2. Entry points and gates

| Entry point | Validation and destination | Failure/rollback | Assessment |
|---|---|---|---|
| `scripts/runBatch.ts` (`npm run all`) | Collection boundary; writes raw results and manifest. | Batch state is non-success when required execution fails. | Covered as collection, not a publication gate. |
| `scripts/aggregate.ts` (`npm run aggregate`, `emit-dashboard`) | Aggregates selected results and emits dashboard files. | Process failure stops the workflow. | Aggregate identity validation exists; publication still depends on later gates. |
| `scripts/prepareDashboard.ts:19-48` | Reads manifest/index, requires matching batch, calls `assertPublishable`, copies dashboard, enriches each page, applies privacy and diagnostics validation. | Output is rejected before completion; existing source is not changed. | Primary prepared-export gate. |
| `playwright-pulse/scripts/syncData.ts:7-25` | Validates source manifest/index with shared `assertPublishable`, checks page/history files, stages `<destination>.next`, swaps destination. | Rename failure restores `<destination>.previous`. | Static path has a rollback window, but only after source validation. |
| `playwright-pulse/scripts/uploadToSupabase.ts:31-46` | `validatePreparedSource` requires preparation report, matching index batch/outcomes, manifest and `assertPublishable`; then calls `publishBatch`. | No network client is created until source validation passes. | Good preflight boundary; report validation is consistency-oriented, not authenticity. |
| `playwright-pulse/scripts/publishBatch.ts:12-64` | Revalidates manifest/index, page/history identity and diagnostics before transport. | Asset/archive/latest errors are surfaced. | Archive precedes latest; no remote rollback. |
| `scripts/buildMonitoringIndex.ts` → `src/monitoringIndex.ts:124-145` | Validates accepted references and atomically renames one staged index file. | V2 staged file is removed on validation/rename error. | Single-file atomic activation only. |

## 3. `assertPublishable()` compliance

`src/batchIntegrity.ts:127-139` requires `manifest.state === 'passed'`, `assessManifest() === 'passed'`, `endedAt`, successful aggregation, all four categories, passed classified steps, non-sample matching index batch, and no missing/invalid/validation errors. `classifyStep()` also checks discovered/expected counts and required project results.

Covered: required execution status, minimum discovered counts, batch identity at index boundary, mixed category presence, result validation errors, and explicit failure status. `prepareDashboard` and `publishBatch` independently call the gate.

Partial: the function accepts `index: any`, does not itself inspect page files, privacy, accepted registry provenance, or authenticated-content redaction. Those checks are split across preparation/privacy/diagnostics and publisher code. Optional-project handling is only safe when `coverageGaps` is present and the step otherwise passes.

Unverified/missing: a single shared validator for every possible direct caller; direct ad-hoc use of `aggregate.ts` can emit files without preparation.

## 4. Artifact immutability

Accepted references are path-validated in `src/monitoringIndex.ts:47-81` (V2) and report identity is checked against page, batch, mode, browser and profile. Traversal and missing files are rejected. `activateMonitoringIndexV2` stages, reparses and validates, then renames one index (`:133-145`).

The report files themselves are not content-addressed and are not made immutable by this code. A caller with filesystem access can overwrite a referenced page report. Activation does not snapshot or hash all referenced reports, and multi-file report-plus-index activation is not atomic. This is a confirmed P1 risk for registry integrity.

## 5. Registry identity and provenance

V2 supports multiple accepted references per page and distinguishes page, mode, browser, profile, throttling and cache in its duplicate key (`monitoringIndex.ts:85-99`). It stores batch, measured timestamp, report path and diagnostics status. Optional acceptance provenance is limited to `validated-manifest`/`validated-registry` plus `validatedAt`.

Not represented by the current V2 type: scenario type, commit provenance, tool version, machine/runner metadata, or a persisted validation assessment beyond the optional acceptance marker. These must not be inferred. V1 `latestAccepted` is weaker: its identity check verifies page, batch and browser only (`:115-121`) and does not check mode/profile.

## 6. Atomic activation and rollback

Index activation is atomic at the single-file rename boundary. V2 removes a failed staged file. There is no post-activation read/validation rollback, no generation pointer, and no transaction covering referenced page files, history files, assets, and index. Static sync has a staged-directory swap and restores the previous directory only if the second rename fails (`syncData.ts:17-25`); it deletes the previous copy after success. Remote archive/latest updates are separate operations and cannot roll back together.

Therefore “atomic publication” is true only for one local index file or one local directory rename, not for the complete dataset.

## 7. Static synchronization

`syncDashboardData()` validates the source manifest/index, requires every indexed page and history file, copies to `.next`, swaps the destination and retains a temporary `.previous` during the swap. It does not validate every report’s internal identity, accepted registry references, or preparation-report contents. It also does not protect against a source directory being modified while copying.

## 8. Database synchronization

`uploadToSupabase.ts` refuses an explicit source without `preparation-report.json`, requires successful-looking outcomes (`attached`, `investigation-only`, or `metrics-only`), matching index batch and complete page coverage, then calls `assertPublishable`. `publishBatch.ts` performs page/history identity and diagnostics preflight before the first database write. It uploads assets first, archives to `monitor_batches`, then upserts `monitor_snapshots` id `latest` (`:54-62`).

Confirmed risk: asset uploads may remain after a later archive/latest failure; archive success is not undone when latest fails. There is no remote last-known-good pointer or recovery transaction. Direct database calls outside this script are not audited here.

## 9. Manifest status propagation

`RunManifest` records per-step category, projects, required projects, counts, exit code, state, missing/invalid results, validation errors and coverage gaps (`src/batchIntegrity.ts:4-35`). `prepareDashboard` copies the manifest into the prepared export and writes a minimal `preparation-report.json` containing batch ID and page outcomes. The frontend loader can preserve unavailable metrics, but no complete step-status projection into the dashboard contract was found. “Skipped”, “failed”, “unsupported” and “incomplete” therefore remain primarily manifest/report states rather than uniformly rendered dashboard states.

## 10. Test coverage matrix

| Area | Status | Evidence |
|---|---|---|
| Missing/invalid manifest and batch mismatch | Covered | `batchIntegrity` and preparation tests. |
| Result identity / mixed-key rejection | Covered/Partial | batch integrity and aggregation identity suites; direct publisher coverage exists. |
| Minimum runs and required projects | Covered | `classifyStep`/`assertPublishable` tests. |
| Authenticated privacy rejection | Covered/Partial | `assertExportPrivacy` and auth/privacy tests; all direct paths should be reviewed. |
| Multi-profile registry identity | Covered | monitoring-index V2 tests. |
| Artifact immutability/content conflict | Missing | No hash, immutable-copy, or overwrite regression found. |
| Atomic index activation | Covered for staged rename | `monitoringIndex` tests; no multi-file transaction test. |
| Post-activation rollback | Missing | No post-commit validation/rollback path. |
| Static sync failure/rollback | Covered | `scripts/syncData.test.ts`. |
| Supabase archive/latest failure | Partial | `scripts/publishBatch.test.ts` covers errors/order; no remote rollback. |
| Preparation-report semantic validation | Partial | Presence, batch and page coverage are checked; no signed/authenticity or fatal-error schema. |
| Status propagation to dashboard | Missing/Partial | Manifest is copied; no complete UI status contract. |

## 11. Confirmed defects versus unverified risks

Confirmed defects/limitations:

1. Multi-file publication is not atomic; reports can be changed independently of an activated index.
2. Remote publication has no rollback when archive succeeds but latest fails, and asset uploads can remain after failure.
3. V1 registry validation is weaker than V2 for mode/profile identity.
4. Preparation-report validation is a consistency check, not authenticity or full fatal-error validation.
5. Provenance fields requested by the broader contract (commit/tool/machine/scenario) are not persisted in monitoring references.

Unverified risks requiring a future controlled test: concurrent source mutation during copy, direct callers bypassing prepared export, and remote database policies/permissions.

## 12. Minimal roadmap

- **6.P2:** unify a typed publication preflight result used by preparation, static sync and upload; validate preparation-report semantics and all referenced report identities.
- **6.P3:** introduce immutable/versioned artifact bundles and a generation-pointer activation protocol; retain last-known-good on post-check failure.
- **6.P4:** add remote publication transaction/recovery semantics, provenance fields, and manifest-status projection into the frontend; then run offline negative tests before any controlled activation.

## Safety confirmation

This audit performed no production navigation, authentication, Supabase reads/writes, registry activation, deployment, workflow execution, or historical artifact modification. Only the audit document was created.
