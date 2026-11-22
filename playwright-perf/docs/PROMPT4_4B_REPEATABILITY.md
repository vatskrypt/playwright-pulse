# Prompt 4.4B — repeatability and outlier evidence

The existing scheduler already emits deterministic round-robin page order (`schedulePerformanceRuns`) and records round/repetition identity in each run. Warm-cache priming is isolated and persisted runs retain explicit `warmCache`/`cacheMode` labels. Lifecycle readiness and settling evidence are now persisted by the Stage 4.4A changes.

This checkpoint adds a small, pure MAD-based outlier-labeling helper (`src/outliers.ts`). It labels values only when at least five comparable samples exist, preserves all observations, and does not classify an outlier as a failed run. Callers must supply one already-compatible browser/mode/profile/cache/throttling group.

No production collection or historical artifact modification was performed. Verification should be run from normal PowerShell because the managed shell cannot execute Node under `C:\files`:

```powershell
Set-Location "C:\files\apps\vestmind-testing-dash\playwright-perf"
npm.cmd test -- tests/unit/outliers.spec.ts tests/unit/performanceScheduling.spec.ts tests/unit/frameWebVitals.spec.ts
npm.cmd run lint
```

Full aggregation wiring of outlier labels remains a follow-up if the existing dashboard aggregate contract is extended; no existing aggregate schema was changed in this focused checkpoint.
