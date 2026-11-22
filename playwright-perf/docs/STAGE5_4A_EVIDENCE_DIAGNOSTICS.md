# Stage 5.4A — Evidence-backed diagnostics integrity

## Implemented

- Aggregated reports now retain additive batch, mode, profile, cache, and throttling identity metadata.
- Observation records retain the same execution identity and resolve only when page, batch, browser, profile, mode, cache, and throttling context match.
- `buildFixes()` no longer treats a string evidence reference as sufficient when no observation index is available. Unresolved evidence is classified as `needs-investigation`.
- Existing evidence aliases (`waterfall`, `serverWait`) resolve only to indexed collectors from the selected run context.
- Recommendations dependent on unavailable LCP/FCP/TTFB or unsupported TBT are suppressed; missing metrics are not converted to zero.

## Compatibility

The changes are additive to aggregate and observation contracts. Existing `fixes.json`, accepted-history, publication, and dashboard contracts are unchanged. Savings calculation and overlapping-fix work remains deferred to Stage 5.4B.

## Verification

- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-perf run lint` — passed.
- Focused analysis subtests executed under the repository runner: statistical summaries, identity aggregation, evidence-backed ranking, replay savings, and baseline comparison passed. The wrapper exits non-zero afterward because these `node:test` files contain no Playwright test declarations (`No tests found`).
- New observation identity regression subtest passed; the same wrapper limitation applies.

No production navigation, authentication, Supabase access, deployment, registry activation, or historical artifact modification occurred.

## Remaining debt

The existing analyzer still needs broader per-collector observed-value provenance and the accepted-history comparison integration remains unverified when `PULSE_ACCEPTED_HISTORY_ROOT` is unset. Those are not claimed as complete here.
