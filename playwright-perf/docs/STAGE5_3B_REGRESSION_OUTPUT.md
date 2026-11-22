# Stage 5.3B regression output contract

Every newly serialized current-batch `fixes.json` now contains `regressions`.

- Without `PULSE_ACCEPTED_HISTORY_ROOT`, the value is `{ "status": "unavailable", "reason": "accepted history not configured" }`.
- With a configured history root but no exact compatible baseline or identity context, the value is an unavailable object explaining that comparison is unavailable.
- With an exact compatible accepted baseline, the value is an array containing the existing `RegressionComparison` classification, including `no-compatible-baseline` or `insufficient-evidence` when applicable.

No baseline values are fabricated, and accepted history remains read-only. Existing report fields and consumers are unchanged; the field is additive.
