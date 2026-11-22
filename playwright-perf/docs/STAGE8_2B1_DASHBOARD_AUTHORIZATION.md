# Stage 8.2B1 — Dashboard Discovery Authorization and Production Safety

Date: 2026-11-20  
Scope: offline API correction and regression verification only. No production discovery, collection, authentication, Supabase, publication, registry activation, or deployment occurred.

## 1. Original bypass and impact

`src/server/api.ts` handled the dashboard `discover` action by spawning:

```text
tsx scripts/discover.ts --page <pageId> --allow-prod
```

`scripts/discover.ts` maps `--allow-prod` to the discovery guard override. This meant a dashboard button could authorize production discovery independently of the server's `ALLOW_PRODUCTION_TESTS` environment and without an independently represented approval. A saved auth state was not involved in this authorization decision, but the path was still unsafe.

## 2. Corrected command-dispatch flow

The flow is now:

```text
dashboard request → allowlisted API fields/action → page/mode/project validation
→ production URL check + server-side ALLOW_PRODUCTION_TESTS check
→ command construction without --allow-prod → child process
→ existing discovery guard
```

The API no longer appends `--allow-prod`. Production discovery is rejected by the API before spawning unless the server process itself has `ALLOW_PRODUCTION_TESTS=true`. Local fixture URLs remain dispatchable without production opt-in.

Client fields such as `allowProd`, `extraArgs`, arbitrary flags, unknown projects, unknown modes, and unknown actions are rejected. Page IDs are resolved through the configured page loader before dispatch.

## 3. Related action audit

Inspected actions: `discover`, `test:perf`, `test:elements`, `test:a11y`, `report`, `emit-dashboard`, and `all`. No other action was found to inject `--allow-prod`. Direct category commands remain separate Playwright executions and retain their existing guards; they do not become publishable full batches merely because the dashboard starts them.

The dispatcher continues to use an allowlisted action switch and now validates request keys, page IDs, browser projects, modes, and run counts. No unrestricted command or extra-argument field is accepted.

## 4. Files changed

- `src/server/api.ts`
  - Removed unconditional `--allow-prod` from dashboard discovery.
  - Added server-side production authorization check before spawn.
  - Added request-field/action/page/project/mode/run validation.
  - Added injectable spawn boundary for offline API tests.
- `tests/unit/serverApi.spec.ts`
  - Added mocked child-process API tests for authorization, scope, argument rejection, and no-spawn behavior.
- `docs/STAGE8_2B1_DASHBOARD_AUTHORIZATION.md`
  - This report.

## 5. Regression tests

Command:

```powershell
Set-Location C:\files\apps\vestmind-testing-dash\playwright-perf
npx.cmd playwright test tests/unit/serverApi.spec.ts --project=chromium
```

Result: **3 passed**, exit code `0`.

Covered cases:

- Production discovery without server authorization returns HTTP 403 and does not spawn.
- Client `allowProd: true` is rejected and does not spawn.
- Local fixture discovery preserves page/mode scope and produces exactly `tsx scripts/discover.ts --page local-fixture`, with no `--allow-prod`.
- Unknown action/page/project/mode/extra fields return HTTP 400 and do not spawn.

Existing regressions:

```powershell
npx.cmd playwright test tests/unit/productionGuard.spec.ts tests/config.spec.ts tests/unit/coverageMatrix.spec.ts --project=chromium
```

Result: **24 passed**, exit code `0`.

```powershell
Set-Location C:\files\apps\vestmind-testing-dash\playwright-perf
npm.cmd run lint
```

Result: TypeScript passed with exit code `0`.

## 6. Failure reporting

Denied production discovery returns `{ success: false, error: ... }` with HTTP 403. Invalid request data returns HTTP 400. No child process, result artifact, or successful batch state is created for these rejected paths. Error text contains no environment values, tokens, cookies, or credentials.

## 7. Safety verification

All tests used synthetic/local targets or mocked child processes. No production URL was navigated, no browser collection ran, no auth/OTP was used, and no Supabase, registry, accepted-history, publication, deployment, or real-results-root operation occurred.

## 8. Remaining risks and Stage 8.2B2 prerequisites

- The API still exposes direct category actions; their distinction from a complete batch should be made explicit in later local equivalence tests.
- Server-side `ALLOW_PRODUCTION_TESTS=true` remains a powerful process-level opt-in and must not be enabled accidentally in dashboard hosting.
- A production approval/audit mechanism was intentionally not introduced in this focused correction.
- Stage 8.2B2 should verify CLI-versus-dashboard scope/status equivalence with isolated fixtures, zero-test behavior, and mocked status polling/cancellation.

## Safety confirmation

Dashboard discovery no longer receives an unconditional production override. Unauthorized production discovery fails before child-process execution. No production or external side effects occurred.
