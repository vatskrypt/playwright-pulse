# Stage 7.3A — Filters, Exact Selection, and Deep Links

## Previous behavior

URL state preserved page, browser, mode, and (after Stage 7.2A) profile. Cache, throttling, time range, and detail-view state were not represented. Direct detail links therefore depended on ephemeral React state.

## Filter contract

The existing selection object now also carries `cache`, `throttling`, and `range`. Controls are derived only from accepted references for the selected page/mode/browser/profile. Cache and throttling selectors appear only when more than one accepted value exists. The time-range selector uses measurement timestamps and offers all accepted timestamps, 24 hours, 7 days, and 30 days.

The resolver remains the sole report boundary. Exact page, mode, browser, profile, cache, throttling, and time-range constraints are passed to `resolveSelectedReport`; no array-order or alternate-profile fallback is introduced.

## Deep-link format

Detail links use the existing local URL plus `view=detail` and identity parameters:

`?view=detail&page=<page>&auth=<public|auth>&browser=<browser>&profile=<fingerprint>&cache=<cold|warm>&throttling=<encoded-profile>&range=<24h|7d|30d|all>`

Only identity metadata is encoded; private artifact paths are not. Browser back/forward rehydrates selection from `popstate`, and refresh preserves the same URL state. Invalid or unavailable combinations resolve to the existing unavailable state rather than another report.

## Defaults and compatibility

Existing configured browser/mode defaults remain unchanged. If cache or throttling metadata is absent, the corresponding selector is not fabricated. Legacy single-report datasets remain readable through the resolver's explicit legacy branch. Time-range filtering is honest when timestamps are absent or invalid: the report is not treated as a successful in-range measurement.

## Files changed

- `src/App.tsx`: URL-persisted cache/throttling/range/detail state, derived scenario controls, popstate restoration, resolver inputs.
- `src/data/selectedReport.ts`: bounded timestamp eligibility.
- Existing `src/components/DiagnosticsOverview.tsx`, `src/components/PageView.tsx`, and `src/components/EcosystemComparison.tsx` continue consuming the Stage 7.2A selected projection.

## Verification

- `npx.cmd tsx --test src/data/selectedReport.test.ts src/utils/overviewRanking.test.ts` — 8 passed.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-pulse run lint` — passed, zero TypeScript errors.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-pulse run build` — passed, exit 0.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-pulse run test:components -- tests/component-fixture/six-page-ui.spec.ts` — 1 Chromium test passed, exit 0, synthetic local data only.

## Remaining Stage 7.3B work

The existing fixture does not yet exercise every cache/throttling combination or browser back/forward path in a dedicated test. Those cases should be expanded with additional synthetic accepted references before broader UX work. No production navigation or monitoring collection was performed.

