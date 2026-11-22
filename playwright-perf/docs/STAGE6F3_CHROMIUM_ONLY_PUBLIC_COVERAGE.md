# Stage 6F.3 — Chromium-only public coverage

## Implementation

`runBatch.ts` now accepts an explicit `PROJECTS` allow-list. The default remains the existing all-browser set (`chromium,chromium-unthrottled,firefox,webkit`). When `PROJECTS=chromium` is supplied, probe, elements, performance, and accessibility each schedule only Chromium; the manifest records Chromium as the required project for every selected category. Missing Chromium results still fail validation. Omitted browsers are intentional exclusions, not failures.

No publication or batch-integrity guard was weakened. Existing all-browser execution remains unchanged.

## VestFire discovery

```powershell
$env:PAGE = "vest-fire"
$env:MODE = "public"
$env:RUNS = "1"
$env:PROJECTS = "chromium"
npm run discover:batch
```

Expected scope: `vest-fire` public at `https://vestmind.in/fire-number`; Chromium-only probe, element, performance, and accessibility enumeration; no authentication and no browser launch.

The explicitly scoped collection command, requiring separate approval, would be:

```powershell
$env:PAGE = "vest-fire"
$env:MODE = "public"
$env:RUNS = "1"
$env:PROJECTS = "chromium"
npm run all
```

It was not executed in this checkpoint.

## Regression and limitations

The change is limited to project selection and manifest required-project derivation. Existing incomplete VestCall artifacts remain historical and unpublishable under the corrected integrity assessment. Runtime Playwright/TypeScript verification could not be run in the managed shell because Node access to `C:\files` is denied with `EPERM`; no production tests ran.
