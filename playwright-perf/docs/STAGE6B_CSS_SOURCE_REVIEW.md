# Stage 6B: VestMind Home CSS Source Review

## Source availability

The authorized workspace contains `playwright-perf` and `playwright-pulse`, but not the VestMind application repository. A recursive search found no `primary-menu.css`, `landing.css`, VestMind application templates/components, or source bundler configuration for those assets. The recorded URLs are deployed production assets only.

This is a blocker for a source-backed optimization. No generated bundle or unrelated dashboard stylesheet will be modified.

## Evidence reviewed

Batch `batch-2026-11-18T19-06-20-682Z-557ff882`, public VestMind Home, throttled Chromium:

- `primary-menu.css`: 70,925 bytes; 5,292 bytes used in the measured page state; render-blocking.
- `landing.css`: 130,742 bytes; 83,372 bytes used in the measured page state; render-blocking.
- FCP: 1,292 ms; LCP: 1,348 ms.

Coverage is state-dependent. The captured state does not prove that unused rules are dead: menu-open, responsive, authenticated, and interaction states were not all exercised by this run.

## Source-backed selectors and candidate

Not available. Without the source files and their import/link configuration, selectors, media queries, cascade order, and dynamic menu states cannot be identified reliably. Therefore no specific CSS optimization is authorized at this checkpoint.

Once the application repository is supplied, the smallest candidate to evaluate is separating navigation-critical rules from deferred landing-page rules while preserving cascade order. This remains a hypothesis, not a patch or savings claim.

## Required review after source access

Inspect stylesheet imports, navigation components, responsive media queries, menu-open/closed states, and whether either stylesheet is shared across routes. Exercise desktop/mobile initial render and menu interactions before classifying any rule as removable or deferrable.

Required tests include visual comparison, keyboard navigation, responsive menu behavior, authenticated navigation where applicable, and accessibility checks.

## Performance validation plan

Use the same public Home variant and throttled Chromium profile, cold-cache policy, workload, viewport, and warm-up exclusion. Run multiple baseline/intervention samples and compare FCP/LCP medians and P25/P75/IQR, CSS resource timings, and functional results. Preserve regressions and inconclusive outcomes; do not assign savings before a valid experiment.

## Remaining uncertainty

The deployed coverage numbers cannot distinguish dead CSS from unexercised states, and no local source exists to trace the two assets to declarations or loading code. Human review or an authorized application-source checkout is required before implementation.
