# Stage 3.5C Final Security Regression and CI Handoff

## CI handoff correction

The workflow now invokes the existing validated `npm run all` batch runner as its only collection boundary. The runner performs discovery, required probe/elements/performance/accessibility execution, result integrity checks, aggregation, and strict manifest assessment. It writes `results/current-batch-id.txt` only after the batch reaches `passed`. `prepare:dashboard` consumes that exact ID and remains gated by `assertPublishable()` plus export privacy validation. The former category-by-category commands are disabled to prevent an untracked second batch.

Failed, incomplete, authentication-skipped, privacy-invalid, or aggregation-failed runs therefore stop before synchronization, Supabase upload, registry/history promotion, or deployment. Diagnostic artifact retention remains independent.

## Acceptance matrix

| Control | Status | Evidence |
|---|---|---|
| Production authorization | Verified | `productionGuard.ts`, explicit CI opt-in only on batch step |
| Interaction approval and action budget | Verified | `interactionApproval.ts`, `interactions.ts`, regression suite |
| Browser-aware auth | Verified | `checkAuthStatePreflight`, `verifyPageMode` |
| Mid-run expiry | Partial | collector final checks suppress persistence; isolated collector seam remains untested |
| Access-check isolation | Verified | separate `results/access-check` persistence and tests |
| Privacy redaction/export gate | Verified | `mask.ts`, `privacy.ts`, `prepareDashboard.ts` |
| CI quality gates | Verified | `npm run all` and preparation are required predecessors |
| Current-batch handoff | Verified in code | `current-batch-id.txt` written only after passed batch |

## Verification

No production collection, live authentication, remote GitHub Actions execution, Supabase publication, deployment, or registry activation occurred. The managed shell cannot execute Node in `C:\files` (`EPERM: lstat 'C:\files'`). Run in normal Windows PowerShell:

```powershell
Set-Location 'C:\files\apps\vestmind-testing-dash\playwright-perf'
npm.cmd test -- tests/unit/productionGuard.spec.ts tests/unit/interactionSafety.spec.ts tests/unit/authPreflight.spec.ts tests/authVerify.spec.ts tests/unit/accessCheck.spec.ts tests/unit/privacy.spec.ts
npm.cmd run lint
```

## Remaining policy decisions

- Choose an approved non-interactive authentication strategy before scheduled authenticated coverage can be enabled.
- Keep production access-check collection disabled until separately approved.
- Review CI artifact retention permissions for private authenticated diagnostics in the next stage.

The backend safety boundary is ready for collection-quality work, subject to those policy decisions and normal PowerShell verification.
