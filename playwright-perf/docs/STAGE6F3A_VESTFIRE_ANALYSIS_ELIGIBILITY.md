# Stage 6F.3A — VestFire analysis eligibility

## Root cause

`analyze.ts` discovered each result directory with `findRunFiles(bPath).slice(-10)` before applying `PULSE_BATCH_ID`. VestFire's directory contains many historical Chromium files, so the valid batch file `2026-11-19T18-08-18.280Z.json` could be older than the ten lexicographically newest files and was silently omitted. It therefore never appeared in `analysis-exclusions.json` and produced zero eligible runs.

The raw file itself is compatible: page `vest-fire`, mode `public`, browser `chromium`, profile `9583d97783bdbc57`, schema version 2, matching batch `batch-2026-11-19T18-07-51-854Z-42b3be0d`, and a structured `metrics` object.

## Correction

When `PULSE_BATCH_ID` is set, the analyzer now scans all JSON run files in each result directory and applies the exact batch identity filter afterward. The ten-file optimization remains for unscoped historical analysis. No validation rule was weakened and no raw artifact was modified.

## Expected verification

```powershell
$env:PULSE_BATCH_ID = "batch-2026-11-19T18-07-51-854Z-42b3be0d"
$env:PLAYWRIGHT_RESULTS_ROOT = "<playwright-perf>\results"
npm run analyze
```

The output should report at least one eligible VestFire Chromium run and serialize the exact batch, page, mode, browser, and profile identity. Preparation must still enforce its normal publishability and identity gates; `--historical` is not required or appropriate.

Runtime verification could not be executed in the managed shell because Node access to `C:\files` fails with `EPERM`. No production collection, Supabase operation, deployment, or historical-file modification occurred.
