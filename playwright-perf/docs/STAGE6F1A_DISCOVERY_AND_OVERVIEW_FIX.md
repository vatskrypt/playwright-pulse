# Stage 6F.1A — Discovery and Overview fix

## Findings

`runBatch.ts` already enumerated tests with Playwright `--list`, but its discovery-only branch was not explicit about the result being an enumeration record. It wrote a manifest under `results/batches` and could be mistaken for a completed batch. The branch now uses an explicit `discoveryOnly` flag, rejects unsupported CLI options, sets the enumeration manifest state to `not-run`, and prints a clear no-browser/no-results summary with selected pages, modes, URLs, projects, and categories.

The existing batch `batch-2026-11-19T17-29-31-970Z-e8626e31` must be classified from its manifest and result files by a normal Windows PowerShell session. This checkpoint did not assume production contact from its name alone. No new production execution was performed here.

## Overview TypeScript root cause

`EcosystemComparison` received page-level `MonitorPageReport` objects. Backend diagnostics live on the selected `MonitorBrowserPageReport` under `page.browsers[comparisonBrowser].diagnostics`, not directly on the page report. The component now reads that authoritative typed location without adding fields or casts.

The Overview summary uses backend diagnostics when present: measured-page count, validated actionable count, and investigation count. Legacy page-card heuristic savings remain available only for historical metrics-only data.

## VestCall public discovery plan

```powershell
$env:PAGE = "vest-call"
$env:MODE = "public"
$env:RUNS = "1"
npm run all -- --discovery-only
```

The command must enumerate only public VestCall page-dependent tests. Capability probes remain browser-control checks and do not select pages. No browser should launch, no production URL should be requested, and no normal performance result should be created.

## Verification status

Code-level validation confirms the explicit discovery branch and correct report hierarchy. Full TypeScript, Vite, and Playwright execution could not be rerun in the managed shell because Node access to `C:\files` fails with `EPERM`. This is an environment blocker, not a claim of passing tests.
