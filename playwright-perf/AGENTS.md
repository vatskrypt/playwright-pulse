# AGENTS.md — Playwright Monitoring & Web Performance Suite

We build this suite phase by phase. The owner wants to understand and own the code: keep it simple, commented, and explain key decisions in plain language.

## 1. Core rules

### Rule 1: Native Playwright only
Everything that can be done with Playwright MUST be done with @playwright/test (TypeScript). Allowed external tools, only because they run inside Playwright:
- `@axe-core/playwright` (accessibility)
- `web-vitals` (injected via page.addInitScript)
- `tsx` (dev only, runs scripts/)

Forbidden: Lighthouse, Selenium, Puppeteer, standalone testing CLIs. Ask before adding ANY other dependency, and justify it.
Exception: `scripts/saveAuth.ts` (see section 2, Authentication). It only exports an existing session. It never automates login.

### Rule 2: Browser projects (workers: 1, fixed viewport, browsers run sequentially)
- **chromium**: reference browser. CDP network + CPU throttling applied (fixed profile in config/settings.json).
- **firefox, webkit**: same tests and viewport. No CDP, so NO throttling. Record `throttling: { applied: false, reason: "Engine does not support Chrome DevTools Protocol" }` in every result.
- **chromium-unthrottled**: Chromium with no throttling. It is the control for fair comparison with firefox/webkit. Only performance.spec.ts runs on it (`testMatch: [/.*performance\.spec\.ts/]`).
- Element and accessibility specs run on chromium, firefox, webkit.
- Playwright's WebKit is not Safari. Treat it as a proxy.

### Rule 3: Capability detection and metric honesty
1. NEVER hardcode "browser X supports metric Y". Feature-detect at runtime: `PerformanceObserver.supportedEntryTypes`, CDP presence via try/catch on `context.newCDPSession(page)`, sanity checks on `request.sizes()` / `request.timing()` (treat -1 as unavailable). Write `results/capabilities/<browser>.json` with browser name, version, findings.
2. Every metric in result JSON has this shape:
   ```ts
   interface MetricValue {
     value: number | null;
     unit: string;
     status: "measured" | "unavailable" | "not_measured";
     reason?: string;
   }
   ```
   - `unavailable` = this ENGINE cannot provide it (no CDP, unsupported entry type, API returns junk).
   - `not_measured` = engine could, but nothing triggered it (e.g. INP with no interactions configured). Never faked, never filled by fallback.
3. **Fallback happens ONLY in the aggregator/report, ONLY for status `unavailable`**: show the chromium (throttled reference) median for the same page, visibly marked, e.g. `1.8s †chromium`. Never mix a fallback value into a browser's own stats, cross-browser deltas, or regression comparison. Never let a fallback hide a failure.
4. Raw per-run JSON stays honest: it records `unavailable`, never a copied chromium number.

## 2. Target pages and baseline contract (config/pages.json)

| id | name | url | auth |
|---|---|---|---|
| vest-studio | Portfolio Studio | https://vestmind.in/portfolio-studio | yes |
| vest-monitor | Portfolio Monitor | https://vestmind.in/portfolio-monitor | yes |
| vest-call | Stock Intel | https://vestmind.in/stock-intel | no |
| vest-folio | Portfolio Analysis | https://vestmind.in/portfolio-analysis | no |
| vest-fire | FIRE Number Calculator | https://vestmind.in/fire-number | no |
| vest-home | VestMind Home | https://vestmind.in/ | no |

Pages are tested one at a time via `PAGE=<id>`. If unset, all 6 run sequentially.

### Element rules
- Selectors live ONLY in config/pages.json, never in spec files.
- Per element: `name`, `selector`, `optional` (default false), `expectText` (default false; asserts non-empty trimmed text), `timeoutMs` (default 10000), `_placeholder` (generic stand-in selector).
- Failed optional elements are logged as annotations, not failures.
- All element checks run concurrently (`Promise.all` of `expect.soft`) with an explicit test timeout, so one run reports ALL missing elements, each naming the element and the browser.
- Extra elements in `watchedContainer` are reported as annotations (`watched-container-info`), never failures.
- Wait for the `load` event, then rely on assertion auto-waiting. Never use `networkidle`.
- Pages that still have `_placeholder` elements trigger a startup warning. **A pass against placeholder selectors (body/header/main) proves only that the plumbing works, not that the baseline is right.**

### Authentication (vest-studio, vest-monitor)
- Login is Google sign-in + OTP. It cannot be automated, and Google blocks Playwright-launched browsers. NEVER build login automation or try to bypass Google's checks.
- VestMind stores its session in `localStorage`, keys `vestmindSSOToken` and `portfolioPulseToken`, with the same value in both. Cookies and IndexedDB are not involved.
- Two ways to generate `.auth/vest.json`:
  1. **Manual browser export via `scripts/saveAuth.ts`**: The owner launches real Chrome with `--remote-debugging-port=9222 --user-data-dir=<separate dir>`, logs in, then runs `npx tsx scripts/saveAuth.ts`. That script attaches with `chromium.connectOverCDP`, and calls `context.storageState({ path: '.auth/vest.json' })`.
  2. **Direct token build via `scripts/buildAuthState.ts`**: Reads `VEST_TOKEN` from `.env` (gitignored, never logged or printed) and generates `.auth/vest.json` containing both `vestmindSSOToken` and `portfolioPulseToken` for origin `https://vestmind.in`.
- Both auth pages share one domain, so both point `storageState` at `.auth/vest.json` (overridable per page in pages.json).
- Preflight in auth path: If the storageState file exists and the token is a JWT, decode only the payload's `exp` and print a warning (never the token) when expired or expiring within 24h; if expired, `test.skip` with a message saying the auth state is expired. If it isn't a JWT, do nothing.
- If `requiresAuth` is true and the file is missing: `test.skip` with a message naming the file. NEVER check substitute elements.
- Cross-browser acceptance of the saved state is UNVERIFIED until the owner tests it. If firefox/webkit reject it, run auth pages on chromium only and record "not covered on firefox/webkit" in the report. Do not work around it silently.
- States expire, and OTP logins can't be refreshed automatically. The owner redoes the manual login or updates `VEST_TOKEN`.
- Never commit `.auth/` or `.env`.

## 3. What we measure (contract for Phases 2-7)

### 3.1 Element baseline: see section 2.

### 3.2 Core Web Vitals: LCP, INP, CLS, TTFB, FCP
- `web-vitals` injected with addInitScript (`reportAllChanges`), stored on `window`, read via `page.evaluate`.
- If the engine lacks the entry type (`largest-contentful-paint`, `layout-shift`, `event`, `paint`), status is `unavailable` with a reason naming the entry type and browser version. A missing callback is NOT the signal.
- INP needs real scripted interactions from pages.json (selector, action, value, wait). With none configured: `not_measured`, reason stated.
- Per-run order: load -> wait idle -> read LCP -> run interactions -> read INP and CLS. (LCP stops being observed at the first input.)
- TTFB and FCP are also cross-checked against Navigation Timing / paint entries.
- good / needs-improvement / poor are labels only. Tests do not fail on them.

### 3.3 Network and resource footprint
Navigation Timing, all relative to startTime = 0. Total navigation time = `loadEventEnd`. These segments do not overlap and sum to ~100%, each reported as duration AND % of total:
- pre-fetch/queue = fetchStart
- redirect = redirectEnd - redirectStart
- DNS = domainLookupEnd - domainLookupStart
- TCP connect = (secureConnectionStart > 0 ? secureConnectionStart : connectEnd) - connectStart
- TLS = secureConnectionStart > 0 ? connectEnd - secureConnectionStart : 0
- server wait = responseStart - requestStart
- content download = responseEnd - responseStart
- DOM processing/parse = domComplete - responseEnd
- load event = loadEventEnd - domComplete

Milestones (shown with %, not additive): TTFB = responseStart; DOM Interactive = domInteractive; first paint = `first-paint` entry; layout+paint = first-paint - responseEnd, plus CDP `Performance.getMetrics` LayoutDuration on chromium (unavailable elsewhere).

Footprint: total page weight, total requests, JS size and % of transfer, images/media size and %, CSS + webfont size, HTTP status distribution (2xx/3xx/4xx/5xx), slow requests (> slowRequestMs, default 1000, listed by URL), redirect count, run history (timestamp, run number, run count).

Sources:
- chromium: CDP `Network.loadingFinished` `encodedDataLength` (primary), `Network.responseReceived` for type.
- firefox/webkit: `request.sizes()` (responseBodySize + responseHeadersSize), cross-checked with Resource Timing `transferSize`. If unreliable: `unavailable`. Do not estimate.
- All: types from `request.resourceType()`, status from `page.on('response')`, timings from `request.timing()`.

### 3.4 Runtime and API health
`page.on('pageerror')`, console errors, `requestfailed`. For xhr/fetch: per-call URL, status, response time, per-run average and error rate. Store raw per-call latencies so the aggregator computes P95/P99 across runs. Always print n. Flag P95 low-confidence under 20 samples and P99 under 100.

### 3.5 Accessibility
`@axe-core/playwright` with tags from settings. Group by impact (Critical/Serious/Moderate/Minor) with rule id, description, WCAG tags, affected selectors. Flag rules that appear in one browser but not others.

## 4. Measurement rules
- Default N = 5 runs per page per browser (configurable). Report median + min/max.
- Fixed viewport (1280x720) and fixed throttling profile (chromium only). Fresh browser context per run (cold cache). Any warm-cache run must be clearly labeled and excluded from cold comparisons.
- Performance, vitals, network and runtime collectors share ONE page load per run. Accessibility runs on a separate load, because axe distorts timings.
- workers: 1 everywhere.

## 5. Output
- `results/<page>/<browser>/<timestamp>.json` per run: runNumber, browser, browserVersion, throttling, settings snapshot, metrics.
- Aggregator + report (Markdown and HTML) per browser, with comparison to that browser's previous batch (delta and direction, no verdicts unless a budget exists), plus a cross-browser table (firefox/webkit/chromium-unthrottled vs chromium) using only genuinely measured values, fallbacks marked.
- `results/`, `reports/`, `.auth/`, `test-results/`, `playwright-report/` are gitignored.

## 6. Directory structure
```
config/{pages.json, settings.json}
src/{types.ts, config.ts, elementCheck.ts}                       # Phase 1 (done)
src/{capabilities.ts, cdp.ts, fixtures.ts, stats.ts, results.ts} # Phase 2
src/interactions.ts                                              # Phase 3
src/collectors/{navigationTiming.ts}                             # Phase 2
src/collectors/{webVitals.ts}                                    # Phase 3
src/collectors/{network.ts}                                      # Phase 4
src/collectors/{runtime.ts}                                      # Phase 5
src/collectors/{accessibility.ts}                                # Phase 6
tests/elements/01..06-<id>.elements.spec.ts                      # Phase 1 + vest-home
tests/{capabilities.spec.ts, performance.spec.ts}                # Phase 2
tests/accessibility.spec.ts                                      # Phase 6
scripts/{saveAuth.ts, buildAuthState.ts}                         # Phase 1 addendum
scripts/{aggregate.ts, renderReport.ts}                          # Phase 7
package.json, tsconfig.json, playwright.config.ts, .gitignore, README.md (README in Phase 8)
```

## 7. Roadmap

| Phase | Scope | Status |
|---|---|---|
| 1 | Scaffold, config loader, element baseline, 5 specs, PAGE filter, saveAuth.ts | Complete |
| 2 | Capabilities probe, cdp.ts, fixtures, stats, results writer, navigationTiming, performance spec skeleton | Complete |
| 3 | webVitals + interactions (INP) | Complete |
| 4 | Network and resource footprint | Complete |
| 5 | Runtime and API health | Complete |
| 6 | Accessibility | Complete |
| 7 | Aggregator, fallback logic, reports | Complete |
| 8 | Hardening: README, npm scripts, labeled warm-cache mode, readable config errors, auth-state age warning, clean-clone dry run | Complete |

## 8. Working guidelines
- Implement ONE phase at a time. Touch only what the current phase needs. If asked to choose a scope, pick the option that matches the phase table in section 7 and do not pull in work from other phases or merge phases.
- At the end of each phase report: (a) exact commands, (b) expected output, (c) how to verify, including negative tests, (d) decisions and assumptions, (e) cross-browser surprises you actually observed.
- Then STOP and wait for the owner's explicit "go".
- If a browser behaves unexpectedly, report what you observed. Do not guess, fake data, or silently work around it. Never claim a cross-browser behavior you did not test.
- Verification that breaks config (e.g. broken selectors) must use a temporary copy, or be reverted. Leave no stray fixtures.

## 9. Known limitations (keep honest in reports)
- Lab data is not real-user data. Compare results only from the same machine.
- INP reflects only scripted interactions, and Playwright's input is instant and perfect.
- CDP throttling is request-level and does not throttle DNS/TCP/TLS.
- Cold cache is context-level only. OS DNS and CDN caches persist, so run 1 is often slower.
- Percentiles need samples. Always show n.
- Headless browsers may be treated differently by bot protection or consent banners.
- axe covers only part of WCAG.

## 10. Issue backlog rule
- When a non-critical issue cannot be resolved through a focused investigation and a reasonable implementation attempt, record it in `docs/ISSUE_BACKLOG.md` and `config/known-issues.json`, then continue with independent work.
- Do not repeatedly rewrite the same component without new evidence. Do not silently disable tests, weaken assertions, bypass production approvals, or invent measurements to make an issue disappear.
- A deferred safety blocker remains enforced for the affected action. Only mark an issue resolved when its documented acceptance criteria have been verified.
