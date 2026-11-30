# Page Auditor

Page Auditor audits any publicly accessible HTTP or HTTPS URL without VestMind cookies or authentication. It is separate from configured-page monitoring.

## Run an audit

1. Open Page Auditor.
2. Enter a complete public URL.
3. Choose Desktop or Mobile.
4. Choose Playwright diagnostics, Lighthouse, or the combined engine.
5. Open Advanced settings when you need one, three, or five runs or a throttled diagnostic profile.
6. Select Run audit and watch the queued, running, and completed status.

The recent-audits sidebar keeps prior URLs visible. Filter it by URL and select a saved run to load its evidence without a full page reload.

## What the report contains

- Metrics at a glance: LCP, INP, CLS, TTFB, FCP, and related milestones when measured.
- Lighthouse category scores and a link to the raw HTML report when Lighthouse was selected.
- Navigation diagnostics and network waterfall phases.
- Console errors, request failures, and API request evidence.
- Resource diagnostics for compression, caching, fonts, images, and render blocking.
- Ranked top fixes with evidence and candidate URLs.
- CPU activity trace and JavaScript/CSS coverage when Chromium provides them.
- Actionable guidance, duplicate and third-party request findings, baseline comparison, and Markdown summary export.

## Interpretation rules

The report distinguishes measured evidence from unavailable data and recommendations from proof. Estimated savings are not a guarantee. A single lab run is noisy; use three or five runs for comparison and compare runs from the same machine and profile.

## Limitations

The target must be publicly accessible and may still block headless browsers. Lighthouse is an independent engine and its category scores are not interchangeable with Playwright telemetry. The audit does not log into a target or use VestMind session state.
