# Phase 6: interaction validation

## Scope and findings

Validation uses the existing Playwright projects, one worker and deterministic local HTTP
fixtures. Live checks are opt-in and restricted to unauthenticated home and Stock Intel pages.
They use selectors observed by discovery, allow only a hover, block write requests and
off-page/frame navigation, and assert that config/pages.json stays byte-for-byte unchanged.
They neither approve candidates nor overwrite discovery reports.

The first local run completed 165 checks: 162 passed and the same URL hash-policy defect
failed once in each browser. The comparator accepted adding/removing fragments when only one
URL had a hash. This is fixed: page/history comparisons enforce exact hashes by default;
network-request comparisons omit fragment checking because HTTP requests do not carry hashes.
Origin, path and query restrictions remain enforced. Regression tests cover adding, removing
and changing fragments, fresh-context loading of a hash URL, and direct location.hash changes.

The final run passed all 120 checks (40 per browser) in Chromium, Firefox and WebKit, including
the corrected URL policy, new hash regression, fresh-scan approval persistence, UI at five
viewport widths, and monitoring collectors. The initial run additionally passed all 108 checks
outside interaction-discovery.spec.ts (schema, passive discovery, location classification and
report artifacts). Both repositories passed `npm.cmd run lint`; `git diff --check` passed.
No remaining browser-specific failure was observed in these local suites.

The two live Chromium checks reached the public pages but failed closed during discovery with
`Blocked potentially mutating request: POST`. These are blocked production validations, not
successful discovery/replay checks. No write request was allowed by the test context. The
guard was not weakened to accommodate background requests. Production compatibility remains
unverified under this strict policy; authenticated pages were not tested.

## Coverage

| Requirement | Local fixture coverage |
| --- | --- |
| Initially visible and hidden inventory | discovery.spec.ts; interaction-discovery.spec.ts |
| Hover, click, nested menus, modal, native accordion/popover/tab | interaction-discovery.spec.ts |
| Delayed rendering, CSS changes, transient disappearance | discovery.spec.ts; interaction-discovery.spec.ts |
| Scroll and lazy content | interaction-discovery.spec.ts |
| Iframes and frame-scoped fill/focus | discovery.spec.ts; interaction-discovery.spec.ts |
| Missing/ambiguous prerequisites and missing approved targets | interaction-discovery.spec.ts |
| URL, history, popup, frame navigation and write blocking | interaction-discovery.spec.ts |
| Stable identity, duplicate approval, approval surviving a fresh scan | baseline-schema.spec.ts; interaction-discovery.spec.ts |
| Baseline migration compatibility and unapproved rejection | baseline-schema.spec.ts |
| Approval, shared replay CLI and unchanged preview baseline | interaction-discovery.spec.ts |
| Report metadata and artifact confinement | interaction-report.spec.ts |
| UI preview, approval payload, blocked diagnostics and wrapping | pulse-interaction-ui.spec.ts |
| Existing monitoring collectors and calculations | runtime.spec.ts; network.spec.ts; webVitals.spec.ts; stats.spec.ts |

The UI harness uses real components and mocked API responses. Approval and replay CLI are
tested separately against real local HTTP fixtures and temporary baseline files. The production
test is an opt-in smoke check, not exhaustive exploration or a full production baseline run.
WebKit coverage refers to Playwright WebKit, not Safari. No new dependencies were introduced.

## Reproduction

From playwright-perf:

```powershell
npm.cmd run test -- tests/baseline-schema.spec.ts tests/interaction-discovery.spec.ts tests/interaction-report.spec.ts tests/discovery.spec.ts tests/discovery-location.spec.ts --project=chromium --project=firefox --project=webkit --output=test-results/phase6-local
```

Start Pulse separately with `npm.cmd run dev -- --port 3005 --strictPort`, then from Perf:

```powershell
$env:PULSE_TEST_URL='http://127.0.0.1:3005'
npm.cmd run test -- tests/interaction-discovery.spec.ts tests/pulse-interaction-ui.spec.ts tests/runtime.spec.ts tests/network.spec.ts tests/webVitals.spec.ts tests/stats.spec.ts --project=chromium --project=firefox --project=webkit --output=test-results/phase6-final
```

Production checks require explicit opt-in and currently fail closed as described above:

```powershell
$env:RUN_PRODUCTION_INTERACTION_SMOKE='1'
$env:ALLOW_PRODUCTION_TESTS='true'
npm.cmd run test -- tests/interaction-production.spec.ts --project=chromium --output=test-results/phase6-production
```

Run `npm.cmd run lint` in both repositories. Temporary test configuration is isolated from
the live baseline; negative tests must remain local. Generated artifacts live under test-results.

## Changed files

`src/interactionReplay.ts` separates page and network URL comparisons. Its network callers in
`src/discover/exploration.ts` and `src/verifyInteractionElement.ts` use the request comparator.
`tests/interaction-discovery.spec.ts` adds hash regressions and fresh-scan approval persistence.
`tests/interaction-production.spec.ts` adds repeatable opt-in live checks. This document and
`INTERACTION_DISCOVERY.md` record current behavior and limitations.
