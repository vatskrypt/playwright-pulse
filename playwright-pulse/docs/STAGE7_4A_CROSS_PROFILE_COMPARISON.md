# Stage 7.4A — Cross-Profile Comparison

## Comparison model

`src/data/profileComparison.ts` adapts only accepted reports for one page. Each comparison entry retains its page, mode, browser, profile, cache, throttling, batch, timestamp, and source identity. It never combines reports into a synthetic report.

Metrics are shown side by side. A difference is emitted only when both values are measured and units match. Missing or unsupported metrics remain unavailable; incompatible units are explicitly non-comparable. Differences are configuration comparisons, not regression claims or statistical significance claims.

## UI

Page Detail now exposes a secondary “Compare accepted reports” action. The comparison view provides two exact accepted-batch selectors and a compact accessible metrics table. The primary Page Detail remains unchanged as the verdict, vitals, findings, and provenance surface. The comparison view is URL-persisted as `view=profiles` alongside the existing page/filter identity parameters.

Reports from different pages are rejected. Fewer than two accepted reports produces an explicit unavailable state. No private report paths are placed in URLs.

## Files changed

- `src/data/profileComparison.ts`: typed comparison adapter.
- `src/data/profileComparison.test.ts`: positive and negative comparison tests.
- `src/components/ProfileComparison.tsx`: secondary comparison view.
- `src/components/PageView.tsx`: comparison action.
- `src/components/Header.tsx`, `src/App.tsx`: view-state integration.

## Verification

- `npx.cmd tsx --test src/data/profileComparison.test.ts` — 2 passed.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-pulse run lint` — exit 0.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-pulse run build` — exit 0.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-pulse run test:components -- tests/component-fixture/six-page-ui.spec.ts` — 1 Chromium regression passed, exit 0.

## Remaining limitations

The existing Chromium fixture does not yet contain a dedicated click-through comparison test or validated access-check scenario. Those remain explicit follow-up coverage. No production navigation, monitoring collection, Supabase access, backend changes, or accepted-history updates occurred.

