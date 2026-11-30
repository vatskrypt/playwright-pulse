# Functional flow authoring contract (Stage 1B)

## Current boundary

`src/flowSchema.ts` defines version 1 for manual, recorded and future AI authored flows. `src/flowValidation.ts` validates structure and returns `{ valid, executable, errors, warnings }`. Stage 1C subsequently added local version 1 execution and dashboard integration; `executable` now means required criteria are present and reviewed, while runtime risk and production approval remain separate gates. See `FLOW_EXECUTION_STAGE_1C.md` before putting a version 1 definition in the live flow directory.

The Stage 1A audit still matches this codebase. The DOM discovery recorder emits click/type records with selector, optional frame, timestamp and inferred expected state. It deduplicates repeated selector actions, so its output is not a lossless clickstream. It sometimes attaches a suggested `closeAction` to an opener; that does not prove the user performed the close action. The adapter reports that field for review. The recorder and INP path are unchanged.

## Schema fields

- `schemaVersion: 1`, stable `id`, and `revision`: SHA-256 of the definition body with object keys sorted and `revision` omitted. Change the revision after any material edit with `node --experimental-strip-types scripts/updateFlowRevision.ts <path>` on Node 22, or `npx tsx` in an environment where tsx runs.
- `productId` and `mode` reference a variant in `config/pages.json`; flow files contain no URL or storage state.
- `source`: `manual`, `recorded`, or `ai-generated`; `lifecycle`: `draft` or `reviewed`. Neither field grants execution approval.
- `parameters`: named typed `configurable` or `synthetic` inputs. Defaults are allowed only when safe. `generators`: bounded `randomInt`, UUID or timestamp values. A `FlowValue` is `fixed`, `parameter`, `generated`, or `captured`. `bindFlowValues` resolves inputs in memory and rejects unknown names, type mismatches and obvious sensitive values.
- `steps`: ordered, stable IDs, optional dependencies on earlier steps, optional recording index/time, risk classification, optional action, assertion preconditions, expected transitions, functional assertions, postconditions, and captures. An assertion-only step is allowed.
- Action kinds mirror existing interaction schema: `click`, `hover`, `focus`, `scrollIntoView`, `fill`, and `waitFor`. A `type` recording maps to Playwright `fill`; unsupported recorded actions remain reported and produce a step without an executable action.
- Locators use the existing `target` and outer-to-inner `framePath` representation. Recording frame IDs become `iframe#<id>` for the one frame the recorder reports. A missing or sensitive locator becomes a review placeholder that validation rejects.
- Assertions are `visible`, `hidden`, `text` pattern, `number` with optional range, and `consistent` with optional absolute/relative tolerance. `unavailablePattern` supports external data unavailability. Each assertion needs a criterion source and explicit `verified` flag. `observed` criteria cannot mark themselves verified.
- Actions may reference an external `approvalId` and operation. This is a reference only; the definition cannot grant approval. Stage 1C must check the external approval store against the exact action, selector, frame, parameters and revision before any execution.

Validation issues have `field`, optional `stepId`, `code`, and `explanation`. Errors block structural validity. Warnings require review. Even a valid draft cannot execute. Unknown fields, unsupported actions, browser evaluation and obvious secrets are rejected.

## Sanitized example

`config/flow-examples/recording-stock-search.json` is an existing recorder-shaped click followed by a type action. Run `node --experimental-strip-types scripts/convertRecordingExample.ts` from `playwright-perf` to regenerate `converted-stock-search.json` and `stock-search-conversion-report.json`. The typed `RELIANCE` input becomes configurable `stockSymbol`; the observed result visibility remains unverified. The report asks for functional acceptance criteria and approval. The original recording is read only. `manual-vest-fire.json` is a separate structurally valid, assertion-only example.

## Implemented and planned

Implemented here: schema, revision hash, structured validator, product catalog adapter, typed in-memory values, recording conversion, sanitization, examples and local tests. Existing monitoring, discovery, INP and dashboard execution keep their formats.

Stage 1C added deterministic version 1 execution, parameter binding, runtime capture, assertion evaluation, run snapshots, production safety enforcement, and dashboard/API integration. No AI integration, editor, autonomous discovery, automatic acceptance approval or repair is present.

## Limits

The converter cannot recover actions deduplicated by the source recorder. It reports nested close actions without fabricating clicks. It does not infer requirements from observed behavior. Its sensitive-data filter catches common secrets and personal/financial fields, but no pattern detector can guarantee removal of every private value; review recorded data before saving or sharing it. The version 1 schema supports criteria and captures, but does not yet execute them. `revision` is an integrity identifier, not an approval token.
