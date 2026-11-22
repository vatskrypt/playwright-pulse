# Stage 6E.3B.6 — Savings integrity correction

For the real VestFolio public Chromium dataset, the backend contains 19 low-confidence `needs-investigation` findings and no quantified savings. The legacy Page Detail Top 5 was still rendered from `buildFixesForPage()` and displayed heuristic ranges such as `177–273 ms · Upper bound`, plus speculative fix language.

Page Detail now uses the backend-normalized diagnostics panel as the authoritative recommendation surface whenever diagnostics exist. Legacy Top 5 and “More suggestions” are suppressed for those pages, so investigation-only findings cannot be presented as actionable recommendations. Metrics-only historical datasets retain the legacy surface for compatibility, but are clearly outside backend diagnostics mode.

The opportunity headline and copied prompts already require explicit savings provenance; unsupported values render as `Potential improvement, not quantified.` or `Not quantified`. Raw timing observations and evidence references remain available in the technical data view.

No collection, publishing, historical artifact, or production data was changed. Full browser/typecheck execution remains subject to the managed shell’s existing `EPERM` restriction on `C:\files`.
