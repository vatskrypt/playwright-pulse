# INTEGRATION.md: dashboard <-> monitor

## Roles

- **monitor** (Playwright suite): produces JSON. Not a server. Rules in AGENTS.md and BACKEND.md.
- **dashboard** (React 19 + Vite + Tailwind 4, Bun): displays it. Rules in FRONTEND.md.
- The only coupling is the JSON contract in BACKEND.md ("Output files"). Neither side reads the other's internals. The dashboard never reads raw `results/`.

## Data flow

monitor: `npm run all` (tests -> aggregate) -> `reports/dashboard/*.json`
sync: dashboard `bun run sync-data` copies them to `public/data/`
dashboard: fetch `/data/index.json`, `/data/pages/<id>.json`, `/data/history/<id>.json`

## Rules for both sides

1. Change ONE repo per task. Contract changes need the owner's approval and a `schemaVersion` bump, applied to both repos.
2. Metric honesty (from AGENTS.md) applies in the UI:
   - `status: "measured"` -> show the value, with `n`.
   - `status: "unavailable"` -> show "Not available in <browser>" with the reason. If a `fallback` exists, show it labelled `†chromium`. Fallbacks never enter that browser's stats, comparisons, or charts.
   - `status: "not_measured"` -> show "Not measured" with the reason (e.g. "no interactions configured"). Never 0.
   - Skipped page (`elements.status: "skipped"`) -> show the reason, not a failure.
3. No mock data in production paths. Mock data may remain only behind an explicit `?demo=1` flag with a visible DEMO DATA badge.
4. No secrets in data or UI. Request URLs shown in the UI come from the contract, already redacted by the monitor.
5. Read-only: nothing in the dashboard triggers test runs. Anything that implies running tests (the live runner modal) must be removed or clearly labelled as a simulation and disabled.
6. Chromium throttled is the reference. firefox/webkit are not throttled. Compare them with `chromium-unthrottled`, and say so on the comparison screen.
7. Lab data, not real-user data. State this once in the UI footer.

## Screen mapping (existing -> contract)

| Existing component                                               | Reads                                                      | Notes                                                                                             |
| ---------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| ProductTabs, ProductHeroSummary                                  | index.json, pages/<id>.json -> elements                    | counters = element pass/fail/skipped; add browser selector                                        |
| PerformanceMetricsCard                                           | pages/<id>.json -> vitals                                  | 5 vitals; handle the 3 metric states; ratings are labels only                                     |
| PerformanceWaterfall                                             | navigation, footprint, history                             | segments + % of total; status distribution; history table from history/<id>.json (real run count) |
| ErrorsList                                                       | runtime.errors, accessibility.violations, elements.missing | group by type; show browser                                                                       |
| EcosystemComparison                                              | all pages/<id>.json                                        | table of measured values only; "health score" only if defined in this file                        |
| ExportModal                                                      | the loaded JSON                                            | export what is displayed, with schemaVersion                                                      |
| LiveTestRunnerModal, PlaywrightScriptModal, PlaywrightTraceModal | none                                                       | remove or disable (see rule 5) until the backend supports them                                    |

## Build order

1. monitor: element-check JSON writer. 2. monitor: emit `reports/dashboard/` (contract). 3. dashboard: types + loader + adapter. 4. dashboard: swap screens one at a time, behind the DEMO flag. 5. dashboard: handle empty/error states. 6. end-to-end check with real results.
