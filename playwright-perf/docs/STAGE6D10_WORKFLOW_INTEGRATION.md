# Stage 6D.10 Workflow Integration

## Previous sequence

The scheduled `.github/workflows/perf-audit.yml` remains unchanged: collection → aggregation/reporting → static sync → optional Supabase upload → build/deployment. It does not invoke analysis or diagnostics preparation.

## New opt-in sequence

`.github/workflows/perf-audit-offline.yml` now has a `diagnostics_prepare` workflow-dispatch boolean, defaulting to `false`. When explicitly enabled, the read-only synthetic job runs:

1. `node --test --import tsx tests/prepareDashboard.integration.spec.ts` (real preparation CLI with an isolated fixture).
2. `node --test --import tsx scripts/syncData.test.ts scripts/uploadToSupabase.test.ts` (isolated static/uploader boundaries).

The existing publisher and Vite loader tests run in the same job. No collection, Supabase client, Render hook, deployment, or Git push is reachable from this job.

## Safeguards

- Workflow permissions remain `contents: read`.
- No production secrets are declared.
- The feature is disabled by default.
- Synthetic fixtures use explicit batch/page/browser/profile identities.
- Preparation failures terminate the test step; no fallback to un-enriched metrics is performed.
- The scheduled live workflow is not redirected to the prepared directory.

## Commands verified locally

- `node --test --import tsx tests/prepareDashboard.integration.spec.ts` — 1 passed.
- `node --test --import tsx scripts/uploadToSupabase.test.ts scripts/syncData.test.ts scripts/publishBatch.test.ts` — 7 passed.
- `npx playwright test --config=playwright-loader.config.ts` — 2 passed.
- Frontend `npm run lint` — passed.
- Frontend `npm run build` — passed.

The GitHub Actions workflow itself was not executed. YAML changes are confined to the isolated manual workflow and do not alter scheduled publication behavior.

## Publication boundaries and readiness

The frontend prefers Supabase when configured and otherwise loads static `/data`; identity validation occurs in each loader path. Eventual diagnostics publication must use the same prepared directory for static sync and uploader input. This checkpoint does not enable either path.

Controlled activation remains **not authorized** until the opt-in workflow is reviewed and its complete negative-case matrix is expanded. No live diagnostics publication was activated.
