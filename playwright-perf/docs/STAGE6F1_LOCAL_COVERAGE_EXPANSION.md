# Stage 6F.1 — Local coverage expansion plan

## Confirmed configuration

| Page ID | Mode | URL | Authentication |
|---|---|---|---|
| `vest-home` | public | `https://vestmind.in/` | none |
| `vest-call` | public | `https://vestmind.in/stock-intel` | none |
| `vest-folio` | public | `https://vestmind.in/portfolio-analysis#overview` | none |
| `vest-fire` | public | `https://vestmind.in/fire-number` | none |
| `vest-studio` | auth | `https://vestmind.in/portfolio-studio` | `.auth/vest.json` |
| `vest-monitor` | auth | `https://vestmind.in/portfolio-monitor` | `.auth/vest.json` |

These are the IDs and URLs from `config/pages.json`; no IDs were inferred or renamed.

## Current identity boundary

The validated local dataset is batch `batch-2026-11-19T16-06-36-066Z-95be4090` and contains only public `vest-folio` Chromium data (`9583d97783bdbc57`). It must not be combined with future page batches under that batch ID. Each new collection must produce its own manifest and batch identity. A six-page dashboard dataset therefore requires one explicitly scoped multi-page collection batch, or a schema-supported per-page batch view; there is no safe implicit historical merger.

Unmeasured pages remain present as configured products but must display unavailable/not measured states. Configured browser projects are not equivalent to measured browser profiles.

## Selection and dry-run behavior

`runBatch.ts` derives `primaryPages` from `getActivePages()` and refuses an empty explicit selection. Performance, element, accessibility, and capability steps use the selected page set; element tests receive an explicit page/mode grep. Browser projects are fixed controls and do not expand page scope.

For a public VestCall dry run, the intended command is:

```powershell
$env:PAGE = "vest-call"
$env:MODE = "public"
$env:RUNS = "1"
npm run all -- --discovery-only
```

Expected page-dependent discovery is one public VestCall target. Capability probes remain browser controls only. No authenticated definition or unrelated page should appear in the generated list logs. The same procedure applies to `vest-fire` and `vest-home`.

The managed execution wrapper could not launch Node from `C:\files` (`EPERM`), so this checkpoint records the implementation-derived dry-run contract rather than claiming a newly executed Playwright listing.

## Authentication boundary

VestStudio and VestMonitor use `.auth/vest.json`. The runner's authentication handling records skips and treats required failures as incomplete; the storage state is never inspected for secrets here. Authenticated collection remains disabled for this checkpoint. The existing browser-control projects (`chromium`, `chromium-unthrottled`, `firefox`, `webkit`) do not broaden selected pages.

## Frontend provenance requirements

The current VestFolio dataset should display one of six configured pages measured, zero validated actionable findings, 19 investigation findings, and no quantified savings. Backend diagnostics suppress legacy Top 5/action-card heuristics. Public/auth and browser/profile identity must remain exact.

## Proposed collection order

1. Public VestCall (`vest-call`).
2. Public VestFire (`vest-fire`).
3. Public VestMind Home (`vest-home`).
4. Separately approved authenticated VestStudio.
5. Separately approved authenticated VestMonitor.

Each step requires its own explicit approval and a manifest identity check before aggregation or synchronization.

## Acceptance criteria

- Discovery lists only the requested page/mode and intended spec projects.
- A successful collection has a manifest, aggregate, analysis, and prepared output with matching batch/page/mode/browser/profile identities.
- Missing pages remain unavailable rather than inheriting historical measurements.
- Backend-authoritative findings and savings provenance are preserved.
- No Supabase, deployment, or production interaction occurs during planning.
