# Configuration

The collector configuration lives in `playwright-perf/config`.

## Global settings

`config/settings.json` defines the default five runs, the 1280x720 viewport, navigation and test timeouts, the slow-request threshold, axe tags, and Chromium-only CDP throttling. Chromium uses CPU rate 4, 40 ms latency, 1,638,400 download throughput, and 768,000 upload throughput by default.

## Pages

`config/pages.json` contains page IDs, URLs, public or auth variants, elements, optional elements, watched containers, and scripted interactions. Use the existing schema as the source of truth. The `PAGE` environment variable selects a page; without it, the configured suite runs all pages.

Do not put secrets in `pages.json`. Auth storage files and `.env` are gitignored.

## Authentication

VestMind authentication is Google sign-in plus OTP and is not automated. Use either:

```powershell
npm run auth:save
```

after connecting to a manually logged-in Chrome session, or set a private `VEST_TOKEN` in `.env` and run:

```powershell
npm run auth:build
```

The generated `.auth/vest.json` must never be committed. Missing or expired auth state causes authenticated tests to skip or block rather than silently use a public page.

## Production safeguards

Production discovery and selector preview require the server-side production opt-in enforced by `productionGuard.ts`. Do not bypass that guard in a test or documentation example.

## Pulse environment

Copy `playwright-pulse/.env.example` to `.env` only when needed. AI explain uses `GEMINI_API_KEY`, `GEMINI_MODEL`, and the `PULSE_AI_*` settings. The dashboard passcode settings described in the Pulse README apply to deployments that enable the access gate. Never publish real keys or tokens.
