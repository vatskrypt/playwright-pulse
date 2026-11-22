# Stage 7.1 Dashboard UX, Identity and Chromium Audit

Audit date: 2026-11-20. This was a read-only audit. No production navigation, Supabase operation, collection, deployment, or source-code change was performed.

## 1. Architecture

`App.tsx` owns selection state (`page`, `browser`, `auth`, optional `profile`) and loads either the unified index (`loadUnifiedMonitoringData`) or the legacy dataset. `adaptMonitorData.ts` creates page view models and explicit empty reports. `DiagnosticsOverview.tsx` renders the six-page table and diagnostics summary. `EcosystemComparison.tsx` ranks pages using `rankPagesForOverview`. `PageView.tsx` renders detail metrics, verdict, findings and evidence. `loadMonitorData.ts` validates unified references and preserves `acceptedReports`.

The existing `ProductTabs` component is still present, but `App.tsx` no longer mounts it in the main dashboard path; navigation is provided by the overview table, header views and command palette.

## 2. Browser inspection

An authorized local Chromium session was inspected at:

`http://127.0.0.1:3000/?localOnly=1&page=vest-home&browser=chromium&auth=public`

Observed:

- Six page rows rendered: VestMind Home, VestCall, VestFolio, VestFire, VestStudio and VestMonitor.
- Four measured pages were ranked under “Pages to fix”; two pages appeared under “Not measured yet”.
- Missing LCP/INP/CLS/TTFB values displayed as `Unavailable` for unmeasured pages.
- URL retained page, browser and auth query parameters.
- Chromium console reported zero errors.
- Local requests returned successfully. No production URL was visited. A full-page screenshot was saved at `test-results/stage7-1-overview.png`.

The running dashboard repeatedly polled `/api/test-runner/status` (thousands of local requests in the attached session). This is a confirmed efficiency concern, not a data-integrity failure.

## 3. Overview compliance

| Requirement | Result | Evidence |
|---|---|---|
| All six configured pages | Covered in inspected UI | `DiagnosticsOverview.tsx` maps `products`; screenshot/session showed six rows. |
| Urgency ranking | Partial | `rankPagesForOverview()` ranks by over-budget count, heuristic estimated saving and effort; backend diagnostic severity is not the sole ranking input. |
| Healthy-page de-emphasis | Partial | `EcosystemComparison` separates healthy/unmeasured pages, but no explicit collapse control was observed. |
| Unresolved failures prominent | Partial | Action pages are prominent, but legacy fixes can appear when backend diagnostics are absent. |
| Accepted vs historical distinction | Missing/Partial | Batch/profile text exists in report data, but overview does not consistently label accepted versus historical. |
| Unavailable without zero | Covered | `Unavailable` text was visible; empty reports use not-measured metrics. |
| Missing-step guidance | Partial | “Run test” exists for unmeasured pages; no detailed missing-category explanation in the overview. |
| One primary action | Partial | “Run all tests”, “Run test”, “See what to fix” and navigation actions coexist. |

## 4. Filters and identity

Current URL state stores `page`, `browser`, `auth` and `profile` in `App.tsx:98-109, 203-210`. There is no time-range filter, cache selector or throttling selector. Profile options are derived from accepted reports for the selected page/mode/browser (`App.tsx:317-322`).

The loader preserves multiple accepted references and browser identities. However, the UI selection key is only profile plus page/mode/browser; cache/throttling are not selectable in the URL or profile control. If two accepted reports share page/mode/browser/profile but differ only in cache/throttling, the current `activeAccepted` selection can choose the first matching reference. This is a confirmed identity risk for valid composite identities.

Reference-profile defaults are not explicitly resolved from backend metadata; the initial browser defaults to Chromium and accepted profile selection falls back to the first accepted report.

## 5. Verdict/vitals/fixes consistency

This is the main Stage 7.1 defect.

- `App.tsx:317-322` resolves an accepted report for Page Detail and passes its browser projection at `:827-831`.
- `DiagnosticsOverview.tsx` receives `dataset.pages` and selects `raw.browsers.chromium` directly, independent of `acceptedReports`.
- `EcosystemComparison.tsx` calls `rankPagesForOverview(products, allPageReports, comparisonBrowser)` and similarly reads `dataset.pages`.
- `App.tsx:405-417` computes `currentPageInsights` from `dataset.pages`/`currentProduct.monitorPage`, not the selected accepted report projection.
- `PageView.tsx` separately calls `rankPagesForOverview()` for page status.

Therefore verdict, vitals and recommendations are not proven to share one complete selected key. A profile change can update Page Detail while Overview and insights continue reading the legacy/first page report. This directly permits a Chromium/Firefox or batch contradiction when accepted reports coexist.

## 6. Navigation and deep links

Overview table page buttons call `onSelect(pageId)` and switch React state to dashboard. Header buttons switch between overview and monitor views. The URL query is updated for page/browser/auth/profile, but `activeView` is not encoded. A URL containing `page=vest-home` opened the Overview rather than directly opening Page Detail. Refresh preserves selection parameters but not the requested view. Invalid/unavailable pages are represented by empty reports; no explicit invalid-link status was observed.

## 7. Provenance inventory

Available in contracts/reports: batch ID, profile fingerprint, browser, mode, measured timestamp, run count, throttling and cache fields in accepted references, plus generated timestamp and data-source mode. Visible in the inspected overview: browser and run-count summary, but not consistently batch ID, cache mode, throttling, acceptance status or measurement timestamp. The UI also displays “updated” time, which is not clearly distinguished from report measurement time.

## 8. Visual states

Measured values and `Unavailable` values use text. The inspected overview shows “Not measured yet” for absent pages. Unsupported/failed/skipped/privacy-blocked/access-check states are represented in backend contracts and loaders, but a complete UI mapping for each state was not found. The legacy ranking path can still create “fixes” and numeric heuristic savings from metrics-only data, which conflicts with the evidence-first design when diagnostics are absent.

## 9. Cross-profile comparison

No dedicated cross-profile comparison view was found. The profile selector swaps a single selected report; it does not show grouped metrics, cache/throttling conditions, incompatible-scenario labels or a combined comparison. This is Missing, appropriately deferred to Stage 7.4.

## 10. Accessibility and responsive review

The inspected UI uses semantic headings, table headers, buttons, radio controls and visible focus classes in the source. The profile select has an accessible label. The overview table is wrapped in `overflow-x-auto`, which is appropriate for narrow widths. Automated axe results were not run in this audit; laptop-width visual checks beyond the current Chromium viewport remain unverified. Existing components include keyboard focus styles, but complete keyboard traversal and status-announcement coverage is Partial.

## 11. Test coverage matrix

| Area | Status |
|---|---|
| Six-page navigation | Partial (synthetic browser regression exists; full all-page click sequence not covered) |
| Urgency ranking | Partial (unit ranking tests; no backend-authority browser assertion) |
| Healthy-page collapsing | Missing |
| Missing-data guidance | Partial |
| Browser/profile selection | Covered for synthetic Chromium/Firefox/profile fixture |
| Auth-mode selection | Partial |
| Time-range filtering | Missing |
| Cache/throttling isolation | Partial in loader identity tests; missing full UI selection |
| One-key verdict/vitals/fixes consistency | Missing |
| Deep linking | Partial query persistence; direct detail view missing |
| Provenance display | Partial |
| Metric-state rendering | Partial |
| Access-check presentation | Missing browser UI coverage |
| Cross-profile comparison | Missing |
| Keyboard accessibility | Partial source/component coverage |
| Laptop responsiveness | Missing dedicated acceptance test |

## 12. Confirmed defects vs unverified risks

Confirmed:

1. Selected accepted-report identity is not shared by Overview, insights and Page Detail.
2. Cache/throttling are not represented in the UI selection key.
3. Direct page URLs do not encode/open the Page Detail view.
4. Legacy heuristic recommendations remain visible when backend diagnostics are absent.
5. The local runner status endpoint is polled excessively by the inspected session.

Unverified:

- Full 1280/1366 keyboard and overflow behavior.
- Screen-reader announcements and automated contrast results.
- Exact behavior for duplicate same-profile cache/throttling references in production-shaped unified data.

## 13. Minimal implementation plan

### Stage 7.2

Add a shared overview data model for accepted/unavailable states, backend-authoritative ranking, explicit missing-step guidance, and profile/mode filters. Keep healthy pages de-emphasized without changing the visual system.

### Stage 7.3

Introduce one selected-report resolver keyed by page, mode, browser, profile, cache, throttling and batch. Feed that resolver to verdict, vitals, insights, Top 5 and Page Detail. Encode view and full report identity in deep links.

### Stage 7.4

Add secondary cross-profile comparison, provenance badges, complete status-state presentation, axe/keyboard checks and 1280/1366 responsive acceptance.

### Stage 7.5

Run full Chromium UI acceptance against synthetic six-page/multi-profile fixtures, including invalid links, unavailable pages, privacy states and no-Supabase assertions.

## Safety confirmation

Only local source inspection and local-dashboard browser inspection were performed. No production site, authentication flow, Supabase operation, deployment, registry activation, collection or historical artifact was accessed or changed. No frontend or backend source files were modified; this document and the disposable local screenshot are the only audit outputs.
