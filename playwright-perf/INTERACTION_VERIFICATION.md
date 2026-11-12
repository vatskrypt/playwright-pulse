# Phase 4: canonical baseline replay

The config loader normalizes old preconditions into canonical interaction paths. The element
runner sends interaction-dependent baselines, nested-frame paths and canonical expected-state
overrides to `verifyInteractionElement`. Each uses a fresh context with the current storage
state and viewport, loads the same URL, then executes `replayInteractionPath` from discovery.
Static checks retain the existing concurrent runner. Canonical entries must be approved.

Prerequisite failures are blocked rather than mistaken for missing target elements. Results
include each step, match counts, expected/actual state, URL, duration, and error. Required failures
use soft assertions; optional failures remain nonfatal. Each isolated check has an independent
context so failed or hovered menus cannot contaminate the next check. The runner increases its
test timeout to account for sequential setup and assertion budgets.

Raw element-result JSON now includes `interactionResults` for isolated checks, including passes.
Failed checks include screenshot and trace paths under the Playwright test output directory.
Existing result masking still applies. Phase 5 now propagates these fields through dashboard
aggregation and the Pulse UI. Both approval writers preserve canonical discovery paths when
promoting new candidates. See `../playwright-pulse/INTERACTION_UI.md` for usage and validation.

Validated locally with:

```powershell
npm.cmd run lint
npm.cmd run test -- tests/interaction-discovery.spec.ts tests/baseline-schema.spec.ts --project=chromium --output=test-results/phase4
npm.cmd run test -- tests/interaction-discovery.spec.ts --grep verification --project=chromium --output=test-results/phase4-final
```

The combined suite passed 29 tests; the final two targeted checks additionally verified
screenshot/trace artifacts and ambiguity match counts. No live production, authenticated,
Firefox or WebKit verification was executed. Existing legacy code-style selector expressions
remain supported by static checks; canonical interaction checks expect locator selector strings.
