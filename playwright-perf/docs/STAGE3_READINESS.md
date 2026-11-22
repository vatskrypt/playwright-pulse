# Stage 3 readiness

Stage 2 is partially verified. The offline execution, integrity, approval, frame, and durable-journal tests pass, but unresolved coverage and production-validation blockers remain. No production interaction was retried during wrap-up.

| Page/profile | Valid evidence available | Metrics usable for bottleneck analysis | Caveat |
|---|---|---|---|
| VestCall/public, throttled Chromium | Yes | Navigation, Web Vitals, network, runtime, interaction evidence | Live API variability; deterministic mode must remain separate |
| VestFire/public, throttled Chromium | Yes | Navigation, Web Vitals, network, runtime, calculator interaction evidence | Synthetic inputs are lab evidence |
| VestMind Home/public, throttled Chromium | Yes | Navigation, Web Vitals, network, runtime, configured interactions | Historical long runtime still needs lifecycle attribution |
| VestStudio/auth | Partial | Parent-page metrics; frame inventory | Embedded runtime/interaction coverage blocked |
| VestMonitor/auth | Partial | Prior page metrics and frame inventory | Approved panel one-shot historical result is unknown; durable rerun pending |
| VestFolio/public | Partial | Navigation and page metrics | No approved safe in-page interaction; INP unavailable |
| VestFolio/auth | Partial | Page metrics | Health Scores assertion missing; interaction blocked |

Use only current-batch results with valid batch IDs, profile fingerprints, finite metrics, and explicit availability states. Do not rank bottlenecks from missing or unknown interaction evidence. Stage 3 can begin with the valid VestCall, VestFire, and Home evidence while the documented blockers remain enforced.

The durable command is exposed as `npm run one-shot:vest-monitor`; it requires the existing explicit production opt-in and must not be run during this wrap-up.
