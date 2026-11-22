# Stage 8.2B3 — Actual Dashboard Runner Lifecycle, Cancellation and Zero-Test Verification

Date: 2026-11-20  
Scope: local source audit and safe static validation. No production navigation, live monitoring, authentication, Supabase, publication, registry activation, or deployment occurred.

## 1. Actual runner location and execution path

The frontend runner is implemented by the Vite plugin:

`playwright-pulse/vite-test-runner-plugin.ts`

It is registered by `vite.config.ts`; it is not the backend Express `/api/run-command` router.

```text
Pulse UI
  → src/data/testRunnerClient.ts
  → Vite middleware in vite-test-runner-plugin.ts
  → request validation / currentRun state
  → npm/tsx child process in playwright-perf
  → results and reports/dashboard
  → status JSON returned by the same middleware
```

| Endpoint | Implementation | Behavior |
|---|---|---|
| `/api/test-runner/status` | Vite plugin, `currentRun` | Returns current lifecycle snapshot |
| `/api/test-runner/run` | Vite plugin, command-step builder and `spawn` | Starts one sequential run; rejects concurrent run |
| `/api/test-runner/abort` | Vite plugin, `killActiveProcessTree()` | Windows `taskkill /T /F`; marks exit 130/aborted |
| `/api/test-runner/stop-discover` | Vite plugin stop-file writer | Requests graceful discovery-watch stop |
| `/api/test-runner/results-count` | Vite plugin recursive counter | Counts backend result JSON files |
| `/api/test-runner/report-file` | Vite plugin path-boundary handler | Serves only reports/results/test-results descendants |

These endpoints do not delegate to backend `/api/run-command`; authorization must therefore be enforced independently.

## 2. Confirmed defects and corrections

The runner still appended `--allow-prod` for `discover`, `discover-fast`, and `discover-watch`. It also accepted arbitrary request keys and did not validate page, mode, project, or run-count scope before process creation.

Corrections in `playwright-pulse/vite-test-runner-plugin.ts`:

- Removed unconditional `--allow-prod` from all discovery variants.
- Added request type/key allowlisting.
- Added mode, browser-project and run-count validation.
- Added configured page and mode validation.
- Added pre-spawn production discovery rejection unless the server process explicitly has `ALLOW_PRODUCTION_TESTS=true`.
- Added an active run token so an old child `close` event cannot update a newer run's state.

No new production approval mechanism was introduced.

## 3. Lifecycle findings

The implementation has explicit idle/running/finished/aborted snapshots and rejects a second start with HTTP 409 while `currentRun.isRunning` is true. Child exit codes are retained and nonzero steps propagate a nonzero overall result. Aborts set `aborted: true` and `exitCode: 130`; the process tree is terminated on Windows with `taskkill /T /F`. Timeout termination now also closes the run as aborted with exit code `124`, preventing a stale running state.

The active-run token correction protects against stale child completion after a subsequent run starts. Full timeout/crash/process-tree integration remains unverified because the Vite middleware is not exposed as a standalone injectable server in the existing test harness.

## 4. Zero-test, cancellation and UI status coverage

The real Vite middleware is now exercised by `tests/runner-lifecycle.integration.spec.ts` through the existing component test configuration. It verifies successful completion, nonzero child exit, zero-test output classification, bounded timeout termination, and explicit cancellation using a disposable `PULSE_RUNNER_REPO_DIR`. Stale-run protection, duplicate polling, and browser UI rendering remain separate coverage items.

The implementation does not add `--pass-with-no-tests`; any zero-test behavior must be verified through the actual runner in Stage 8.3 or a dedicated isolated server seam.

## 5. Polling audit

`LiveTestRunnerModal.tsx` polls at 250 ms while running and 15 seconds while idle. The effect depends on `isOpen` and `isRunning`, so it is cleaned up on unmount and switches to the idle interval after completion. The prior Stage 7 audit recorded excessive polling in a real session; this checkpoint did not execute the dashboard UI and therefore does not claim that the observed volume is resolved.

## 6. Artifact boundaries

`report-file` resolves paths under `reports`, `results`, or `test-results` and rejects outside paths. The integration test injects an isolated temporary runner repository through `PULSE_RUNNER_REPO_DIR`; no real repository result root is used. Full report-file traversal and wrong-batch artifact assertions remain separate coverage items.

## 7. Verification commands and results

```powershell
Set-Location C:\files\apps\vestmind-testing-dash\playwright-pulse
npm.cmd run test:components -- tests/component-fixture/runner-lifecycle.integration.spec.ts
npm.cmd run lint
npm.cmd run build
```

Results: lifecycle integration **2 passed** (including success, nonzero exit, zero-test, timeout and cancellation assertions), exit code `0`; TypeScript **passed**, exit code `0`; production build **passed**, exit code `0`. Existing Node/Vite version, config-loader and chunk-size warnings were nonfatal.

Focused API authorization tests from Stage 8.2B1 remain the regression reference:

```powershell
Set-Location C:\files\apps\vestmind-testing-dash\playwright-perf
npx.cmd playwright test tests/unit/serverApi.spec.ts --project=chromium
```

Result: **3 passed**, exit code `0` (backend router; separate from the Vite runner).

## 8. Files changed

- `playwright-pulse/vite-test-runner-plugin.ts`
- `playwright-perf/docs/STAGE8_2B3_RUNNER_LIFECYCLE.md`

No production data, accepted history, registry, Supabase snapshot or deployment artifact was modified.

## 9. Follow-up corrections

The runner now also supports `PULSE_RUNNER_REPO_DIR` for an explicitly isolated local runner root and `PULSE_RUNNER_TIMEOUT_MS` for a bounded disposable-run timeout. A child output containing `No tests found`/`0 tests` is classified as exit code 1 instead of success. These controls are intended for local verification and must not be used to redirect production publication paths.

## 10. Stage 8.3 readiness verdict

**Conditional Go for offline runner lifecycle integration.** The actual Vite middleware now passes disposable-child success, nonzero-exit, timeout, and cancellation checks with an isolated runner root. This does not constitute production readiness: browser UI polling, zero-test integration, report-file boundary tests, and end-to-end artifact publication remain outside this focused test and must stay explicitly unverified.

## Safety confirmation

No production browser, VestMind URL, authenticated session, Supabase, publication, registry activation, deployment, or GitHub Actions execution occurred.
