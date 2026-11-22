# Stage 7.4C — Access-Check Evidence Contract Audit

## Outcome

This checkpoint ends with outcome B: the backend has a validated access-check collector and a separate masked artifact, but that artifact is not part of the published monitoring-index/page-report contract consumed by Playwright Pulse. No frontend access-check result was fabricated or promoted into a performance report.

## Existing backend evidence

`playwright-perf/src/accessCheck.ts` defines `AccessCheckResult` with:

- `category: access-check`, page ID, public mode, browser, optional profile fingerprint and batch ID;
- requested URL, redirect chain, final URL, response status;
- classified outcome (`redirected-to-login`, `login-gate-visible`, `access-denied`, `unexpected-app-access`, `navigation-failed`, or `indeterminate`);
- timestamp, optional reason, and navigation timing.

The collector also verifies that the context has no authentication tokens and writes a separately masked `results/access-check/...` artifact. These are useful observations, but their URL fields and redirect chain require the existing privacy policy before static publication.

## Publishing/loader gap

The access-check result is not referenced by `prepareDashboard.ts`, `monitoringIndex.ts`, `diagnosticsPublishing.ts`, or the frontend `loadMonitorData.ts`/`MonitorPageReport` contract. The frontend therefore cannot safely select or display an access-check observation through `selectedReport.ts`. HTTP status, navigation timing, and normal performance metrics are not valid substitutes for an access-check verdict.

## Decision

No source integration was added in this stage. Adding one safely requires an additive backend publication contract that:

1. validates page/mode/browser/profile/batch identity;
2. normalizes requested and observed routes without query credentials or tokens;
3. distinguishes expected versus observed behavior and preserves blocked/indeterminate states;
4. applies public/private publication policy before activation;
5. links the immutable observation into the accepted report reference.

That work belongs in the backend publication contract, not a frontend-only adapter. `assertPublishable()` and authentication workflows remain unchanged.

## Frontend safety

Because no access-check field exists in the loaded report, the dashboard continues to show unavailable/not-measured states rather than a redirect claim, performance score, Core Web Vitals, or savings recommendation. Access-check scenarios cannot enter Overview urgency or cross-profile performance comparison.

## Verification

The audit used source inspection only; no production navigation, authentication, Supabase access, deployment, or backend artifact modification occurred. Existing frontend verification remains valid: TypeScript and Vite build pass, comparison/resolver tests pass, and the synthetic Chromium regression passes. A dedicated access-check browser test is intentionally unverified because no publishable access-check fixture exists.

## Remaining blocker

Prompt 7 access-check compliance remains blocked until the backend exposes a privacy-reviewed, identity-validated access-check observation through the same accepted-report publication path. No fabricated redirect observations were introduced.

