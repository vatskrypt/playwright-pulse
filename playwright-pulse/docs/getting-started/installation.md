# Installation

## Requirements

- Node.js 22.12.0 or newer for the current dependency tree. The installed dependencies declare this minimum through Vite, Rolldown, and axe.
- npm.
- Browser binaries installed by Playwright.
- Windows, Linux, and macOS are expected to work through Node and Playwright, but only the Windows workflow was verified in this workspace.

## Windows PowerShell

```powershell
cd C:\path\to\vestmind-testing-dash\playwright-perf
npm ci
npx playwright install --with-deps chromium firefox webkit

cd ..\playwright-pulse
npm install
npm run build
npm run dev
```

Open `http://localhost:3000`.

`--with-deps` is useful on Linux. On Windows, Playwright manages browser binaries but does not use Linux system packages.

## Linux and macOS

The same npm commands are the supported project-level setup. The exact system packages required by a Linux distribution were not tested here. For Linux, use `npx playwright install --with-deps chromium firefox webkit` and verify with `npm run probe`. macOS system setup was not verified.

## Docker

No Dockerfile or maintained container command exists in this repository. Do not treat an invented container recipe as supported.

## Verification

```powershell
cd playwright-perf
npm run probe
cd ..\playwright-pulse
npm run build
```

The probe writes browser capability evidence under `playwright-perf/results/capabilities`. The build produces `playwright-pulse/dist`.
