# Stage 6.2D Browser Regression

An isolated Chromium Vite fixture now exercises the real dashboard with six configured pages and three accepted VestFire reports: two Chromium profiles and one Firefox report. Metrics are intentionally distinct (111/222/333 ms); VestStudio and VestMonitor have no accepted reports and remain explicitly unavailable.

Results:

- `npm.cmd --prefix "C:\files\apps\vestmind-testing-dash\playwright-pulse" run test:components -- tests/component-fixture/six-page-ui.spec.ts`: 1 passed.
- Frontend TypeScript check: passed.
- Production Vite build: passed.

The regression confirmed profile and browser selection preserve report identity and missing metrics remain unavailable. Supabase requests were blocked and none were observed. Local-only authentication now bypasses Supabase session lookup and uses the local auth-status endpoint.

The existing loader/artifact tests require a separate web-server configuration and are not discoverable through the component-only config; this remains an infrastructure limitation rather than a dashboard failure.
