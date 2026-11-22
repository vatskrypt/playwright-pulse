# Stage 6E.1 Local Operational Readiness Audit

## Environment and commands

Workspace: `C:\files\apps\vestmind-testing-dash` on Windows.

Backend (`playwright-perf`):

- `npm run all` — full batch orchestration and manifest/aggregation.
- `npm run test:perf -- --project=chromium` — selected performance project.
- `PAGE=<id> MODE=<public|auth> npm run test:perf` — filters are consumed by the test configuration.
- `npm run report` / `npm run aggregate` — dashboard aggregation/reporting.
- `npm run analyze` — offline analysis and `fixes.json` generation.
- `npm run prepare:dashboard -- --batch <id> --output <dir> --results-root <dir> --dashboard-root <dir>` — explicit enrichment staging.

Frontend (`playwright-pulse`):

- `npm run sync-data` — validates and copies `playwright-perf/reports/dashboard` to `public/data`.
- `PULSE_DASHBOARD_SOURCE=<dir> PULSE_DASHBOARD_DESTINATION=<dir> npm run sync-data` — isolated sync function path.
- `npm run dev` — Vite frontend (port 3000 by default).
- `npm run test:components` — local Chromium component fixture.
- `npm run upload-supabase -- --source-dir <prepared-dir>` — explicit uploader path; do not run without authorization.

## Current execution order and missing wiring

The implemented pieces support:

`Playwright → run-manifest → aggregate/report → analyze → prepareDashboard → sync → Vite loader`.

There is no single local command that invokes this entire sequence. `runBatch.ts` aggregates but does not invoke `analyze` or `prepareDashboard`; preparation must be run separately with an explicitly selected batch and matching dashboard index. No modification-time selection is used.

## Real-data compatibility finding

The checked-in local artifacts are not currently a compatible prepared batch. `reports/dashboard/run-manifest.json` identifies batch `batch-2026-11-18T18-42-01-854Z-e7e89fe9`, while `reports/dashboard/index.json` identifies `batch-2026-11-19T13-31-31-504Z`. This mismatch correctly prevents preparation from treating the directory as one valid current batch. Multiple historical `fixes.json` files exist outside the batch directory, but they are not sufficient evidence of a matching current analysis artifact.

No historical files were changed. A new authorized local batch would be required, followed by analysis and preparation against that same batch ID.

## Local-only frontend behavior

`loadMonitorData()` prefers Supabase when Vite environment variables are configured, then falls back to `/data`. There is no explicit local-only switch in the loader. The safe local browser fixtures intercept Supabase before transport, but normal local operation with `.env` configured can attempt Supabase initialization. A small future change should add an explicit local-only configuration that bypasses Supabase rather than relying on network blocking.

## Dashboard coverage

Overview/Page Detail, page identity isolation, missing metrics, finding accordions, and clipboard behavior are covered by local fixtures. The real local dashboard currently cannot be claimed as diagnostics-backed because the published index/manifest mismatch prevents a valid preparation run. VestMind Home has limited unique-card navigation evidence and remains a documented coverage gap.

## Failure and rollback behavior

- Incomplete manifests are rejected by `assertPublishable()`.
- Missing/invalid analysis fails current-batch preparation.
- Static sync stages `data.next` and restores the previous directory on rename failure.
- Publisher archives before latest and stops on archive failure.
- Missing Supabase data falls back to static files, but configured Supabase can be attempted first.
- Expired authentication causes authenticated Playwright tests to skip/fail and is recorded by the batch manifest; no valid batch should be published.

## Minimum implementation plan

1. Add a local orchestrator that accepts an explicit batch ID and calls existing aggregate, analyze, prepare, and isolated sync functions in order.
2. Add an explicit `VITE_LOCAL_ONLY=true` loader/configuration mode that bypasses Supabase entirely.
3. Add a preflight command that checks manifest/index batch equality before preparation.
4. Add a fixture-backed local dashboard verification command using prepared output only.
5. Keep historical metrics-only compatibility explicit and preserve current rollback gates.

## Proposed Stage 6E.2 sequence

Run one authorized local batch → validate its manifest → aggregate → analyze that batch → prepare into a temporary directory → sync to a temporary static destination → launch Vite with local-only mode → verify page/variant/browser identity and diagnostics → retain artifacts and report failures.

## Acceptance criteria

- One explicit batch ID flows through every stage.
- Manifest and index IDs match.
- Every current page has an explicit diagnostics outcome.
- No Supabase request occurs in local-only mode.
- Static sync is isolated and rollback-safe.
- Dashboard findings resolve to the same batch/page/profile evidence.
- Missing metrics and unsupported savings remain unavailable/not quantified.

This is an audit only; no production test, Supabase operation, deployment, or historical artifact modification was performed.
