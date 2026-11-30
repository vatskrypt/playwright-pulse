# Playwright Pulse

Complete documentation: [docs/README.md](docs/README.md).

Documentation status: complete for implemented features, with platform and credential-dependent checks classified in [DOCUMENTATION_VERIFICATION.md](docs/DOCUMENTATION_VERIFICATION.md).

Interactive web performance, Core Web Vitals, accessibility, and synthetic E2E observability dashboard for the VestMind monitoring suite (`../playwright-perf`).

## Key Capabilities

* **Core Web Vitals & Drilldowns (`LCP`, `INP`, `TTFB`)**:
  * **LCP Paint Snapshot**: Visual `1280×720` viewport screenshot with an interactive bounding-box highlight over the exact painted LCP element plus measured `web-vitals` attribution sub-parts.
  * **INP Interaction Log**: Latency breakdown (`input` / `processing` / `presentation`) and scripted step timings.
  * **TTFB Connection Waterfall**: Sequential DNS, TCP, TLS, and Server Wait breakdown with the captured primary HTML document request headers and a one-click **Highlight in Timing Waterfall** shortcut.
* **Navigation Diagnostics & Network Inspector**:
  * Navigation Timing segments (`Timing Waterfall` tab).
  * Payload footprint, HTTP status distribution, and **Outbound API Requests** table (`Timeline` / `Slowest First` sort) with an expandable 4-tab Network Inspector (`Endpoint & Query Params`, `Micro-Waterfall`, `Payload & Transfer`, `Headers & Metadata`).
  * Historical batch trends (`Run History` tab).
* **Cross-Browser Overview & Issue Diagnostics**:
  * Side-by-side comparison across `chromium` (CDP throttled), `chromium-unthrottled`, `firefox`, and `webkit`.
  * Filterable violations list for DOM element baselines, `@axe-core/playwright` WCAG issues, and runtime errors (`pageerror`, `console.error`, `requestfailed`).
* **Local Suite Controls & DOM Discovery** *(local dev server only)*:
  * Run Playwright stages, view live terminal logs, copy runnable CLI commands, and inspect/approve dynamically discovered DOM selectors into `playwright-perf/config/pages.json`.
* **Passcode Access Gate**:
  * Protects the UI (and local `/api/*` + `/data/*` middleware) behind a shared team passcode (`DASHBOARD_PASSCODE` locally, `VITE_DASHBOARD_PASSCODE` in static builds).

---

## Run Locally

**Prerequisites:** Node.js 22.12.0 or newer and test results emitted by `../playwright-perf`.

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment (optional):**
   Copy `.env.example` to `.env` and set your dashboard passcode:
   ```env
   DASHBOARD_PASSCODE="vestmind2026"
   # DASHBOARD_AUTH_DISABLED="true" # Optional: bypass lock screen locally
   ```
3. **Sync aggregated dashboard data from `../playwright-perf`:**
   ```bash
   npm run sync-data
   ```
   *(If `../playwright-perf/reports/dashboard` hasn't been generated yet, run `npm run emit-dashboard` inside `../playwright-perf` first.)*
4. **Start the dev server:**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`. Append `?demo=1` to view built-in mock demonstration data without local test outputs.

---

## Available Scripts

| Script | Description |
| :--- | :--- |
| `npm run dev` | Start Vite dev server on port `3000` with live Playwright runner, discovery API, and `/data` sync middleware. |
| `npm run sync-data` | Copy `../playwright-perf/reports/dashboard/*` into `public/data/`. |
| `npm run build` | Build production static assets into `dist/`. |
| `npm run preview` | Preview the built `dist/` bundle locally. |
| `npm run lint` | Run TypeScript type checking (`tsc --noEmit`). |

---

## Deployment (Render Static Site + GitHub Actions)

In production static mode, GitHub Actions ([`../.github/workflows/perf-audit.yml`](../.github/workflows/perf-audit.yml)) executes the Playwright suite in `../playwright-perf`, persists raw run history in the `dashboard-data` branch, syncs `/data/` into `dist/`, and publishes the built static bundle to the `render-deploy` branch.

Connect a **Render Static Site** to the `render-deploy` branch with:
* **Build Command:** *(empty)*
* **Publish Directory:** `.`
* **Environment Variables (configured in GitHub Actions Secrets):** `VITE_DASHBOARD_PASSCODE`, optional `VEST_TOKEN`.
