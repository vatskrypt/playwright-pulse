# Stage 6.2A — Backend multi-profile dashboard contract

## Audit result

The v2 monitoring index already supported multiple accepted references per page through `accepted[]`; v1 remains one `latestAccepted` reference for compatibility. The missing identity dimensions were throttling/cache identity and explicit acceptance provenance.

## Contract change

`AcceptedMonitoringReference` now carries additive optional fields:

- `throttling`: canonical serialized throttling profile.
- `cacheMode`: `cold` or `warm`.
- `acceptance`: validated source and timestamp.

Duplicate detection now keys on page, mode, browser, profile fingerprint, throttling and cache mode. Accepted references are deterministically ordered by measurement timestamp, then batch ID. Different profiles and batches therefore coexist without overwriting one another.

Existing v1/v2 readers and old references remain compatible because the fields are additive. Existing artifact path, identity, traversal and schema checks remain enforced.

## Batch quality

`enrichAggregateFromAnalysis()` already rejects every batch quality other than validated `passed`; it does not upgrade incomplete, failed or unknown quality. `prepareDashboard.ts` supplies `assessManifest(manifest)` and continues to enforce publishability. No publication gate was weakened.

## Six-page and privacy behavior

The index contract continues to permit unavailable pages with empty accepted collections. Page configuration is not treated as measurement. Authenticated report privacy remains governed by existing preparation/publishing validation; this checkpoint does not export private artifacts or change authorization policy.

## Verification

- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-perf test -- tests/unit/monitoringIndex.spec.ts` — 25 passed.
- `npm.cmd --prefix C:\files\apps\vestmind-testing-dash\playwright-perf run lint` — passed.

No production collection, authentication, Supabase operation, deployment, registry activation, frontend modification, or historical artifact modification occurred.

## Remaining Stage 6.2B work

Frontend loading and selectors still need to expose the independently accepted references, preserve page-level unavailable states, and apply browser/profile identity consistently across metrics, history and diagnostics. Those changes are intentionally deferred.
