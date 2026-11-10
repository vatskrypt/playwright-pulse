# VestMind Testing Suite & Dashboard Quickstart Guide

This guide explains how to run the **monitor backend** (Playwright test suite), sync report data, and launch the **dashboard frontend** in your browser.

---

## 1. System Overview

```
┌─────────────────────────────────┐           ┌─────────────────────────────────┐
│     playwright-perf (Monitor)   │           │   playwright-pulse (Dashboard)  │
│                                 │           │                                 │
│  • Playwright Test Suites       │           │  • React 19 + Vite SPA          │
│  • Emits reports/dashboard/*.json           │  • Reads from public/data/      │
└────────────────┬────────────────┘           └────────────────┬────────────────┘
                 │                                             ▲
                 │              bun run sync-data              │
                 └─────────────────────────────────────────────┘
```

1. **Monitor (`playwright-perf`)**: A Playwright TypeScript test suite that measures 5 pages across browsers and outputs aggregated JSON reports to `reports/dashboard/`.
2. **Dashboard (`playwright-pulse`)**: A static React 19 SPA that visualizes metrics, navigation waterfalls, element baseline failures, and accessibility violations from `public/data/`.

---

## 2. Prerequisites

- **Node.js** (v20+ or v22+) or **Bun** installed.
- Terminal with access to both directories:
  - `playwright-perf/` (backend monitor)
  - `playwright-pulse/` (frontend dashboard)

---

## 3. Step-by-Step Workflow

### Step 3.1: Run the Monitor Suite (Backend)

Open a terminal and navigate to the monitor directory:

```bash
cd ../playwright-perf
```

Run test jobs:
- **Run all element, performance, and accessibility tests across all pages and browsers:**
  ```bash
  npm run all
  ```
- **Or test a single specific page:**
  ```bash
  PAGE=vest-call npx playwright test
  ```
- **Aggregate test output into dashboard contract JSON:**
  ```bash
  npm run aggregate
  ```

This generates:
- `reports/dashboard/index.json`
- `reports/dashboard/pages/<page-id>.json`
- `reports/dashboard/history/<page-id>.json`

---

### Step 3.2: Sync Data to Dashboard

Switch to the dashboard directory:

```bash
cd ../playwright-pulse
```

Copy the fresh monitor reports into the dashboard's `public/data/` folder:

```bash
npm run sync-data
# or with Bun:
# bun run sync-data
```

> **Note:** If `public/data/` is missing or empty, the dashboard will display a clear error alert with troubleshooting instructions instead of silently faking data.

---

### Step 3.3: Launch the Frontend in Your Browser

Start the development server:

```bash
npm run dev
# or with Bun:
# bun run dev
```

Open your browser to:
👉 **[http://localhost:3000](http://localhost:3000)**

---

## 4. Key Browser Features & Controls

| Feature | How to Use | Notes |
| :--- | :--- | :--- |
| **Page Navigation** | Click on any of the 5 product tabs at the top. | Displays page URL, auth state, and baseline status. |
| **Browser Switcher** | Toggle between `chromium`, `chromium-unthrottled`, `firefox`, and `webkit`. | Live updates metrics for that specific browser engine. |
| **Metric Honesty States** | Look at the Core Web Vitals cards. | `measured` shows value + $n$; `unavailable` displays `†chromium` fallback if present; `not_measured` shows the reason. |
| **Diagnostics Waterfall** | Select **Timing Waterfall** or **Payload & HTTP**. | Shows duration & % of total for navigation phases and network breakdown. |
| **Ecosystem Matrix** | Click **Ecosystem Matrix** in the top navigation bar. | Side-by-side comparison across all 5 pages using only genuine measured values. |
| **Mock Demo Data** | Visit **[http://localhost:3000/?demo=1](http://localhost:3000/?demo=1)**. | Loads mock demonstration data with an explicit **DEMO DATA** banner. |
| **Export Data** | Click **Export Summary** in the top bar. | Downloads or copies the current contract JSON payload including `schemaVersion`. |
| **Dark Mode** | Click the sun/moon icon in the top right. | Toggles dark and light mode. |

---

## 5. Verification Commands

Run lint and build checks at any time:

```bash
# Type check (lint)
npm run lint

# Production build test
npm run build
```
