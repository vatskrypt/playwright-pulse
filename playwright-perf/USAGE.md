# VestMind Testing Suite & Dashboard — Quick Usage Guide

This document explains how to run the **Backend** (Playwright test suite, DOM discovery, and data aggregator) and how to work with the **Frontend** (Vite + React dashboard).

---

## 1. Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│  BACKEND (Playwright + TypeScript)                          │
│  - Probes engine capabilities (tests/capabilities.spec.ts)  │
│  - Runs element baseline checks (tests/elements/)           │
│  - Measures Performance & Web Vitals (performance.spec.ts)  │
│  - Audits Accessibility (tests/accessibility.spec.ts)       │
│  - Discovers dynamic DOM & iframes (scripts/discover.ts)    │
│  - Writes raw results to results/                           │
│  - Aggregates reports/summary.{md,html} & dashboard/ *.json │
└──────────────────────────────┬──────────────────────────────┘
                               │ JSON Contract (schemaVersion: 1)
                               ▼
┌─────────────────────────────────────────────────────────────┐
│  FRONTEND (React 19 + Vite + Tailwind)                      │
│  - Reads reports/dashboard/*.json                           │
│  - Displays Web Vitals, Elements, Footprint & A11y          │
│  - Visualizes time-series history charts                    │
└─────────────────────────────────────────────────────────────┘
```

The boundary between Backend and Frontend is the structured JSON output:
- `reports/aggregated.json` (complete multi-browser aggregated metrics)
- `reports/dashboard/index.json` (metadata, batch info, pages list)
- `reports/dashboard/pages/<pageId>.json` (vitals, navigation, footprint, runtime, accessibility, elements)
- `reports/dashboard/history/<pageId>.json` (time-series medians for trends)
- `reports/summary.md` and `reports/summary.html` (human-readable executive reports)

---

## 2. Backend Usage

### 2.1 One-Time Setup & Installation
Install dependencies and download Playwright browser binaries:
```bash
npm ci
npx playwright install --with-deps chromium firefox webkit
```

### 2.2 Authentication for Protected Pages (`vest-studio`, `vest-monitor`)
VestMind uses Google Sign-In + OTP and stores tokens in `localStorage` under `vestmindSSOToken` and `portfolioPulseToken`. Login is never automated. You can generate `.auth/vest.json` in two ways:

1. **Option A — Build directly from `.env` (`npm run auth:build`)**:
   Set `VEST_TOKEN` in `.env` (gitignored, never logged), then run:
   ```bash
   npm run auth:build
   ```
2. **Option B — Export from real Chrome session (`npm run auth:save`)**:
   ```bash
   # Launch Chrome with remote debugging on port 9222:
   google-chrome --remote-debugging-port=9222 --user-data-dir=/tmp/vest-profile https://vestmind.in
   # Log in manually, then attach and export storage state:
   npm run auth:save
   ```

*Preflight & Expiry Guards*:
- Tests skip cleanly with a clear message if `.auth/vest.json` is missing or if the JWT token is expired.
- Warnings are logged if the auth state is older than 24h or expiring within 24h.

---

### 2.3 Running the Test Suite

#### NPM Scripts Quick Reference

| Script | Command | Purpose |
|---|---|---|
| `npm run probe` | `playwright test tests/capabilities.spec.ts` | Probes browser features (`supportedEntryTypes`, CDP, request sizes/timing) |
| `npm run test:elements` | `playwright test tests/elements` | Validates DOM element baseline selectors across browsers |
| `npm run test:perf` | `playwright test tests/performance.spec.ts` | Runs cold-cache Navigation Timing, Core Web Vitals, Footprint, and Runtime health benchmarks |
| `npm run test:a11y` | `playwright test tests/accessibility.spec.ts` | Runs `@axe-core/playwright` WCAG audits on an isolated page load |
| `npm run report` | `tsx scripts/renderReport.ts` | Generates `reports/summary.md` and `reports/summary.html` with cross-browser comparison |
| `npm run emit-dashboard` | `tsx scripts/aggregate.ts` | Aggregates results into `reports/dashboard/` JSON contract |
| `npm run emit-dashboard:sample` | `tsx scripts/aggregate.ts --sample` | Generates mock dashboard data for frontend UI development |
| `npm run all` | `npm run probe && npm run test:elements && npm run test:perf && npm run test:a11y && npm run report` | End-to-end execution of the full monitoring suite |
| `npm run record` | `tsx scripts/record.ts` | Launches visual recorder for INP interactions with pre-loaded auth |
| `npm run approve-elements` | `tsx scripts/approveElements.ts` | Promotes discovered selectors into `config/pages.json` |
| `npm run lint` | `tsc --noEmit` | Validates TypeScript types across the entire project |
| `npm run clean` | Cross-platform Node cleanup | Removes `dist/`, `test-results/`, `playwright-report/` |
| `npm run clean:results` | Cross-platform Node cleanup | Removes `results/` and `reports/` |
| `npm run clean:all` | Cross-platform Node cleanup | Cleans all build artifacts, test runs, and reports |

---

### 2.4 Targeting Pages, Browsers, and Execution Modes

#### 1. Filter by Page (`PAGE=<id>`)
Available page IDs: `vest-studio`, `vest-monitor`, `vest-call`, `vest-folio`, `vest-fire`, `vest-home`.
```bash
# PowerShell
$env:PAGE="vest-fire"; npm run test:perf; Remove-Item env:PAGE

# Bash / zsh
PAGE=vest-fire npm run test:perf
```

#### 2. Target Specific Browser Project (`--project=<browser>`)
- `chromium`: Reference browser with fixed CDP network + 4x CPU throttling.
- `chromium-unthrottled`: Control group for unthrottled comparison against Firefox and WebKit (`test:perf` only).
- `firefox` & `webkit`: Run unthrottled (CDP unsupported).
```bash
# Run performance test on Chromium reference only
PAGE=vest-call npx playwright test tests/performance.spec.ts --project=chromium

# Run element checks on Firefox only
PAGE=vest-call npx playwright test tests/elements --project=firefox
```

#### 3. Custom Run Count (`RUNS=<n>`)
Default run count is 5 (defined in `config/settings.json`). Override with `RUNS`:
```bash
PAGE=vest-call RUNS=3 npm run test:perf
```

#### 4. Optional Warm-Cache Mode (`WARM_CACHE=1`)
To measure performance with a pre-warmed context cache:
```bash
PAGE=vest-call RUNS=2 WARM_CACHE=1 npm run test:perf
npm run report
```
- Saved to `results/<page>/<browser>/warm-<timestamp>.json` with `"warmCache": true, "cacheMode": "warm"`.
- **Strict Exclusion**: Warm-cache runs are **never** mixed into cold medians, min/max, percentiles, or batch deltas. They are rendered in a dedicated warm-cache section in the reports.

#### 5. Headed Mode (Visual Debugging)
```bash
npx playwright test tests/elements/01-vest-studio.elements.spec.ts --headed
```

---

### 2.5 Interactive DOM, Iframe & Temporal Discovery
Automatically scans a page and embedded iframes for interactive elements, dynamic components, delayed modals, and file upload dropzones. Tracks DOM mutations and visibility transitions over time, validates candidate selectors for uniqueness, and generates read-only JSON and Markdown reports.

#### Key Capabilities:
- **Recursive Iframe Discovery**: Deeply traverses embedded iframes (e.g. `iframe#frame-master` on `vest-studio`) up to configurable depth.
- **Temporal Monitoring (MutationObserver)**: Observes DOM insertions, removals, and visibility transitions (`became_visible`, `became_hidden`, `dialog_state_changed`).
- **Dynamic UI Classification**: Categorizes components into `modal`, `dialog`, `dropdown`, `tooltip`, `toast`, `floating-panel`, etc.
- **Background DOM Preservation**: Preserves the complete background page snapshot when foreground modals appear.
- **File Upload Discovery**: Detects dropzone file inputs (`input[type="file"]`), extracting accepted types and labels.

#### Command Examples:
- **Discover by Page ID with Default 15s Monitoring**:
  ```bash
  npm run discover -- --page vest-studio --allow-prod
  ```
- **Custom Monitoring Duration (e.g. 5 seconds)**:
  ```bash
  npm run discover -- --page vest-studio --allow-prod --monitor-ms 5000
  ```
- **Fast / Static Scan (No Temporal Monitoring)**:
  ```bash
  npm run discover -- --page vest-call --no-monitor --allow-prod
  ```
- **Visible Headed Mode**:
  ```bash
  npm run discover -- --page vest-studio --headed --allow-prod
  ```

#### CLI Options Reference:
| Option | Description | Default |
|---|---|---|
| `--page <id>` | Target page ID from `config/pages.json` | — |
| `--url <url>` | Target custom URL to inspect | — |
| `--allow-prod` | Explicit safety flag required for production domain | `false` |
| `--monitor-ms <ms>` | MutationObserver monitoring duration in ms | `15000` (15s) |
| `--no-monitor` | Disables temporal monitoring (initial + settled passes only) | `false` |
| `--settle <ms>` | Wait time after navigation for DOM stabilization | `1500` (1.5s) |
| `--depth <num>` | Maximum recursive iframe traversal depth | `3` |
| `--headed` | Launch visible browser window for observation | `false` |

#### Run Discovery Regression Tests (Local Fixtures Only, Zero Network Calls):
```bash
npx playwright test tests/discovery.spec.ts
```

---

### 2.6 Approving Discovered Elements (Promote to Baseline Testing)

Discovered selectors default to `"verified": false, "approved": false` in `reports/dom-discovery/<pageId>.json` so automated scans do not blindly overwrite your test suite. To approve stable selectors and register them into `config/pages.json` for future automated testing:

#### Option A: Via the Web UI (Recommended)
1. Run `npm run dev` and open **http://localhost:3000**.
2. Select your page (e.g. `vest-monitor`).
3. Check the candidate elements you want to monitor.
4. Click **"Approve & Add to Baseline"**.
5. Click **"Run Baseline Checks"** to test them immediately across all browsers!

#### Option B: Via the CLI (`npm run approve-elements`)
```bash
# Check current discovery vs monitored status
npm run approve-elements -- --page vest-monitor --status

# Approve a specific selector
npm run approve-elements -- --page vest-monitor --selector "button#user-badge" --name "User Profile Badge"

# Bulk-approve all high-confidence unique candidates
npm run approve-elements -- --page vest-monitor --all-unique
```

Whenever elements are approved:
- A timestamped safety backup is created under `.backup/pages-<timestamp>.json`.
- The new elements are appended to `config/pages.json`.
- The discovery report (`reports/dom-discovery/<pageId>.json`) is updated to mark those selectors with `"verified": true, "approved": true`.

---

### 2.7 Recording Interactions for INP (Visual Codegen)

To record user interactions for Core Web Vitals (INP) without writing code manually:

```bash
# 1. Launch recorder for a public page (e.g. vest-call):
npm run record -- --page vest-call

# 2. Launch recorder for an authenticated page (pre-loads .auth/vest.json):
npm run record -- --page vest-monitor

# 3. Launch recorder and automatically apply recorded steps to config/pages.json:
npm run record -- --page vest-call --apply
```

**How it works**:
1. Spawns Playwright Codegen with the target URL, fixed $1280 \times 720$ viewport, and saved session auth (if required).
2. Click, type, or switch tabs in the browser window.
3. When you close the browser window, it converts your actions into formatted `"interactions"` JSON, prints it, and asks in the terminal:
   `Apply these X interaction(s) to config/pages.json for [<pageId>]? (y/N):`
   - Typing `y` immediately saves them to `config/pages.json` (with automatic `.backup/` creation).
   - Typing `n` (or pressing Enter) leaves `config/pages.json` unchanged.
   - You can also skip the prompt by passing `--apply` upfront.

---

## 3. Frontend & API Server Usage

### 3.1 Start the Development Server
```bash
npm run dev
```
Open **[http://localhost:3000](http://localhost:3000)** in your browser.

### 3.2 Backend API Endpoints (Available on `localhost:3000/api/*` in `npm run dev` or `localhost:3001` via `npm run server`)

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/pages` | Returns list of configured pages with baseline counts & discovery status |
| `GET` | `/api/discovery/:pageId` | Returns discovered elements, candidate selectors, frames, and approval status |
| `POST` | `/api/discovery/:pageId/approve` | Promotes selected candidate elements into `config/pages.json` and updates discovery JSON |
| `POST` | `/api/run-command` | Triggers test executions (`test:elements`, `test:perf`, `test:a11y`, `discover`, `report`) |
| `GET` | `/api/dashboard` | Returns latest aggregated dashboard data (`reports/dashboard/index.json`) |

### 3.3 Display Modes
- **Real Data Mode**:
  Displays actual test outputs emitted by `npm run emit-dashboard`.
  - If a metric hasn't run yet, displays **"Not Measured"** with its reason.
  - If an engine lacks API support, displays **"Not available in `<browser>`"** with marked fallbacks (`†chromium`).
- **Demo Mode (`?demo=1`)**:
  When viewing mock data generated with `npm run emit-dashboard:sample`, access the UI with `?demo=1` to display a visible **DEMO DATA** badge.

### 3.3 Building for Production
```bash
npm run build
npm run preview
```

---

## 4. Key Rules & Invariants

1. **Metric Honesty (AGENTS.md Rule 3)**:
   - `status: "measured"`: Real measured values with sample size `n`.
   - `status: "unavailable"`: Fallbacks (`†chromium`) are shown only in reports/dashboard for missing engine APIs, never mixed into raw statistics, browser deltas, or regressions.
   - `status: "not_measured"`: Engine supports it, but nothing triggered it (e.g. INP without configured interactions). Never faked or filled by fallback.
2. **Redaction**:
   - URL query parameters, auth headers, and tokens are automatically stripped from output JSON before writing.
3. **Warm-Cache Segregation**:
   - `WARM_CACHE=1` benchmark runs are stored with `warm-` prefix and never pollute cold baseline comparisons.
4. **Validation**:
   - Every file emitted to `reports/dashboard/` is verified against `validateDashboardBundle()`. Corrupt or malformed files cannot be written to disk.
