# Stage 5I.2 Monitor/Report Type Reconciliation

## Scope

This checkpoint reconciles the shared monitor contracts only. App, PageView, AI-guard, and fix-engine consumer repairs remain separate work.

## Authoritative decisions

- `MonitorPageReport` is the page envelope (`pageId`, URL, variants, and browser map).
- `MonitorBrowserPageReport` is the browser/profile measurement record. The previous `MonitorBrowserReport` alias was removed because it obscured this distinction.
- Variant-aware lookup is exact: when a dataset has `variants`, a missing requested mode/browser returns `undefined`; it never falls back to another variant.
- Legacy snapshots may omit `MonitorMetric.n`; it is optional and absence is distinct from `0`.
- Navigation uses the supported `tcpConnect` field. No `tcp` alias was added.
- Slow requests use the supported `ms` field. No `durationMs` alias was added.
- Long-animation-frame data is represented under `footprint.mainThreadDiagnostics`; no top-level `loaf` field was invented.
- Existing adapter-created unavailable metrics retain `null` values and explicit status/reason fields.

## Changes

- Updated `src/components/PageView.tsx`, `src/utils/fixEngine.ts`, and its tests to use `MonitorBrowserPageReport` directly.
- Added pure `src/types/monitorGuards.ts` helpers for page-envelope detection and exact variant/browser lookup.
- Added `src/types/monitorGuards.test.ts` covering page/browser identity and missing variant behavior.
- Made `MonitorMetric.n` optional for schema-1 historical compatibility.

## Verification

- Baseline reported by Stage 5I audit: 76 TypeScript diagnostics.
- Current typecheck: 45 diagnostics. The remaining errors are consumer-contract groups (App unions/actions, AI guards, stale PageView fields, fixEngine assumptions, and fixture drift), intentionally outside this checkpoint.
- Focused monitor and normalization tests: 4 passed, 0 failed.
- Production Vite build: passed.
- Chromium component fixture: 1 passed.

Stage 5I.3 follow-up removed the App/PageView consumer diagnostics: the count is now 35, with no remaining errors in `src/App.tsx` or `src/components/PageView.tsx`. The remaining diagnostics are in AI guards, `fixEngine`, `generateAiInsights`, and related fixtures, and are outside this checkpoint.

Stage 5I.4 updated `fixEngine` to read `footprint.mainThreadDiagnostics.loafFrames`, `sourceUrl`, `tcpConnect`, and `resourceWaterfall` instead of unsupported legacy fields. Insight conversion now uses `why` and `fix`. Focused fixEngine tests pass 7/7. The full checker is at 13 diagnostics, all remaining in legacy fixture typing or unrelated groups; no fixEngine implementation diagnostics remain.

Stage 5I.5 resolved the remaining AI payload/guard shape mismatch, narrowed rate-limit retry access through `ExplainResult.ok`, corrected the final ranking timestamp field, and made the fixEngine fixture contract-complete. TypeScript now reports **0 diagnostics** (76 at the original baseline). Focused monitor, normalization, and fixEngine tests pass; production build and Chromium component fixture pass.

No production or Supabase data was accessed or changed.
