# Stage 6D.4A — Vite Loader Verification

## Result

The real frontend loader was exercised in a Vite-served Chromium page against an isolated, publisher-compatible fixture. The loader preserved the fixture batch (`b1`), page (`p1`), and backend finding (`f1`) and the result rendered through the real loader module. No Supabase request was allowed to reach the network: the browser test intercepted the configured Supabase endpoint and fulfilled it with an empty snapshot, forcing the loader's supported local-file fallback.

This verifies loader execution and local diagnostics rendering. It does not prove that a deployed publisher automatically exposes the generated enriched file; that publication-to-deployment connection remains a separate integration concern.

## Root cause of the Node failure

`loadMonitorData.ts` imports the Supabase client. The client reads `import.meta.env`, which is a Vite runtime feature and is not defined when the module is imported by plain Node/tsx. The correct test boundary is therefore the existing Vite browser harness, rather than changing the production loader or client for Node compatibility.

## Loader path exercised

`loader-fixture.tsx` imports `loadMonitorData('/data')` and renders the returned dataset. The test routes `/data/index.json`, `/data/pages/p1.json`, and `/data/history/p1.json` to typed synthetic payloads. Because this workspace has Supabase environment configuration, the test intercepts the Supabase snapshot request before transport and returns an empty snapshot; the loader then executes its normal static-file fallback.

## Files changed

- `playwright-pulse/loader-fixture.html` — isolated Vite entry page.
- `playwright-pulse/loader-fixture.tsx` — mounts the real `loadMonitorData` module and renders batch/page/finding identity.
- `playwright-pulse/tests/loader-fixture.spec.ts` — browser integration test with local payload routing and Supabase transport interception.
- `playwright-pulse/playwright-loader.config.ts` — dedicated Chromium/Vite test configuration on port 3101.

No backend, Supabase schema, historical artifact, or production application file was changed.

## Verification evidence

The loader test passed (`1 passed`) and asserted:

- batch identity `b1`;
- page identity `p1`;
- backend finding identity `f1`;
- no un-intercepted Supabase transport (every matching request was handled by the test route).

The existing component fixture also passed (`1 passed`). TypeScript (`npm run lint`) and the production Vite build passed.

The fixture is synthetic and intentionally small. It demonstrates identity preservation and local fallback behavior; it is not a production performance measurement and does not validate live Supabase data.

## Remaining connection and limitations

- The publisher-to-deployed-frontend handoff is not proven by this test; it still requires a deployment or a local copy of the publisher's generated dataset wired into the frontend data directory.
- Negative identity cases (wrong page, variant, browser/profile) remain publisher/preflight concerns and should be covered by the existing backend contract suites or a follow-up browser fixture expansion.
- Vite emitted existing Node-version/config-loader warnings (Node 22.11.0 versus the package's recommended Vite range); these did not fail the checks.
- ST5-001 is mitigated for loader execution in Vite but remains open for the complete published diagnostics contract.
