# Stage 6E.3B.1 Batch Scope Fix

## Root cause

`runBatch.ts` selected performance pages with `getActivePages()` but constructed element expectations from all page definitions. The element Playwright command also targeted the entire directory without a page/mode grep, so explicit `PAGE`/`MODE` filters could still schedule unrelated element specs.

## Correction

`runBatch.ts` now uses one `getActivePages()` selection for primary and element coverage. It fails closed when explicit selection resolves to zero pages. When page/mode filters are present, the element command receives an escaped exact scope expression such as `vest-folio \\(public\\)`. Unfiltered behavior remains unchanged.

## Discovery verification

With `PAGE=vest-folio` and `MODE=public`:

- Performance Chromium discovery: only VestFolio tests are listed.
- Element discovery with the runner's escaped scope: exactly one test, `elements/04-vest-folio.public.spec.ts`.
- Accessibility discovery: only VestFolio is listed because it already uses `getActivePages()`.
- Capability probes remain browser-level controls and do not select pages.

No production test executed; all commands used `--list`.

## Offline test result

Playwright discovery confirmed the corrected element boundary. The backend TypeScript suite retains unrelated existing test dependency diagnostics in this workspace; no suppression was added.

## Approved command after this fix

Once separately authorized to resume production collection:

```powershell
cd C:\files\apps\vestmind-testing-dash\playwright-perf
$env:RUNS='1'
$env:PAGE='vest-folio'
$env:MODE='public'
npm run all
```

This will still run the required browser-control projects, but page-dependent performance, element, and accessibility coverage will be scoped to public VestFolio. No authenticated variant or unrelated page should be scheduled.

## Remaining safety risks

The command performs real production navigation when executed. This checkpoint did not execute it. A future run must validate the generated manifest before analysis and must stop on any batch/index mismatch. No Supabase, deployment, historical artifact, or production interaction occurred here.
