# Prompt 4.2B LCP Observation Lifecycle

## Changes

- `src/collectors/webVitals.ts` now records non-sensitive main-document LCP diagnostics: API support, observer registration, candidate count, latest candidate timestamp, initialization/extraction times, visibility, lifecycle scope and bounded completion reason.
- Added `waitForLcpObservation()` with a configurable deadline (`LCP_OBSERVATION_DEADLINE_MS`, clamped to 250–10,000 ms). The default is 3 seconds.
- `tests/performance.spec.ts` now waits on that bounded observation window before extracting LCP instead of using the previous fixed 1-second wait.
- LCP results retain the diagnostics under `WebVitalMetric.observation`; no DOM text or screenshots are added by this change.

## Status mapping

- Unsupported runtime API: `unsupported` / `browser-api-unsupported`.
- Observer registration exception: diagnostic completion `observer-registration-failed`; no fabricated value is produced.
- Supported API with no candidate before deadline: `not_measured` / `lcp-not-observed`.
- Candidate observed: `measured` with finite timestamp/value and `candidate-observed` diagnostics.
- Hidden document before observation: diagnostic completion `document-hidden`; no value is fabricated.
- Invalid values remain rejected by the Stage 4.2A pre-save validator.

## Scope and limitations

Diagnostics are explicitly `main-document` scope. BFCache and prerender activation are recorded only as unsupported/unverified lifecycle cases; no cross-origin iframe Web Vitals are collected. INP qualification, sampling, settling and outlier policy remain unchanged.

## Verification

No production navigation, authentication, publication, deployment or historical artifact modification occurred. Run from normal Windows PowerShell (managed shell has `EPERM: lstat 'C:\files'`):

```powershell
Set-Location 'C:\files\apps\vestmind-testing-dash\playwright-perf'
npm.cmd test -- tests/webVitals.spec.ts tests/unit/metricIntegrity.spec.ts
npm.cmd run lint
```
