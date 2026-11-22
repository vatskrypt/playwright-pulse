# Stage 6E.3B Real Local Acceptance

## Collection

Approved command executed:

```text
RUNS=1 PAGE=vest-folio MODE=public npm run all
```

The corrected runner completed successfully and generated batch:

`batch-2026-11-19T16-06-36-066Z-95be4090`

The manifest state was `passed`, with no validation errors. Raw result files for this batch were found only under the public VestFolio paths. No authenticated or state-changing interaction was configured or executed.

## Raw measurement

The Chromium throttled VestFolio run reported:

- FCP: **1992 ms** (measured)
- LCP: **not measured**
- INP: **not measured** — `No scripted interactions configured in pages.json for this page`
- CLS: **0**
- Browser: Chromium
- Mode: public
- Profile fingerprint: `9583d97783bdbc57`

These are one-run observations, not a repeatable baseline or savings claim.

## Integrity blocker

The generated `reports/dashboard/index.json` contains all six configured pages, while the new batch contains only VestFolio raw results. The index and manifest batch IDs do match the new batch, but the page set is broader than the selected batch scope. The current dashboard aggregate therefore still includes historical pages that were not collected in this run.

Because the requested acceptance requires aggregation, analysis, preparation, and synchronization for exactly one batch, I stopped before running analysis or `local:pipeline`. Mixing the historical page set into the new diagnostics preparation would violate batch/page isolation.

## Operations not performed

- No `local:pipeline` execution.
- No local dashboard synchronization.
- No Supabase requests.
- No GitHub Actions, deployment, or Git operations.

## Required follow-up

Aggregation needs an explicit selected-page output mode (or an isolated dashboard root built only from this batch) before this run can proceed through analysis and preparation. Historical page reports must remain untouched; the fix should produce a page set matching the explicit `PAGE=vest-folio MODE=public` batch. After that correction, rerun the offline aggregate/analyze/preparation chain against this existing batch without contacting production again.

The production collection itself is valid, but the full real-data acceptance is **blocked at aggregation scope isolation**.
