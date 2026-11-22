# Stage 5.3B — Offline Results-Root Resolution

The failure was caused by pointing `PLAYWRIGHT_RESULTS_ROOT` and `PULSE_ACCEPTED_HISTORY_ROOT` at directories that did not exist. The analyzer previously printed `No results/ directory found.` and returned success-like control flow.

`scripts/analyze.ts` now resolves roots with explicit precedence:

1. `PLAYWRIGHT_RESULTS_ROOT`
2. `PULSE_RESULTS_ROOT`
3. `<cwd>\results`

An explicitly configured missing root now fails with a sanitized resolved path. The selected `PULSE_BATCH_ID` still requires its manifest and passed assessment; no historical fallback is introduced. Accepted history remains optional for `no-compatible-baseline` behavior.

Run with an actually existing fixture:

```powershell
$env:PLAYWRIGHT_RESULTS_ROOT='C:\temp\results'
$env:PULSE_ACCEPTED_HISTORY_ROOT='C:\temp\accepted-history'
$env:PULSE_BATCH_ID='batch-fixture'
npm.cmd run analyze
```

The fixture must contain `batches\batch-fixture\run-manifest.json` and matching result files; the command does not create a synthetic batch automatically. `tests/unit/analyzeRoot.spec.ts` covers precedence and default resolution.

This checkpoint does not expand beyond the current FCP regression integration and does not modify accepted history, frontend code, production artifacts, or publication paths.
