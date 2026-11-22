# Stage 6.P2A Immutable Artifacts and Registry Validation

Implemented offline-only safeguards in the backend. No registry activation, synchronization, publication, production navigation, or historical artifact modification occurred.

## Changes

- Added `src/immutableArtifacts.ts` with content-addressed report paths under `pages/<page>/<mode>/<browser>/<profile>/<batch>-<sha256>.json`.
- Repeated writes of identical bytes are idempotent.
- A tampered or conflicting existing immutable path is rejected; writes use a temporary file and rename.
- `src/monitoringIndex.ts` now canonicalizes accepted report paths, rejects absolute/URL/traversal/directory references, detects symlink escapes, parses JSON, and validates optional V1 mode/profile plus V2 throttling/cache identity when those fields are authoritative.
- Existing V1 references remain readable when legacy fields are absent; they are not upgraded into stronger verified identity by inference.

## Tests

- `npx.cmd tsx --test tests/unit/immutableArtifacts.spec.ts`: 2 passed.
- `npm.cmd test -- tests/unit/monitoringIndex.spec.ts tests/unit/buildMonitoringIndex.spec.ts`: 35 passed.
- `npm.cmd test -- tests/unit/batchIntegrity.spec.ts tests/unit/privacy.spec.ts`: 60 passed.
- `npm.cmd --prefix "C:\files\apps\vestmind-testing-dash\playwright-perf" run lint`: passed.

The first attempt to run Playwright suites through `tsx --test` was intentionally corrected: those files use Playwright Test and must run through `npm test`; the native node:test command is appropriate only for `immutableArtifacts.spec.ts`.

## Remaining Stage 6.P2B work

Multi-file atomic publication, remote database recovery, and registry activation changes remain intentionally out of scope.
