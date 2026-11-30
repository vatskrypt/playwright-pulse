# Testing and extension

## Commands

From `playwright-perf`, use `npm run test`, `npm run test:perf`, `npm run test:a11y`, or the focused Page Auditor tests. From `playwright-pulse`, use `npm run test:components` and `npm run build`.

## Adding a collector

Keep collection in `playwright-perf/src/collectors` or the corresponding Page Auditor module. Return explicit metric status and provenance. Add a controlled fixture for measured, unavailable, and failure paths. Do not fill missing values with estimates in raw artifacts.

## Adding UI evidence

Read the persisted artifact schema, render unavailable states explicitly, and add a component fixture test. Avoid exposing tokens, storage state, request bodies, or unrestricted headers.
