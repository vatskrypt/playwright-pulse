# Stage 6D.2C Offline Pipeline Verification

## Execution order

The existing order is Playwright result JSON → `run-manifest.json`/`src/batchIntegrity.ts` → `scripts/aggregate.ts` dashboard page files → `scripts/analyze.ts` per-page `fixes.json` → `playwright-pulse/scripts/publishBatch.ts` preflight → archive transport → latest transport. Diagnostics are optional for historical page files.

## Changes

`playwright-pulse/scripts/publishBatch.ts` now validates an optional page `diagnostics` payload before any asset upload, archive upsert, or latest upsert. It checks parent batch/page identity and calls `validateDiagnostics()`. Invalid batch, identity, or savings outcomes fail preflight.

The existing `diagnosticsAggregate.ts` adapter remains the offline aggregation integration point. No transport architecture or manifest safeguards were replaced.

## Behavior

- Valid, investigation-only, and metrics-only diagnostics may be published with the parent page payload.
- Invalid diagnostics fail before the first transport call.
- Historical pages without diagnostics remain publishable when their manifest/index pass existing checks.
- Archive-before-latest ordering and last-known-good behavior remain unchanged.

## Verification

- Frontend TypeScript check: passed (0 diagnostics).
- Existing publisher tests: **4 passed**, including zero writes for invalid manifests, archive-before-latest ordering, archive failure protection, and missing page files.
- Diagnostics contract plus aggregation adapter tests: **7 passed**.

No live publisher, Supabase write, production browser run, or historical artifact rewrite was performed.

## Remaining work

The backend aggregation CLI still requires an explicit analysis-artifact loader to populate diagnostics automatically for real batches. That integration and broader generated-payload fixtures remain follow-up work; this checkpoint hardens publisher preflight and preserves historical compatibility.
