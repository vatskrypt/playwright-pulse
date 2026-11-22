# Prompt 4.3B Frame-Aware Web Vitals

## Existing lifecycle

VestStudio uses `iframe#frame-master`; VestMonitor uses `iframe#frame-pulse` in `config/pages.json`. Existing performance collection records shell metrics and calls `collectFrameEvidence()` after the main collection, but did not collect independent frame Web Vitals.

## Additive model

`RunResult.frameMetrics` now supports independent observations with `observationScope: 'frame'`, stable run-local `frameId`, sanitized selector/origin, deterministic document identity, browser project, metric name/status/reason, and measurement timestamp. Existing top-level Web Vitals remain shell measurements and are never relabeled or merged with frame values.

`src/frameWebVitals.ts` collects only timing/capability metadata through Playwright frame evaluation. It does not read DOM text, input values, HTML, credentials, query strings or screenshots. Missing frames return no observations; unsupported APIs use the existing metric status contract.

Authenticated `frameMetrics` are rejected by the existing export privacy boundary in `src/privacy.ts`, keeping them local-only/non-publishable by default.

## Offline tests

`tests/unit/frameWebVitals.spec.ts` covers synthetic same-document frame provenance, missing frames and authenticated export rejection. No production or authenticated frames are used.

## Limitations

Cross-origin frame execution depends on Playwright's permitted frame context and is not treated as shell data. Frame reload/detachment reinitialization and frame-level INP interaction correlation require a later focused stage. No production frame collection is enabled, and no existing accepted artifacts were changed.

Verification command:

```powershell
Set-Location 'C:\files\apps\vestmind-testing-dash\playwright-perf'
npm.cmd test -- tests/unit/frameWebVitals.spec.ts tests/unit/interactionSafety.spec.ts tests/webVitals.spec.ts
npm.cmd run lint
```

The managed shell cannot execute Node under `C:\files` because of `EPERM: lstat 'C:\files'`.
