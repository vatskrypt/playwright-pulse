# Prompt 3.4R Safety and Authentication Regression Hardening

## Scope

Offline-only hardening of execution-boundary safeguards. No production navigation, live authentication, publication, or historical artifact changes were performed.

## Changes

- `src/interactions.ts`: production interaction counts now persist per Playwright `Page` in a `WeakMap`, so repeated helper calls cannot reset the 20-action budget. Approved read-only interactions now observe non-GET requests, popups, and unexpected navigation and block when any occurs.
- `tests/unit/interactionSafety.spec.ts`: added repeated-call action-limit and read-only navigation regression coverage.

Existing production URL guards, exact approval matching, browser-specific authentication preflight, and final authenticated verification remain unchanged. Performance, accessibility, and element collectors already skip normal persistence when their final authentication verification fails and annotate the run with `auth-expired-during-run`.

## Verification

The managed execution environment cannot start Node/npm in `C:\files` (`EPERM: lstat 'C:\files'`). Run the following in a normal Windows PowerShell session:

```powershell
Set-Location 'C:\files\apps\vestmind-testing-dash\playwright-perf'
npm.cmd test -- tests/unit/productionGuard.spec.ts tests/unit/interactionSafety.spec.ts tests/unit/authPreflight.spec.ts tests/authVerify.spec.ts
npm.cmd run lint
```

No passing result is claimed here because those commands were not executable in the managed shell.

## Remaining limitation

The current collectors' final-auth-expiry behavior is covered by their execution branches, but a fully isolated collector-level persistence test would require injecting a controllable `verifyPageMode` seam. That was not introduced in this focused checkpoint.
