# Stage 6F.2 — Existing VestCall batch preparation

## Artifact audit

Batch `batch-2026-11-19T17-37-58-080Z-0322e5c6` contains four selected performance records, all for `vest-call` at `https://vestmind.in/stock-intel`, public mode:

| Browser | Profile | Run |
|---|---|---:|
| Chromium | `9583d97783bdbc57` | 1 |
| Chromium unthrottled | `a24cfbf33fa07e69` | 1 |
| Firefox | `0a488574c0733f15` | 1 |
| WebKit | `d51dcd50a4e49e8e` | 1 |

No selected performance record belongs to another page. The original manifest reports one WebKit element failure (`elements/webkit: passed 0/1, failed 1`) as a coverage gap. Its historical `state: passed` is retained as an artifact fact, but it must not be interpreted as complete E2E coverage; the corrected status logic now classifies coverage gaps as incomplete for new runs.

## Preparation status

The original artifacts were inspected read-only. Aggregation, analysis, preparation, synchronization, and browser acceptance could not be executed in this managed shell because Node/npm cannot access the workspace path (`EPERM` on `C:\files`). No source artifact or VestFolio dashboard data was changed.

The batch is therefore not claimed as locally prepared or displayed. The exact blocker is operational, not an integrity bypass.

## Safe continuation

From a normal Windows PowerShell session, use isolated output paths and the explicit batch ID. First generate a batch-scoped aggregate and analysis, then invoke `prepareDashboard.ts`. Do not combine this batch with the VestFolio batch, and do not publish while the WebKit element coverage gap is unresolved.

Expected acceptance retains each browser/profile identity, missing LCP/INP states, investigation-only diagnostics, and no unsupported savings. Any preparation failure must leave the existing last-known-good dashboard unchanged.
