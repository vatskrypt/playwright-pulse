# Stage 6D.2E CLI Enrichment Integration

## Offline execution order

`run-manifest.json` validation remains first; an explicit enrichment entry point then reads a selected aggregate file and a selected analysis artifact, requires explicit batch/page/mode/browser/profile arguments, validates observations, and writes a separate enriched page file. The output can then be passed to the existing publisher preflight without transport credentials.

## Entry point

`scripts/enrichAggregate.ts` exports `runEnrichment()` and supports CLI invocation:

```text
npx tsx scripts/enrichAggregate.ts <aggregate> <analysis> <output> <batchId> <pageId> <public|auth> <browser> [profileFingerprint]
```

No newest-file or modification-time selection is used.

## Identity and outcomes

The entry point delegates to `enrichAggregateFromAnalysis()` and the hardened diagnostics validator. Matching batch/page/mode/browser/profile and observation context produces `attached`; missing artifacts produce `missing`; malformed or cross-context artifacts produce `invalid`. Original aggregate metrics are copied unchanged.

## Verification

- CLI enrichment integration test: **1 passed**.
- Enrichment, diagnostics contract, and aggregate adapter tests: **9 passed**.
- Combined offline tests: **10 passed**.
- The generated enriched page file contained the validated finding and preserved the original LCP metric.

No historical files were rewritten, no Supabase or live publisher operation was invoked, and no production interaction occurred. Publisher preflight remains separately tested with mocked transport; full CLI-to-publisher orchestration remains a future tightening step.
