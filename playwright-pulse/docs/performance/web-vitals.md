# Performance terminology

| Metric | Meaning | Typical good target | Pulse collection |
|---|---|---:|---|
| LCP | Time until the largest visible content element paints | under 2.5 s | `web-vitals` in the audited page |
| INP | Interaction responsiveness across observed interactions | under 200 ms | scripted configured interactions; otherwise not measured |
| CLS | Unexpected visual movement | under 0.1 | layout-shift entries |
| TTFB | Time until the first response byte | under 800 ms is a common lab goal | Navigation Timing and request timing |
| FCP | Time until the first content paints | under 1.8 s is a common goal | paint entries |
| TBT | Total blocking time in Lighthouse | under 200 ms is a common Lighthouse goal | Lighthouse when selected |

These thresholds are labels and investigation aids, not automatic test failures. They can vary by product and budget.

## Measurement honesty

Chromium can expose CDP CPU and network evidence. Firefox and WebKit do not expose the same CDP domains. Pulse shows unavailable or not-measured states instead of copying values into raw results. Synthetic INP uses configured Playwright interactions and is not real-user INP.

## Investigating a poor result

Start with the metric and its status, then inspect the relevant waterfall phase, long task or resource candidate, and the exact evidence URL. Treat a recommendation as a hypothesis until a follow-up audit confirms improvement.
