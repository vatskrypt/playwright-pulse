# Stage 5A — Frontend audit

## Architecture

- React + TypeScript, bundled with Vite.
- `src/App.tsx` owns authentication, page/browser/variant selection, data loading, and the primary shell.
- `ProductTabs`, `PageView`, `ProductHeroSummaryV2`, `PerformanceMetricsCard`, `PerformanceWaterfall`, `InsightsPanel`, and `VitalDrilldownModal` are reusable dashboard surfaces.
- Data is loaded by `src/data/loadMonitorData.ts`, validated against `EXPECTED_SCHEMA_VERSION` (2), then adapted by `adaptMonitorData.ts` into `MonitorDataset`/`MonitorPageReport` types.
- Supabase is accessed through `src/data/supabaseClient.ts`; demo/static data remains available through the existing mode switch.

## Existing screens and behavior

The current experience is a product-tab dashboard with a page view and extensive diagnostic modals. It already supports browser and public/auth selection, metric cards, waterfall/resource views, insights, exports, traces, discovery, and a live-run modal. Existing tests include `src/utils/fixEngine.test.ts` and frontend data/insight tests.

## Backend/frontend contract findings

`MonitorMetric` correctly represents `measured`, `unavailable`, and `not_measured`, with nullable values. The UI must preserve those states. Some legacy display paths still use fallback values (for example `ProductTabs` can display a Chromium fallback) and several insight/fix utilities use category references such as `loaf`, `waterfall`, and `serverWait` rather than observation-level identities.

Backend `Fix` records contain status, attribution confidence, evidence/evidenceRef, culprit identity, and saving method. The frontend `fixEngine.ts` independently derives fixes from insights and contains legacy estimated savings/ranking logic; it is not a direct rendering of backend `fixes.json`. Stage 5 should prefer backend-ranked findings when present and keep derived legacy fixes clearly separate.

The frontend types currently do not model the full Stage 4 `SavingsResult` (`method`, simulated status, sample counts, limitations) or Stage 1 analysis exclusions/batch quality in a first-class way. These fields need additive optional adapters, not schema-breaking changes.

## Loading, empty, and error states

`loadMonitorData.ts` has explicit missing-file, invalid-json, schema-mismatch, network, and invalid-contract errors. `App.tsx` renders authentication/loading/error paths. Empty and stale-data communication should be strengthened in the redesign so missing measurements are not interpreted as healthy values.

## Responsive/accessibility observations

The component library uses Tailwind-style utility classes and many accessible controls already exist. `PageView` contains expandable evidence sections. The redesign should preserve keyboard/focus behavior and avoid adding a second UI library. Existing dense diagnostic tables and waterfall panels need responsive review for horizontal overflow.

## Minimal implementation plan for 5B

1. Add an additive normalized diagnostics view model for batch quality, profile identity, finding status/confidence, evidence, and savings method.
2. Make Overview consume backend-ranked pages/findings without introducing a second ranking algorithm.
3. Make Page Detail render backend Top 5, investigation findings, evidence, and method-labeled savings.
4. Reuse existing selectors, accordions, filters, clipboard utilities, and status components.
5. Add fixtures/tests for missing metrics, stale/incomplete batches, public/auth separation, profile separation, unsupported savings, and evidence display before visual redesign.

No frontend files were changed in 5A beyond this audit document. No backend, Supabase, or production behavior was modified.
