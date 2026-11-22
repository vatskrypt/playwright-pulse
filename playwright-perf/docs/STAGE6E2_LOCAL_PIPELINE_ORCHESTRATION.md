# Stage 6E.2 Local Pipeline Orchestration

## New commands

Backend:

```powershell
cd C:\files\apps\vestmind-testing-dash\playwright-perf
npm run local:pipeline -- --batch <explicit-batch-id> `
  --dashboard-root C:\path\to\reports\dashboard `
  --results-root C:\path\to\results `
  --output C:\path\to\prepared\<batch-id> `
  --destination C:\path\to\playwright-pulse\public\data
```

The command validates the explicit manifest and dashboard index identity, runs the existing preparation CLI, then calls the existing configurable static sync path. It does not execute Playwright collection. A fresh batch must be created separately with `npm run all` when explicitly authorized.

## Local-only frontend mode

`loadMonitorData()` now bypasses Supabase when either condition is true:

- Vite environment variable `VITE_LOCAL_ONLY=true`.
- Development URL query parameter `?localOnly=1`.

The default deployed behavior is unchanged. Local mode logs that `/data` is the selected source and makes no Supabase request, even when Supabase variables are present.

## Integrity and rollback

The orchestrator refuses missing manifests, manifest/index batch mismatches, incomplete manifests, and preparation failures. It never selects the newest file by modification time and never renames historical identities. Static synchronization stages the new data and preserves the existing destination if replacement fails.

The known local mismatch remains intentionally blocked: the current dashboard index batch differs from the dashboard manifest batch. It must not be processed until a compatible explicit batch is selected.

## Verification

- Local-only Vite loader/artifact tests: **2 passed**.
- Frontend TypeScript check: passed.
- The orchestrator is designed to stop before sync on preparation failure; no new production collection or Supabase operation was performed.

## Remaining requirements for a real local run

1. Run one explicitly authorized local batch.
2. Use that batch's manifest and matching dashboard aggregate.
3. Run analysis and preparation for the same batch ID.
4. Run `local:pipeline` into an isolated or intentionally selected local data directory.
5. Launch Vite with `VITE_LOCAL_ONLY=true` and verify the resulting page/variant/browser/profile identities.

No GitHub Actions, Supabase, deployment, production interaction, or historical artifact modification occurred.
