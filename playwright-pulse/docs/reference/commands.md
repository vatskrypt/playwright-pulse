# Command reference

Run commands from the indicated project directory.

| Directory | Command | Purpose |
|---|---|---|
| `playwright-perf` | `npm ci` | Install locked collector dependencies |
| `playwright-perf` | `npm run probe` | Browser capability probes |
| `playwright-perf` | `npm run test:elements` | DOM baseline checks |
| `playwright-perf` | `npm run test:perf` | Performance and runtime collection |
| `playwright-perf` | `npm run test:a11y` | axe accessibility audit |
| `playwright-perf` | `npm run report` | Aggregate and render reports |
| `playwright-perf` | `npm run all` | Probe, elements, performance, accessibility, report |
| `playwright-perf` | `npm run server` | Standalone API on `API_PORT` or 3001 |
| `playwright-pulse` | `npm install` | Install dashboard dependencies |
| `playwright-pulse` | `npm run dev` | Vite dashboard on port 3000 |
| `playwright-pulse` | `npm run sync-data` | Copy dashboard reports into public data |
| `playwright-pulse` | `npm run build` | Build static dashboard |
| `playwright-pulse` | `npm run test:components` | Component fixture tests |

Use `PAGE=<id>`, `RUNS=<n>`, `WARM_CACHE=1`, and Playwright `--project=<name>` only with the commands that support them as described in the perf README.
