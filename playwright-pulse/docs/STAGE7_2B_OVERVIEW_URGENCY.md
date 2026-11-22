# Stage 7.2B — Evidence-Based Overview Urgency and Coverage

## Previous behavior

The Overview ranking utility generated frontend metric heuristics and could classify a report with missing diagnostics as healthy when no heuristic budget was exceeded. Healthy pages were rendered as a quiet, non-interactive list, while unavailable and incomplete pages were mixed into the same ranking output.

## Current behavior

`rankPagesForOverview` now treats a browser report's `diagnostics` payload as authoritative. When diagnostics are present:

- actionable backend findings rank as `Needs work`;
- investigation-only findings or missing required metrics rank as `Coverage incomplete`;
- only a measured report with no actionable/investigation findings and complete required metrics is `Healthy`;
- no frontend savings estimate is generated from backend findings.

Legacy metrics-only snapshots retain their existing compatibility heuristics, but those snapshots are distinguishable from diagnostics-enabled reports and do not override backend findings.

Overview ordering remains deterministic: measured problems first, then lower-severity measured issues, then healthy pages, with incomplete/not-measured coverage shown separately. Unavailable pages are never scored as healthy and remain available for navigation.

## Healthy-page interaction

Healthy pages are grouped under a semantic `aria-expanded` button showing the count. The group is collapsed by default, keyboard operable, visibly focusable, and preserves page selection when expanded. Incomplete pages are not included in this group.

## Coverage guidance

Coverage-incomplete and not-measured pages remain in the existing coverage section with their configured path and missing metrics. Existing approved run actions are retained; no tests are launched automatically and no new commands are invented.

## Identity guarantee

All Overview reports are supplied by the Stage 7.2A selected-report projection. The ranking layer does not select another profile, browser, mode, cache condition, throttling condition, batch, or historical report.

## Files changed

- `src/utils/overviewRanking.ts`: diagnostics-authoritative urgency classification; incomplete coverage state.
- `src/components/EcosystemComparison.tsx`: healthy-page collapse control and incomplete coverage grouping.
- `src/components/DiagnosticsOverview.tsx`: selected-browser report extraction (from Stage 7.2A).
- `src/data/selectedReport.ts`, `src/App.tsx`: canonical selected-report boundary (from Stage 7.2A).

## Verification

- `npx.cmd tsx --test src/utils/overviewRanking.test.ts src/data/selectedReport.test.ts` — 8 passed.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-pulse run lint` — passed, zero TypeScript errors.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-pulse run test:components -- tests/component-fixture/six-page-ui.spec.ts` — 1 Chromium test passed against synthetic local data; no production or Supabase requests.
- Production Vite build should be rerun after this checkpoint; the prior Stage 7.2A build passed.

## Remaining work

Stage 7.3 may add richer evidence explanations and explicit coverage-reason metadata. Cross-profile comparison and full filter redesign remain intentionally out of scope.

