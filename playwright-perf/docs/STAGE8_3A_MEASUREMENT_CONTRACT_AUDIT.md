# Stage 8.3A Measurement Contract Audit

## Executive findings

This is a read-only source audit. No browser was launched, no production URL was contacted, and no collector or historical artifact was changed.

The pipeline has explicit metric statuses and identity validation, and it does not use TBT as an INP fallback. Chromium-only CDP metrics are correctly marked unavailable when CDP is absent. The highest-risk confirmed source issue is in `src/collectors/webVitals.ts`: FCP and TTFB fallback branches test `value !== null`, so an `undefined` callback value can be converted with `Number(undefined)` and serialized as a non-finite measured value before downstream validation. This requires an offline regression test and a later minimal correction.

Other concerns below are audit uncertainties or coverage gaps, not claimed runtime failures.

## Metric inventory and contract matrix

| Metric/observation | Collector/source | Unit/scope | Browser capability | Status/validation | Aggregation/consumer |
|---|---|---|---|---|---|
| LCP | `collectors/webVitals.ts` (`web-vitals`, native PerformanceObserver) | ms, top document | Chromium supported; Firefox/WebKit explicitly unavailable where entry type absent | measured, not_measured, unsupported; metric integrity rejects invalid numbers | median/min/max/percentiles; PageView and reports |
| INP | `collectors/webVitals.ts`, `collectors/interactionEvents.ts`, `interactions.ts` | ms, configured interaction/page | Event Timing-dependent; unsupported browsers remain unsupported | not_measured when no configured interaction or no event; never TBT fallback | aggregate vitals; diagnostics/PageView |
| CLS | `web-vitals` CLS callback and attribution collector | unitless, page | `layout-shift` dependent | measured or unsupported/unavailable | median and rating |
| FCP | `web-vitals` plus paint-entry cross-check | ms, page | paint entry dependent | measured/not_measured/unsupported; undefined fallback risk noted above | aggregate and dashboard |
| TTFB | `web-vitals` plus Navigation Timing `responseStart` | ms, navigation | Navigation Timing | measured or unavailable | aggregate and dashboard |
| DOMContentLoaded/load event | `collectors/navigationTiming.ts` | ms, navigation | Navigation Timing | unavailable when source timing missing | navigation segment aggregation |
| Total navigation and segments | `collectors/navigationTiming.ts` | ms and % | Navigation Timing | typed `MetricValue`; identity/finite validation | `scripts/aggregate.ts` |
| Requests/status/redirects | `collectors/network.ts` | count, response classes | Playwright request/response events | measured counts; failed requests retained in status distribution | dashboard footprint |
| Resource sizes/page weight | `collectors/network.ts` | bytes, page/request | response/body-size hooks; unavailable when size unsupported | measured or unavailable, not zero fallback | category totals/waterfall |
| Slow requests/waterfall | `collectors/network.ts` | ms/bytes, request | Playwright timing and sizes | timing-bearing requests only | reports and findings |
| API latency/percentiles/error rate | `collectors/network.ts`, `scripts/aggregate.ts` | ms/count/% | identified API requests | sample count preserved; P95/P99 confidence flags | report/dashboard API section |
| Long tasks/LoAF | injected observers in `webVitals.ts`, `evidence/loaf.ts` | ms/count, page | entry-type dependent | explicit support flag; unavailable where unsupported | runtime/evidence diagnostics |
| CDP layout/script/task duration | `collectors/network.ts` via `Performance.getMetrics` | ms, Chromium page | Chromium CDP only | unavailable with explicit unsupported reason | report runtime section |
| JS errors/console/page errors | runtime collector and performance test hooks | count/list, page/frame | Playwright page/frame events | failed observations retained as evidence | runtime health |
| Accessibility | `a11yCollector.ts`/accessibility tests | violations/nodes, page | axe/Playwright | measured or failed test result | accessibility report |
| DOM elements/interactions | element specs and `interactions.ts` | status/count, page/frame | Playwright locator/frame scope | passed/failed/blocked/skipped | baseline and interaction report |
| Browser capabilities | `src/capabilities.ts` and capability tests | booleans/lists, browser | runtime API probe | supported/unsupported evidence | manifest/capability report |

Derived values (ratings, percentages, percentiles, API error rate, residual parse time) are not raw measurements and must retain source sample counts and reasons.

## Web Vitals audit

`performance.spec.ts` injects observers before navigation, reads LCP before interactions, then collects remaining vitals after scripted interactions. LCP has buffered native and web-vitals paths plus an observation deadline. CLS is supplied by web-vitals, which applies its session-window algorithm; the separate attribution collector is evidence, not a replacement metric. INP is based on Event Timing/web-vitals and is explicitly `not_measured` when no approved interaction exists; TBT/long-task duration is not used as INP.

Navigation Timing uses `responseStart` for TTFB, paint entries for FCP cross-checking, and `loadEventEnd`/milestones for navigation segments. Missing entries generally remain unavailable. Iframe evidence is represented separately by `frameId`/`isMainFrame`; it must not be presented as top-level metrics.

Confirmed defect: in `collectRemainingWebVitals`, `data.fcp !== null` and `data.ttfb !== null` are insufficient guards for `undefined`; a non-finite value can be created before metric validation. Recommended Stage 8.3B test: mock undefined callbacks with valid paint/navigation absence and assert `not_measured`/`unavailable`, never `measured` or NaN.

Unverified without runtime experiments: observer registration timing under very early paint, web-vitals callback timing at teardown, and cross-engine behavior for buffered Event Timing.

## INP and interaction evidence flow

`config/pages.json` interactions are normalized, approval/selector/frame checks occur in `interactions.ts`, actions execute through Playwright locators, and Event Timing is observed by the injected collector. Results retain interaction names, outcomes, steps, frame scope and failure reasons; `interactionCoverage` records configured/successful/failed counts and missing-INP reasons. No interaction configured, blocked locator, timeout, unsupported Event Timing, and no qualifying entry are distinct source states, although the frontend adapter should be checked for preservation.

The system does not prove that an arbitrary scripted delay equals INP. Stage 8.3B should test multiple events per interaction, no qualifying event, and iframe-scoped interactions.

## API/network audit

`collectors/network.ts` records Playwright request timing, response status, resource type, transfer/body/header sizes, redirects and failures. API latency is derived from timed API calls and aggregated with the shared linear-interpolation percentile implementation in `src/stats.ts`; P95 is low-confidence below 20 samples and P99 below 100. Failed calls remain in status/error-rate data; only timed observations enter latency distributions.

Potential semantic limitation: request `responseEnd` is wall-clock request duration, not server processing time. Reports should retain that label. Cross-origin timing and unavailable size data are represented as unavailable, but Stage 8.3B should assert no zero substitution for missing size/timing and verify redirect/timeout classification.

## Runtime measurements

Long tasks and LoAF are separate PerformanceObserver evidence. CDP `LayoutDuration`, `ScriptDuration`, and `TaskDuration` are Chromium-only and converted from seconds to milliseconds; non-Chromium paths receive an explicit unsupported/unavailable reason. These are not total browser memory or INP. `environment.ts` captures process/system metadata with availability flags, not a browser heap measurement. Console warnings, page errors, and exceptions are separate from crashes.

## Status propagation

Raw result contracts (`src/results.ts`) carry measured/unavailable/unsupported/not_measured and failure metadata. `batchIntegrity.ts`, metric integrity tests, aggregation, analysis enrichment and preparation enforce identity and finite-value rules. `scripts/aggregate.ts` maps missing metric values to explicit dashboard metrics and records browser capability gaps. Frontend normalization has a narrower `MetricStatus` surface than backend contracts; this is a potential information-loss boundary requiring fixture tests, even though reasons and unavailable states are often carried separately.

Statuses that must remain distinct: measured, unavailable, unsupported, failed, skipped, invalid, incomplete, not measured, not run and stale. No source change is made in this audit.

## Statistical integrity

Configured runs are defined in `performance.spec.ts`; eligible observations are filtered by status and finite numeric values before `scripts/aggregate.ts` and `src/analysis/aggregate.ts` calculate median, min/max, IQR/MAD, percentiles and confidence. Percentiles use linear interpolation and preserve `n`; low-sample confidence is explicit. Accepted-history matching uses page, mode, browser, profile, throttling and cache identity. Stage 8.3B should verify intended run count versus eligible sample count, invalid/outlier exclusion, and no regression classification from one insufficient median.

## Browser capability matrix

| Capability | Throttled Chromium | Unthrottled Chromium | Firefox | WebKit |
|---|---|---|---|---|
| Navigation timing, paint/FCP, request events | supported by source | supported by source | supported with engine differences | supported with engine differences |
| LCP | source-supported; runtime capability still required | same | explicit unsupported when entry absent | aggregate has explicit unsupported reason when entry absent |
| INP/Event Timing | supported when `event` exists and interaction qualifies | same | unsupported when absent | unsupported when absent |
| CLS/layout-shift | supported when entry exists | same | explicit unsupported when absent | explicit unsupported when absent |
| LoAF | capability-probed | capability-probed | likely unsupported; must remain explicit | likely unsupported; must remain explicit |
| CDP metrics | Chromium-only | Chromium-only | unsupported | unsupported |
| iframe evidence | separate frame records | separate frame records | separate frame records | separate frame records |

This table reflects source declarations and tests, not new browser execution in this stage.

## Six-page and interaction coverage

Configured page specs are under `tests/elements`, `tests/performance.spec.ts` and `config/pages.json`: VestMind Home/public, VestCall/public, VestFolio/public, VestFire/public, VestStudio/auth, and VestMonitor/auth. Authenticated pages require preflight/session verification and were not accessed here. Named interactions are page-configured and may be absent; absence must produce `not_measured`, not zero. Existing raw artifacts can be inspected offline, but current observation counts for all 48 page/mode/profile combinations are unverified in this audit.

## Existing test inventory

Executed evidence is not claimed in this read-only stage. Existing coverage includes `webVitals.spec.ts`, `network.spec.ts`, `stats.spec.ts`, `frameWebVitals.spec.ts`, `capabilities.spec.ts`, `interaction-discovery.spec.ts`, `interaction-report.spec.ts`, `metricIntegrity.spec.ts`, `batchIntegrity.spec.ts`, `aggregationIdentity.spec.ts`, `outliers.spec.ts`, `performanceScheduling.spec.ts`, `productionGuard.spec.ts`, and `serverApi.spec.ts`. Missing/insufficient categories include undefined observer callback values, empty Event Timing with configured interactions, cross-engine capability fixtures, byte-unit/decoded-size distinctions, timeout latency semantics, status preservation through frontend normalization, and iframe-vs-main metric rejection.

## Stage 8.3B executable plan

1. Add pure collector tests for undefined/non-finite FCP and TTFB, missing paint/navigation entries, negative timings and unsupported entry types.
2. Add INP fixtures for approved interaction, blocked interaction, no qualifying Event Timing, repeated events, and iframe scope.
3. Add network fixtures for failed/redirected/timed-out requests, missing sizes, API latency sample counts, and deterministic P95/P99.
4. Add browser-capability fixtures proving CDP fields are unsupported outside Chromium and LoAF/LCP/CLS statuses remain explicit.
5. Add aggregate tests for invalid samples, intended versus eligible counts, outlier handling and insufficient regression baselines.
6. Add end-to-end status propagation fixtures from raw result through prepared report and frontend adapter.
7. Add cross-page/mode/browser/profile/frame identity negatives.

Reserve any permanent seeded-defect site and production-safe runtime experiment for Stage 8.4.

## Publication and dashboard dependencies

`prepareDashboard.ts`, diagnostics enrichment and monitoring-index validation require matching batch/page/mode/browser/profile identities and reject invalid diagnostics. Frontend selected-report loading must preserve backend status and provenance; unsupported savings and investigation-only findings must not become actionable or quantified in the dashboard.

## Safety confirmation

No production navigation, browser launch, authentication, Supabase operation, deployment, registry activation, accepted-history modification, source-code change, or historical artifact modification occurred.
