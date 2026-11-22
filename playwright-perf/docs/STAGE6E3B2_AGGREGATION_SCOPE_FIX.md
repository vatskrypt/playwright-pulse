# Stage 6E.3B.2 Aggregation Scope Fix

## Root cause

`runAggregation()` called `getAllPages()` without applying `PAGE`, while `emitDashboardContract()` iterated every definition from `getAllPageDefinitions()`. Historical result discovery therefore caused a selected batch's dashboard index to include unrelated configured pages.

## Correction

When `PULSE_BATCH_ID` is set, both aggregation and dashboard emission now use `getActivePages()`. The emitted definitions are filtered to those selected IDs. The existing unfiltered path remains unchanged for intentional historical reporting. `PULSE_DASHBOARD_OUTPUT_DIR` was added so verification can write an isolated dashboard directory.

## Isolated real-batch verification

Existing batch used: `batch-2026-11-19T16-06-36-066Z-95be4090`.

With `PULSE_BATCH_ID`, `PAGE=vest-folio`, `MODE=public`, and an isolated output directory, aggregation emitted exactly one page:

- `vest-folio`
- batch ID matched the manifest
- public variant selected
- no historical pages in the index

The raw VestFolio observation retained FCP `1992 ms`, CLS `0`, and explicit unavailable LCP/INP states.

## Analysis/preparation blocker

Analysis was run against an isolated copy containing only raw files whose `batchId` matched the approved batch. It produced findings artifacts, but the generated `fixes.json` does not contain `batchId` or `profileFingerprint` fields. `prepareDashboard.ts` correctly requires those identities to locate a matching analysis artifact, so preparation stopped with:

`Missing matching analysis artifact for vest-folio`

No diagnostics preparation or local synchronization was attempted after this identity failure. Historical artifacts were not modified.

## Tests and safety

No new production collection was run. The existing batch was read only. No Supabase, deployment, GitHub Actions, or dashboard replacement operation occurred.

The scope fix is verified at aggregation. Completing the real-data pipeline requires analysis output to carry explicit batch/profile identity (or an existing observation-index identity mechanism) before preparation can safely attach findings.
