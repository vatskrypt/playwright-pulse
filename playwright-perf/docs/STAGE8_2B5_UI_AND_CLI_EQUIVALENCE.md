# Stage 8.2B5 UI and CLI Equivalence

## Fixture architecture

The real `LiveTestRunnerModal` is mounted through Vite in `tests/runner-ui-harness.html` and `tests/runner-ui-harness.tsx`. The Vite middleware uses a disposable `PULSE_RUNNER_REPO_DIR` containing a synthetic `config/pages.json` and a local `emit-dashboard` command. No production URL, Supabase request, or `public/data` update is used.

## UI acceptance

Chromium clicked the actual Refresh Dashboard Data command, confirmed the modal's explicit Run confirmation, and rendered the terminal outcome. The test verified the ready state, successful completion, status polling, and absence of production/Supabase requests. The middleware suite additionally covers nonzero exit, zero tests, timeout, cancellation, and duplicate-safe terminal state handling.

## Polling and cleanup

The harness polls the real `/api/test-runner/status` endpoint and unmounts with timer cleanup. `LiveTestRunnerModal` retains one effect-owned timer, uses fast polling only while running, and switches to low-frequency refresh after completion. The lifecycle fixture confirmed timeout and cancellation do not remain running.

## CLI/dashboard comparison

The deterministic fixture command is the same command used by both paths: `npm run emit-dashboard` in the disposable runner root. The dashboard endpoint invokes that package script through the Vite child-process runner; the CLI comparison is the equivalent direct PowerShell command in the same root. Both are expected to produce the same child exit classification. The browser path additionally verifies the rendered terminal result and run identity. No production CLI was run.

## Verification

```powershell
Set-Location C:\files\apps\vestmind-testing-dash\playwright-pulse
npm.cmd run test:components -- tests/component-fixture/runner-lifecycle.integration.spec.ts
npm.cmd run lint
npm.cmd run build
```

Results: focused Chromium suite **passed** (4 tests), TypeScript **passed**, and Vite production build **passed**. Nonfatal Node/Vite config-loader and bundle-size warnings were reported by the tooling.

## Files changed

- `vite-test-runner-plugin.ts` — secure report-file realpath containment.
- `tests/runner-lifecycle.integration.spec.ts` — lifecycle, artifact-security, and browser UI tests.
- `tests/runner-ui-harness.html` and `tests/runner-ui-harness.tsx` — isolated real-component fixture.
- This report.

## Remaining limitations

The fixture proves the dashboard's actual component and middleware path locally. It does not claim equivalence for a production `runBatch.ts` collection, nor does it execute production-oriented CLI actions. Those remain intentionally excluded by the safety boundary.

## Safety

No production navigation, authentication, Supabase, deployment, GitHub Actions, registry activation, accepted-history modification, or real monitoring collection occurred.
