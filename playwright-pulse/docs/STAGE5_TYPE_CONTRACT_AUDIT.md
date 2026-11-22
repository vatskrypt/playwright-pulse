# Stage 5 Type Contract Audit

Date: 2026-11-19

## Baseline

The frontend typecheck reports 76 diagnostics in the current environment. The production Vite build remains successful because Vite transpiles without enforcing the full TypeScript program.

## Root-cause groups

| Order | Group | Approx. errors | Affected files | Authoritative evidence | Minimal correction |
|---|---|---:|---|---|---|
| 1 | Monitor report contract drift | 20+ | `src/App.tsx`, `src/components/PageView.tsx`, `src/utils/overviewRanking.ts`, `src/utils/fixEngine.ts` | `MonitorBrowserPageReport`, `MonitorPageReport`, and `adaptMonitorData.ts` are the current runtime shapes. Legacy consumers reference `lastUpdated`, `loaf`, `tcp`, and `durationMs` fields not present in those interfaces. | Reconcile supported optional fields in the authoritative monitor types or update consumers to the actual normalized fields. Preserve unavailable states; do not add arbitrary optional bags. |
| 2 | App union and action contracts | 8 | `src/App.tsx` | `dataset.pages[id]` is a page report while browser reports are nested under `variants[mode].browsers[browser]`. Runner action discriminants are defined in `testRunnerClient.ts`, not as an unconstrained `perf` string. | Add explicit narrowing helpers for page-vs-browser reports and use the declared action discriminants. |
| 3 | PageView stale imports/props | 3 | `src/components/PageView.tsx`, `src/types/playwright.ts` | `TestError` is not exported from the current Playwright types; PageView also references stale `lastUpdated` and token-shape assumptions. | Import the existing error type or define the narrow shared error contract where runtime data is produced; update token handling to its actual object shape. |
| 4 | AI guard schema drift | 10+ | `src/ai/guards.ts`, `src/ai/types.ts` | Guard input is typed as `{id,severity,title,evidence}`, while guards access `plainTitle`/`plainWhy`. | Align the guard input schema with the generated insight contract, making optional plain-language fields explicit where produced. |
| 5 | fixEngine unsupported assumptions | 15+ | `src/utils/fixEngine.ts` | Runtime monitor types expose `MonitorSlowRequest.ms` and navigation segment fields, while fixEngine expects `durationMs`, `tcp`, `loaf`, and richer Insight fields. | Adapt fixEngine to normalized runtime names; do not invent measurements or new heuristics. |
| 6 | Test fixture drift | 20+ | `src/utils/fixEngine.test.ts` | Test fixtures omit required `MonitorMetric.n` and use legacy Insight properties. | Update fixtures to the authoritative types and representative unavailable/measured states. |
| 7 | ExplainResult union narrowing | 1 | `scripts/generateAiInsights.ts` | `retryAfterSeconds` exists only on the error branch of `ExplainResult`. | Narrow on `ok === false` before reading retry metadata. |

## Correction order

1. Reconcile monitor/report types against `adaptMonitorData.ts` and historical payloads.
2. Add small loader/normalization narrowing helpers.
3. Correct App selection and runner action unions.
4. Update PageView imports and stale field references.
5. Adapt fixEngine to normalized monitor/Insight contracts.
6. Align AI guards and `ExplainResult` narrowing.
7. Update test fixtures and run the full typecheck.

## Risks and unknowns

- Historical snapshots may omit newer diagnostics fields; those must remain optional and render unavailable.
- `MonitorBrowserReport` is currently a compatibility alias; it should be replaced by a deliberate shared contract during implementation rather than expanded further.
- The dashboard has both backend-authoritative findings and legacy frontend-derived fixes; type reconciliation must not cause legacy estimates to become validated savings.
- No production or Supabase writes are required for these corrections.

No implementation changes were made in this audit checkpoint.
