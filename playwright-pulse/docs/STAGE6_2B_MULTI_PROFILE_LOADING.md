# Stage 6.2B — Multi-profile loading

## Implemented

- `UnifiedMonitoringIndex` accepts v1 and v2 entries.
- A page may expose `accepted[]`; v1 `latestAccepted` remains a compatibility projection.
- `MonitorDataset.acceptedReports` retains every accepted report independently of the legacy `pages[pageId]` projection.
- Composite identity includes page, mode, browser, profile fingerprint, throttling, cache mode, batch, timestamp, report path and optional acceptance provenance.
- Loader rejects unsafe paths, external URLs, duplicate identities, incomplete identity and report identity mismatches.
- Pages without accepted reports remain explicit unavailable page reports.
- No shared batch ID is synthesized as authoritative; the empty legacy projection batch field is retained only for compatibility while accepted report identities carry their own batch IDs.

## Verification status

The artifact-handoff fixture now supplies `batchQuality: 'passed'`, matching the validated enrichment contract without introducing a default or weakening batch validation.

- `npx.cmd playwright test --config=playwright-loader.config.ts tests/loader-fixture.spec.ts` — 2 passed.
- `npx.cmd playwright test --config=playwright-loader.config.ts tests/artifact-handoff.spec.ts` — 1 passed.
- Frontend `npm.cmd run lint` — passed.
- Frontend `npm.cmd run build` — passed (Node/Vite emitted version and import-resolution warnings only).

No production, Supabase, authentication, deployment, or historical-artifact operations were performed.

Stage 6.2C UI selector work remains deferred.
