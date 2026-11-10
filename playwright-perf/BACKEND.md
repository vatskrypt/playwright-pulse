# BACKEND.md — Vest monitor (data producer for the dashboard)

## What this project is

A Playwright (TypeScript) suite that tests 5 vestmind.in pages on chromium, firefox, webkit (+ chromium-unthrottled control) and writes JSON results. It is NOT a server. Read AGENTS.md first for the rules (metric honesty, fallback policy, phase discipline). This file covers only the dashboard integration.

## Integration rules

1. The dashboard reads ONLY `reports/dashboard/*.json`, never raw `results/`.
2. The contract below is versioned (`schemaVersion`). Breaking changes need a version bump and the owner's approval.
3. Preserve metric honesty in the contract. Every metric carries `status` (`measured` | `unavailable` | `not_measured`). A fallback value is shown separately in `fallback` and is NEVER placed in `median`/`min`/`max`/`delta`.
4. No secrets: never write tokens, cookies, storageState contents or `.env` values into any output. Redact query strings and auth headers from request URLs and console messages.
5. Read-only for now. No endpoint triggers test runs.
6. No new dependencies without asking. A server, if needed, uses Node's built-in `http`, binds to 127.0.0.1, and sends CORS headers only for configured dashboard origins.

## Output files (written by scripts/aggregate.ts)

- `reports/dashboard/index.json`: `{ schemaVersion, generatedAt, batchId, pages:[{id,name,url,requiresAuth}], browsers:[...], runsPerPage, notes:[...] }`. `notes` lists skipped pages (e.g. "vest-studio skipped: auth state missing or expired") and coverage gaps (e.g. "auth pages not covered on firefox/webkit").
- `reports/dashboard/pages/<pageId>.json`: per browser:
  - `browser`, `browserVersion`, `throttling`, `runCount`, `lastRunAt`, `warmCache:false`
  - `vitals` and `navigation`: each metric = `{ unit, status, reason?, median, min, max, n, previousMedian?, deltaPct?, rating?, fallback?: { value, from:"chromium" } }`
  - `footprint`: weight, requests, JS/img/CSS+font size with `% of transfer`, status distribution, `slowRequests:[{url,ms}]`
  - `runtime`: `errors:[{type,message,count}]`, `api:{ n, avgMs, p95Ms, p99Ms, errorRate, p95LowConfidence, p99LowConfidence }`
  - `accessibility`: `{ bySeverity:{critical,serious,moderate,minor}, violations:[{id,impact,description,wcagTags,selectors}] }`
  - `elements`: `{ status:"passed"|"failed"|"skipped", missing:[names], skippedReason? }`
- `reports/dashboard/history/<pageId>.json`: time series, one point per batch: `{ batchId, timestamp, browser, metrics:{ lcp, cls, ttfb, weight, ... } }` (medians only, for charts).

## Open items (not built yet)

- Element-check results writer (`results/<page>/<browser>/elements-<ts>.json`).
- Emitter for `reports/dashboard/` in aggregate.ts.
- Optional `scripts/serve.ts` read-only server.
