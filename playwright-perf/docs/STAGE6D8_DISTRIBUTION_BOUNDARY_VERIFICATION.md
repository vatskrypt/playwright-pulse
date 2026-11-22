# Stage 6D.8 Distribution Boundary Verification

## Changes

- `playwright-pulse/scripts/syncData.ts` now exports `syncDashboardData(source, destination)` while preserving CLI defaults through `PULSE_DASHBOARD_SOURCE` and `PULSE_DASHBOARD_DESTINATION`.
- The sync operation rejects source/destination overlap, validates the manifest and complete page tree before writes, and retains staged rename/rollback behavior.
- `uploadToSupabase.ts` accepts `--source-dir` or `PULSE_DASHBOARD_SOURCE` for an explicit prepared directory. Explicit sources must contain `preparation-report.json`; existing default resolution remains unchanged.
- Added `scripts/syncData.test.ts` for isolated static distribution verification.

## Offline verification

Command:

```text
node --test --import tsx scripts/syncData.test.ts scripts/publishBatch.test.ts
```

Result: **5 passed, 0 failed, 0 skipped**.

Verified:

- Valid isolated directory copies exact page bytes.
- Source and destination overlap is rejected.
- Invalid manifests and missing pages produce no publisher transport writes.
- Archive failure prevents latest replacement.
- Existing archive-before-latest ordering remains intact.

The Stage 6D.7 preparation CLI test remains passing separately (`1 passed`). Stage 6D.4B continues to cover the prepared artifact through publisher preflight and Vite loading.

## Boundaries and limitations

The static sync function is now testable against temporary directories without touching `public/data`. The production CLI defaults remain unchanged. The Supabase uploader can now be pointed explicitly at a prepared directory, but no live transport was initialized or called; its explicit-source requirement is limited to the presence of `preparation-report.json`, while `publishBatch()` remains the authoritative diagnostics/manifest preflight.

Historical metrics-only data remains compatible through the existing publisher contract. Current diagnostics-presence enforcement still belongs to `prepareDashboard.ts`; callers must pass its prepared output for diagnostics-enabled publication.

No scheduled workflow, deployment, Render hook, Git push, Supabase operation, production browser interaction, or historical artifact was modified or executed.

## Recommendation

The distribution boundaries are ready for further offline testing. Keep the scheduled live workflow unchanged until a complete negative-case suite (cross-page/profile diagnostics, unsupported savings, and prepared-directory uploader invocation) and a full preparation-to-sync-to-loader fixture are added and pass.
