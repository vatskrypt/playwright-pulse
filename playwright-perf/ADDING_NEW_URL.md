# Adding a New URL to the Monitoring Suite

A step-by-step onboarding guide for adding, configuring, and verifying a new website URL in the VestMind Playwright monitoring backend (`playwright-perf`).

---

## Overview

This guide explains how to onboard a new URL into the monitoring suite. It answers two key questions:

1. **[What information do you need from me?](#1-information-required-from-the-project-owner)** — The structured checklist you provide.
2. **[What steps does the system perform?](#2-the-end-to-end-onboarding-workflow)** — How the agent inspects, configures, tests, and integrates the page.

You do **not** need to manually inspect the DOM or write Playwright code. You provide the high-level page details, and the automated discovery tooling inspects the live page, proposes selectors, configures the tests, and reports the benchmark results.

---

## 1. Information Required from the Project Owner

When requesting a new URL to be monitored, provide the following information using the [Onboarding Checklist Template](#5-reusable-url-onboarding-template).

### A. Basic Page Information

| Field | Required? | Description | Example |
|---|---|---|---|
| **Page Name** | **Yes** | Human-readable display name for reports and dashboard cards. | `Portfolio Health Scores` |
| **Full URL** | **Yes** | Complete `http://` or `https://` target URL including route and hash if applicable. | `https://vestmind.in/portfolio-health` |
| **Page ID** | Optional | Unique `kebab-case` identifier. If omitted, the agent generates one. | `vest-health` |
| **Page Purpose** | **Yes** | 1–2 sentences explaining what the page does and what users do on it. | *Displays portfolio risk breakdown and rebalancing recommendations.* |
| **Page Type** | **Yes** | Landing page, dashboard view, interactive calculator, or static document. | `Dashboard View` |
| **Product Group** | **Yes** | Whether this belongs to an existing product (VestStudio, VestMonitor) or is a new standalone product. | `VestMonitor Module` |

---

### B. Authentication Requirements

Tell the agent which authentication category applies to this page:

1. **Public Page (No Login)**:
   - The page is publicly accessible to any visitor.
   - Requires `requiresAuth: false`.
   - Tests execute in a clean, isolated browser context with no cookies or stored tokens.

2. **Protected Page (Shared Session)**:
   - Requires an authenticated user session.
   - If it uses the standard VestMind domain (`https://vestmind.in`), it can share the existing `.auth/vest.json` state (`vestmindSSOToken` and `portfolioPulseToken`).
   - Requires `requiresAuth: true` and `"storageState": ".auth/vest.json"`.

3. **Protected Page (Separate Account or Role)**:
   - Requires specific permissions (e.g. Institutional access, Admin tier, or a dedicated test user).
   - A separate storage state file (e.g. `.auth/vest-institution.json`) must be created.

> [!CAUTION]
> **Security & Authentication Safety Rules**:
> - **Never** provide passwords, Google Sign-In credentials, or SMS OTP codes.
> - **Google login cannot be automated** (Google blocks automated browsers).
> - Session state is created **once** through the existing export script (`npm run auth:save` via real Chrome on port 9222) or built from a token in `.env` (`npm run auth:build`).
> - `.auth/` and `.env` are strictly gitignored. Authentication tokens are never printed or logged.

---

### C. Page Elements & Baseline Selectors

The monitoring suite validates that critical elements render correctly on every run. You can either:
- **Option 1 (Recommended)**: Let the agent run `npm run discover` on the live URL. The agent identifies unique, accessible candidate selectors and presents them for your review.
- **Option 2**: List the critical landmarks or copy their selectors using browser DevTools (Right-click element ➔ *Inspect* ➔ copy ID/class/text).

Key element types to consider:
- **Page Landmark**: Top header, primary navigation, or active sidebar item.
- **Primary Heading**: `<h1>` title or section header.
- **Main Content**: Primary table, chart canvas, feed container, or calculator card.
- **Key CTA / Action Button**: Submit button, export link, or primary filter.
- **Footer Landmark**: Footer copyright, terms link, or resources list.

Each baseline element supports these configuration options:
- `name`: Descriptive human-readable label (e.g. `"Holdings Table"`).
- `selector`: CSS selector or Playwright locator (e.g. `"table#holdings-summary"`).
- `check`: `"visible"` (default; asserts element is visible in viewport) or `"attached"` (element exists in DOM, even if offscreen or in a collapsed accordion).
- `expectText`: `true` if the element must contain non-empty trimmed text; `false` otherwise.
- `optional`: `true` if failure should only log an informational annotation rather than fail the test (useful for dynamic banners or optional notices).
- `timeoutMs`: Custom assertion timeout in milliseconds (defaults to `10000ms`).

---

### D. User Interactions for INP (Interaction to Next Paint)

Google's Core Web Vitals metric **INP** measures page responsiveness to user input. INP cannot be measured on an idle page; it requires scripted interactions.

If you want INP measured on this page, identify 1–3 non-destructive interactions:
- **Clicking a tab or pill**: e.g. switching between *"1M"*, *"6M"*, and *"1Y"* chart views.
- **Typing into a search / filter box**: e.g. typing a ticker into a search input.
- **Toggling an accordion or dropdown**: e.g. expanding an FAQ section.

For each interaction, specify:
1. **Target**: Which button, tab, or input to interact with.
2. **Action**: `click`, `type`, `hover`, or `scroll`.
3. **Value** (if typing): The text string to enter (e.g. `"INFY"`).
4. **Wait**: Milliseconds to pause after interaction (typically `200ms`–`500ms`) to allow event handlers to settle.

*Note*: If no interactions are configured, INP is recorded honestly as `status: "not_measured"` with reason: `"No scripted interactions configured in pages.json for this page"`.

---

### E. Performance Benchmark Defaults

You do **not** need to specify performance budgets or timing thresholds unless you have custom requirements. The suite automatically measures:
- **Core Web Vitals**: LCP, INP, CLS, FCP, TTFB.
- **Navigation Timing**: DNS, TCP, TLS, Server Wait (TTFB), Content Download, DOM Processing, and Load Event duration.
- **Footprint**: Total wire weight, total requests, and percentage breakdowns for JS, Images/Media, and CSS/Webfonts.
- **Runtime Health**: Console errors, page exceptions, network failures, API latencies, and error rates.
- **Accessibility**: `@axe-core/playwright` WCAG 2.0/2.1 Level A/AA compliance.

**Suite Standard Measurement Profile**:
- **Runs ($N$)**: 5 runs per browser (configurable via `RUNS=<n>`).
- **Viewport**: Fixed $1280 \times 720$.
- **Workers**: `workers: 1` (strictly sequential to avoid CPU contention).
- **Throttling**: Reference Chromium runs under fixed CDP network emulation ($1.6\text{ Mbps}$ down, $768\text{ kbps}$ up, $40\text{ ms}$ latency) and $4\times$ CPU slowdown.
- **Control Group**: `chromium-unthrottled` runs with no throttling for fair engine comparison against Firefox and WebKit.
- **Cross-Browser**: Firefox and WebKit run unthrottled (CDP unsupported).

---

### F. Special Conditions & Edge Cases

Inform the agent if any of the following apply to the URL:
- **Hero Animations / Overlays**: Floating banners or intro animations that might intercept pointer clicks.
- **Cookie Consent / Popups**: Banners that require dismissal or specific wait times.
- **Third-Party Iframes**: Embedded broker widgets, charts, or payment gateways.
- **Slow External APIs**: Third-party APIs known to take $> 1000\text{ ms}$.
- **Client-Side Hash Routing**: URLs with fragments (e.g. `https://vestmind.in/portfolio-analysis#overview`).

---

## 2. What Is Automatic vs. What Requires Owner Input

| Information / Task | Owner Input Required? | How It Is Handled |
|---|---|---|
| **Target URL & Page Name** | **Yes** | Owner provides in checklist. |
| **Authentication Status** | **Yes** | Owner confirms public vs. protected. |
| **Session Generation** | If protected | Owner runs `npm run auth:save` or sets `VEST_TOKEN` in `.env`. |
| **DOM Element Discovery** | **Automatic** | Agent runs `npm run discover` to scan live DOM & iframes. |
| **Baseline Selector Review** | **Review Only** | Owner approves candidate list proposed by agent. |
| **Selector Configuration** | **Automatic** | Agent appends approved items to `config/pages.json`. |
| **Spec File Generation** | **Automatic** | Agent creates `tests/elements/0X-<id>.elements.spec.ts`. |
| **Scripted Interactions (INP)** | Optional | Owner suggests interactions; agent scripts and verifies them. |
| **Core Web Vitals Collection** | **Automatic** | Injected via `web-vitals` addInitScript on cold context loads. |
| **Navigation Timing Breakdown** | **Automatic** | Collected from W3C PerformanceNavigationTiming API. |
| **Resource Footprint** | **Automatic** | Collected via CDP on Chromium and request hooks on Firefox/WebKit. |
| **Runtime & API Health** | **Automatic** | Captured via `page.on('pageerror')`, console, and XHR/Fetch hooks. |
| **Accessibility WCAG Audit** | **Automatic** | Audited via `@axe-core/playwright` on a dedicated clean page load. |
| **Cross-Browser Execution** | **Automatic** | Runs across `chromium`, `chromium-unthrottled`, `firefox`, `webkit`. |
| **Report Aggregation** | **Automatic** | `npm run aggregate` emits `reports/dashboard/*.json`. |
| **Summary Reports** | **Automatic** | `npm run report` generates Markdown and HTML executive summaries. |
| **Frontend Consumption** | **Automatic** | Frontend repo (`playwright-pulse`) syncs via `npm run sync-data`. |

---

## 3. The End-to-End Onboarding Workflow

When onboarding a new URL, the agent executes the following 12-step pipeline:

```
[1. Receive URL Info] ──► [2. Verify Route & Auth] ──► [3. Run DOM Discovery]
                                                               │
[6. Configure pages.json] ◄── [5. Review Selectors] ◄──────────┘
           │
           ▼
[7. Script Interactions] ──► [8. Run Baseline Checks] ──► [9. Run Benchmarks & A11y]
                                                                    │
[12. Sync Frontend] ◄── [11. Verify JSON Contract] ◄── [10. Run Aggregator]
```

### Step 1: Owner Submits the Onboarding Form
The owner fills out the [Onboarding Template](#5-reusable-url-onboarding-template) and sends it with the [Agent Prompt](#6-reusable-agent-instruction-template).

### Step 2: Agent Verifies Route & Auth State
- For public pages: The agent verifies the page loads with HTTP 200 without redirecting to login.
- For protected pages: The agent checks `.auth/vest.json` age and JWT expiration using `checkAuthStatePreflight()`.

### Step 3: Agent Discovers Selectors Automatically
The agent scans the target page using the built-in discovery engine:
```bash
npx tsx scripts/discover.ts --page <pageId> --allow-prod --no-monitor
```
*Outputs generated*:
- `reports/dom-discovery/<pageId>.json` (Full element catalog)
- `reports/dom-discovery/<pageId>.md` (Executive summary with candidate selector strategies)

### Step 4: Agent Proposes Baseline Selectors
The agent filters candidate selectors with `isUnique: true` using robust strategies (`data-testid`, `role-name`, `stable-id`, or scoped container selectors) and presents them to the owner.

### Step 5: Owner Approves the List
The owner approves the proposed elements or adjusts element names.

### Step 6: Agent Registers Page in `config/pages.json`
The agent creates a timestamped safety backup in `.backup/` and appends the new page object to [`config/pages.json`](file:///c:/files/apps/vestmind-testing-dash/playwright-perf/config/pages.json):
```json
{
  "id": "vest-health",
  "name": "Portfolio Health Scores",
  "description": "Portfolio risk scores and rebalancing recommendations",
  "url": "https://vestmind.in/portfolio-health",
  "requiresAuth": true,
  "storageState": ".auth/vest.json",
  "elements": [
    {
      "name": "Health scores container",
      "selector": "section#health-scores-card",
      "check": "visible",
      "optional": false,
      "expectText": true
    }
  ],
  "watchedContainer": "body",
  "interactions": []
}
```

### Step 7: Agent Creates Element Baseline Spec
The agent creates `tests/elements/0X-<id>.elements.spec.ts`:
```typescript
import { test } from '@playwright/test';
import { getPageById } from '../../src/config.ts';
import { runElementCheck } from '../../src/elementCheck.ts';

const PAGE_ID = 'vest-health';

test.describe(`${PAGE_ID} baseline element verification`, () => {
  test('verify baseline elements are present and visible', async ({ page, browserName, context }) => {
    const pageConfig = getPageById(PAGE_ID);
    await runElementCheck({ page, browserName, pageConfig, context });
  });
});
```

### Step 8: Agent Tests Element Baselines
```bash
PAGE=<pageId> npm run test:elements
```
Verifies that all baseline selectors pass concurrently across Chromium, Firefox, and WebKit.

### Step 9: Agent Runs Performance, Web Vitals & Accessibility
```bash
# 1. Performance, CWV, Footprint, and Runtime Health (1 cold run per browser)
PAGE=<pageId> RUNS=1 npm run test:perf

# 2. Accessibility audit (WCAG 2.0/2.1 Level A/AA)
PAGE=<pageId> npm run test:a11y
```
*Results stored to*: `results/<pageId>/<browser>/<timestamp>.json` and `a11y-<timestamp>.json`.

### Step 10: Agent Runs Aggregator
```bash
npm run aggregate
```
*Outputs generated and verified*:
- `reports/dashboard/index.json` (Updated with new page metadata)
- `reports/dashboard/pages/<pageId>.json` (Multi-browser vitals, footprint, runtime, a11y, and element status)
- `reports/dashboard/history/<pageId>.json` (Independent historical time-series points)

### Step 11: Agent Generates Executive Reports
```bash
npm run report
```
Emits:
- [`reports/summary.md`](file:///c:/files/apps/vestmind-testing-dash/playwright-perf/reports/summary.md) (Cross-browser delta tables vs. reference Chromium)
- [`reports/summary.html`](file:///c:/files/apps/vestmind-testing-dash/playwright-perf/reports/summary.html) (Interactive dashboard cards)

### Step 12: Frontend Dashboard Synchronization
The frontend repository (`playwright-pulse`) runs its sync script to ingest the updated data:
```bash
# Executed in the sibling playwright-pulse repo:
npm run sync-data
```
The new page instantly appears in the React dashboard navigation, charts, and metrics cards.

---

## 4. Key Limitations & Measurement Rules

Always keep these engineering constraints in mind:

1. **Authentication Safety**:
   - Google Sign-In and OTP flows **cannot** be automated.
   - Sessions expire periodically. When expired, the preflight check skips cleanly (`test.skip`) without failing test suites. The owner refreshes via `npm run auth:save`.
2. **Metric Honesty (AGENTS.md Rule 3)**:
   - `status: "measured"`: Real, natively measured metric value.
   - `status: "unavailable"`: Engine lacks API support (e.g. `CLS` on Firefox/WebKit, or CDP Layout duration). Fallback to Chromium median is shown in reports marked as `†chromium`, but never mixed into raw browser statistics or deltas.
   - `status: "not_measured"`: Engine supports the API, but nothing triggered it (e.g. INP without configured interactions). Never faked.
3. **Synthetic INP**:
   - INP reflects only the scripted interactions configured in `pages.json`. Playwright input dispatch is synthetic and instant.
4. **Lab Data vs. RUM**:
   - Benchmarks are controlled synthetic tests. Results should be compared only across runs on the same machine and environment.
5. **WebKit Engine Proxy**:
   - Playwright's WebKit build is an open-source engine proxy for Linux/Windows, not retail macOS/iOS Safari.

---

## 5. Reusable URL Onboarding Template

*Copy, fill in what you know, and send to the agent:*

```markdown
### New URL Onboarding Request

1. Basic Information:
   - Page Name: [e.g. Stock Intel Overview]
   - Full URL: [e.g. https://vestmind.in/stock-intel]
   - Page ID: [Optional, e.g. vest-intel]
   - Page Purpose: [Brief description of the page's function]
   - Page Type: [Landing Page | Dashboard | Calculator | Article | Tool]
   - Product Group: [e.g. VestMind Core | Standalone]

2. Authentication:
   - Requires Login?: [No (Public) | Yes (Shared .auth/vest.json) | Yes (Separate Account)]
   - Session Available?: [Yes | Needs generation via npm run auth:save]

3. Important Elements to Monitor (Optional — Agent will inspect and propose):
   - Element 1: [e.g. Main Stock Search Input]
   - Element 2: [e.g. Watchlist Table]
   - Element 3: [e.g. Price Chart Canvas]
   - Element 4: [e.g. Primary Action Button]

4. Scripted Interactions for INP (Optional):
   - Interaction 1: [e.g. Click "1Y" historical timeframe tab]
   - Interaction 2: [e.g. Type "TCS" into stock search input]

5. Special Conditions / Notes:
   - Overlays or popups?: [None | e.g. Newsletter modal after 5s]
   - Embedded iframes?: [None | e.g. TradingView chart iframe]
   - Notes: [Any known slow API routes or special behaviors]
```

---

## 6. Reusable Agent Instruction Template

*Copy this prompt along with your filled onboarding template and send it to your AI coding agent (Antigravity / Codex):*

```markdown
Please onboard a new URL into the playwright-perf monitoring suite using the details below.

Follow the instructions in AGENTS.md and ADDING_NEW_URL.md:
1. Inspect the existing implementation in config/pages.json and src/config.ts.
2. Validate the URL and check authentication requirements. If public, ensure requiresAuth is false and no storageState is configured.
3. Inspect the live page using `npx tsx scripts/discover.ts --page <pageId> --allow-prod --no-monitor` (or direct browser inspection).
4. Propose stable, domain-specific baseline selectors (avoid generic body, header, or main placeholder selectors).
5. Add the new page configuration to config/pages.json without altering existing pages.
6. Create the element spec tests/elements/0X-<id>.elements.spec.ts.
7. If interactions were provided, script them in config/pages.json for synthetic INP observation.
8. Execute the verification pipeline:
   - Element baseline check: PAGE=<pageId> npm run test:elements
   - Performance benchmark: PAGE=<pageId> RUNS=1 npm run test:perf
   - Accessibility audit: PAGE=<pageId> npm run test:a11y
   - Aggregator: npm run aggregate
   - Summary reports: npm run report
9. Verify that reports/dashboard/index.json, reports/dashboard/pages/<pageId>.json, and reports/dashboard/history/<pageId>.json exist and are valid.
10. Provide a completion report detailing files changed, actual test results, and report file paths. Stop after completing this task.

[PASTE YOUR FILLED ONBOARDING REQUEST HERE]
```
