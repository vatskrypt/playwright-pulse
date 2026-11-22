# Stage 3.5B CI Fail-Closed Execution and Publication Safety

## Before

The scheduled workflow ran four independent Playwright commands with `|| true`, then used `if: always()` for aggregation, synchronization, Supabase upload, and deployment. This allowed a failed or incomplete collection to continue toward publication. There was also no explicit preparation gate tied to a validated current batch identity.

## Changes

- Required collection commands in `.github/workflows/perf-audit.yml` now fail the job instead of being swallowed.
- Aggregation runs only after successful collection.
- A preparation gate requires `results/current-batch-id.txt` and invokes the existing `prepare:dashboard` boundary. Preparation therefore retains `assertPublishable()` and privacy validation.
- Sync, Supabase upload, static deployment, deploy-hook invocation, and history promotion run only after successful preparation.
- Diagnostic artifact upload remains available independently through its existing `if: always()` step.
- `scripts/runBatch.ts` records the successful batch ID in `results/current-batch-id.txt`; this is an explicit identity handoff, not a filesystem-time fallback.

## Gate behavior

| Stage | Failure behavior |
|---|---|
| Collection | Job fails; no aggregation/publication |
| Aggregation | Job fails; no preparation/publication |
| Batch quality/privacy | `prepare:dashboard` fails closed |
| Sync/Supabase | Runs only after preparation; failure stops deployment/history promotion |
| Deployment | Runs only after all prior gates succeed |
| Diagnostics retention | Artifact upload may run after failure; it is not accepted data |

Authenticated state generation remains optional only at the workflow's existing configuration boundary; required authenticated coverage is still evaluated by the batch manifest and publishability checks. No new authentication strategy was introduced.

## Verification

No remote workflow, production collection, Supabase publication, deployment, or authenticated browser session was run. The managed shell cannot execute Node under `C:\files` (`EPERM: lstat 'C:\files'`). Validate locally with:

```powershell
Set-Location 'C:\files\apps\vestmind-testing-dash\playwright-perf'
npm.cmd test -- tests/unit/privacy.spec.ts tests/unit/productionGuard.spec.ts tests/unit/interactionSafety.spec.ts
npm.cmd run lint
```

## Remaining integration note

The workflow's legacy individual Playwright commands do not themselves create the new `current-batch-id.txt`; therefore the explicit preparation gate intentionally blocks publication unless the existing batch runner has produced that identity handoff. This is fail-closed and should be resolved in a later controlled workflow integration rather than by guessing a batch from directory timestamps.
