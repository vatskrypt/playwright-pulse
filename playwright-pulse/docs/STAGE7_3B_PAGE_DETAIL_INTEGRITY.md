# Stage 7.3B — Page Detail Integrity and Provenance

## Selected-report snapshot

App resolves one selected report through `src/data/selectedReport.ts` and passes its browser report to Page Detail. Vitals, verdict text, diagnostics, EvidenceFindingsPanel, exports, and provenance are derived from that same browser report. No Page Detail card performs an independent accepted-report lookup.

When backend diagnostics are present, heuristic Top 5 generation is not used for the modern report path. Actionable findings remain backend-ranked and investigation-only findings remain separate. Missing metrics retain explicit unavailable text; zero remains a measured zero.

## Batch identity and links

Stage 7.3A URL state now accepts an optional `batch` parameter in addition to page, mode, browser, profile, cache, throttling, range, and `view=detail`. An explicit batch is matched exactly and an unknown batch resolves unavailable. Without a batch parameter, the resolver deterministically chooses the newest matching accepted timestamp, then batch ID. Private report paths are never placed in URLs.

## Verdict and access safety

Diagnostics-enabled Page Detail reports with actionable findings show an evidence-backed attention verdict. Reports with only investigations or incomplete metrics show coverage-incomplete language. No diagnostics report is presented as a frontend heuristic fix list. Access-check or unsupported scenarios without performance metrics remain unavailable rather than receiving fabricated vitals.

## Provenance

Diagnostics-enabled Page Detail now exposes a compact expandable provenance section containing batch ID, measurement timestamp, browser/profile, mode, run count, and backend diagnostics source. Values are read from the selected report; no machine or artifact path is invented.

## Files changed

- `src/App.tsx`: explicit batch URL state and resolver input.
- `src/data/selectedReport.ts`: exact batch/time-range matching (Stage 7.3A foundation).
- `src/components/PageView.tsx`: diagnostics-authoritative verdict text and provenance disclosure.
- `src/data/selectedReport.test.ts`: explicit-batch selection/rejection coverage.

## Verification

- `npx.cmd tsx --test src/data/selectedReport.test.ts src/utils/overviewRanking.test.ts` — 9 passed.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-pulse run lint` — exit 0, zero TypeScript errors.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-pulse run build` — exit 0.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-pulse run test:components -- tests/component-fixture/six-page-ui.spec.ts` — 1 Chromium test passed, exit 0, synthetic local data only.

## Remaining limitations

The existing browser fixture still needs dedicated UI cases for cache/throttling switching, explicit batch links, invalid batch links, back/forward, and access-check-only reports. Those are test-coverage follow-ups; no production navigation or backend changes were made.

