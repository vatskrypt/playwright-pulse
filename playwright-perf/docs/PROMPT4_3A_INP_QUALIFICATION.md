# Prompt 4.3A INP Qualification

## Contract

The collector's `webVitals.inp` remains the web-vitals library's INP estimate, not an individual interaction duration. Individual configured actions are retained in `interactionResults`; their Event Timing durations are evidence for qualification and attribution, not a replacement for the INP metric.

## Changes

- Production interactions now create bounded document-relative performance marks and query the Event Timing evidence window.
- An approved action is eligible as successful interaction evidence only after approval, readiness, action execution, expected-state validation, and a matching Event Timing entry.
- Missing Event Timing evidence produces `outcome: no-event-recorded` with reason `event-timing-not-observed`; it cannot satisfy successful interaction coverage or create measured INP.
- The existing production action limit, popup/navigation/non-GET protections, and approval identity checks remain active.
- Local fixture interactions retain legacy behavior so existing offline UI tests do not require browser Event Timing support.

## Safety and limitations

No new production approvals were added. Configured interactions remain legacy configuration entries and are not automatically approved. No login, upload, trading, chat submission, portfolio mutation or unverified navigation is enabled. Event Timing interaction identifiers are collected by the existing observer, but the current result contract does not yet persist a first-class interactionId; exact identifier correlation remains a follow-up improvement.

## Verification

No production navigation, live authentication, publication, deployment or historical artifact modification occurred. Run in normal Windows PowerShell (managed shell has `EPERM: lstat 'C:\files'`):

```powershell
Set-Location 'C:\files\apps\vestmind-testing-dash\playwright-perf'
npm.cmd test -- tests/unit/interactionSafety.spec.ts tests/webVitals.spec.ts
npm.cmd run lint
```

Iframe Web Vitals, sampling and outlier policy remain deferred.
