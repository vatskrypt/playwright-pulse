# Stage 5.3A — Independent Accepted History

Added `src/acceptedHistory.ts`, a versioned local accepted-history registry.

Each history file is keyed by a deterministic serialization of page, mode, browser, profile fingerprint, throttling configuration and cache mode. Entries retain accepted batch ID, acceptance timestamp, artifact reference, aggregate schema version, metric/unit, observation scope and privacy classification.

`promoteAcceptedHistory()` validates the entry, requires a passed `RunManifest`/`assessManifest()` result, verifies the artifact stays inside the configured artifact root, handles identical duplicates idempotently, rejects conflicting duplicates, and commits via temporary-file write plus rename. A failed validation or promotion leaves the existing file untouched. Cross-process locking and multi-file transactions are not claimed; each identity key is independently atomic.

`getPreviousAcceptedHistory()` is read-only, exact-key only, excludes the current batch, and returns null rather than falling back to legacy or incompatible records.

Tests: `tests/unit/acceptedHistory.spec.ts` covers independent keys, compatible retrieval, failed-batch rejection, conflicting duplicates, and preservation of prior history.

Run in ordinary PowerShell:

```powershell
Set-Location 'C:\files\apps\vestmind-testing-dash\playwright-perf'
npm.cmd test -- tests/unit/acceptedHistory.spec.ts tests/unit/regressionComparison.spec.ts tests/unit/aggregationIdentity.spec.ts tests/unit/batchIntegrity.spec.ts tests/unit/privacy.spec.ts
npm.cmd run lint
```

No legacy history, accepted artifacts, MonitoringIndex, frontend, production collection, authentication, publication, or deployment was modified. Stage 5.3B remains responsible for wiring this registry into regression serialization.
