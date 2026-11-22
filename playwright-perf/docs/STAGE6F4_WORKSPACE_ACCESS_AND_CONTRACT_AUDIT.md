# Stage 6F.4 — Workspace access and contract audit

## Workspace access confirmed

The requested backend and frontend repositories are readable:

- `C:\files\apps\vestmind-testing-dash\playwright-perf`
- `C:\files\apps\vestmind-testing-dash\playwright-pulse`

Confirmed source files:

- Backend: `scripts/aggregate.ts`, `scripts/prepareDashboard.ts`, `src/batchIntegrity.ts`
- Frontend: `src/data/loadMonitorData.ts`, `src/components/EcosystemComparison.tsx`, `src/components/PageView.tsx`, `scripts/syncData.ts`

## Confirmed architecture

`aggregate.ts` emits one `index.json` with a single top-level `batchId` and page files selected from the current batch. `prepareDashboard.ts` requires a publishable manifest and matching index batch, then emits page files. `runLocalPipeline.ts` calls `assertPublishable()` before preparation and static synchronization.

`loadMonitorData.ts` fetches the index and then `/data/pages/<id>.json` and `/data/history/<id>.json` for each index page. `App.tsx` already renders the configured product list and routes a selected product to `PageView`; `EcosystemComparison` and `DiagnosticsOverview` consume the loaded page map. `syncData.ts` validates a single prepared source and destination.

## Contract blocker

The backend contract has one required top-level `batchId`; it cannot represent six independently accepted page batches without either inventing a shared batch ID or changing the contract. The existing publication gate intentionally rejects incomplete batches. A frontend-only merger would violate provenance and is not implemented.

The smallest safe next contract is a versioned multi-page index with per-page `latestAccepted` references (batch ID, page report path, browser, profile, timestamp, and status), generated and validated by the backend before atomic synchronization. The frontend loader must then resolve each page reference independently while retaining the existing page report schema.

No source edits were made in this audit because implementing only one side would create an invalid handoff. Existing VestFolio/VestFire artifacts remain independent and unchanged; the incomplete VestCall batch remains rejected.
