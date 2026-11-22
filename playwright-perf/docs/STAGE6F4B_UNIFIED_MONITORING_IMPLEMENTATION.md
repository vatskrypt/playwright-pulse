# Stage 6F.4B — Unified monitoring contract implementation

## Backend

Added `src/monitoringIndex.ts` with version-1 `MonitoringIndex` and per-page `latestAccepted` references. It validates page, batch, browser, and report identity, rejects duplicate pages and unsafe/missing report paths, and activates the index through staged atomic rename.

Added `scripts/buildMonitoringIndex.ts`, which consumes an explicit registry JSON and writes a validated `monitoring-index.json`. Existing batch `index.json`, `assertPublishable()`, preparation, and upload paths are unchanged.

## Frontend

Added `UnifiedMonitoringIndex` types and `loadUnifiedMonitoringIndex()` in `src/data/loadMonitorData.ts`. The loader validates schema, duplicate page IDs, and safe immutable report references. Existing single-batch loading remains unchanged.

## Important limitation

This checkpoint adds the contract and safe loader seam but does not fabricate registry entries or merge the existing VestFolio/VestFire artifacts. A registry can only mark a page `latestAccepted` after its original batch passes the existing publication gate. The incomplete VestCall batch therefore remains excluded.

The existing `App.tsx` still consumes the legacy `MonitorDataset`; wiring the unified index into the main Overview requires a prepared registry containing accepted reports for the six configured pages. No such six-page accepted registry exists yet, so no dashboard data was replaced.

No production collection, Supabase operation, deployment, or historical artifact modification occurred. Runtime tests remain subject to the managed shell's `EPERM` restriction on `C:\files`.
