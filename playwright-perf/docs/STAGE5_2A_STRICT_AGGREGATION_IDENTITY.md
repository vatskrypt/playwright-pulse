# Stage 5.2A — Strict Aggregation Identity and Batch Selection

## Changes

- Added `src/analysis/identity.ts`, a typed canonical identity for page, mode, browser, profile fingerprint, throttling configuration and cache mode.
- `aggregateRuns()` now requires complete identity, one batch, and unique run IDs; mixed identities fail closed instead of being silently filtered.
- `scripts/analyze.ts` now requires an explicit `PULSE_BATCH_ID` to have a matching, passed manifest whose `assessManifest()` result is also passed.
- Added offline identity regression coverage in `tests/unit/aggregationIdentity.spec.ts`.
- Updated the existing analysis fixture with explicit batch/mode/profile/cache identity.

## Canonical key

The key is a deterministic JSON serialization of:

`{ pageId, mode, browser, profileFingerprint, throttling: { applied, profile }, cacheMode }`

Object keys are sorted recursively. Batch ID is a separate mandatory boundary and must match across every run in one aggregate.

## Safeguards

Missing identity, missing cache mode, missing profile fingerprint, mixed throttling profiles, mixed modes/pages/browsers, cross-batch input and duplicate run IDs now throw. Historical files are not modified. The existing publication gate and MonitoringIndex contracts are unchanged.

## Verification

Tests were not executable in the managed shell because Node/npm execution under `C:\files` is blocked by the environment's EPERM policy. Run from ordinary Windows PowerShell:

```powershell
Set-Location 'C:\files\apps\vestmind-testing-dash\playwright-perf'
npm.cmd test -- tests/unit/aggregationIdentity.spec.ts tests/unit/analysis.test.ts tests/unit/batchIntegrity.spec.ts tests/aggregator.spec.ts
npm.cmd run lint
```

No production collection, authentication, Supabase, deployment, registry activation, or historical artifact modification occurred.

## Deferred to Stage 5.2B

Statistics expansion, outlier integration, confidence/variance classification, full-key previous accepted-baseline selection, and history storage changes remain intentionally out of scope.
