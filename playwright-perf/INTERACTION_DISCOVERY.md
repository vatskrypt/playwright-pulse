# Interaction discovery (Phase 3)

Run from playwright-perf:

```powershell
npm.cmd run discover -- --page vest-call --mode public --explore --allow-prod
```

Production guard authorization still applies. No production scan was used for implementation
validation. `--explore` opts into bounded exploration; existing passive/watch CLI modes remain
available and now enforce a URL boundary. Pulse's ordinary discovery runner passes this flag;
manual watch remains separate.

The existing JSON/Markdown report paths are reused. The top-level `elements` inventory includes
hidden controls in exploration mode. It carries the Phase 2 metadata and `interactionDiscovery`
contains attempted paths, step diagnostics and whether the exploration budget was exhausted.
No candidate is promoted into config/pages.json by discovery.

Automatic actions: hover on popup/expanded controls (including links, without clicking them),
focus on non-password/file inputs, scroll to offscreen controls, and clicks on summaries or
non-submit reveal buttons with observed aria-controls targets and native popover triggers.
Buttons outside forms can be explored without an explicit type attribute. Destructive labels are excluded.
Generic clicks and typing require explicit `exploration.approvedPaths` supplied by the caller;
there is no blanket click-all mode. The CLI does not accept arbitrary approved scripts.

Defaults: 12 branches, depth 3, 1200ms condition waits. Hard caps: 30 branches, depth 5, 5000ms
per condition. Every branch opens a fresh context using an in-memory storage-state snapshot,
loads only the original page, and replays the full branch. Contexts always close afterward.
No storage state is written to reports. Service workers are disabled in isolated branches.
Stop signals preserve inventory and stop between branches. Automatic exploration and manual
watch cannot be combined, since manual actions would invalidate the assumed initial state.

`interactionReplay.ts` is the shared locator executor used by discovery and verification.
It checks unique matches and records each step's result. Discovery validates selectors against
the actual observed DOM node, preferring role/name, test ID and stable ID candidates.
The preferred validated selector is recorded explicitly. Snapshot DOM addresses establish node
identity during validation. Stable IDs exclude inferred geometric region; unique semantic
identity is used when IDs are absent. Ambiguous structural identity fallbacks are flagged for
review after DOM reordering. Playwright visibility checks handle closed details content.

The guard blocks document/frame navigation requests outside the boundary, window.open,
disallowed history changes, and non-GET/HEAD/OPTIONS requests. It detects URL changes throughout
observation and rejects invalid branches. Inline newly inserted about:srcdoc/blank frames are
observable; existing frames cannot navigate to other documents. Query/hash exceptions must be
explicitly configured. GET endpoints with server-side effects cannot be identified generically;
conservative control selection remains necessary. Auth pages requiring POST requests to render
may not support exploration under this strict read-only policy.

Limitations: bounded discovery is not exhaustive. Very short-lived elements, controls without
semantic reveal markup, and elements beyond the depth/branch/timeout budget may remain without
a validated path. Those candidates remain unapproved in the inventory. Approval persistence,
verification adoption and the Pulse interaction UI were integrated in Phases 4 and 5.
Frame/modal snapshot sections remain observation snapshots; use top-level elements for the
accumulated interaction inventory. Paths recorded during exploration do not reconstruct manual
watch-session actions.

Validation commands:

```powershell
npm.cmd run lint
npm.cmd run test -- tests/interaction-discovery.spec.ts tests/discovery.spec.ts tests/discovery-location.spec.ts --project=chromium --output=test-results/phase3-discovery
```

Local HTTP fixtures exercise hover-only visibility, nested menus/dialogs, delay, scrolling,
frame-scoped typing, hidden inventory, repeated IDs, ambiguity/missing triggers, blocked
document/history/popup/frame navigation, blocked writes, and URL-policy exceptions. Additional
fixtures cover native details/popovers/tabs, semantic identity after DOM reorder, stop signals,
and the real tsx CLI writing reports in a temporary directory.
