# Documentation verification matrix

Date: 2026-12-01

| Verification item | Environment | Test method | Result | Supporting evidence | Known limitations |
|---|---|---|---|---|---|
| Collector clean dependency installation | Isolated Windows copy, Node 22.11.0 | `npm ci` in `playwright-perf` with an isolated npm cache | VERIFIED | 388 packages installed and audit completed | Engine warnings remain because this host is below the current 22.12.0 dependency minimum |
| Pulse clean dependency installation | Isolated Windows copy, Node 22.11.0 | `npm ci` in `playwright-pulse` | VERIFIED | 195 packages installed after removing the invalid Linux-only direct dependency | The subsequent build cannot pass on this host's Node 22.11.0 and npm optional-native-binding behavior |
| Pulse clean production build | Isolated Windows copy, Node 22.11.0 | `npm run build` after clean install | FAILED | Rolldown reports missing `@rolldown/binding-win32-x64-msvc`; Node is below the declared 22.12.0 engine | Re-run on Node 22.12.0 or newer; the existing working environment build passes |
| Pulse production build in working environment | Windows workspace | `npm run build` | VERIFIED | Vite transformed 1,772 modules and emitted `dist` | Vite emitted Node-version and chunk-size warnings |
| Page Auditor UI component workflow | Windows workspace | `npm run test:components -- tests/component-fixture/page-auditor.spec.ts --reporter=line` | VERIFIED | 3 tests passed | Fixture workflow, not external production data |
| Collector browser capability test | Isolated Windows copy | `npx playwright test tests/capabilities.spec.ts --project=chromium` | MANUAL VERIFICATION REQUIRED | Production guard blocked navigation to VestMind without explicit production opt-in | Do not bypass the guard without an authorized test decision |
| Browser binary installation | Windows workspace | `npx playwright install chromium firefox webkit` | FAILED | Command did not complete in the available verification window | Network or browser-download service needs a rerun on a normal developer machine |
| Docker build and startup | Windows workspace | Inspected repository for Dockerfile and Compose files | STATICALLY VERIFIED | No Dockerfile or Compose configuration exists | Docker is installed, but there is no supported container workflow to execute |
| WSL Linux verification | Windows workspace | `wsl.exe --status` | MANUAL VERIFICATION REQUIRED | WSL returned `E_ACCESSDENIED` | Requires host permission or an accessible WSL distribution |
| macOS installation | Windows workspace | Source and documentation inspection | MANUAL VERIFICATION REQUIRED | No macOS host is available | No macOS execution claim is made |
| Authentication setup | Windows workspace | Reviewed `saveAuth.ts`, `buildAuthState.ts`, `AGENTS.md`, and auth preflight | MANUAL VERIFICATION REQUIRED | Both flows require a user session or private JWT | Manual OTP and credentials must be supplied by the owner |
| Page Auditor live API flow | Windows workspace | Submitted a public URL through the local API and inspected status/artifacts | VERIFIED | Audit completed and wrote navigation and summary artifacts | Final browser display depends on a live API/frontend process |
| Page Auditor UI | Running local fixture app | Opened `/page-auditor?localOnly=1` with Playwright and inspected the accessibility snapshot | VERIFIED | Page Auditor shell and Recent audits region rendered; component suite also passed 3 tests | External audit data requires the API and a completed audit |
| Flows UI | Running local fixture app | Opened `/flows?localOnly=1` with Playwright and inspected the accessibility snapshot | VERIFIED | Navigation, create journey region, page selector, flow sidebar, and run history rendered | Executing authenticated or production flows remains manual |
| Overview and shared dashboard | Running local app | Opened `/overview?localOnly=1` with Playwright | MANUAL VERIFICATION REQUIRED | The running app presented its Supabase sign-in gate | Requires a user account or authorized local auth configuration |
| Flow API surface | Windows workspace | Inspected Express routes and Flow UI calls | STATICALLY VERIFIED | Save, validate, review, rename, duplicate, reorder, import, run, pause, resume, and stop routes match UI calls | Authenticated or production flow execution requires manual approval and credentials |
| Documentation links and secret scan | Windows workspace | `rg` link and secret-pattern scans | VERIFIED | New navigation links resolve by repository layout; no real credentials found | Full rendered-link checker is not installed |

## Remaining manual steps

1. Re-run Pulse clean installation and build on Node 22.12.0 or newer.
2. Re-run Playwright browser downloads on a network-enabled developer machine.
3. Perform manual OTP authentication and verify authenticated monitor and flow journeys.
4. Verify Linux through an accessible WSL distribution and macOS on a macOS host.
5. If container deployment is required, add and separately verify an approved Docker configuration.

Documentation is complete for the implemented features and is no longer marked in progress solely because unavailable platforms require manual verification.
