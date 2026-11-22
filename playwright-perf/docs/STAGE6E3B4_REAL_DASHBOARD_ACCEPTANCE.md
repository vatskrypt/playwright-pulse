# Stage 6E3B.4 — Real VestFolio local dashboard acceptance

## Result

The validated Chromium-only prepared artifact passed identity and preparation checks, but the final local pipeline and browser acceptance could not be executed in this managed shell. Node/npm fails before loading the workspace with `EPERM: operation not permitted, lstat 'C:\\files'`. No dashboard destination was changed.

## Artifact audit

Prepared output:

`C:\Users\Sanskar\AppData\Local\Temp\vestfolio-prepared4-656df9a1-548a-4638-b9c0-1f8073c6f05c`

Verified:

- Manifest batch: `batch-2026-11-19T16-06-36-066Z-95be4090`
- Index batch: `batch-2026-11-19T16-06-36-066Z-95be4090`
- Indexed pages: exactly `vest-folio`
- Mode: `public`
- Browser: `chromium`
- Profile fingerprint: `9583d97783bdbc57`
- FCP: `1992 ms`
- CLS: `0`
- LCP: unavailable
- INP: unavailable
- Diagnostics: attached
- Findings: 19, all `needs-investigation` with low confidence and category-level waterfall evidence
- Quantified savings: none

The payload contains no historical page or profile records. LCP and INP remain unavailable and were not converted to zero.

## Preparation

`preparation-report.json` reports an attached `vest-folio` outcome for the selected batch. The output contains `index.json`, `run-manifest.json`, and `pages/vest-folio.json` with matching batch identity.

The prepared artifact intentionally represents the explicitly selected Chromium profile. The system does not silently merge required control-browser profiles.

## Commands attempted

The existing command was invoked through the project package script:

```powershell
npm run local:pipeline -- --batch batch-2026-11-19T16-06-36-066Z-95be4090 `
  --results-root <isolated-results> `
  --dashboard-root <isolated-dashboard> `
  --output <isolated-prepared> `
  --destination <isolated-destination>
```

The command could not start because the managed execution wrapper denied Node access to `C:\files`. This is an environment failure, not a pipeline validation success or failure.

## Not claimed

Because the local pipeline could not execute, this checkpoint does not claim:

- static synchronization completion;
- local Vite dashboard rendering;
- zero Supabase requests during dashboard loading;
- frontend TypeScript/build results from this checkpoint.

No Supabase, GitHub Actions, deployment, or production interaction occurred.

## Recommendation

Run the exact local-pipeline command from a normal Windows PowerShell session with access to `C:\files`, using isolated source and destination directories. Proceed only if the command preserves the identities above; otherwise keep the existing last-known-good local dashboard unchanged.
