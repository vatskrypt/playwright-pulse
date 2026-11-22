# Stage 8.2A — Offline Entry-Point Discovery, Scope Isolation and Exit-Code Verification

Date: 2026-11-20  
Scope: offline source audit and non-executing Playwright discovery. No production navigation, collection, authentication, Supabase, publication, registry activation, or deployment was performed.

## 1. Updated entry-point inventory

| Entry point | Classification | Actual implementation | Safe without browser/network? |
|---|---|---|---|
| `npm run discover:batch` | Discovery-only batch | `scripts/runBatch.ts --discovery-only` | Yes; resolves/list-tests and exits before collection |
| `npm run discover` | Production-gated discovery | `scripts/discover.ts` | Only with local fixture URL or explicit production approval |
| `npm run test:perf` | Direct browser execution | `tests/performance.spec.ts` | No; production-gated by test/guard, not a complete batch lifecycle |
| `npm run test:elements` | Direct browser execution | `tests/elements/**` | No; direct artifacts are not a full accepted batch |
| `npm run test:a11y` | Direct browser execution | `tests/accessibility.spec.ts` | No; direct artifacts are not a full accepted batch |
| `npm run probe` | Direct capability browser execution | `tests/capabilities.spec.ts` | No; browser execution, capability artifacts only |
| `npm run all` | Full batch execution | `scripts/runBatch.ts` | No; production opt-in and selected scope required |
| `npm run aggregate` | Offline analysis/artifact generation | `scripts/aggregate.ts` | Yes with isolated results root |
| `npm run analyze` | Offline analysis | `scripts/analyze.ts` | Yes with isolated batch results |
| `npm run interactions:check` | Offline artifact validation | `scripts/interactionsCheck.ts` | Yes |
| `npm run prepare:dashboard` | Artifact preparation | `scripts/prepareDashboard.ts` | Yes; requires valid publishable manifest/index |
| `npm run local:pipeline` | Offline preparation + static sync | `scripts/runLocalPipeline.ts` | Yes with isolated source/destination |
| Frontend `sync-data` | Static synchronization | `playwright-pulse/scripts/syncData.ts` | Yes with isolated paths |
| Frontend `/api/test-runner/*` | Dashboard-triggered runner client | `playwright-pulse/src/data/testRunnerClient.ts` | Not intrinsically safe; delegates to backend API |
| Backend `/api/run-command` | Dashboard command dispatcher | `playwright-perf/src/server/api.ts` | Executes child processes; must be treated as production-capable |

## 2. Playwright discovery results

Commands run from `C:\files\apps\vestmind-testing-dash\playwright-perf`:

```powershell
npx.cmd playwright test --list --project=chromium --project=firefox --project=webkit --project=chromium-unthrottled --project=public --project=auth
```

Result: exit code `0`; 1,417 tests in 58 files were listed. No browser was launched. Result-file count was unchanged (`1637` before and after). The list includes unit/local tests as well as production-capable specs; `--list` itself did not execute test bodies.

```powershell
npx.cmd playwright test tests/performance.spec.ts --list --project=chromium
```

Result: exit code `0`; 30 tests listed (six pages × five runs). No browser launched.

```powershell
$env:PAGE='vest-fire'; $env:MODE='public'
npx.cmd playwright test tests/performance.spec.ts --list --project=public
Remove-Item Env:PAGE,Env:MODE
```

Result: exit code `0`; exactly five VestFire public tests listed. No other page or mode appeared.

```powershell
npx.cmd playwright test tests/performance.spec.ts --list --project=does-not-exist
```

Result: exit code `1`; Playwright reported the unknown project and available project names. This is correctly non-success.

## 3. Scope and matrix verification

Existing offline tests were run:

```powershell
npx.cmd playwright test tests/config.spec.ts tests/unit/coverageMatrix.spec.ts tests/unit/productionGuard.spec.ts --project=chromium
```

Result: `24 passed`, exit code `0`.

Verified by these tests/source paths:

- Valid `PAGE` selection returns only the requested page.
- Unknown `PAGE` fails with a readable error.
- Six-page configuration produces 48 theoretical cells.
- Missing variants are explicit unsupported cells.
- Authenticated visits remain distinct from measured protected pages.
- Local fixture URLs do not require production opt-in.
- Production URLs require explicit opt-in.
- Interaction approval remains independent of production opt-in.

The coverage matrix is classification-first: unsupported, access-check, authenticated-visit and measured-app are separate from execution and acceptance state. The 48 cells are not interpreted as 48 required performance benchmarks.

## 4. Invalid-scope and safety coverage

Confirmed existing coverage includes unknown page, malformed page configuration, invalid project selection, unsupported/missing variants, expired auth state, and production navigation without opt-in. Empty/zero-test behavior is not treated as success by the verified Playwright command: an unknown project exits `1`; a future zero-test assertion should remain an explicit negative test rather than relying on log text.

No unintended result-directory changes occurred during the `--list` runs. No accepted-history or registry files were changed.

## 5. Direct category versus batch runner

`runBatch.ts` is the only inspected entry point that creates a complete manifest, resolves selected pages/modes/projects, performs discovery-only listing, and then executes the category sequence. Direct `test:perf`, `test:elements`, `test:a11y`, and `probe` commands invoke Playwright directly and therefore do not create the same full batch lifecycle. Their artifacts must not be treated as publishable without a separately validated manifest and index.

The direct commands still load the shared Playwright config and page filters, but equivalence with full-batch manifest status and exit classification is not established by source alone.

## 6. Environment-variable audit

Relevant non-secret variables identified:

- Scope: `PAGE`, `MODE`, `PROJECTS`, `PAGES_CONFIG_PATH`, `SETTINGS_CONFIG_PATH`.
- Batch/results: `PULSE_BATCH_ID`, `PULSE_RESULTS_ROOT`, `PLAYWRIGHT_RESULTS_ROOT`, `RUNS`, `WARMUP_RUNS`, `PERF_SCHEDULE_SEED`, `PULSE_COVERAGE_GAPS`, `PULSE_DASHBOARD_OUTPUT_DIR`.
- Safety/auth: `ALLOW_PRODUCTION_TESTS`, `HEADED`, `VEST_TOKEN`/auth configuration, `CDP_URL`.
- Profile/collection: `WARM_CACHE`, browser project selection, configured throttling/cache in settings.
- Frontend local mode: `VITE_LOCAL_ONLY`, `VITE_DATA_BASE_URL`, `PULSE_DASHBOARD_SOURCE`, `PULSE_DASHBOARD_DESTINATION`.
- Publication: Supabase variables and `SUPABASE_SERVICE_ROLE_KEY` (values were not inspected).

`getActivePages()` rejects unknown `PAGE`; `getRequestedMode()` rejects invalid `MODE`; `runBatch.ts` rejects unknown CLI flags. Explicit batch analysis/aggregation paths use `PULSE_BATCH_ID` and do not silently select another batch when configured.

## 7. Offline CLI failure contracts

Source inspection confirms aggregation, analysis, preparation and local pipeline fail when required roots/manifests/identities are absent; `assertPublishable()` rejects incomplete manifests, missing/invalid results, mismatched indexes and non-passed state. Positive full-pipeline execution was intentionally deferred to Stage 8.2B. No real accepted registry was targeted.

## 8. Dashboard runner audit

Frontend client routes are `/api/test-runner/status`, `/run`, `/abort`, `/stop-discover`, `/open-folder`, `/results-count`, and `/report-file`. The backend dashboard router also exposes `/api/run-command` and maps actions to direct Playwright commands, `scripts/discover.ts`, aggregation, reporting, or `npm run all`.

**Confirmed execution-boundary defect (High/P1):** `src/server/api.ts` constructs the `discover` action as `tsx scripts/discover.ts ... --allow-prod` unconditionally. `scripts/discover.ts` maps that flag to `allowProd`, and the discovery guard accepts it as an override. Thus a dashboard-triggered discovery request can opt into production independently of `ALLOW_PRODUCTION_TESTS` and without a separately represented approval ID. This was not invoked.

Expected behavior: dashboard-triggered production discovery must require the same explicit production authorization and interaction approval boundary as CLI execution, or be restricted to local fixtures. Proposed smallest correction: remove the unconditional `--allow-prod` from the API command and require a server-side, auditable approval gate before allowing production discovery. This requires a focused API regression test before Stage 8.2B; no fix was applied in this audit-only checkpoint.

## 9. Side-effect verification

- `--list` discovery exit code was `0` for valid selections and `1` for an invalid project.
- No browser was launched by the commands above.
- Result-file count remained unchanged at 1,637.
- No production URL was opened.
- No Supabase request, upload, publication, registry activation, accepted-history update, or deployment occurred.

## 10. Files changed

Only this report was added:

`playwright-perf/docs/STAGE8_2A_ENTRYPOINT_SCOPE_VERIFICATION.md`

No production or test source files were modified.

## 11. Remaining Stage 8.2B requirements

1. Add an API-level regression test for dashboard discovery authorization and remove/guard the unconditional `--allow-prod` override.
2. Build isolated CLI fixtures for valid and invalid batch manifests and run positive offline aggregation → analysis → preparation.
3. Compare batch-runner and direct-category identity/status artifacts without production navigation.
4. Add explicit zero-test and conflicting-scope subprocess tests.
5. Audit dashboard status polling/cancellation and artifact discovery with a local mock runner.

## Safety confirmation

No production navigation, live monitoring collection, authentication/OTP, Supabase access, deployment, GitHub Actions execution, registry activation, accepted-history modification, or dashboard publication occurred.
