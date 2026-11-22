# Stage 3.5A Privacy and Publication Safety

## Implemented

- Added `src/privacy.ts` with fail-closed export validation for credentials, private payload fields, authenticated visual artifacts, DOM/HTML snapshots, and suspicious private fields. Errors are sanitized before being surfaced.
- Enforced the validator in `scripts/prepareDashboard.ts` for both analysis input and enriched page output, before a prepared dataset can be used for publication.
- Expanded `maskDeep` secret-key removal for request bodies, storage/session state, account identifiers, holdings, balances, and visual/DOM artifacts.
- Runtime request-body capture is now explicitly documented as excluded from persisted evidence (the field remains null for compatibility).
- Added synthetic privacy regression tests in `tests/unit/privacy.spec.ts`.

## Pipeline observations

Raw runtime metadata enters through `src/collectors/runtime.ts`; result writers in `src/results.ts` apply `maskDeep`. Accessibility and element writers also mask persisted payloads. Failure screenshots are created by `src/elementCheck.ts` and references can reach aggregate output, so authenticated export validation now rejects those references. `prepareDashboard.ts` remains gated by `assertPublishable()` and now requires privacy validation as an additional condition. Access-check results remain in their separate `results/access-check` tree and are not consumed as performance results.

## Verification

Run from a normal Windows PowerShell session (the managed shell cannot execute Node under `C:\files` because of `EPERM: lstat 'C:\files'`):

```powershell
Set-Location 'C:\files\apps\vestmind-testing-dash\playwright-perf'
npm.cmd test -- tests/unit/privacy.spec.ts
npm.cmd run lint
```

No production navigation, authenticated browser session, Supabase operation, deployment, CI change, or historical artifact modification occurred. Tests were not claimed as passed from the managed environment.

## Remaining risks

CI artifact retention policy and any external uploader must still be reviewed in the next CI-safety stage. This checkpoint does not alter workflows or delete existing private artifacts.
