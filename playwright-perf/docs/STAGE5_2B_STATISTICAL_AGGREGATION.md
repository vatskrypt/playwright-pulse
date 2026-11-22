# Stage 5.2B — Statistical Aggregation

Implemented the additive statistical metadata portion of Stage 5.2B.

`NumericSummary` now retains legacy `median`, `p25`, and `p75` fields and adds:

- `sampleCount`: finite measured observations used.
- `eligibleCount`: values supplied to the summary before numeric filtering.
- `iqr`: P75 minus P25.
- `outlierCount` and `outliers`: MAD labels from `src/outliers.ts`.
- `variance`: unavailable, low, moderate, or high based on relative IQR.
- `confidence`: insufficient-data, low, moderate, or high.

The existing percentile interpolation is retained. MAD labels require five samples, never remove observations, and are calculated independently for each metric after identity isolation. A single sample is never high confidence.

This change does not modify history storage, baseline selection, recommendation generation, accepted artifacts, or frontend contracts. Current-batch and full aggregation identity safeguards from Stage 5.2A remain in force.

Focused tests were added for median/percentile/IQR, finite-value filtering, zero preservation, and conservative confidence. Execute in ordinary PowerShell:

```powershell
Set-Location 'C:\files\apps\vestmind-testing-dash\playwright-perf'
npm.cmd test -- tests/unit/analysis.test.ts tests/unit/outliers.spec.ts tests/unit/aggregationIdentity.spec.ts tests/aggregator.spec.ts tests/unit/batchIntegrity.spec.ts
npm.cmd run lint
```

The managed shell cannot execute npm under `C:\files` because of its EPERM working-directory policy, so no pass count is claimed here.

Deferred: exact accepted-baseline regression matching, independent history changes, richer variance calibration, and evidence-backed recommendation/savings work.
