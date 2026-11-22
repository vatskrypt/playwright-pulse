# Stage 3A — attribution audit

This checkpoint audits the existing evidence and analysis pipeline. No collectors, dashboard code, production controls, or result files were changed.

## Capability matrix

| Evidence | Current status | Source | Important limitation |
|---|---|---|---|
| Page LCP value | Collected and usable | `src/collectors/webVitals.ts`, evidence collectors | Parent-document metric only |
| LCP element/selector | Collected but incomplete | `src/collectors/evidence/vitalsAttribution.ts` | Depends on browser attribution support; must remain null when unavailable |
| LCP timing breakdown | Collected and usable where supported | vitals attribution evidence | Not proof that one resource caused the full LCP |
| INP/Event Timing | Collected but incomplete | `src/collectors/interactionEvents.ts`, `src/interactions.ts` | Scripted interactions only; unsupported browsers produce explicit missing state |
| Interaction target | Collected and usable for observed events | interaction event observer | Must be linked to the configured interaction and frame |
| LoAF/script attribution | Collected but incomplete | `src/collectors/evidence/loaf.ts` | Temporal overlap is not causation; source may be absent |
| CLS sources | Collected and usable where supported | `src/collectors/evidence/vitalsAttribution.ts` | Shifted node is not automatically the original cause |
| Navigation timing | Collected and usable | `src/collectors/navigationTiming.ts` | Server processing is not known without Server-Timing |
| Network/resource timings | Collected and usable | `src/collectors/network.ts`, evidence resources | Wait time must be split into queue/connection/server/download carefully |
| Server-Timing | Collected when response exposes it | navigation/resource evidence | Missing backend instrumentation remains explicit |
| Render-blocking CSS | Collected but incomplete | evidence resources/CSS coverage | Idle CSS coverage does not prove first-paint unused CSS |
| CSS used/unused bytes | Collected but incomplete | evidence CSS coverage | Measurement window and frame support must be retained |
| DOM size/depth | Collected and usable | DOM evidence | Large DOM is diagnostic, not proof of a bottleneck without timing correlation |
| Fonts/images | Collected but incomplete | fonts/resources evidence | Missing dimensions/criticality require supporting evidence |
| Frame identity | Collected and usable for inventory; metrics partial | `src/frameEvidence.ts` | Child runtime and some Web Vitals remain unsupported |
| Batch/profile identity | Collected and usable | results, manifests, fingerprints | Must be checked before analysis |

## Existing analysis audit

`src/analysis/aggregate.ts` already derives page-level medians, P25/P75, culprit frequencies, LCP/INP/CLS sources, CSS, documents, hosts, DOM, fonts, and payload signals. `src/analysis/buildFixes.ts` already generates deterministic categories and ranks top fixes. `src/analysis/verify.ts` provides replay comparison support.

The following gaps require attention in later checkpoints:

1. Findings need stable evidence references containing batch, run, variant, browser, profile, and frame identity.
2. Existing `Fix.saving` includes estimate/upper-bound paths. Stage 3 must not present these as measured savings; use unavailable/observed-cost semantics while preserving compatibility.
3. Attribution must distinguish direct observation from hypothesis. LoAF overlap must not be phrased as proven script causation.
4. Frame-level evidence is not yet consistently propagated into every finding.
5. Failed, skipped, unsupported, and insufficient samples must be excluded from culprit findings rather than treated as zeros.
6. Deduplication and deterministic ranking need focused tests for normalized culprit identity and confidence precedence.
7. Existing fix text should be audited for generic placeholders, hard-coded numbers, and causal language unsupported by evidence.

## Minimal implementation plan

- 3B: add pure attribution normalization helpers only where existing evidence lacks stable identity or traceability; add fixture tests for unavailable evidence and frame separation.
- 3C: extend the existing `Fix` builder, preserving schema compatibility, to emit observed costs, evidence references, confidence basis, and explicit investigation status without speculative savings.
- 3D: validate historical result compatibility, profile/batch filtering, duplicate removal, deterministic ranking, and recommendation wording; add a DevTools comparison guide.

## Evidence boundary

Stage 3 may begin offline using valid current-batch artifacts and synthetic fixtures. No new production interaction or upload is required. A missing or unsupported attribution must remain explicitly unavailable; it must not be replaced with a generic element, invented script, or estimated milliseconds.

## Deferred issues

The existing backlog remains authoritative for unresolved frame runtime evidence, VestFolio interaction coverage, VestMonitor one-shot status, insufficient samples, and teardown timing. This audit does not reopen or silently resolve those issues.
