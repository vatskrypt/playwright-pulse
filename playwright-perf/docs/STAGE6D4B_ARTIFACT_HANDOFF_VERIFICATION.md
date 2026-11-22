# Stage 6D.4B — Offline Artifact Handoff Verification

## Result

The same bytes produced by the backend enrichment entry point were staged as a publisher page, accepted by the real `publishBatch()` preflight with mocked transport, and loaded by the real Vite `loadMonitorData('/data')` path in Chromium.

No live publisher or Supabase operation was performed.

## Execution sequence

1. A temporary aggregate, analysis artifact, observation, manifest, index, and history file were created.
2. `runEnrichment()` from `scripts/enrichAggregate.ts` produced `pages/p1.json`.
3. The exact bytes were retained and staged under the publisher layout.
4. `publishBatch()` validated the manifest, page identity, and diagnostics, then sent the payload only to a mocked transport.
5. The same page bytes were routed into the existing Vite loader fixture and read by the real `loadMonitorData()` implementation.

## Identity trace

| Field | Value |
|---|---|
| Batch | `b1` |
| Page | `p1` |
| Mode | `public` |
| Browser | `chromium` |
| Profile | `fp` |
| Finding | `f1` |
| Observation | `o1` |
| Culprit | `hero.css` |
| Metric | `LCP` |

The finding remained rank 1 and the evidence reference remained attached to `o1` throughout enrichment, publisher payload construction, and frontend loading.

## Publisher evidence

The publisher test captured the `monitor_snapshots` upsert payload and verified that it contained `f1`. It also compared the staged page bytes with the bytes returned to the browser fixture. Preflight succeeded before either mocked archive/latest call.

To allow the existing validator to resolve the self-contained evidence reference, `publishBatch()` now derives a narrow observation index from the staged diagnostics evidence itself. The derived identity is checked against batch, page, mode, browser, profile, frame, and metric before transport.

## Browser evidence

The dedicated Playwright loader configuration ran both tests:

- `loader-fixture.spec.ts`: **1 passed**
- `artifact-handoff.spec.ts`: **1 passed**

The browser asserted batch `b1` and finding `f1` from the exact enriched page bytes. Supabase requests were intercepted and fulfilled locally before transport; no Supabase server was contacted. No production URL was used.

## Regression checks

- Frontend TypeScript check: passed.
- Frontend Vite production build: passed.
- Existing component fixture: **1 passed**.

Vite emitted existing Node-version/config-loader warnings only. No historical artifacts were modified.

## Negative and remaining coverage

Existing publisher tests continue to cover incomplete manifests, archive failure, and missing page files. The focused handoff test covers the valid identity path. Wrong page/variant/profile, malformed diagnostics, unsupported savings provenance, and duplicate artifact cases remain covered by the backend/publisher contract suites rather than this browser handoff test and should remain part of the release gate.

This verifies the offline artifact handoff, not live publication. ST5-001 is mitigated for the local publisher-to-loader path but remains open for deployment wiring and complete published-diagnostics coverage.
