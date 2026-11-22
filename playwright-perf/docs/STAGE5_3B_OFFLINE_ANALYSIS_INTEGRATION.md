# Stage 5.3B — Accepted-History Offline Analysis Integration

`scripts/analyze.ts` now optionally reads the Stage 5.3A accepted-history registry when `PULSE_ACCEPTED_HISTORY_ROOT` is supplied. Current-batch analysis remains explicitly selected with `PULSE_BATCH_ID` and requires a passed manifest. The registry is read-only during analysis.

For the current aggregate identity, the analyzer retrieves the exact previous accepted entry and serializes an additive `regressions` array. The initial integration emits the FCP comparison using the existing `compareAcceptedBaseline()` semantics; missing compatible history produces `no-compatible-baseline`, while insufficient current samples produce `insufficient-evidence`.

Accepted-history records now retain the baseline metric value required for offline comparison. Existing records without that field remain legacy/unverifiable and are not promoted automatically.

Example offline invocation:

```powershell
$env:PULSE_BATCH_ID='batch-fixture'
$env:PULSE_ACCEPTED_HISTORY_ROOT='C:\temp\accepted-history'
$env:PLAYWRIGHT_RESULTS_ROOT='C:\temp\results'
npm.cmd run analyze
```

No browser, network, Supabase, publication, history promotion, frontend, or historical artifact rewrite is performed by this path.
