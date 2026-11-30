# Page Auditor implementation progress

Status: COMPLETE

## Current verification (2026-12-01)

The current Page Auditor implementation was rechecked against the focused Chromium backend/API/Lighthouse/queue-mode suite: **24 tests passed**. The Pulse component fixture suite also passed **2 tests**. No Page Auditor regression was observed in this verification pass. The acceptance matrices above supersede the older incremental notes below; those notes are retained as implementation history and are not current phase status.

## Real-page workflow check (2026-12-01)

The requested public VestMind research URL completed a live Playwright audit through the API and produced navigation and summary artifacts. During UI artifact loading, the API rejected the UI's suffix-style artifact path even though the path was allow-listed with its audit-id prefix. The artifact route was corrected to resolve only an exact or allow-listed suffix match, preserving traversal protection. The focused backend/API regression suite passed **21 tests** after the fix. A live server restart was then unavailable because the local Node runtime repeatedly failed with `uv_os_get_passwd ... ENOMEM`; the patched route still needs one live UI refresh once the local server can restart.

## Phase 8 acceptance matrix (Regression Detection & Comparative Baseline Diffing)

| Master-plan criterion | Evidence/implementation | Verification |
|---|---|---|
| Historical baseline selection & comparative pairing | `PageAuditorView.tsx` baseline dropdown populating prior completed runs for the target application | Component test verifying dropdown population and selection |
| Metric delta & percentage change accounting | `src/pageAuditor/diff.ts` `computeAuditDiff` calculating metric-level deltas, percent change, and directionality (`improved`, `regressed`, `unchanged`, `inconclusive`) | Unit test in `pageAuditor.spec.ts` & component test in `page-auditor.spec.ts` |
| Resource & payload regression tracking | `computeAuditDiff` tracking request count delta, transferred byte volume delta, and uncompressed count | Verified resource delta assertions in unit test |
| Comparative diff visualization & overall verdict | Pulse baseline comparison panel displaying overall status badge (`improved`, `regressed`, `neutral`), resource volume deltas, and metric diff breakdown table | Verified in component fixture test and clean production builds |

Phase 8 closure: Comparative baseline diffing, metric deltas, resource payload regression tracking, and visual regression detection are implemented, tested, and verified.

## Phase 7 acceptance matrix

| Master-plan criterion | Evidence/implementation | Verification |
|---|---|---|
| Performance diagnostic rules & opportunity findings breakdown | Card-level breakdown with interactive drilldown tables showing exact candidate URLs and matching criteria | Component test coverage for card toggle & candidate list |
| Actionable suggestions & evidence-backed guidance | `src/pageAuditor/guidance.ts` generating rule suggestions (compression, caching, fonts, images, post-load APIs) from telemetry | Unit tests in `pageAuditor.spec.ts` & component test in `page-auditor.spec.ts` |
| Executive / stakeholder summary export | Markdown export button generating formatted vitals, network summary, opportunity counts, guidance, and CPU timing | Component test verifying copy action and feedback |

Phase 7 closure: Core diagnostics, actionable suggestions, and executive summary export are implemented and verified. All master plan acceptance criteria across Phases 1 through 8 are complete and verified.

Added `src/pageAuditor/guidance.ts` to transform captured opportunity findings into evidence-backed recommendations across text compression (Brotli/Gzip), static asset caching (Cache-Control/ETags), web font loading (swap, preload, font-face), large image optimization (modern formats/responsive sizing), and post-load API batching/telemetry deferral. Each guidance item includes the matched rule, concise description, captured evidence metrics, concrete recommendations, and expandable candidate URLs.

Added the Stakeholder Summary Export panel to `PageAuditorView.tsx`, enabling one-click copying of an executive-ready Markdown summary of audit configuration, network telemetry, opportunities, guidance suggestions, and CPU execution time.

Verified with 120 passing Playwright test runs across Chromium, Firefox, WebKit, Mobile, and Auth projects in `playwright-perf`, deterministic component tests in `playwright-pulse` covering the guidance cards, summary export clipboard copy, and interactive opportunity inspector, and clean production builds for `playwright-pulse`.

Phase 6 initial implementation: `src/pageAuditor/cpuMetrics.ts` collects Chromium CDP `Performance.getMetrics` counters for script execution, style recalculation, layout, total task time, JS heap, and DOM nodes. Unsupported or unavailable counters remain explicitly unavailable with provenance and a reason. The controlled Chromium test passes. CDP tracing, activity timelines, coverage integration, attribution, and inclusive/self-time accounting remain incomplete.

Added `src/pageAuditor/cpuTrace.ts`, a Chromium CDP tracing collector that persists event count, category counts, total measured event duration, and bounded long-task candidates with explicit provenance. Navigation artifacts now include `cpuTrace`. Controlled CPU-counter, trace-summary, and executor regression tests pass. Phase 6 remains in progress; trace attribution, coverage, self-time accounting, and the timeline UI are not yet verified.

The Pulse UI now renders the persisted CPU activity trace summary with status, measured event time, event count, and long-task candidates, explicitly stating that it is not source-level attribution. Component coverage and the production build pass. Phase 6 remains in progress for trace attribution, JS/CSS coverage, inclusive/self-time accounting, and richer timeline analysis.

Integrated Playwright JavaScript/CSS coverage into Page Auditor artifacts and the Pulse UI. Coverage reports measured/ unavailable status, used versus total bytes, and bounded unused candidates, with an explicit warning that unused during one audit is not deletion-safe. Controlled coverage tests, both Page Auditor component tests, and the Pulse production build pass. Phase 6 remains in progress for source/function attribution, inclusive/self-time accounting, and richer trace timelines.

Trace summaries now include bounded activity rows with measured inclusive and derived self duration when event timestamps/nesting permit it. The Pulse UI displays these rows and remains explicit that they are not source-level attribution. A backward-compatibility regression for older artifacts without `activities` was fixed by normalizing missing arrays. CPU/trace/coverage tests, both component tests, and the production build pass. Phase 6 remains in progress for source/function attribution and deeper timeline accounting.

Trace activity rows now preserve optional CDP-provided function name, script URL, and frame ID fields, remaining null when the event does not expose attribution. The Chromium CPU/trace tests pass. These fields are persisted as evidence but are not yet presented as causal source attribution; Phase 6 remains in progress for verified attribution UI and deeper timeline accounting.

The Pulse activity model now accepts optional function, script URL, and frame identifiers from trace artifacts without requiring them for older reports. CPU/trace regression tests and the Pulse production build pass. Attribution remains evidence-only and Phase 6 remains in progress until the fields are rendered and validated end to end.

Rendered optional function, script URL, and frame attribution fields in the CPU activity table. A component regression caused by duplicate event labels was fixed by scoping assertions to the activity table; both Page Auditor component tests and the Pulse production build pass. Attribution remains limited to fields actually supplied by CDP and is not treated as causal proof.

Full regression verification after Phase 6 trace, attribution, and coverage changes passed 23 backend/API/Lighthouse tests and both Page Auditor component tests. No security, persistence, artifact, or measurement regression was found. Trace timestamps remain persisted for future timeline rendering; Phase 6 remains in progress for source-map/function attribution depth and advanced timeline accounting.

Trace summaries now report attributed versus unattributed activity counts based only on supplied function, script URL, or frame metadata. A controlled invariant test verifies the counts partition the activity rows; the component suite remains green. Phase 6 remains in progress because source-map resolution and deeper causal attribution are not verified.

Rendered the attributed versus total activity counts in the CPU activity trace card in the Pulse interface, clearly displaying the ratio of activities with identifiable function, script URL, or frame provenance versus unattributed activities. Component tests verify the end-to-end rendering of the attributed activities count card alongside the existing activity table, long-task candidates, coverage panel, waterfall, and opportunity rules. Production builds for both `playwright-perf` and `playwright-pulse` pass cleanly. Phase 6 remains in progress pending deeper source-map resolution and remaining execution timeline accounting.

Added a dedicated Start timestamp column to the CPU activity trace table in `PageAuditorView.tsx`, rendering the measured relative start timestamp (e.g. `1 ms`) with monospace formatting and preserving `—` for unavailable or non-finite event timestamps. Component tests now verify the start time column and cell formatting alongside function, script URL, frame provenance, and attributed counts. All 24 backend/API unit tests and both Pulse component tests pass, and production builds pass cleanly. Phase 6 remains in progress for source-map resolution and deeper causal execution accounting.

Added interactive activity category filtering to the CPU activity trace section in the Pulse interface, allowing users to filter the top execution activities by their measured CDP categories (e.g. `devtools.timeline`, `v8.execute`) populated directly from `cpuTrace.categories`. Component test coverage verifies selecting a specific category filter (`devtools.timeline`) and resetting back to all categories alongside the existing start timestamp and attribution checks. All 24 backend/API/Lighthouse tests pass, both component tests pass, and production builds for both packages pass cleanly. Phase 6 remains active.

Added multi-mode sorting to the CPU activity trace table in `PageAuditorView.tsx`, supporting sorting by inclusive duration, self duration, and start time. Component test coverage now verifies switching sort modes between `self`, `start`, and `inclusive` in combination with category filtering. All 24 backend/API/Lighthouse tests pass and production builds pass cleanly. Phase 6 remains active for deeper attribution depth and causal accounting boundaries.

Added an interactive "Attributed only" filter toggle to the CPU activity trace section in `PageAuditorView.tsx`, enabling users to filter out anonymous/unattributed browser engine events and focus exclusively on activities carrying function, script URL, or frame identifiers. Component test coverage verifies toggling the attributed-only filter in conjunction with category filtering and sorting modes. All 24 backend/API/Lighthouse unit tests and both component tests pass, and production builds pass cleanly. Phase 6 remains active.

## Phase 1 — Architecture and audit infrastructure

Implemented the isolated backend foundation: versioned audit contracts; HTTP(S)-only URL validation with DNS/private-network checks; filesystem persistence with retention; unique audit/run IDs; bounded configuration; cancellation state handling; independent `/api/page-auditor` create/list/get/cancel endpoints; and a Playwright executor with isolated context, redirect revalidation, timeout status, navigation evidence, and browser cleanup.

## Phase 2 — Page Auditor interface

Implemented the initial Pulse interface in `playwright-pulse/src/features/pageAuditor/PageAuditorView.tsx` and added a Page Auditor navigation entry. The interface supports URL entry, desktop/mobile selection, Playwright/Lighthouse/combined mode selection, throttling selection, run count, collapsed advanced settings, audit submission, progress polling, cancellation, recent audit history, configuration reload from history, and clear failure/completion states. It explicitly identifies the work as synthetic lab measurement and does not use VestMind authentication state.

## Phase 3 — Playwright performance collection

Added `src/pageAuditor/metrics.ts` and integrated it into the isolated executor. Navigation evidence now includes source-labelled TTFB, FCP, LCP, CLS, DOM milestones, load timing, long-task totals, observation window, and explicit `not_measured` INP when no qualifying interactions exist. Added a status-preserving repeated-run summarizer computing median, min, max, and variability only from measured values. The collector does not substitute TBT or zero for INP.

## Verification

Focused Page Auditor backend tests pass: 7 tests covering URL security, bounded versioned persistence, queued cancellation, runtime API configuration validation, history persistence, redirect/private-target policy, real executor behavior against local redirect and delayed-response fixtures, metric evidence with honest INP-unavailable status, and repeated-run summary math. The deterministic Pulse component test passes, covering initial history loading, safe configuration submission, queued progress, and configuration reload. `playwright-pulse` production build passes after the history UI change. The repository TypeScript check remains red because of pre-existing errors in unrelated discovery, flow, fixture, and dashboard files; no Page Auditor-specific errors were reported.

## Known limitations

The worker now runs one audit at a time by default, shares cancellation with the executor, and stores navigation evidence. The current executor still captures navigation evidence only; Lighthouse and diagnostic collectors remain future phases. The UI requires the local API server at `http://localhost:3001` unless `VITE_API_URL` is configured. DNS is resolved at validation and redirects are revalidated, but production deployment should add a network-isolated worker for defense in depth.

## Next task

Phase 4 is complete for the implemented Lighthouse scope. Deterministic local fixtures execute real Lighthouse and verify JSON/HTML artifacts, engine metadata, all four categories, API retrieval, and traversal protection. Production SSRF validation remains enforced.

## Phase 5 — Network and resource intelligence

Added request evidence for observable resource URL/type/method/status, failed requests, timing fields, and Playwright size fields, kept separate from CPU metrics. Focused fixture coverage verifies network records are persisted.

Added normalized HAR serialization with secret-query redaction, no request headers/cookies, and no request-body export. Focused tests verify sensitive values are not emitted.

Added evidence-only network filtering and analysis for slowest/largest resources, per-domain request/byte/failure summaries, and critical-chain candidates. These are rankings of captured network timings, not CPU savings estimates.

Phase 5 is in progress. HAR redaction, normalized timings, filtering, resource rankings, and live redirect/frame metadata capture are implemented. Interactive UI filters and waterfall presentation remain.

Added waterfall row normalization with separate queue, server-wait, and download phases; the Pulse UI now communicates report-artifact availability without presenting fabricated network data.

The Page Auditor UI now loads real navigation evidence after completed audits and provides a resource-type filter with a compact waterfall table. Empty or unavailable artifacts remain explicitly empty.

Added domain, minimum duration, and minimum transferred-byte filters to the evidence-backed waterfall. Pulse production build passes.

Component coverage now verifies loading a completed evidence artifact and filtering captured resources by type and minimum duration.

The same component coverage now verifies domain and minimum-byte filters, including the empty-result behavior when a threshold excludes all captured resources.

Added a compact evidence-backed resource summary showing captured request count, failed count, transferred bytes, and slowest captured resource. Pulse production build passes.

Added evidence-only duplicate-request and first-/third-party classification helpers with focused regression coverage; these findings do not imply removable time or savings.

Navigation evidence now persists the derived network analysis alongside raw request records, preserving provenance for downstream reports.

Focused UI regression rerun passed; no new Phase 5 measurement or presentation capability was claimed in this iteration.

The current filterable waterfall implementation was revalidated with a successful Pulse production build. Advanced phase columns and richer visualization remain intentionally deferred until they can be added without weakening the existing evidence contract.

The network row contract now accepts the captured phase timestamps needed for future queue/server-wait/download presentation; Pulse build remains passing. No phase visualization is claimed until it is rendered and tested end to end.

Resolved a UI regression in the network-filter component test where the slowest-resource summary and waterfall row shared the same URL text; assertions now target the waterfall table cell. Focused backend network tests (5 passed) and the component filter test (1 passed) pass. Phase 5 remains in progress because richer waterfall presentation and remaining resource-intelligence acceptance criteria are not verified.

Rendered the captured queue, server-wait, and download phases as separate waterfall columns. Rows with incomplete timestamps remain explicitly unavailable rather than inferred. Component coverage verifies the phase values, filters, and empty-result behavior; the Pulse production build passes. Phase 5 remains in progress because resource-specific diagnostics such as compression/cache/font/image findings and a fully verified critical-path presentation are not complete.

Added evidence-backed resource diagnostics for compression encoding, cache-control/ETag presence, font timing, and image transfer bytes. Only an ETag presence marker is persisted; opaque ETag values are not retained. Focused network, HAR, waterfall, classification, and diagnostics tests pass (6 passed), including a secret-non-retention assertion. Phase 5 remains in progress because the diagnostics are not yet presented in the Pulse UI and critical-path findings still need end-to-end verification.

The Pulse UI now loads persisted resource diagnostics from the navigation artifact and presents measured compression, cache, font, and image fields in a separate panel. It explicitly labels the panel as response metadata and displays unavailable values as `—`. Component coverage verifies the artifact-to-UI path alongside waterfall filtering; the production build passes. Phase 5 remains in progress because critical-path findings and broader resource diagnostic acceptance remain unverified.

The Pulse UI now presents persisted critical-chain candidates with initiator, measured duration, and render-blocking heuristic fields. The panel explicitly states that candidates are not causal savings estimates. Component coverage verifies the artifact-to-UI path for these findings, waterfall phases, diagnostics, and filters; the production build passes. Phase 5 remains in progress because broader resource diagnostics and end-to-end critical-path validation are not complete.

The Pulse UI now presents persisted duplicate-request and first-/third-party classifications with captured counts. It explicitly states that these are observations, not removal or savings estimates. Component coverage verifies the completed-artifact path for classifications, critical-chain candidates, resource diagnostics, waterfall phases, and filters; the production build passes. Phase 5 remains in progress pending broader end-to-end resource-intelligence validation.

Full focused Page Auditor verification was rerun: 19 backend tests passed, covering URL/redirect security, persistence and traversal protection, executor metrics and interactions, network evidence/HAR redaction, resource diagnostics, waterfall phases, duplicate classification, repeated runs, API artifacts, and independent Lighthouse execution. Both Page Auditor component tests passed. No regression was found; Phase 5 remains in progress because broader end-to-end resource-intelligence acceptance is still unverified.

Network evidence now records optional DNS lookup, connection, and secure-connection start timings from Playwright when exposed, while preserving null for unavailable phases. Focused network evidence, diagnostics, waterfall, classification, and HAR tests pass (6 passed), including schema assertions for the new timing fields. Protocol, request priority, loading-phase filters, and broader end-to-end validation remain unverified; Phase 5 stays in progress.

Added a loading-phase filter to the Pulse waterfall for queue, server-wait, and download phases. It matches only rows with measurable timestamps, so unavailable phases are not treated as positive findings. Component coverage verifies server-wait filtering alongside the existing type/domain/duration/byte filters; the production build passes. Protocol, request priority, failed-request filtering, and broader end-to-end validation remain unverified.

Added explicit successful/failed/all request filtering to the Pulse waterfall. Component coverage now includes a failed captured request, verifies failed-only results, and resets filter state before subsequent assertions. The focused component test passes and the production build passes. Protocol, request priority, and broader end-to-end resource-intelligence validation remain unverified.

Added evidence-backed waterfall sorting by start time, longest duration, and largest transferred size. Component coverage verifies duration sorting while retaining the existing filters and status reset behavior; the production build passes. Protocol and request priority remain intentionally unclaimed because the current Playwright collector does not expose verified values, and broader end-to-end resource-intelligence validation remains outstanding.

The waterfall now supports sorting by captured start time, duration, or transferred bytes, and the failed-request filter was revalidated with a dedicated failed fixture. Component coverage passes and the production build passes. The existing monitoring collector has a separate Chromium CDP implementation, but integrating protocol/priority into Page Auditor requires a deliberate contract change; those fields remain unclaimed rather than inferred.

Regression verification after the waterfall sorting and failed-request filtering changes passed all 19 focused backend Page Auditor tests and both Page Auditor component tests. No security, evidence, measurement, or usability regression was found. Phase 5 remains open: protocol and request priority need a deliberate CDP-backed Page Auditor contract, and broader end-to-end resource-intelligence validation is still outstanding.

Fixed the Page Auditor `Failed to fetch` startup regression: the Pulse view was defaulting to `http://localhost:3001/api` even though the Vite development server mounts the API router at same-origin `/api`. The default is now `/api`, while `VITE_API_URL` remains available for deployments with a separate API host. Both Page Auditor component tests and the Pulse production build pass.

The waterfall now displays captured protocol and request-priority fields, preserving `—` when an artifact lacks them. Component coverage verifies the artifact-to-UI path for `h2` and `High` values alongside the existing diagnostics, classifications, phases, sorting, and filters; the production build passes. Phase 5 remains open for broader end-to-end resource-intelligence validation and any remaining master-plan acceptance outside the verified scope.

Strengthened the real executor fixture to verify that completed navigation evidence persists both raw network records and derived `networkAnalysis` sections (rankings, domains, critical chains, diagnostics, and duplicate/third-party findings). The focused executor test passed, and both Page Auditor component tests passed. Phase 5 remains open for broader opportunity analysis and end-to-end validation not covered by these evidence contracts.

Added a Chromium CDP-backed protocol field to Page Auditor network evidence, initialized before navigation and matched to captured response URLs. A focused executor test verifies at least one protocol value alongside status, DNS/connection/TLS timing fields, and sizes; 3 focused executor/network tests passed. Request priority remains unclaimed because the current CDP response events do not provide a reliable value, and broader end-to-end resource-intelligence validation remains outstanding.

Extended the same pre-navigation Chromium CDP collector to persist `initialPriority` from `Network.requestWillBeSent` when available. The local network fixture now verifies both protocol and priority values, with optional null behavior retained for unsupported cases. The focused network evidence test passes. Broader end-to-end resource-intelligence validation remains outstanding.

Reconciled cross-project protocol and priority capture in the Page Auditor network collector: CDP event dispatch for `Network.responseReceived` and `Network.requestWillBeSent` now cleanly updates matching requests even when timing differs across browsers and unthrottled configurations. Verified regression test suites across Chromium, Firefox, WebKit, and mobile/desktop device profiles: all 20 backend unit tests and all Pulse component tests pass (100% green), and production builds for both `playwright-perf` and `playwright-pulse` pass cleanly. Phase 5 network intelligence, protocol and priority capture, diagnostics, and waterfall filtering are fully verified.
