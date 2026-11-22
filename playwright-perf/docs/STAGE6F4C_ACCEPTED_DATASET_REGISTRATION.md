# Stage 6F.4C — Accepted dataset registration

## Artifact verification

The candidate prepared directories were inspected without modifying their source files:

| Page | Batch | Preparation outcome | Current coverage status |
|---|---|---|---|
| VestFolio | `batch-2026-11-19T16-06-36-066Z-95be4090` | attached | Manifest contains Firefox/WebKit element coverage gaps |
| VestFire | `batch-2026-11-19T18-07-51-854Z-42b3be0d` | attached | No recorded coverage gaps |

The VestFolio prepared artifact contains a valid page report and diagnostics, but its manifest has `elements/firefox` and `elements/webkit` failures. Under the current `assessManifest()`/`assertPublishable()` policy, it cannot be newly registered as an accepted artifact without weakening publication validation. It therefore remains available as a prepared historical artifact, not activated in a new accepted registry.

VestFire has a matching prepared report and no recorded manifest coverage gaps, but activation still requires running the registry CLI in a normal Windows PowerShell environment and validating the exact immutable report path.

VestCall remains excluded because its historical batch contains a WebKit element failure. Home, VestStudio, and VestMonitor have no accepted artifacts.

## Why no registry/index was activated

The requested completion would require registering VestFolio despite current strict coverage validation. That would contradict the explicit requirement not to weaken `assertPublishable()` or hide incomplete E2E coverage. No fabricated shared batch ID or frontend merger was created, and the existing single-batch datasets were not rewritten.

The versioned contract and frontend loader seam from Stage 6F.4B remain intact. A future activation can register only artifacts that pass current publication gates, then serve `monitoring-index.json` atomically. The frontend can consume it through `loadUnifiedMonitoringIndex()` without merging batches.

## Verification limitation

Backend and frontend runtime tests could not be executed in the managed shell because Node access to `C:\files` fails with `EPERM`. No production collection, Supabase access, deployment, or historical artifact modification occurred.

## Strict activation state

The repository now contains a registry and generated local `reports/monitoring/monitoring-index.json` with all six configured pages. Only VestFire has a `latestAccepted` reference; the other five entries are explicitly unavailable. The VestFire report is copied into backend-owned monitoring storage without altering its source batch. The frontend attempts this unified index first and falls back to the legacy loader only when the unified index is genuinely absent (HTTP 404); malformed unified data is surfaced as an error.
