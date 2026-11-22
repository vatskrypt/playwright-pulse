# Stage 6F.1B — Discovery invocation and batch status

## Root cause

The normal `all` script is `tsx scripts/runBatch.ts`; relying on npm's `--` forwarding made the safety boundary ambiguous in the reported PowerShell invocation. A dedicated `discover:batch` script now embeds `--discovery-only` in the script itself, so no argument forwarding is required.

`runBatch.ts` continues to reject unsupported flags and has an explicit no-browser discovery branch. Discovery records are marked `not-run` and cannot be treated as collected performance batches.

## Status correction

`assessManifest()` now returns `incomplete` when optional-project failures create `coverageGaps`. Required-project success is preserved, but a WebKit optional failure is no longer described as an all-pass batch. Detailed per-project counts and coverage-gap strings remain in the manifest.

## Safe command

```powershell
$env:PAGE = "vest-call"
$env:MODE = "public"
$env:RUNS = "1"
npm run discover:batch
```

This command must enumerate only public VestCall page-dependent tests, launch no browser, and produce no normal performance results. The regular `npm run all` path remains unchanged for explicitly approved collection.

The reported batch `batch-2026-11-19T17-37-58-080Z-0322e5c6` should be classified from its existing manifest as executed because it contains probe, element, performance, and accessibility results. No new production run was performed here.

Full npm/TypeScript execution remains blocked in the managed shell by `EPERM` access to `C:\files`; this report does not claim runtime test passes.
