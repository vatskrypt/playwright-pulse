# Stage 6D.5 Deployment Handoff Readiness Audit

## Scope

This is a configuration audit only. No workflow, deployment, Supabase, or production operation was executed.

## Current architecture

The configured scheduled/manual workflow is `.github/workflows/perf-audit.yml`:

1. Restore raw history from the `dashboard-data` branch.
2. Install `playwright-perf` and browser binaries.
3. Optionally build `.auth/vest.json` from `VEST_TOKEN`/`VEST_USER`.
4. Run capability, element, performance, and accessibility Playwright suites.
5. Run `npm run emit-dashboard` and `npm run report` in `playwright-perf`.
6. In `playwright-pulse`, run `npm run sync-data`, `npm run generate-ai-insights`, optionally `npm run upload-supabase`, and `npm run build`.
7. Push the built `dist/` to `render-deploy` and raw/dashboard artifacts to `dashboard-data`.

The workflow contains no invocation of `scripts/enrichAggregate.ts`, `enrichAggregateFromAnalysis()`, or an equivalent analysis-to-page merge.

## Handoff matrix

| Stage | Configuration | Input/output | Safeguards | Status |
|---|---|---|---|---|
| Collection | `playwright-perf/scripts/runBatch.ts`; workflow Playwright steps | `results/batches/<batch>/`; manifest | explicit projects, discovery counts, result validation, required steps | Confirmed |
| Aggregation | `npm run emit-dashboard`, `scripts/aggregate.ts` | `reports/dashboard/index.json`, `pages/*.json`, `history/*.json` | batch-aware aggregation and manifest | Confirmed |
| Analysis | `npm run analyze`, `scripts/analyze.ts` | analysis `fixes.json` artifacts | offline-capable, but not invoked by workflow | Code capability only |
| Enrichment | `scripts/enrichAggregate.ts` | separate enriched page file | exact batch/page/mode/browser/profile checks | Implemented, not wired |
| Static staging | `playwright-pulse/scripts/syncData.ts` | `public/data` via staged `data.next` | `assertPublishable`, rollback to previous data | Confirmed for aggregate output |
| Publisher preflight | `scripts/publishBatch.ts` | archive then `latest` transport | manifest/page/diagnostics validation before writes | Confirmed, but receives un-enriched dashboard directory unless manually staged |
| Supabase upload | `scripts/uploadToSupabase.ts` | `monitor_batches`, `monitor_snapshots` | service-role key required; archive before latest | Configured, not executed |
| Frontend ingestion | `loadMonitorData.ts` | Supabase snapshot first, then `/data` fallback | schema checks and page identity checks | Confirmed |
| Deployment | `render-deploy` branch and optional Render hook | built `dist/` | GitHub token and optional hook secret | Configured |

## Required environment names

Workflow names only (values were not inspected): `VEST_TOKEN`, `VEST_USER`, `VITE_DASHBOARD_PASSCODE`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `RENDER_DEPLOY_HOOK_URL`, and GitHub's `GITHUB_TOKEN`.

## Confirmed gaps

1. **Analysis is not in the deployment sequence.** The workflow aggregates and reports, but never runs `npm run analyze`.
2. **Enrichment is not in the deployment sequence.** No command selects a matching aggregate, analysis artifact, observation set, and writes an enriched page into `reports/dashboard/pages/`.
3. **Publisher input is therefore not guaranteed to contain diagnostics.** `sync-data` and `upload-supabase` consume the aggregate dashboard directory directly. Diagnostics can be absent without the workflow treating that as an enrichment failure.
4. **No explicit diagnostics-presence gate exists for the workflow.** Historical metrics-only pages remain valid by design, so the current pipeline cannot distinguish “optional historical absence” from “new analysis was accidentally omitted” without an additional release check.
5. **The frontend has two ingestion paths.** Supabase is preferred when configured; static `/data` is the fallback. The workflow builds both the static bundle and optionally uploads Supabase, but does not assert that the two contain the same diagnostics payload.

## Safeguard review

- Validated manifest: supported by `assertPublishable()` in `syncData.ts` and `publishBatch.ts`.
- Exact batch/page identity: enforced by aggregation, enrichment, and publisher preflight where diagnostics exist.
- Browser/profile isolation: enforced by enrichment/diagnostics validation; not guaranteed when enrichment is skipped.
- Savings provenance: validator suppresses invalid provenance; legacy analysis output remains an outstanding concern.
- Archive-before-latest: enforced by `publishBatch.ts`.
- Failed publication: publisher throws nonzero; `latest` is not attempted after archive failure.
- Last-known-good static data: `syncData.ts` stages `data.next`, renames current to `data.previous`, and restores on rename failure.
- Credentials: secrets are supplied through GitHub Actions environment variables and are not required by static sync.
- Synthetic fixture publication: no explicit workflow guard exists; the workflow operates on the checked-out reports directory, so fixture/source-directory hygiene remains an operational requirement.

## ST4 exposure

**ST4-001 — legacy savings provenance:** still exposed at analysis time if heuristic findings are generated and consumed. Normalization and publisher validation prevent invalid savings from being treated as verified, but the workflow does not run an explicit analysis/enrichment validation gate.

**ST4-002 — finding-to-experiment association:** remains blocked. The deployment path does not create an association and must not claim measured savings merely because a finding is published.

## Minimum controlled-deployment changes

Before enabling diagnostics publication, the workflow needs a focused orchestration step that:

1. Runs analysis against the validated batch.
2. Selects analysis and observation artifacts by explicit batch/page/mode/browser/profile identity.
3. Runs the enrichment CLI for each intended page.
4. Stages the exact enriched bytes into a temporary dashboard directory.
5. Runs publisher preflight against that directory.
6. Fails before `sync-data`, Supabase upload, or deployment if any required enrichment is missing/invalid.
7. Verifies that static and Supabase payloads are either both updated from the same staged source or one path is deliberately disabled.

These are integration changes, not performed in this audit.

## Recommendation

**Go for internal/offline validation only. No-go for live diagnostics publication.** Collection, aggregation, preflight, static sync, and frontend loading are individually implemented and guarded. The scheduled deployment still omits analysis-to-enrichment wiring, so it can deploy a valid metrics dataset without the authoritative backend findings proven in Stage 6D.4B.
