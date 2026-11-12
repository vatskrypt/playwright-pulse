# Interaction-aware baseline contract (Phase 2)

`src/interactionSchema.ts` is the browser-independent wire contract shared by baseline
and discovery types. `elementSchemaVersion: 1` versions this additive element contract;
it is separate from the existing public/auth page layout and dashboard report version.
No dashboard report format changes in this phase.

Existing `name`, `selector`, `check`, optional/text flags, timeout, region, container,
frame, preconditions and shared group fields remain intact. Normalization adds:

- A persisted `id`, `pageId`, and `mode`.
- `interactionPath`: hover, click, focus, fill, scrollIntoView, or state-based waitFor.
- Outer-to-inner frame selector paths on both targets and individual steps.
- `expectedState`, `initialVisibility`, `discoveryState`, and `approvalStatus`.
- Selector candidates, path-validation status, and review reasons.
- A strict URL policy: same origin and pathname; query keys and hash changes require
  explicit configuration. Defining the policy does not enforce it yet.

## Identity and compatibility

Legacy identities are seeded from page, mode, frame, container and selector, never row
position or display name. Persist the generated ID before editing selectors; subsequent
edits retain the ID. This is a migration identity, not a claim that matching newly scanned
elements across selector changes is solved. Discovery reconciliation comes later.

Membership in the old baseline means approved. Migration does not promote discovery
candidates, infer visible state, or claim successful replay. Paths begin as not-validated;
initial visibility is unknown. Existing click triggers retain their historical click
meaning. Legacy fields remain available to the current verifier.

The config loader normalizes legacy data in memory without writing files. It rejects
unknown versions, conflicting legacy/canonical paths or expected states, duplicate IDs,
and unapproved entries. Phase 4 integrates canonical-only paths, frame chains and expected-state
overrides through isolated shared replay. See INTERACTION_VERIFICATION.md for that integration.

## Migration

Run from playwright-perf:

```powershell
npm.cmd run migrate:interactions
npm.cmd run migrate:interactions -- --output config/pages.interactions.review.json
```

The first command validates and previews in memory. The second exclusively creates a new
file; it refuses any existing output, including config/pages.json. Review the diff before
replacing the live file, keeping the original as a backup. Repeated normalization is
idempotent. Unknown fields and disabled/empty variants are preserved; no variants are added.

Validation:

```powershell
npm.cmd run test -- tests/baseline-schema.spec.ts tests/config.spec.ts tests/modes.spec.ts --project=chromium --output=test-results/phase2-schema
npm.cmd run lint
```

These are contract/config tests using local temporary files, not browser behavior tests.
They cover legacy conversion, round trips, stable IDs, frame/mode separation, preservation,
malformed steps, URL policy restrictions, conflicting metadata, and duplicate rejection.
Replay, safety enforcement, approval persistence wiring, report propagation, and Pulse UI
remain subsequent-phase work. Existing approval writers must carry persisted IDs and paths
before discovery-driven edits can reliably preserve them.
