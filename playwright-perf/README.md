# Playwright Monitoring & Web Performance Suite

The dashboard and beginner-friendly project guide are in [../playwright-pulse/docs/README.md](../playwright-pulse/docs/README.md).
Verification status is recorded in [../playwright-pulse/docs/DOCUMENTATION_VERIFICATION.md](../playwright-pulse/docs/DOCUMENTATION_VERIFICATION.md).

A native `@playwright/test` (TypeScript) monitoring, web performance, runtime health, and accessibility benchmarking suite for VestMind (`https://vestmind.in`).

---

## 1. Setup & Browser Installation

### Prerequisites
- **Node.js** 20+ and **npm**

### Install Dependencies & Browsers
From a clean clone, install Node packages and all three Playwright browser engines (`chromium`, `firefox`, `webkit`) along with their OS system dependencies:

```bash
# 1. Install exact dependencies from package-lock.json
npm ci

# 2. Install Chromium, Firefox, and WebKit binaries + system libraries
npx playwright install --with-deps chromium firefox webkit
# (Or via npm script: npm run test:install-browsers)
```

---

## 2. Target Pages & Authentication

Pages are configured in `config/pages.json` and global suite settings live in `config/settings.json`.

| Page ID (`PAGE=...`) | Name | URL | Requires Auth |
|---|---|---|---|
| `vest-studio` | Portfolio Studio | `https://vestmind.in/portfolio-studio` | **Yes** (`.auth/vest.json`) |
| `vest-monitor` | Portfolio Monitor | `https://vestmind.in/portfolio-monitor` | **Yes** (`.auth/vest.json`) |
| `vest-call` | Stock Intel | `https://vestmind.in/stock-intel` | No |
| `vest-folio` | Portfolio Analysis | `https://vestmind.in/portfolio-analysis#overview` | No |
| `vest-fire` | FIRE Number Calculator | `https://vestmind.in/fire-number` | No (includes 4 scripted interactions for INP) |
| `vest-home` | VestMind Home | `https://vestmind.in/` | No (includes 3 scripted interactions for INP) |

### Creating `.auth/vest.json` for Protected Pages (`vest-studio`, `vest-monitor`)
VestMind uses Google Sign-In + OTP and stores its session token in `localStorage` under both `vestmindSSOToken` and `portfolioPulseToken`. Login is never automated. You can generate `.auth/vest.json` in two ways:

1. **Option A — Export from a real logged-in Chrome session (`npm run auth:save`)**:
   ```bash
   # Launch Chrome with remote debugging on port 9222 using a separate profile directory:
   google-chrome --remote-debugging-port=9222 --user-data-dir=/tmp/chrome-vest-profile https://vestmind.in
   # Log in manually in that Chrome window, then run:
   npm run auth:save
   ```
2. **Option B — Build directly from `VEST_TOKEN` in `.env` (`npm run auth:build`)**:
   ```bash
   # Add VEST_TOKEN=<your-jwt-token> to .env (gitignored; never logged or printed), then run:
   npm run auth:build
   ```

**Preflight & Age Checks**:
- If `requiresAuth: true` and `.auth/vest.json` is missing, tests for that page are skipped cleanly (`test.skip`) naming `.auth/vest.json`.
- If `.auth/vest.json` is older than 24 hours on disk, or if the JWT `exp` claim expires within 24 hours, a warning is printed (`[AUTH WARNING]`) without ever logging the token value.
- If the JWT `exp` timestamp has already passed, the test skips cleanly with an expired-auth message.

---

## 3. Running Specs (Per Page, Per Browser, and Full Suite)

All specs run sequentially with `workers: 1` and a fixed viewport (`1280x720`).

### NPM Scripts Overview

| Script | Command | Description |
|---|---|---|
| `npm run probe` | `playwright test tests/capabilities.spec.ts` | Probes runtime browser capabilities (`chromium`, `firefox`, `webkit`) and writes `results/capabilities/<browser>.json` |
| `npm run test:elements` | `playwright test tests/elements` | Runs concurrent `expect.soft` baseline DOM element checks |
| `npm run test:perf` | `playwright test tests/performance.spec.ts` | Runs `N` cold-cache performance, Web Vitals, network footprint, and runtime/API health benchmarks |
| `npm run test:a11y` | `playwright test tests/accessibility.spec.ts` | Runs `@axe-core/playwright` WCAG audits on a separate page load |
| `npm run report` | `tsx scripts/renderReport.ts` | Aggregates `results/` into `reports/aggregated.json` and renders `reports/summary.md` + `reports/summary.html` |
| `npm run all` | `npm run probe && npm run test:elements && npm run test:perf && npm run test:a11y && npm run report` | Runs the complete pipeline end-to-end |

### Filtering by Page (`PAGE=<id>`) and Browser (`--project=<browser>`)

By default, omitting `PAGE` runs all 5 pages sequentially. Set `PAGE=<id>` to run a single page, and pass `--project=<name>` to target specific browser projects (`chromium`, `chromium-unthrottled`, `firefox`, `webkit`):

```bash
# 1. Probe runtime browser capabilities across all 3 engines
npm run probe

# 2. Run element baseline checks for one page across all 3 browsers
PAGE=vest-fire npm run test:elements

# 3. Run element baseline checks for one page on Firefox only
PAGE=vest-fire npx playwright test tests/elements --project=firefox

# 4. Run performance benchmarks (default 5 runs from config/settings.json, or override with RUNS=<n>)
PAGE=vest-fire RUNS=5 npm run test:perf

# 5. Run performance benchmarks on a single browser project (e.g. chromium reference or webkit)
PAGE=vest-fire RUNS=3 npx playwright test tests/performance.spec.ts --project=chromium

# 6. Run accessibility audit for one page across all 3 browsers
PAGE=vest-fire npm run test:a11y

# 7. Generate Markdown and HTML reports
npm run report

# 8. Run everything end-to-end for a single page
PAGE=vest-fire RUNS=2 npm run all
```

### Optional Warm-Cache Mode (`WARM_CACHE=1`)

By default, every performance run creates a fresh, isolated browser context (`cacheMode: "cold"`, `warmCache: false`). To measure performance with a pre-warmed browser context cache:

```bash
PAGE=vest-fire RUNS=2 WARM_CACHE=1 npm run test:perf
npm run report
```

- When `WARM_CACHE=1` is set, the test primes the browser context cache with an initial page load, then opens a fresh tab inside that same warmed context to record all collectors cleanly.
- Raw JSON files are saved as `results/<page>/<browser>/warm-<timestamp>.json` with `"warmCache": true` and `"cacheMode": "warm"`.
- **Strict Exclusion from Cold Comparisons**: Warm-cache runs are **never** mixed into cold-cache medians, min/max, percentiles, batch-over-batch deltas, or the cross-browser comparison table. They are rendered in their own dedicated `Warm-Cache Runs (WARM_CACHE=1 — Strictly Excluded from Cold-Cache Comparisons)` section in `reports/summary.md` and `reports/summary.html`.

---

## 4. How to Read the Report (`reports/summary.md` & `reports/summary.html`)

Running `npm run report` produces:
- `reports/aggregated.json` — structured machine-readable aggregation output.
- `reports/summary.md` — plain Markdown report.
- `reports/summary.html` — self-contained HTML report (plain HTML/CSS, no external chart libraries).

### Key Symbols & Rules in the Report
1. **Browser Projects**:
   - `chromium`: Reference browser with fixed CDP network + CPU4x throttling applied.
   - `chromium-unthrottled`: Unthrottled Chromium control group for fair engine comparison against Firefox and WebKit (`performance.spec.ts` only).
   - `firefox` & `webkit`: Unthrottled (`Engine does not support Chrome DevTools Protocol`).
2. **Metric Statuses & `†chromium` Fallback**:
   - `measured`: Genuinely measured by the browser engine at runtime. Shows `median (n=...)`, `min – max`, `P95`, and `P99`.
   - `unavailable`: The browser engine lacks the underlying Web API or CDP domain (for example, `CLS` / `layout-shift`, `First Paint`, and `CDP LayoutDuration` on Firefox and WebKit).
     - In the report, `unavailable` metrics display the `chromium` (throttled reference) median marked visibly as **`<value> †chromium (unavailable: <reason>)`**.
     - **Fallback Honesty Rule**: Fallback values are **never** mixed into that browser's own min/max/percentiles, **never** used in previous-batch deltas (`— (fallback excluded)`), and **never** used to compute cross-browser deltas (`[no delta]`). Raw per-run JSON files in `results/` never contain copied fallback numbers.
     - If `chromium` reference results are missing for a page, the report displays an explicit warning banner (`⚠️ Missing Chromium Reference Baseline`) instead of a silent blank.
   - `not_measured`: The browser engine supports the metric, but nothing triggered it during the run (e.g., `INP` on a page with no scripted `interactions` in `config/pages.json`). **Never** filled by fallback; shown as `— (not_measured: <reason>)`.
3. **Sample Size (`n`) & Low-Confidence Flags (`⚠️low-conf`)**:
   - Every statistic prints its sample size `n`.
   - `P95` is flagged `⚠️low-conf` when `n < 20`.
   - `P99` is flagged `⚠️low-conf` when `n < 100`.
4. **Batch-over-Batch Comparison (`vs Previous Batch`)**:
   - Runs in `results/<page>/<browser>/` are grouped into batches (each test execution starts at `runNumber = 1`).
   - The report compares the latest batch median against that same browser's immediately preceding batch median (`+delta (+X%) ▲`, `-delta (-X%) ▼`, or `0 (0.00% =)`). No pass/fail verdicts are emitted unless a budget is configured.

---

## 5. Known Limitations

- **Lab data is not real-user (RUM) data**: Compare benchmark results only from the same machine and environment.
- **Synthetic INP**: INP reflects only the scripted interactions configured in `config/pages.json`, and Playwright's synthetic input dispatch is instant.
- **CDP Throttling Scope**: Chromium's CDP network emulation is request-level and does not throttle OS DNS lookup, TCP handshake, or TLS negotiation. Additionally, Firefox and WebKit do not support CDP, so they run unthrottled (use `chromium-unthrottled` as the unthrottled control).
- **WebKit vs Safari**: Playwright's WebKit build is an open-source engine proxy, not retail macOS/iOS Safari.
- **Context-level Cold Cache**: Fresh Playwright browser contexts clear browser HTTP/disk cache per run, but OS DNS caches and upstream CDN edge caches persist across runs (so Run #1 can occasionally be slower than subsequent runs).
- **Percentile Sample Requirements**: High percentiles (`P95`, `P99`) require sufficient sample counts (`n >= 20` for P95, `n >= 100` for P99). Always inspect `n` and `⚠️low-conf` badges.
- **Headless / Bot Protection**: Headless browser engines may be treated differently by bot protection or consent banners.
- **Automated Accessibility Scope**: `@axe-core/playwright` detects only rules that can be verified programmatically and covers a subset of WCAG criteria.
# User flows

The local dashboard's **Flows** tab can create, edit, duplicate, reorder, import and delete flows for the selected product. Choose **Create Manually**, or **Import from Recording** after an interactive DOM discovery watch has produced `reports/dom-discovery/<product>.<mode>.json`. Imported expectations remain unverified until you review them. The editor can select existing discovery locators, add supported actions and criteria, and validate before saving. See [Stage 2 editor guide](docs/FLOW_EDITOR_STAGE_2.md).

Use **Suggest Checks** in the editor to inspect before and after observations from a recording. Suggestions are unverified drafts that you can edit, accept or dismiss. See [Stage 3 discovery guide](docs/FLOW_SUGGESTIONS_STAGE_3.md).

Use **Generate with AI** to create a bounded, unapproved draft from existing evidence and live read-only discovery. Review its actions, assumptions and checks in the same editor. See [Stage 4 AI guide](docs/FLOW_AI_STAGE_4.md).

Use **Analyse Failure** on an unsuccessful run to review an AI hypothesis and optional maintenance draft. See [Stage 5 diagnosis guide](docs/FLOW_DIAGNOSIS_STAGE_5.md).

Definitions remain in one `config/flows/<product-id>.json` file per product. The existing VestMonitor legacy definition still works; editing it opens a version 1 draft and saving explicitly converts that definition. URLs and storage state paths remain in `config/pages.json`. The runner uses a fresh Chromium context, saved auth state for authenticated flows, and the existing production guard and interaction approvals. Missing or expired authentication is blocked. Run history and failure artifacts remain in ignored `results/flows/<flow-id>/`, including after a definition is deleted.
