# Playwright Pulse User Guide

This guide covers local setup and the main workflows in the VestMind Monitoring Suite dashboard. The dashboard is the control and reporting interface; browser tests and audits execute through the `playwright-perf` project.

## Install and start locally

From the repository root, the two projects are `playwright-perf/` and `playwright-pulse/`. From a terminal (PowerShell, bash, or zsh) at the repository root:

```bash
cd playwright-perf
npm install
npx playwright install chromium
```

> On Linux, you may need `npx playwright install --with-deps chromium` to install required system libraries.

Start the backend/API in one terminal:

```bash
cd playwright-perf
npm run server
```

Start the dashboard in another terminal:

```bash
cd playwright-pulse
npm install
npm run dev
```

Open the local URL printed by Vite. The dashboard's local test runner is available only when the dashboard and backend are running in the supported local development setup. CI-hosted execution is handled by GitHub Actions; use the dashboard to inspect commands and reports.

## Monitoring

Open **Monitoring** from the main dashboard. Select a page, browser and available report to inspect its runs. The report summarizes measurements, typically:

- Core Web Vitals: LCP, INP, CLS, FCP and TTFB, with sample counts and status where available.
- Navigation timing: DNS, connection/TLS, server wait, download, DOM processing and load milestones.
- Page footprint: requests and transferred bytes by resource type, slow requests, resource waterfall, cache/compression signals and render-blocking candidates.
- Runtime and API activity, accessibility results, configured element checks, and diagnostic findings when collected.

Values can be unavailable when the browser or page did not expose a valid measurement. Check each metric's status, profile and sample count before comparing runs. Use report selection, filters, browser/profile comparisons and finding evidence to narrow the investigation. Export controls produce files from the currently available report data.

## Tests, DOM Discovery and Auth

The local **Control Center** exposes these settings:

- **Target Page / PAGE**: select one page; **All 6 Pages** runs the configured set.
- **Browser Engine / --project**: choose the Playwright browser project. `chromium` is the throttled CDP profile when configured that way; optional projects may take longer.
- **Auth Session / MODE**: `public` tests public pages, `auth` uses the configured saved session, and `both` runs both variants where configured. Expired auth state causes authenticated checks to be skipped or fail preflight; sign in again and save a fresh session.
- **Samples / RUNS**: repeat performance samples (1–10). More runs take longer and help stabilize summaries.
- **Warm Cache / WARM_CACHE**: `0` starts from a cold cache; use the warm option only when intentionally measuring repeat-visit behavior.
- **Headed Window**: opens a visible browser for observation and debugging; headless runs without a visible window. On Linux servers or CI without a display, use `xvfb-run` or stay headless.

In **1. Tests**, select a stage or **Full Suite**, then click a command to preview it. Press **Ctrl+Enter** (**Cmd+Enter** on macOS) or use the run control to start the previewed local command. **Copy Terminal Command** copies it for manual execution. Full Monitoring Run runs the configured monitoring stages; Performance focuses on repeated performance samples; Core Vitals focuses on Web Vitals. **Configure Stages** lets you choose which stages to run. Watch the live terminal output for progress and errors; use **Copy log** or **Save log** to retain it.

In **2. Discovery & Auth**, the two DOM tools serve different purposes:

- **Interactive Watch (max 2m)** opens a visible target and observes DOM changes as you use the page. The `0.5s Watch` value controls the observation/polling interval. Use it to reveal elements that appear after opening menus, expanding panels, or navigating within the page. Stop within the two-minute limit; inspect the discovered selectors before approving or saving them.
- **Discover Dynamic DOM** runs an automated observer for the selected duration (the displayed `15s Observer` setting). It records elements that appear or change during that observation window. It does not know every possible user path, so trigger important states or use Interactive Watch when controls require interaction.
- **Save Auth / Session Export** opens the authentication capture workflow. Sign in through the launched browser, then save/export its storage state for authorized local tests. Treat this file as a credential: do not commit it or share it. Refresh it after expiry.

You can also build the auth state directly from a current session token, without the remote-debugging Chrome flow:

1. In `playwright-perf`, create or edit `.env` and set `VEST_TOKEN="<your-current-session-token>"`. `VEST_USER` is optional; the script derives user details from a JWT when available.
2. From the `playwright-perf` directory, run:

   ```bash
   npm run auth:build
   ```

This creates `.auth/vest.json` in `playwright-perf` and syncs copies to the workspace root and `playwright-pulse`. The token must be current and authorized. `.auth/vest.json` is gitignored on all platforms; on macOS/Linux, consider restricting permissions (`chmod 600 .auth/vest.json`). Treat the token and generated files as credentials; never paste them into chat, commit them, or share them. This method writes local storage entries. If authentication also depends on cookies or other browser state, use the Chrome **Save Auth** flow instead.

Discovered selectors are suggestions/evidence, not proof that a control is safe to activate or that a test is complete. Review selector, page and state context before adding discovery results to checks.

## Baselines and element health

The **Baselines** tab is the configured element baseline and health view. It lists expected page elements and their required/optional checks, and shows whether recent runs found them. Use filters to find an element; open its details to inspect the selector and result. Editing or deleting an element changes the configured contract in `playwright-perf/config/pages.json`; review confirmation prompts carefully. **Discover Dynamic DOM** can provide candidates to review before adding them. This is different from Page Auditor's comparison against an earlier audit.

For performance comparison in Monitoring, compare reports with matching page, browser/profile, cache and run settings. Page Auditor's separate comparison is described below. A baseline is a reference for interpretation, not an automatic pass/fail guarantee.

## Flows: record, review and run

Browser recording is the primary intended way to create a flow. The recorder observes actions in a real browser and turns them into editable steps. Other creation paths, including AI-generated flows and suggestions, are present in the interface but have not been verified as reliable workflows; treat their output as experimental drafts.

To create a flow by recording:

1. Open **Flows**, select the product/page and choose the browser recording action (**Record** / **Record interactions**, as labeled in the current UI).
2. In the launched browser, the floating **Recording Flow** HUD appears over the page. Drag its header to move it out of the way. The step counter and feed show captured actions and assertions. Click through the intended journey normally; the recorder captures interactions as steps.
3. Use **Assert Visible**, then click a page element to add a visibility check. **Assert Text** lets you select text to verify. **Wait Hidden** adds a check that a loading indicator, modal or other selected element disappears. Press **Esc** while picking to cancel. The HUD assertion controls add checks; they do not click the target control for you.
4. **Sample Options** enters option-sampling mode for repeated answer/choice controls, helping create a parameterized flow and dataset scenarios. **Auto-Detect Form** scans the current page/modal (and supported frames) for questions, choices and inputs; inspect detected data before relying on it.
5. **Undo Step** removes the latest recorded action; if the current step has assertions, undo removes the latest assertion first. **Done & Open Flow Editor** finishes recording and opens the captured flow for editing. This is the HUD's finish control—there is no separate pause control in the HUD.
6. In the editor, check step order, targets, entered values and expected results. Add or correct assertions for important outcomes, replace unstable selectors, configure inputs, save the flow, and address validation/readiness warnings. Recording captures observed actions; it does not prove the journey is robust or safe.
7. Run first against a local or staging target with an appropriate auth session. Inspect step results and evidence, fix failures and rerun. Use review/approval controls only after validation. Production state changes require explicit approval scoped to the current flow revision, target and account; editing can invalidate approval.

Other visible controls vary by editor state. **Generate with AI** creates a draft from a description and is unverified; review every action before use. **Add step**, **Save**, **Delete**, and run/history controls operate on the selected flow, but their complete workflows have not been independently tested. Do not treat an available button as evidence that its end-to-end workflow is verified.

## Page Auditor

Page Auditor audits a public HTTP or HTTPS URL without VestMind cookies or authentication. Open **Page Auditor**, enter the complete URL, select **Desktop** or **Mobile**, and choose **Playwright diagnostics**, **Lighthouse**, or **Playwright + Lighthouse**. In **Advanced settings**, choose Quick (1), Comprehensive (3), or Thorough (5), and optionally enable the throttled diagnostic profile. Click **Run audit** and follow queued/running/completed status. If the site blocks headless browser access, the run may fail even though it is public in a normal browser.

Recent audits remain in the sidebar. Filter by URL and select an entry to reopen its saved evidence. Reports can include measured LCP, INP, CLS, TTFB and FCP; navigation timing and waterfall; console and request errors; API activity; compression, cache, image, font and render-blocking diagnostics; ranked recommendations; CPU trace and JS/CSS coverage when supported by Chromium. Lighthouse reports category scores and a raw HTML report when that engine runs. Use **Comparative baseline diffing & regression detection** to select an earlier completed audit and compare metrics, requests and bytes. **Copy Markdown summary** copies the concise report summary. Lighthouse scores are distinct from Playwright telemetry; absent data means unavailable/not collected, not zero. Recommendations and estimated savings are not guarantees. Compare audits using the same machine and profile; one-run results are noisy.

## Maintenance and troubleshooting

In **3. Maintenance**, **Clear History / Results** removes locally displayed/run history according to the confirmation shown. **Reset Data** clears the associated local dashboard data. These actions can remove records; review the confirmation before proceeding. “No runs recorded yet in this browser” means this browser has no stored run history; it does not prove the backend has never run tests.

If a command fails, inspect the live terminal output and saved log. Check that the backend is reachable, the selected page is configured, Playwright browsers are installed, environment configuration is present, and auth storage is current. For static/CI hosted mode, execution is handled by the configured GitHub Actions workflow; local terminal controls do not launch a remote run.

## Related documentation

- [Dashboard README](playwright-pulse/README.md)
- [Detailed frontend usage](playwright-pulse/USAGE.md)
- [Frontend development](playwright-pulse/FRONTEND.md)
- [Playwright Perf integration](playwright-pulse/INTEGRATION.md)
- [Page Auditor documentation](playwright-pulse/docs/user-guide/page-auditor.md)
