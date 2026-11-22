# Stage 7.4B — Comparison Browser Acceptance and Accessibility

## Browser fixture

The existing isolated fixture contains six configured pages and independent VestFire accepted references for Chromium profiles, Firefox, separate batches, cache/throttling metadata, and unavailable pages. All requests are local or synthetic; Supabase requests are blocked and asserted absent.

## Comparison click-through

Chromium now exercises Overview → VestFire Page Detail → Compare accepted reports. Both exact batch selectors are rendered, FCP values from batch-a and batch-b are visible, switching the second selector to the Firefox report changes only the second column, and returning to Page Detail restores the primary report metric. The primary selected report is not replaced by the comparison selection.

The test also exercises an explicit batch deep link, refresh, provenance expansion, unknown-batch failure, Firefox isolation, and unavailable authenticated-page handling.

## Accessibility and responsive checks

Comparison selectors are labeled form controls, the comparison table has an accessible caption and headings, and Page Detail/provenance/comparison actions use semantic buttons/details with visible focus styles. Screenshots are captured at:

- `test-results/component-fixture/comparison-1280.png`
- `test-results/component-fixture/page-detail-1366.png`

The existing contained table overflow behavior is retained for technical comparison data; no page-level overflow defect was observed in the synthetic Chromium run.

## Status integrity

Unavailable metrics remain textual `Unavailable`; no zero substitution occurs. Cross-page and unknown-batch comparison cannot resolve through the accepted-report adapter. Access-check evidence remains explicitly unverified because the current frontend contract does not carry validated redirect observations; no redirect or performance score is fabricated.

## Verification

- `npx.cmd tsx --test src/data/profileComparison.test.ts` — 2 passed.
- `npx.cmd tsx --test src/data/selectedReport.test.ts src/utils/overviewRanking.test.ts` — 9 passed.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-pulse run test:components -- tests/component-fixture/six-page-ui.spec.ts` — 1 Chromium test passed, exit 0.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-pulse run lint` — exit 0.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-pulse run build` — exit 0.

The Vite/Playwright runs emitted existing Node/Vite resolution and chunk-size warnings only. No production navigation, authentication, Supabase access, backend changes, deployment, or accepted-history updates occurred.

## Remaining limitations

Automated axe scanning was not run because no compatible axe package is configured in the existing fixture. Dedicated access-check presentation remains blocked on validated backend evidence fields. These limitations are documented rather than inferred away.

