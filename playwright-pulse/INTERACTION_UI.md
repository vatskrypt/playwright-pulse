# Phase 5: interaction discovery and verification UI

DOM Discovery displays expandable interaction paths alongside wrapping candidate selectors.
Checkbox, row-number and frame columns leave more room for selector content. Copy Selector
copies the full selector. Test Interaction previews the saved candidate path through the local
runner without approving it or changing the baseline. Approval preserves canonical identity,
frame scope, expected state, URL policy and interaction steps in the selected public/auth variant.

Baseline verification displays Passed, Failed, Blocked or Not Run, with prerequisite steps,
expected/actual state, match count, duration and failure diagnostics. Screenshots are published
with dashboard artifacts. Trace archives remain local and download through the local runner;
they are not uploaded to public dashboard storage.

The shared InteractionDetails component serves discovery and baseline views. Dashboard schema
version 2 carries canonical metadata and interaction results; the loader still accepts version 1.
The preview endpoint uses the existing authorization gate and launches the shared replay CLI.
No dependencies were added.

Key files: `src/components/InteractionDetails.tsx`, `DiscoveryViewer.tsx`,
`BaselineElementsModal.tsx`, `vite-test-runner-plugin.ts`, the monitor contract/data loaders,
and Perf's `scripts/testInteraction.ts`, `scripts/aggregate.ts`, `src/interactionArtifacts.ts`
and `src/discover/approval.ts`.

## Validation

Run `npm.cmd run lint` in each project and `npm.cmd run build` in Pulse. All passed.
The build reports existing Node 22.11 compatibility and bundle-size warnings.

With Pulse running on local port 3005, run from Perf:

```powershell
$env:PULSE_TEST_URL='http://127.0.0.1:3005'
npm.cmd run test -- tests/pulse-interaction-ui.spec.ts tests/interaction-report.spec.ts --project=chromium --output=test-results/phase5-completion
npm.cmd run test -- tests/interaction-discovery.spec.ts --grep 'discovery approval' --project=chromium --output=test-results/phase5-approval
```

The four UI/report checks passed, covering wrapping at 390, 768, 1280, 1440 and 1920 pixels,
preview state, approval payload metadata, blocked prerequisites, diagnostic links, schema v2
aggregation and rejection of artifacts outside test results. The approval/CLI integration
check also passed with temporary configuration and local HTTP fixtures; it verifies that
preview leaves the baseline unchanged and approval preserves the other mode.

UI tests mock API responses; the separate integration test exercises actual approval and
preview CLI execution. Live authenticated/production checks and Firefox/WebKit validation
remain Phase 6 work. No production baseline migration, deployment or upload was performed.
