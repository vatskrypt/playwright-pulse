# Stage 6F.2A — Read-only incomplete-batch inspection

## Audit result

The publication boundary is correctly strict:

- `runLocalPipeline.ts` calls `assertPublishable()` before preparation.
- `prepareDashboard.ts` also calls `assertPublishable()`.
- `assertPublishable()` requires `manifest.state === "passed"` and `assessManifest(manifest) === "passed"`.
- It also requires matching manifest/index identity and complete result validation.

These paths must continue rejecting the historical VestCall batch because its manifest records a WebKit element failure. The original manifest was not edited.

## Safe subset conclusion

The raw Chromium performance result can be inspected independently of E2E coverage: it has the selected batch ID, page `vest-call`, public mode, browser `chromium`, and profile `9583d97783bdbc57`. The batch also has separate Firefox, WebKit, and unthrottled Chromium performance records. Missing metrics remain represented by their source status and are not converted to values.

However, the existing aggregation/preparation path is intentionally a publishable-dashboard path and has no separate local-inspection output contract. `--historical` is not suitable because it would bypass the requested incomplete-batch distinction, and `runLocalPipeline.ts` must remain publishable-only.

This checkpoint therefore does not add a second analyzer or weaken validation. The safe outcome is an audit-only inspection, not a prepared dashboard dataset. A future local inspection command would need a new, explicitly non-publishable artifact schema (incomplete status, explicit page/browser/profile selection, and no uploader-compatible preparation report) before implementation.

## Integrity status

- Original manifest unchanged.
- Incomplete coverage remains visible.
- Normal preparation and upload remain blocked.
- No Supabase, production interaction, deployment, or dashboard replacement occurred.

The managed shell also prevents running the existing Node CLIs against the workspace (`EPERM` on `C:\files`), so no additional executable test result is claimed here.
