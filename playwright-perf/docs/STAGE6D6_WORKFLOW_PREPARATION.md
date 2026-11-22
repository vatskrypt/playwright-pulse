# Stage 6D.6 Workflow Preparation

## Current workflow audit

The live workflow remains unchanged in `.github/workflows/perf-audit.yml`. It runs collection, `npm run emit-dashboard`, `npm run report`, `npm run sync-data`, optional `npm run upload-supabase`, and the static build/deploy. It still does not invoke analysis or enrichment.

## New offline preparation command

Added `scripts/prepareDashboard.ts` and the package command:

```text
npm run prepare:dashboard -- --batch <batch-id> --output <temporary-directory> [--results-root <results>] [--dashboard-root <dashboard>] [--historical]
```

The command validates the selected manifest and dashboard index, copies the complete index/pages/history tree to an isolated destination, locates analysis by explicit batch/page identity (never modification time), runs the existing enrichment logic, validates diagnostics, and writes `preparation-report.json`. Source artifacts are not modified and the current dashboard directory is never overwritten.

Current batches fail when a matching analysis artifact is missing or invalid. `--historical` is an explicit compatibility escape hatch for metrics-only historical data; it records `metrics-only` in the preparation report rather than silently treating it as current diagnostics.

## Distribution boundaries

The prepared directory is intentionally compatible with both `syncData.ts` and `publishBatch.ts`. The live workflow does not consume it yet. The offline workflow `.github/workflows/perf-audit-offline.yml` is read-only and has no Supabase, Render, or Git push credentials.

`uploadToSupabase.ts` still resolves either `playwright-perf/reports/dashboard` or `playwright-pulse/public/data`; it does not accept a dedicated prepared-directory argument. Consequently it must remain disabled for this preparation path until a controlled invocation explicitly points it at the prepared directory.

## Diagnostics gate

The preparation gate distinguishes attached diagnostics, investigation-only findings, metrics-only historical pages, missing analysis, invalid identity, invalid batch, and invalid savings provenance. Invalid current pages fail before any distribution step.

## Verification status

Implemented code paths: preparation command, package script, isolated offline workflow definition. No live workflow was executed, and no publication was attempted. Existing Stage 6D.4B browser and publisher tests remain the evidence for the valid artifact handoff; this checkpoint adds the reusable staging command but does not activate it in the scheduled workflow.

The backend typecheck currently retains pre-existing diagnostics in `src/analysisEnrichment.ts` and test dependency/type setup; these were not suppressed or changed as part of this integration.

## Recommendation

Keep the scheduled workflow on its current no-diagnostics-publication posture. Before enabling the preparation command in production, add a focused fixture-driven CI test that supplies a complete batch/aggregate/analysis tree and verifies the prepared directory through `syncData.ts`, `publishBatch.ts`, and the Vite loader. Then change the live workflow only after that gate is green.
