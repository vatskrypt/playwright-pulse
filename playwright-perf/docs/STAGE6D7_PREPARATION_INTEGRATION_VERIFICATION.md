# Stage 6D.7 Preparation Integration Verification

## Fixture structure

The integration fixture creates an isolated tree containing `results/batches/b1/run-manifest.json`, `results/batches/b1/analysis/fixes.json`, `dashboard/index.json`, `dashboard/pages/p1.json`, and `dashboard/history/p1.json`. The generated output is written to a separate `prepared/` directory.

The fixture uses batch `b1`, page `p1`, public mode, Chromium, profile `fp`, finding `f1`, and observation `o1`.

## Actual CLI invocation

The test invokes the real command entry point in a child process:

```text
node node_modules/tsx/dist/cli.mjs scripts/prepareDashboard.ts --batch b1 --output <temporary>/prepared --results-root <temporary>/results --dashboard-root <temporary>/dashboard
```

The command returned exit code 0 and wrote `preparation-report.json`.

## Verified output

The generated directory retained `index.json`, `pages/p1.json`, and `history/p1.json`. The page contained the original LCP value (`100`) and attached finding `f1` with observation `o1`. The source dashboard page was byte-for-byte unchanged.

## Test result

Command:

```text
node --test --import tsx tests/prepareDashboard.integration.spec.ts
```

Result: **1 passed, 0 failed, 0 skipped**.

## Distribution boundaries

The prepared directory is structurally compatible with `publishBatch()` and the Vite loader. Existing Stage 6D.4B tests already verify publisher preflight and Vite loading of the same enriched artifact shape. `syncData.ts` does not accept source and destination arguments; it is hard-coded to `reports/dashboard` and `public/data`, so it was not pointed at the temporary fixture. No live or tracked dashboard directory was modified.

Existing publisher tests cover invalid manifests, missing page files, archive failure, and archive-before-latest ordering. The new preparation test covers valid CLI generation and source immutability. Comprehensive negative preparation cases (wrong analysis identity, malformed analysis, unsupported savings, and unresolved observations) remain a follow-up test expansion rather than being claimed here.

## Remaining blockers

- The scheduled workflow still does not invoke `prepare:dashboard`.
- Supabase upload still resolves fixed directories and has no explicit prepared-directory parameter.
- Static sync requires a temporary-directory interface before it can be tested without touching repository data.
- Backend typecheck retains pre-existing diagnostics unrelated to this fixture test.

No Supabase operation, deployment, production browser run, historical artifact modification, or Git push occurred.
