# Stage 8.2B2 — Offline CLI and Dashboard Runner Equivalence

Date: 2026-11-20  
Scope: offline source audit, mocked dashboard dispatch, local test discovery and static validation. No production navigation, live monitoring, authentication, Supabase, publication, registry activation, or deployment occurred.

## 1. Action mapping

| Dashboard/API action | Backend command | Scope | Output | Lifecycle |
|---|---|---|---|---|
| `discover` / frontend discovery action | `tsx scripts/discover.ts --page <id>` | Page/config mode; production guard applies; local fixture supported | Discovery report | Child-process completion returned as HTTP response |
| `test:perf` | `playwright test tests/performance.spec.ts [--project]` | `PAGE` environment plus selected project | Performance artifacts; not a complete manifest | Child-process completion returned as HTTP response |
| `test:elements` | `playwright test tests/elements [--project]` | `PAGE` environment plus selected project | Element artifacts; not a complete manifest | Child-process completion returned as HTTP response |
| `test:a11y` | `playwright test tests/accessibility.spec.ts [--project]` | `PAGE` environment plus selected project | Accessibility artifacts; not a complete manifest | Child-process completion returned as HTTP response |
| `all` | `npm run all` | Full `runBatch.ts` lifecycle | Manifest and category artifacts | Batch runner lifecycle |
| `emit-dashboard` | `tsx scripts/aggregate.ts` | Existing results/batch scope | Dashboard reports | Synchronous child completion |
| `report` | `tsx scripts/renderReport.ts` | Existing artifacts | Rendered report | Synchronous child completion |

The frontend `testRunnerClient.ts` uses `/api/test-runner/*` routes, while the inspected backend router exposes `/api/run-command`. Their naming and lifecycle contracts are not byte-identical; a deployed adapter/server is required before claiming full browser UI equivalence.

## 2. Isolation and safety

The mocked API tests use an ephemeral loopback HTTP server and mocked child processes. No real results root, accepted registry, authenticated storage state, Supabase configuration, or public deployment directory was used. Production authorization is disabled for tests.

## 3. Dashboard dispatch results

The actual `createApiRouter()` dispatch path was exercised with a mocked `spawn` function:

- Production `discover` without server opt-in: HTTP 403, zero child spawns.
- Client `allowProd: true`: HTTP 400, zero child spawns.
- Local fixture page/mode: HTTP 200, command exactly `tsx scripts/discover.ts --page local-fixture`; no `--allow-prod`.
- Unknown action/page/project/mode/extra field: HTTP 400, zero child spawns.

## 4. Executed verification

```powershell
Set-Location C:\files\apps\vestmind-testing-dash\playwright-perf
npx.cmd playwright test tests/unit/serverApi.spec.ts --project=chromium
```

Result: **3 passed**, exit code `0`.

```powershell
npx.cmd playwright test tests/unit/productionGuard.spec.ts tests/config.spec.ts tests/unit/coverageMatrix.spec.ts --project=chromium
```

Result: **24 passed**, exit code `0`.

```powershell
npm.cmd run lint
```

Backend TypeScript: exit code `0`.

```powershell
Set-Location C:\files\apps\vestmind-testing-dash\playwright-pulse
npm.cmd run lint
npm.cmd run build
```

Frontend TypeScript: exit code `0`. Frontend production build: exit code `0`. Build emitted existing Node/Vite and chunk-size warnings only.

## 5. CLI discovery evidence

Previously verified non-executing discovery remains valid:

- Full configured projects: 1,417 tests listed, exit `0`, result count unchanged.
- VestFire public performance with `PAGE=vest-fire`, `MODE=public`, `--project=public`: exactly 5 tests listed, exit `0`.
- Unknown project: exit `1`.

No browser was launched by these `--list` commands.

## 6. Equivalence matrix

| Property | CLI/batch path | Dashboard API path | Result |
|---|---|---|---|
| Page selection | `PAGE`/config | `pageId` → `PAGE` | Equivalent for validated IDs |
| Mode | config/`MODE` | validated `mode` → environment | Equivalent where supplied |
| Browser | Playwright project | validated `project` | Allowlisted; direct category only |
| Production authorization | shared guard / environment | server-side check before spawn; no override | Equivalent for discovery |
| Batch identity | `runBatch.ts` manifest | direct actions do not create full manifest | Intentionally not equivalent; must not be conflated |
| Run count | `RUNS` | validated `runs` | Compatible input, lifecycle differs |
| Artifact status | manifest-backed | direct command result only | Requires separate validation |
| Exit code | process exit | HTTP response with child exit code | Compatible for mocked dispatch |
| Cancellation | batch/CLI behavior | no equivalent `/api/run-command` cancellation contract | Unverified |
| Polling/status | frontend `/api/test-runner/*` | backend `/api/run-command` response | Adapter equivalence unverified |

## 7. Zero-test, cancellation and lifecycle coverage

No safe end-to-end local process fixture was available for the separate frontend `/api/test-runner/*` server in this checkpoint. Therefore zero-test dashboard lifecycle, cancellation cleanup, stale-status isolation, process-tree termination, timeout, crash recovery, and browser UI status polling remain **unverified**. The API tests prove rejected scope does not spawn; they do not prove the separate runner server's cancellation semantics.

No zero-test workaround was added, and no `--pass-with-no-tests` behavior is permitted.

## 8. Artifact validation

The full batch boundary remains `scripts/runBatch.ts`; direct category commands cannot be treated as accepted manifests. Existing `assertPublishable()`, aggregation identity and monitoring-index validators remain unchanged by this stage. No synthetic artifacts were promoted or synchronized.

## 9. Files changed

No additional source changes were required after Stage 8.2B1. Stage 8.2B1 files remain the relevant implementation and regression coverage. This report is the only Stage 8.2B2 file added.

## 10. Remaining Stage 8.3 work

1. Identify and safely isolate the actual frontend `/api/test-runner/*` server implementation.
2. Add local process-fixture tests for starting, completion, failure, cancellation, timeout, crash, stale status and duplicate-run rejection.
3. Verify zero-test behavior through the actual runner server.
4. Compare batch-manifest identity against dashboard-triggered local runs.
5. Add local Chromium UI verification only after the runner adapter is isolated.

## Safety confirmation

No production browser, authenticated session, Supabase, publication, registry, deployment, GitHub Actions, or real dashboard data was accessed. All dispatch tests used local synthetic targets or mocked child processes.
