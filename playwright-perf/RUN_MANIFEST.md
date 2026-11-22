# Batch manifests and publication

`npm run all` creates a unique batch under `results/batches/<batchId>/run-manifest.json`.
It first lists tests for the four required categories, then executes them with Playwright's
JSON reporter. The manifest records each category's expected, discovered, passed, failed,
skipped and interrupted counts, its exit code, authentication skips, the reference profile,
result-validation errors, and the aggregation exit code. `results/batches/` keeps the
reporter JSON and logs for diagnostics, including failed batches.

A batch is publishable only when all four categories discover their expected tests,
Chromium passes each category, the unthrottled Chromium performance control passes,
every required current-batch result exists and passes integrity checks, and aggregation
succeeds. Firefox and WebKit failures or skips are optional coverage gaps: they remain
visible in per-project counts and `coverageGaps`, and the aggregator excludes their stale
results from the current batch. On success, the manifest is copied to
`reports/dashboard/run-manifest.json`; its batch ID must match `index.json`.

`npm run all -- --discovery-only` checks discovery without loading production pages. Its
manifest is deliberately `incomplete` and cannot be published. Direct `npm run report`
does not create a passed manifest. Pulse's `sync-data` and `upload-supabase` commands
require a matching passed manifest before replacing their latest data.

Missing or expired authentication in a required Chromium test blocks publication. Unsupported
browser metrics may have `status: "unavailable"` and `value: null`; this does not block a
batch if the corresponding test passed. Performance and accessibility still measure each
page's primary mode only; additional authenticated variants are outside this stage.
