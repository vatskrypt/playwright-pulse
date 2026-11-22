# Stage 5.4B — Savings integrity

## Changes

- Savings values are finite, non-negative, rounded millisecond values and are capped by the corresponding measured metric median when one exists.
- Replay savings are labeled `measured` only when replay confidence is not low, the run count is positive, and all replay values are finite.
- Existing hypothetical rules retain `upper-bound` or `estimate` classification and now include assumptions, units, overlap group, and applicable cap metadata.
- LCP/FCP-dependent recommendations remain suppressed when their metric is unavailable; unsupported TBT recommendations remain suppressed.
- Existing group-max aggregation prevents overlapping fixes from being added independently; page totals remain capped by the measured navigation/LCP bound.

## Verification

- Native Node test command: `npx.cmd tsx --test C:\files\apps\vestmind-testing-dash\playwright-perf\tests\unit\analysis.test.ts` — 6 passed, 0 failed.
- TypeScript: `npm.cmd run lint` — passed.

Regression serialization is additive and always emits `regressions`; its configured/unconfigured behavior is documented in `STAGE5_3B_REGRESSION_OUTPUT.md`.

The full synthetic CLI end-to-end matrix (including immutable history-byte comparison) remains outstanding and is not claimed as complete. No production collection, browser navigation, deployment, Supabase access, history promotion, or historical artifact modification occurred.
