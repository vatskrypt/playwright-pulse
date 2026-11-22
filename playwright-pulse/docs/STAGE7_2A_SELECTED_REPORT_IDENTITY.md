# Stage 7.2A — Single Selected-Report Identity

## Scope

This checkpoint makes the selected report identity explicit across the dashboard. No production data, authentication state, Supabase data, or backend publication code was changed.

## Before/after audit

Previously, App selected a profile for Page Detail while Overview, EcosystemComparison, and parts of PageView independently read `dataset.pages[pageId]`. That could display a selected profile in one surface and a legacy/default browser report in another. The old paths also fell back to a different report when a selected accepted report was unavailable.

The canonical resolver is `src/data/selectedReport.ts`. It matches, in order of identity requirements:

- page ID, mode, and browser;
- selected profile fingerprint when one is selected;
- throttling and cache mode when supplied;
- batch ID when supplied.

Accepted references are selected deterministically by measurement time and batch ID. An explicit empty accepted collection is unavailable; it never falls through to `pages`. Legacy `pages` data is used only when no accepted collection exists for that page and is marked as legacy by the resolver.

## Consumers migrated

`App.tsx` resolves the selected report once and passes a per-page selected projection to `DiagnosticsOverview`, `EcosystemComparison`, and `PageView`. Page Detail metrics, diagnostics, recommendations, and AI payload generation use the same selected projection. `DiagnosticsOverview` now reads the requested browser rather than hard-coding Chromium.

Missing or mismatched reports remain visibly unavailable. No alternate page, mode, browser, profile, batch, or legacy report is substituted for an explicit accepted collection.

## Recommendation and savings safeguards

The existing diagnostics normalization and evidence-panel contracts remain authoritative. The resolver does not create findings or savings. Existing unsupported-savings behavior therefore remains unchanged: missing or unsupported savings remain unquantified, while supported estimates retain their existing labels.

## Runner polling investigation

`App.tsx` polls the local runner endpoint every 1.5 seconds only while authenticated and when the host is not static. It performs one immediate status check, reloads data only on a running-to-stopped transition, and clears the interval on unmount. This is a bounded local-dev status poll, not a dashboard data-selection path; no additional polling change was necessary for this identity checkpoint.

## Verification

- `npx.cmd tsx --test src/data/selectedReport.test.ts` — 5 passed.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-pulse run lint` — passed, zero TypeScript errors.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-pulse run build` — passed. Vite emitted Node 22.11/Vite compatibility and chunk-size warnings only.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-pulse run test:components -- tests/component-fixture/six-page-ui.spec.ts` — 1 Chromium test passed. The fixture verified accepted-profile separation, browser switching, unavailable pages, and zero Supabase requests.

## Remaining limitations

The existing dataset contract does not yet expose a UI selector for throttling/cache identity, so those dimensions are enforced when present in a resolver request but are not independently selectable in the current dashboard controls. Historical trend data remains a separate legacy history surface and is not reinterpreted as the selected accepted report. These are Stage 7.2B follow-ups, not identity fallbacks.

