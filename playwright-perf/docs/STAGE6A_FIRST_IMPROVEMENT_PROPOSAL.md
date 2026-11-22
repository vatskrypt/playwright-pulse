# Stage 6A: First Evidence-Based Improvement Proposal

## Measurement context

- Batch: `batch-2026-11-18T19-06-20-682Z-557ff882`
- Manifest state: `passed`; performance step discovered/executed 24/24 with no failures or skips.
- Reference: throttled Chromium (`cpuRate: 4`, 40 ms latency, cold cache).
- Page/variant: VestMind Home, public (`https://vestmind.in/`).
- Run: `chromium-vest-home-1-2026-11-18T19-12-53.927Z`
- Timestamp: `2026-11-18T19:12:53.927Z`; one stored sample in this artifact, so variability is not established.

## Candidate findings

1. **Render-blocking CSS payload (recommended for review).** `primary-menu.css` is 70,925 bytes with 5,292 bytes used and is marked blocking; `landing.css` is 130,742 bytes with 83,372 bytes used and is also blocking. The same run measured FCP 1,292 ms and LCP 1,348 ms. Evidence: the run's `metrics.cssCoverage.entries` and `metrics.webVitals`.
2. **DOM size.** 1,926 nodes, with `#landing` containing 1,618. This is measured, but the stored finding is low-confidence/investigation-only and has no exact savings experiment.
3. **INP.** 256 ms (`needs-improvement`) is measured, but this run has no interaction/LoAF culprit identity, so it is not suitable for a targeted patch yet.
4. **LCP image attribution.** The LCP element uses `VestFireBackground-420.avif` (120,967 bytes), but LCP is already rated good; this is lower priority.

## Recommendation

Investigate splitting or deferring non-critical portions of the blocking CSS, starting with `primary-menu.css`. This is a lower-risk, read-only asset-loading change than modifying a core interaction. This is a recommendation for human review, not an authorization to change production.

## Source-code blocker

The application source repository containing `primary-menu.css`, its HTML link, or bundler configuration is not present in this workspace. Only measured production URLs and coverage evidence are available. No implementation location or patch can be asserted without that source.

## Minimal patch proposal (not implemented)

After source access is provided: identify the critical selectors used above-the-fold, retain them in the initial stylesheet, and load the remainder non-blockingly using the application's existing asset-loading convention. Do not change CSS semantics or page markup in the first patch.

Risks: flash of unstyled content, changed cascade ordering, menu styling regressions, and altered first-paint behavior. Required tests: visual smoke, menu keyboard/accessibility checks, computed-style comparison, and the existing Playwright performance suite.

## Verification plan

Run the same public VestMind Home test with throttled Chromium, same viewport, cold-cache policy, warm-up exclusion, and at least five measured repetitions. Compare FCP/LCP medians, P25/P75/IQR, CSS resource timing, and functional/accessibility results. Preserve a regression or inconclusive result; do not claim savings without a valid paired experiment.

No production code, deployment, Supabase write, or performance estimate was performed.
