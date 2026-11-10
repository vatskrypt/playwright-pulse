# Frontend Architecture & Repository Inspection

## 1. Stack

- **Framework**: React `^19.0.1` and `react-dom` `^19.0.1` (`/package.json`, `/src/main.tsx`).
- **Language**: TypeScript `^7.0.2` configured with `"target": "ES2022"` and `"jsx": "react-jsx"` (`/package.json`, `/tsconfig.json`).
- **Build Tool**: Vite `^8.3.0` with `@vitejs/plugin-react` `^6.1.1` and `@tailwindcss/vite` `^4.3.3` (`/package.json`, `/vite.config.ts`).
- **Package Manager**: Bun (`bun.lock` in `/`) alongside npm scripts in `/package.json`.
- **Node Version**: Not found (no `.nvmrc` or `"engines"` field in `/package.json`; `@types/node` is `^22.14.0` in `/package.json`).
- **Dev Server Port**: Port `3000` (`"dev": "vite --port=3000 --host=0.0.0.0"` in `/package.json`).
- **Routing Approach**: Client-side state-driven view switching (`activeView`: `'dashboard' | 'comparison' | 'matrix'` and `selectedProductId` in `/src/App.tsx`). No router library is installed (`/package.json`).

## 2. Data Layer

- **API Calls**: Not found. No `fetch` or HTTP client calls exist in the codebase.
- **API Client / Base-URL Env Var**: No API client found. `APP_URL` and `GEMINI_API_KEY` are defined in `/.env.example`.
- **Loading / Error States**:
  - Simulated execution progress (`isRunning`, `progress`, streaming `logs`) in `/src/components/LiveTestRunnerModal.tsx`.
  - Empty and filtered-out error states handled in `/src/components/ErrorsList.tsx`.
- **State Management**: Local React `useState` and `useEffect` hooks in `/src/App.tsx` and child components (`/src/components/*.tsx`); no external store library.
- **Mock Data**: All product, Core Web Vitals, waterfall, error trace, and spec mock data lives in `/src/data/mockProductsData.ts` (`INITIAL_PRODUCTS`).

## 3. Existing Data Models / Types

All TypeScript interfaces and types are defined in `/src/types/playwright.ts`:

- **Product & Page Models**: `ProductItem`, `TestSuiteSummary`, `HistoricalRun`, `PlaywrightSpecCode`.
- **Performance & Chart Models**: `ProductPerformance`, `WebVitalDetail` (LCP, INP, CLS, TTFB, FCP with phase breakdowns), `timingWaterfall`, and `networkBreakdown`.
- **Error & Trace Models**: `PlaywrightErrorItem`, `BrowserType`, `ErrorSeverity`, `NetworkCallTrace`, `ConsoleLogTrace`.

## 4. UI

- **Component Library / Design System**: Custom Tailwind CSS v4 components (`@import "tailwindcss";` in `/src/index.css`) with `lucide-react` (`^0.546.0` in `/package.json`) icons and Google Fonts (`Plus Jakarta Sans` and `JetBrains Mono` in `/index.html` and `/src/index.css`).
- **Charting Library**: Not found in `/package.json`. Charts and waterfalls are custom-built with Tailwind CSS progress/stacked bars (`/src/components/PerformanceMetricsCard.tsx`, `/src/components/PerformanceWaterfall.tsx`).
- **Existing Screens / Views** (orchestrated in `/src/App.tsx`):
  - **Product Monitors (`activeView === 'dashboard'`)**:
    - 5-product tab switcher (`/src/components/ProductTabs.tsx`).
    - Product execution header & pass/fail counters (`/src/components/ProductHeroSummary.tsx`).
    - Core Web Vitals cards with phase breakdowns (`/src/components/PerformanceMetricsCard.tsx`).
    - Navigation timing waterfall, payload/HTTP status breakdown, and 7-run history table (`/src/components/PerformanceWaterfall.tsx`).
    - Filterable Playwright test failure list with expandable stack traces (`/src/components/ErrorsList.tsx`).
  - **Ecosystem Matrix (`activeView === 'comparison'`)**: 5-product health score, pass rate, and Web Vitals benchmark table (`/src/components/EcosystemComparison.tsx`).
  - **Modals**:
    - Deep trace inspector with timeline, DOM snapshot, console logs, and network HAR (`/src/components/PlaywrightTraceModal.tsx`).
    - Playwright `.spec.ts` code viewer (`/src/components/PlaywrightScriptModal.tsx`).
    - Interactive test runner simulator (`/src/components/LiveTestRunnerModal.tsx`).
    - JSON report exporter (`/src/components/ExportModal.tsx`).

## 5. Auth and Deployment

- **Dashboard Login / Auth**: Not found (no authentication flow in `/src/`).
- **Deployment Target**: Cloud Run (referenced in `/.env.example` comment for `APP_URL`) or static SPA build via `"build": "vite build"` (`/package.json`). Note: `express` `^4.21.2` is installed in `/package.json`, though no server file exists yet.
- **CORS or Proxy Config**: Not found in `/vite.config.ts`.

## 6. Repo Layout

- **Monorepo**: No; single-package repository (`/package.json`).
- **Where a New "Performance Monitor" Module Fits**:
  - Types in `/src/types/playwright.ts` (or `/src/types/performance.ts`).
  - UI components in `/src/components/` using PascalCase (e.g., `/src/components/PerformanceMonitor.tsx`), mounted inside `/src/App.tsx` alongside `PerformanceMetricsCard` and `PerformanceWaterfall` or as a new `activeView` tab in `/src/components/Header.tsx`.

## 7. Conventions

- **Lint / Format Rules**: `"lint": "tsc --noEmit"` in `/package.json`. No ESLint or Prettier config files found.
- **Folder & File Naming**: PascalCase for React components in `/src/components/*.tsx`; camelCase for data/types in `/src/data/` and `/src/types/`. Path alias `@/*` maps to repo root `./*` (`/tsconfig.json`, `/vite.config.ts`).
- **Dark Mode & Typography**: Class-based dark mode via `@custom-variant dark (&:where(.dark, .dark *));` in `/src/index.css` toggled on `document.documentElement` (`/src/App.tsx`). Numeric metrics use `font-mono tabular-nums`.
- **Test Setup**: Not found (Playwright specs in `/src/data/mockProductsData.ts` are display strings, not executable test files).

## 8. Open Questions Before Integrating

1. **Backend / Data Source**: Should the new performance monitor fetch live Playwright JSON/HAR reports from an Express API route (using the installed `express` package in `/package.json`) or an external endpoint?
2. **Real-Time Updates**: Should test runs and vitals update via polling, Server-Sent Events (SSE), or manual trigger?
3. **Persistence**: Where are historical Playwright test runs and traces stored (e.g., S3/GCS bucket, SQLite/Postgres, or in-memory)?
4. **Navigation Placement**: Should the new performance monitor be a sub-panel within each of the 5 product tabs (`/src/App.tsx`) or a top-level view in `/src/components/Header.tsx`?

## Integration notes

- Read INTEGRATION.md first.
- New code goes in `src/types/monitor.ts` (contract types), `src/data/loadMonitorData.ts` (fetch + validate schemaVersion), `src/data/adaptMonitorData.ts` (contract -> existing ProductItem/ProductPerformance shapes where practical). Keep existing component props stable, and change a component only to add the metric states and the browser selector.
- Show a clear error state when a data file is missing or has an unexpected schemaVersion. Never silently fall back to mock data.
- No new dependencies without asking. Charts remain Tailwind-based.
- Use the existing `@/*` alias, PascalCase components, and `font-mono tabular-nums` for numbers. Run `bun run lint` (tsc --noEmit) after each task.
