# Stage 5.2C — Exact Accepted-Baseline Regression Matching

Added an additive regression comparison contract in `src/analysis/verify.ts`.

Baseline selection now requires explicit accepted metadata and exact matching of page, mode, browser, profile fingerprint, canonical throttling serialization, cache mode, metric and unit. The current batch is excluded. Legacy history records lacking these fields remain readable but are intentionally unverifiable and cannot qualify as a baseline.

Comparisons return `regression`, `improvement`, `no-significant-change`, `insufficient-evidence`, or `no-compatible-baseline`. The default relative threshold is 5%; insufficient current samples never produce a regression. LCP/FCP/INP-style metrics use lower-is-better directionality; CLS uses the inverse direction handling defined in the helper. This is classification, not a statistical significance test.

Tests: `tests/unit/regressionComparison.spec.ts` covers exact selection, incompatible browser history, regression/improvement, missing baseline, insufficient samples, and legacy identity rejection.

Run in ordinary PowerShell:

```powershell
Set-Location 'C:\files\apps\vestmind-testing-dash\playwright-perf'
npm.cmd test -- tests/unit/regressionComparison.spec.ts tests/unit/analysis.test.ts tests/unit/aggregationIdentity.spec.ts tests/unit/outliers.spec.ts
npm.cmd run lint
```

No history writers, accepted artifacts, frontend, production collection, authentication, publication, or deployment were changed.
