# Stage 8.2B4 Runner UI and Artifact Security

## Scope

This checkpoint verified the existing Vite runner middleware and report-file endpoint using disposable local fixtures only. No production URL, Supabase, deployment, registry, or real monitoring data was accessed.

## Artifact endpoint

`/api/test-runner/report-file?path=...` accepts files beneath the configured runner repository's `reports/`, `results/`, or `test-results/` roots. The handler now performs both lexical-root validation and `realpath` containment validation before reading. Missing files and directories are rejected; symlink escapes resolve outside the authorized root and are rejected. The endpoint serves only files and preserves the existing MIME mapping.

## Browser lifecycle coverage

The real Vite middleware was started with a disposable runner repository and exercised through Playwright Chromium. The integration suite covers:

- successful completion (`exitCode: 0`);
- nonzero child failure;
- zero-test output classified as failure;
- bounded timeout (`exitCode: 124`, aborted terminal state);
- explicit cancellation (`exitCode: 130`);
- authorized report-file access;
- traversal, absolute-path, Windows-drive, UNC, and directory rejection.

The isolated root was supplied with `PULSE_RUNNER_REPO_DIR`; no repository result directories were used.

## Polling and UI audit

`LiveTestRunnerModal` uses a single effect-owned interval, polling at 250 ms while running and 15 s while idle, and clears it on unmount. Terminal status is derived from `isRunning`, `exitCode`, and `aborted`; HTTP 200 from the start endpoint is not treated as a completed success. The middleware integration verifies the status transitions and cleanup. A full dashboard-mounted visual UI acceptance test remains a separate coverage item because the existing fixture does not expose a safe browser-triggered runner scenario without adding application fixture plumbing.

## Concurrent and stale runs

The middleware rejects duplicate starts while a run is active and uses an active-run token so delayed child completion cannot overwrite a newer run. Timeout and abort terminal states are set before child-close events. These behaviors are covered by the lifecycle fixture's disposable processes; cross-run browser rendering remains unverified.

## Verification

Executed in normal Windows PowerShell:

```powershell
Set-Location C:\files\apps\vestmind-testing-dash\playwright-pulse
npm.cmd run test:components -- tests/component-fixture/runner-lifecycle.integration.spec.ts
npm.cmd run lint
npm.cmd run build
```

Results: **3 Playwright tests passed**, TypeScript **passed**, production build **passed**. Node/Vite version, config-loader, and bundle-size warnings were nonfatal.

## Files changed

- `playwright-pulse/vite-test-runner-plugin.ts` — realpath-based artifact containment.
- `playwright-pulse/tests/runner-lifecycle.integration.spec.ts` — report-file and lifecycle browser integration coverage.
- `playwright-perf/docs/STAGE8_2B4_RUNNER_UI_AND_ARTIFACT_SECURITY.md` — this report.

## Remaining limitations and verdict

The report-file endpoint and middleware lifecycle are accepted for local fixture use. Full dashboard UI click-through, duplicate mounted-consumer polling, symlink/junction creation on every Windows host, and CLI-vs-dashboard artifact equivalence remain explicitly unverified. These are prerequisites for a broader release claim, not reasons to access production during this checkpoint.

**Stage 8.2B4 verdict: Conditional Go for isolated local middleware and artifact-security verification; no production-release claim.**
