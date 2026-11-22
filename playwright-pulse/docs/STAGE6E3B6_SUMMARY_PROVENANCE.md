# Stage 6E.3B.6 — Dashboard summary provenance

The Overview previously used `rankPagesForOverview()` and legacy `fixCount`/`estimatedSavingMs` values for its homepage headline and page cards. That produced claims such as “Vestmind has 1 fix to make” and “up to ~383 ms faster” even when backend diagnostics contained only investigation findings.

Overview now detects backend diagnostics per loaded page and reports the authoritative summary: measured-page count, validated actionable-fix count, and investigation-finding count. Legacy action cards and heuristic savings text are suppressed whenever diagnostics are present. Unmeasured configured pages remain unavailable; configured projects are not presented as measured browser profiles.

Historical metrics-only datasets retain the legacy summary path for compatibility and should be treated as unvalidated recommendations.

For the selected VestFolio batch, the expected summary is one of six configured pages measured, zero validated actionable fixes, 19 investigation findings, and no quantified savings.
