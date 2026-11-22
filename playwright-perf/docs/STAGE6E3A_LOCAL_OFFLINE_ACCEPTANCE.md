# Stage 6E.3A Local Offline Acceptance

## Files changed

- `scripts/prepareDashboard.ts` — prepared output now includes the validated batch manifest.
- `tests/localPipeline.integration.spec.ts` — real orchestrator acceptance and batch/index failure test.
- This report.

## Actual command sequence

The acceptance test invokes the real `tsx` entry point for `scripts/runLocalPipeline.ts` with explicit temporary `--batch`, `--results-root`, `--dashboard-root`, `--output`, and `--destination` paths. The orchestrator validates the manifest/index pair, runs the preparation CLI, then invokes `syncData.ts` through the existing configurable sync function.

No Playwright collection was executed.

## Fixture and identity trace

The synthetic fixture contains `b1`, `p1`, public Chromium, profile `fp`, finding `f1`, and observation `o1`, plus a second investigation-only finding. The synchronized page retained the original LCP value and contained diagnostics with the same finding and observation identities.

## Results

```text
node --test --import tsx tests/localPipeline.integration.spec.ts
```

Result: **1 passed, 0 failed, 0 skipped**.

The test confirmed successful preparation/sync, source immutability, and a nonzero failure for a deliberately mismatched dashboard index. The destination was temporary; repository `public/data` was not changed.

The Vite loader suite was run with `?localOnly=1` and passed **2 tests**, proving zero Supabase requests while loading local data. Frontend TypeScript also passed.

## Failure and rollback behavior

Batch/index mismatch stops before preparation and sync. Preparation or sync failure raises a nonzero error and leaves the destination unchanged through the existing staged replacement behavior. No fallback to another batch or modification-time selection occurs.

## Local developer commands

```powershell
cd C:\files\apps\vestmind-testing-dash\playwright-perf
npm run local:pipeline -- --batch <batch-id> --results-root <results> --dashboard-root <dashboard> --output <prepared> --destination ..\playwright-pulse\public\data

cd ..\playwright-pulse
$env:VITE_LOCAL_ONLY='true'
npm run dev
```

Open `http://127.0.0.1:3000/`. For the browser fixture, append `?localOnly=1`.

## Remaining blockers

The current real local artifacts still have a manifest/index batch mismatch and were not processed. A new explicitly authorized compatible batch is required for real Vestmind data acceptance. No Supabase, deployment, production interaction, GitHub Actions, or historical artifact operation occurred.
