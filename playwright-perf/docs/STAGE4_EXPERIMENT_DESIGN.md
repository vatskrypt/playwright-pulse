# Stage 4A — Experiment Design and Savings Audit

Status: design only. No production experiments or publishing are authorized.

## Audit of current savings fields

The primary implementation is `src/analysis/buildFixes.ts`. Each `Fix` currently has a backward-compatible `saving` object with `ms`, `low`, `high`, and `method` (`measured`, `upper-bound`, or `estimate`). `applyReplaySaving()` can replace a rule fallback when a `ReplayResult` exists and has non-low confidence. The current replay contract contains medians, a delta, a run count, and confidence, but no experiment identity, profile fingerprint, evidence references, functional-validation result, or assumptions.

Several rules still emit unsupported placeholders before replay: DOM-size emits `60/30/120 ms`, and other rules emit zero or heuristic upper bounds. These are not controlled savings measurements. The page summary also aggregates `saving.ms` across groups and caps the total to navigation/LCP; this is not a valid cross-metric savings model. Stage 4 must therefore preserve these fields for compatibility but label them `not-quantified` (or keep them out of actionable quantified output) unless a traceable experiment supplies the value.

`tests/replay.spec.ts` is the existing replay path. It uses Playwright `page.route()` for HTML/CSS rewriting and cached HTML, collects FCP/TTFB, and writes replay JSON. It currently does not prove route interception, validate functional equivalence, persist a profile identity, or distinguish simulation from a real implementation. Its output must be treated as `estimate`/`simulated`, never as measured production savings.

No dashboard or Supabase publishing changes are proposed in 4A.

## Feasible experiment families

- **Server wait:** feasible only with a local fixture or explicit response replacement. It is a simulated response-time intervention, not proof that origin processing can be removed.
- **Resource size:** feasible with a local fixture serving functionally equivalent compressed payloads. Empty or broken responses are invalid.
- **Stylesheet delivery:** feasible for a verified local CSS split/defer/remove experiment with DOM and visual checks. Blocking a stylesheet alone is not optimization evidence.
- **Script delivery:** feasible only when dependencies and required UI behavior remain intact; failed-page speedups are invalid.
- **Connection/network scheduling:** feasible as a profile/interception simulation, with limitations for multiplexing, reuse, and cache state.

Initially unsupported: production response mutation, arbitrary CPU removal, experiments without exact resource/request evidence, INP experiments without valid Event Timing, and any intervention that changes application state or authenticated portfolio data.

## Eligibility

An experiment requires a Stage 3 finding with resolvable evidence, an exact target resource/endpoint/interaction, a target metric, an intervention hypothesis, comparable baseline runs, a repeatable workload, and a functional validation condition. Otherwise the finding is `not-quantifiable` and must not receive a numeric savings claim.

## Required experiment record

Future records should include experiment and finding IDs; page/variant; browser, browser version, profile fingerprint, environment; intervention type and exact target; baseline and intervention run IDs; warm-up and iteration configuration; metric samples; route-interception confirmation; functional-validation result; status; assumptions; limitations; and evidence references. Baseline and intervention must use the same profile, viewport, cache policy, authentication state, starting state, and interaction sequence, with interleaved ordering.

## Statistical design

For each metric independently: report baseline/intervention median, P25/P75/IQR, valid sample counts, absolute difference (`baseline - intervention`), percentage change, variability, and limitations. Preserve negative savings as regressions. Do not add LCP, INP, TTFB, CLS, and byte changes into one total. Overlapping interventions require a separately measured combined experiment. Timing savings cannot exceed the applicable baseline metric; no arbitrary cap may conceal a calculation error.

## Minimum viable implementation for 4B

1. Add a typed experiment-definition/result module without changing collectors.
2. Build a local-fixture runner using `page.route()` with explicit interception confirmation.
3. Persist baseline/intervention samples and profile/workload fingerprints.
4. Add functional-equivalence checks and invalidation states.
5. Add a comparison function and backward-compatible `SavingsResult` with method and status labels.
6. Keep legacy placeholder values visible only as legacy/unquantified metadata; never present them as verified savings.

The first local-only runner increment is now available in `src/experimentRunner.ts`. It records whether a `page.route()` target was actually matched, whether bytes changed, and fulfills the response while preserving the original response metadata. `tests/unit/experimentRunner.spec.ts` exercises a real in-process HTTP fixture and verifies that the page remains functional. It intentionally has no production opt-in path.

Checkpoint 4C foundation is available in `src/savings.ts`: `compareSavings()` reports metric-specific medians, differences, percentage change, sample counts, P25/P75/IQR, regression status, and explicit not-quantifiable/inconclusive states. It does not combine metrics or clamp negative differences.

## Stage 4D calibration record

The local JavaScript-payload calibration is preserved at `test-results/unit-calibration-calibrate-b8c63-actual-local-implementation-chromium/calibration-js-size.json`.

- Baseline median: **15.5 ms**
- Simulated median: **20.7 ms**
- Actual optimized median: **14.4 ms**
- Simulated difference: **−5.2 ms** (regression)
- Actual difference: **+1.1 ms** improvement
- Prediction error: **−6.3 ms**
- Samples: three runs per condition
- Functional checks: passed

This is a local calibration only. It does not support a universal correction factor or a production-accuracy claim. The simulation overestimated performance in this run and must remain labeled as an estimate/simulation.

## Risks and safety

Simulations may overstate real gains, especially for server work, multiplexed connections, cache reuse, CSS/script dependencies, and interactions. A real implementation calibration (4D) is pending and cannot be claimed without staging/local execution. No production interactions, response mutations, Supabase uploads, or dashboard synchronization are part of this checkpoint.
