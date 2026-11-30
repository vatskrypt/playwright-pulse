# Dashboard guide

Pulse presents aggregated reports from `playwright-perf` and local controls supplied by the Vite middleware.

## Main areas

- Overview and comparison show page health, Core Web Vitals, history, and browser comparisons.
- Monitors use configured pages and their public or authenticated variants.
- DOM Discovery inspects page elements and can prepare approved locators.
- Baselines compare expected DOM elements with current observations.
- Flows create and execute functional journeys using configured flow definitions.
- Page Auditor accepts a public URL and runs an isolated diagnostic audit.
- Run Activities exposes local test runner activity when the local middleware is available.

The dashboard is synthetic lab data. It is not a replacement for real-user monitoring.

## Result statuses

Measured values come from the browser run. `unavailable` means the engine cannot provide the metric. `not_measured` means the engine could provide it but the run did not trigger it, such as INP without configured interactions. Do not interpret unavailable as zero.
