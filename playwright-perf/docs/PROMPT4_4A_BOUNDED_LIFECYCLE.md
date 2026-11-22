# Prompt 4.4A — bounded readiness and lifecycle evidence

Runs now record explicit `readiness` and `settling` phases in addition to the existing lifecycle timings. Readiness is bounded by the navigation deadline and verifies the document reaches `interactive` or `complete`; navigation completion remains a separate phase. Settling uses a bounded 500 ms observation window and records strategy, deadline, outcome, reason, and elapsed time.

Lifecycle persistence rejects negative/non-finite durations and inverted timestamps. Warm-cache priming remains explicitly separate from persisted runs, and warm runs retain `warmCache`/`cacheMode` labels. No production selectors, interactions, authentication behavior, or metric ordering were changed.

Verification should be run from normal PowerShell because the managed shell cannot execute Node under `C:\files`:

```powershell
Set-Location "C:\files\apps\vestmind-testing-dash\playwright-perf"
npm.cmd test -- tests/unit/frameWebVitals.spec.ts tests/unit/interactionSafety.spec.ts tests/unit/webVitals.spec.ts
npm.cmd run lint
```
