# Troubleshooting

## Browser binaries are missing

Run `npx playwright install --with-deps chromium firefox webkit` from `playwright-perf`, then rerun `npm run probe`.

## Authenticated tests skip

Check that `.auth/vest.json` exists and is not expired. Refresh it manually with `npm run auth:save` or rebuild it from a private `VEST_TOKEN`. Never paste the token into an issue or commit it.

## The dashboard shows HTML where JSON is expected

The request is usually reaching Vite's SPA fallback instead of an API route. Confirm the local API middleware is running, inspect the browser Network panel, and verify the request starts with `/api/`. A response beginning with `<!doctype html>` is not a valid API response.

## Metrics are unavailable

Check the metric status and reason. Firefox and WebKit do not expose every Chromium CDP metric. INP is not measured unless configured interactions trigger it. Do not treat unavailable as zero.

## Lighthouse fails

Confirm Chromium is installed and that the target is publicly reachable. Lighthouse is a separate engine and may be affected by bot protection, redirects, consent pages, or local resource pressure.

## Linux headed browser fails

Use headless mode first. On Wayland or a minimal desktop, verify the display/session configuration before using headed Playwright. This platform path was not tested in this workspace.

## PowerShell blocks a command

Run the command from a PowerShell prompt with the repository directory set explicitly. If execution policy blocks a local script, use the npm command rather than changing system policy globally.
