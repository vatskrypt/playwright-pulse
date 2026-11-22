# Prompt 4.2A Metric Statuses and Pre-Persistence Integrity

## Status contract

`MetricStatus` now supports `measured`, `unavailable`, `unsupported`, `failed`, `skipped`, and `invalid`, while retaining historical `not_measured`. Non-measured metrics must have a reason and a null value. `MetricReason` provides typed common reasons while retaining a string escape hatch for historical compatibility.

`validateRunResultForPersistence()` in `src/results.ts` is called by `saveRunResult()` before any normal performance file is written. It checks run/batch/profile identity, required metadata, status/value consistency, finite numeric values, and non-negative durations/CLS values. Errors are sanitized through existing masking before being surfaced.

## CLS behavior

`collectRemainingWebVitals()` no longer converts a supported layout-shift API with no observed value into measured zero. It returns `unavailable` with `no-observation`. A measured zero remains valid when the observer produced a completed numeric observation of zero. A future lifecycle stage must make the observation-window completion explicit.

## Compatibility

Historical `not_measured` values remain accepted. Aggregation already includes only `status === 'measured'` values, so unsupported, failed, invalid and unavailable metrics do not enter numeric summaries. Dashboard validation now accepts the expanded status set and applies null/reason rules to all non-measured statuses. No frontend files or historical artifacts were changed.

## Files changed

- `src/results.ts`
- `src/collectors/webVitals.ts`
- `src/batchIntegrity.ts`
- `src/dashboardValidator.ts`
- `tests/unit/metricIntegrity.spec.ts`

## Verification

Run in normal Windows PowerShell (the managed shell cannot execute Node under `C:\files` because of `EPERM: lstat 'C:\files'`):

```powershell
Set-Location 'C:\files\apps\vestmind-testing-dash\playwright-perf'
npm.cmd test -- tests/unit/metricIntegrity.spec.ts tests/unit/batchIntegrity.spec.ts tests/webVitals.spec.ts
npm.cmd run lint
```

No production collection, authentication, publication, deployment, registry update, or historical artifact rewrite occurred.

## Remaining Stage 4.2B work

LCP candidate lifecycle/completion evidence, browser capability probes, and explicit observation-window completion remain to be implemented. This checkpoint intentionally did not change LCP timing or add INP approvals.
