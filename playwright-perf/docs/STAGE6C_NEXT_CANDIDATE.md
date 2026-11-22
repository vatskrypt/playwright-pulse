# Stage 6C: Next Evidence-Backed Candidate

## Candidate comparison

| Page/variant | Context and evidence | Classification | Dependency |
|---|---|---|---|
| VestMind Home/public | Throttled Chromium batch `batch-2026-11-18T19-06-20-682Z-557ff882`; FCP 1,292 ms, LCP 1,348 ms, INP 256 ms; CSS coverage identifies blocking `primary-menu.css` and `landing.css`. | Blocked by source access | VestMind application repository |
| VestCall/public | Compatible Chromium artifacts exist, but no backend-authoritative exact culprit was available in the inspected output. | Blocked by attribution | More validated observation evidence |
| VestFolio/public | Compatible artifacts exist; no approved safe interaction and no exact actionable culprit in the inspected backend output. | Blocked by attribution/authorization | Safe interaction and source evidence |
| VestFire/public | Compatible Chromium artifact exists, but no exact backend-authoritative culprit was available for a low-risk source change. | Blocked by attribution | More validated observation evidence |
| VestStudio/auth, VestMonitor/auth | Authenticated measurements exist in older directories, but the current reviewed batch does not provide a source-backed actionable finding suitable for implementation. | Blocked by source access/attribution | Application source and current compatible finding |

Legacy frontend `fixes.json` entries were not used for prioritization where they lacked resolvable evidence or experiment-backed savings.

## Selected next investigation

Continue investigating the VestMind Home CSS finding using existing artifacts only. This is the strongest available candidate because it names two exact blocking resources and provides CSS coverage plus FCP/LCP measurements. It is not implementation-ready: the source repository is missing and the run contains one stored sample, so variability and achievable savings are unknown.

## What the evidence proves

- The selected run belongs to the valid performance batch and throttled Chromium reference profile.
- `primary-menu.css` is 70,925 bytes with 5,292 bytes used in the measured state and is render-blocking.
- `landing.css` is 130,742 bytes with 83,372 bytes used and is render-blocking.
- FCP and LCP were measured at 1,292 ms and 1,348 ms respectively.

## What remains uncertain

Coverage does not prove unused rules are dead; menu-open, responsive, authenticated, and interaction states may not have been exercised. No source declarations, imports, or loading order can be inspected. No savings estimate is assigned.

## Safe next steps

1. Obtain authorized VestMind application source and trace both asset URLs to imports and navigation components.
2. Use existing CSS coverage and DOM/resource evidence to identify critical versus state-dependent rules.
3. Collect additional read-only evidence only if needed; do not expand production interactions.
4. After source review, design one local or authorized staging intervention and compare it with repeated throttled Chromium measurements.

The CSS blocker is tracked as `ST6-001` in `config/known-issues.json`. No production code, Supabase data, or dashboard data was changed.
