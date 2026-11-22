# Stage 6F.4E — Unified local data handoff

## Changes

- Removed the duplicate `MonitorDataset` import in `playwright-pulse/src/App.tsx`; the value import now contains `MonitorBrowser` and the type-only import contains `MonitorDataset`.
- The backend-owned `reports/monitoring/monitoring-index.json` and `reports/monitoring/pages/vest-fire.json` were copied into the frontend's local `/data` tree without modifying original batch artifacts.
- `loadUnifiedMonitoringData()` resolves the index's immutable report references and creates explicit empty unavailable page reports for pages without accepted data.
- `App.tsx` prefers the unified index and falls back to legacy loading only when the unified index returns HTTP 404. Invalid unified data is surfaced instead of silently falling back.

## Local contract

The browser requests `/data/monitoring-index.json`, then `/data/pages/vest-fire.json` for the accepted VestFire reference. Unavailable pages are represented by their configured identities and empty browser maps. No shared batch ID is created.

## Verification status

The handoff paths and report identity were inspected. Full `tsc`, Vite, and Playwright execution could not run in the managed shell because Node access to `C:\files` fails with `EPERM`; no tests are claimed as passed. Normal PowerShell commands:

```powershell
cd C:\files\apps\vestmind-testing-dash\playwright-pulse
npx tsc --noEmit
npm run build
npm run test:components -- tests/vestfire-acceptance.spec.ts
```

No production collection, authenticated interaction, Supabase access, deployment, or historical source modification occurred.
