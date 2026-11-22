# Playwright Pulse issue backlog

This backlog documents unresolved work. It never grants execution permission; approval records, authentication, batch integrity, and publishing gates remain authoritative.

| ID | Priority | Status | Issue | Blocks |
|---|---|---|---|---|
| PP-001 | P1 | blocked | Historical VestMonitor one-shot outcome is unknown; the current durable runner is now available but has not been rerun. | Monitor validation |
| PP-002 | P1 | blocked | VestFolio/auth lacks a specific Health Scores assertion. | Folio/auth measurement |
| PP-003 | P1 | blocked | VestStudio target/frame association is unresolved. | Studio approval |
| PP-004 | P2 | blocked | VestFolio/public lacks a safe in-page interaction. | Folio public INP |
| PP-005 | P2 | deferred | Default performance omits three configured authenticated variants. | Variant coverage |
| PP-006 | P2 | open | Child-frame runtime evidence is incomplete. | Frame attribution |
| PP-007 | P3 | open | Teardown lifecycle timing is not persisted. | None |

Details are in [`config/known-issues.json`](../config/known-issues.json).

## Maintenance

Search IDs and titles before adding issues. Record observed and expected behavior, evidence paths, impact, proposed investigation, blockers, and resolution criteria. Use `blocked` for safety or external prerequisites, `deferred` for intentionally postponed work, and `in-progress` only during an active focused change. Do not close an issue because a test was skipped or a problem was not reproduced once. Resolve only after its criteria are verified; reopen when new evidence warrants it. Never copy credentials or sensitive authenticated content.

When a non-critical issue cannot be resolved through a focused investigation and reasonable implementation attempt, record it here and continue independent work. Do not repeatedly rewrite components without new evidence, disable tests, weaken assertions, bypass approvals, or invent measurements. Deferred safety blockers remain enforced.

Offline collectors, aggregation, publishing-gate tests, deterministic fixtures, and unrelated browser/profile regressions can proceed independently.
# ST3-001 — Historical result compatibility breaks offline analysis

- Category: infrastructure; Priority: P1; Status: in-progress
- Affected component: `scripts/analyze.ts`, `src/analysis/aggregate.ts`
- Observed: historical directories contain manifests, probe/accessibility/element artifacts, and incomplete JSON without `metrics`; passing these directly to aggregation caused `undefined.webVitals`.
- Expected: validate performance-run shape before aggregation, preserve missing metrics as unavailable, and report excluded files without altering originals.
- Evidence: `results/batches/*`, `analysis-exclusions.json` generated beside each batch.
- Why it matters: analysis must not crash or turn incomplete measurements into actionable findings.
- Resolution: `npm run analyze` completes on supported runs; exclusions identify the exact file and reason; fixtures cover legacy, incomplete, malformed, and valid results.
- Validation (2026-11-19): recursive discovery processed 360 JSON files, accepted 104 performance runs, excluded 256 artifacts, and wrote 17 `fixes.json` files. The issue remains in-progress because dedicated fixture tests are still outstanding.

