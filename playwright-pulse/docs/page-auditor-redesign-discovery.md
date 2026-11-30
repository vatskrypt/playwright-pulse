# Page Auditor layout discovery and redesign

## Current implementation reviewed

The page is rendered by `src/features/pageAuditor/PageAuditorView.tsx` as a long single-column flow. The reviewed sections were:

| Section | Data shown | Quick lookup value | Decision |
|---|---|---:|---|
| Audit form | URL, device profile, engine, runs, throttling | High | Kept and compressed into a toolbar |
| Audit progress | Status, progress, cancellation, errors | High while running | Kept |
| Metrics at a glance | Core Web Vitals and delivery milestones | High | Kept as the primary summary row |
| Ranked Top Fixes | Prioritized findings, evidence, solutions, code | High | Kept; expandable details preserve depth |
| Console Errors & Test Failures | Runtime and network failures | High when findings exist | Kept |
| Lighthouse audit scores | Category scores and HTML report link | High for Lighthouse runs | Kept |
| Navigation Diagnostics | Waterfall and resource footprint | Medium | Kept as a detail panel |
| Recent audits | Saved URL, status, profile, timestamp | High | Moved to a pinned right sidebar |
| Resource diagnostics | Compression, cache, font, image evidence | Medium | Kept below the quick summary |
| Critical-chain candidates | Render-blocking candidates | Medium | Kept below the quick summary |
| Measured resource opportunities | Evidence-backed opportunity tables | Medium | Kept, with existing expansion |
| CPU activity trace | Main-thread activities and attribution | Medium | Kept as deep telemetry |
| Code coverage | JS/CSS used bytes and unused candidates | Low for first lookup | Kept as deep telemetry |
| Actionable performance guidance | Recommendations and candidate URLs | High after finding an issue | Kept |
| Baseline diffing | Metric and payload deltas | High for repeat audits | Kept |
| Stakeholder summary export | Markdown summary copy action | Medium | Kept |
| Duplicate and third-party requests | Request duplication and ownership | Medium | Kept |

No data-bearing sections were deleted. Deep diagnostics remain available below the quick summary; recent-audit metadata is no longer duplicated in the main column.

## Layout changes

- Expanded the content container from the former narrow single column to a responsive two-column grid.
- Added a sticky, internally scrollable recent-audits sidebar at desktop widths.
- Added URL filtering, selected-audit highlighting, engine/status metadata, and keyboard-accessible buttons to the sidebar.
- Added a narrow-screen audit-history drawer trigger instead of stacking the sidebar below all diagnostics.
- Compressed the audit controls into a single desktop toolbar while retaining the advanced settings disclosure.
- Reduced top-level spacing and card padding moderately.

Screenshots captured after the redesign at 1280px, 1440px, 1920px, and 800px viewport widths are available from the Playwright run output as `page-auditor-after-1280.png`, `page-auditor-after-1440.png`, `page-auditor-after-1920.png`, and `page-auditor-after-800.png`.
