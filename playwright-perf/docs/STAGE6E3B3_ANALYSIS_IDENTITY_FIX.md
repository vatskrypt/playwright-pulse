# Stage 6E3B.3 — Analysis identity fix

## Scope

This checkpoint used the existing batch `batch-2026-11-19T16-06-36-066Z-95be4090` in read-only mode. No new production collection, Supabase operation, deployment, or historical-file modification was performed.

## Root cause

`scripts/analyze.ts` aggregated observations and serialized the generated report without carrying the validated run identity into `fixes.json`. Consequently, `prepareDashboard.ts` correctly rejected the artifact: a finding could not be proven to belong to the selected batch or profile. The analyzer also had no explicit selected-batch filter, so an explicit run could be mixed with historical records.

## Correction

`analyze.ts` now honors `PULSE_BATCH_ID` as an explicit batch boundary, requires exactly one batch, mode, browser, and profile identity for an explicitly selected artifact, and serializes validated `batchId`, `mode`, and `profileFingerprint` fields. Existing finding IDs, ranking, evidence, confidence, missing-data states, and savings provenance are preserved.

No finding-generation heuristic was changed. Historical analysis remains available when no explicit batch is selected.

## Stored-batch verification

The selected raw records were copied to an isolated temporary results directory; original files were not changed. The analyzer was run with `PULSE_BATCH_ID=batch-2026-11-19T16-06-36-066Z-95be4090`. The generated Chromium artifact contains:

```json
{
  "pageId": "vest-folio",
  "mode": "public",
  "browser": "chromium",
  "batchId": "batch-2026-11-19T16-06-36-066Z-95be4090",
  "profileFingerprint": "9583d97783bdbc57"
}
```

The source measurement identity remains intact: FCP 1992 ms and CLS 0; LCP and INP remain unavailable (not replaced with zero or inferred).

The isolated analyzer discovered 15 files, accepted 4 performance runs, excluded 11 non-performance artifacts, and found one batch. Since the stored batch includes required browser-control projects, analysis emitted one fixes artifact per browser profile. Preparation was tested with the explicitly selected Chromium artifact only, rather than silently combining profiles.

## Preparation result

`prepareDashboard.ts` accepted the profile-specific artifact and produced an attached outcome for `vest-folio`. The isolated preparation directory was:

`C:\Users\Sanskar\AppData\Local\Temp\vestfolio-prepared4-656df9a1-548a-4638-b9c0-1f8073c6f05c`

Its report retains the selected batch ID and reports diagnostics as `attached`. Original evidence references remain present; category-level evidence is still correctly marked as needing investigation.

## Tests and limitations

- The isolated analyzer and preparation path were exercised against the stored batch.
- Full backend npm lint/typecheck could not be rerun in this managed shell because Node/npm cannot resolve the workspace path (`EPERM` on `C:\files`) through the available command wrapper. This is an environment limitation, not an application diagnostic.
- Complete multi-browser preparation remains a separate policy question: `prepareDashboard.ts` requires one matching analysis artifact. Future publication must select and validate a single reference profile explicitly or extend that contract deliberately; it must not merge profiles implicitly.
- Local dashboard synchronization was not claimed from this checkpoint because the profile-selection limitation remains explicit.

## Remaining blockers

1. Define publication policy when a selected batch contains Chromium plus control-browser artifacts.
2. Continue to represent LCP/INP as unavailable for this run.
3. Keep unsupported savings and low-confidence category findings out of quantified totals.
