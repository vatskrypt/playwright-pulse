# Quick start

This is the shortest verified local path on Windows PowerShell.

Use Node.js **22.12.0 or newer** before starting. Node 22.11.0 is below the engine requirement of the current Vite/Rolldown dependency tree.

## 1. Install the collector

```powershell
cd C:\files\apps\vestmind-testing-dash\playwright-perf
npm ci
npx playwright install chromium firefox webkit
```

## 2. Run a public performance audit

```powershell
$env:PAGE = "vest-fire"
$env:RUNS = "1"
npm run test:perf -- --project=chromium
npm run report
```

## 3. Start Pulse

In another PowerShell window:

```powershell
cd C:\files\apps\vestmind-testing-dash\playwright-pulse
npm install
npm run dev
```

Open `http://localhost:3000`. The local Vite server includes the dashboard APIs used by Page Auditor. If a separate API server is used, start `npm run server` in `playwright-perf` and configure the frontend API base as appropriate for that deployment.

This quick start uses a public configured page. Authenticated pages require the manual setup described in [configuration](configuration.md).
