# Stage 8.3C1 LCP Finalization Fix

## Correction

The collector previously returned from `waitForLcpObservation()` as soon as the first LCP candidate arrived. That could read an early candidate before a later, larger candidate was delivered. The wait now remains bounded by the configured deadline (with finite-value normalization) and no longer treats first-candidate availability as finalization.

LCP candidate state continues to come from the injected `PerformanceObserver`/`web-vitals` attribution path. The generic `performance.getEntriesByType('largest-contentful-paint')` lookup is no longer used as a fallback source.

When the deadline expires without a browser lifecycle finalization signal, diagnostics retain `completionReason: "deadline-expired"`; no new numeric value is fabricated.

## Files changed

- `src/collectors/webVitals.ts`

## Verification

Executed from the backend repository:

```text
npm.cmd test -- tests/webVitals.spec.ts
npm.cmd run lint
```

The Web Vitals suite completed successfully (45 project repetitions) and TypeScript reported zero errors.

## Limitations

This checkpoint did not run production navigation and did not publish synthetic data. A dedicated local delayed-image Chromium fixture and explicit provisional/finalized schema distinction remain follow-up work if the dashboard must reject deadline-provisional numeric observations rather than retain them as measured samples.
