# Stage 6.2C — Six-page visibility and profile selection

Implemented the smallest UI integration over the Stage 6.2B dataset contract.

- All configured pages continue to come from the loaded dataset/product configuration, including unavailable pages.
- `acceptedReports` is authoritative when present for the selected page, mode and browser.
- A compact performance-profile selector appears when multiple accepted profiles exist.
- Page Detail receives the exact selected accepted report projection; no page-only fallback is used when a matching accepted report exists.
- Profile identity is preserved in the URL (`profile=`) and remains separate from browser identity.
- Legacy datasets continue using their existing page/browser projection.

Verification:

- Frontend TypeScript: passed.
- Frontend production build: passed (existing Node/Vite compatibility and import-resolution warnings only).
- Stage 6.2B loader tests and artifact-handoff test remain passing.

Browser-level six-page profile switching against a full synthetic dashboard dataset remains the next focused regression; no production or authenticated browser activity was performed.
