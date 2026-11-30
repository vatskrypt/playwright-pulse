# Architecture

```mermaid
flowchart LR
  UI[Playwright Pulse React UI] --> API[Vite middleware or Express API]
  API --> Queue[Page audit and flow queues]
  Queue --> PW[Playwright browsers]
  Queue --> LH[Lighthouse engine]
  PW --> Collect[Collectors: vitals, navigation, network, runtime, axe, CPU]
  Collect --> Analyze[Aggregation and recommendation rules]
  LH --> Store[Results and evidence storage]
  Analyze --> Store
  Store --> UI
```

`playwright-perf` owns configuration, Playwright projects, collectors, flow execution, report generation, and the Express API. `playwright-pulse` owns the React dashboard, Vite middleware, static report presentation, and local controls. The Page Auditor API is imported by the Pulse Vite config for local development and can also run as the standalone `playwright-perf` server.

## Storage

Raw monitoring output is under `playwright-perf/results`; generated reports are under `reports`; Page Auditor evidence is under `results/page-auditor`; flow results are under `results/flows`. These directories are ignored and should not be committed.

## Security boundaries

Public URL validation rejects private or credential-bearing targets. Auth storage and environment files are not exposed in the UI. Production interaction and discovery paths require explicit safeguards and approvals.
