# Flows

The Flows view manages reusable functional journeys stored under `playwright-perf/config/flows`.

## Create and edit

Choose Create Manually or import a recording. Add supported actions, discovery locators, generated values, and expectations. Imported or AI-suggested assertions are drafts until reviewed. Validate before saving.

## Record and import

The local dashboard can start an interactive discovery recording. After it produces a DOM discovery report, import the recording into the editor. Review targets, frames, actions, and expected state before approving anything.

## Run and diagnose

Run a selected flow from the editor or flow list. Authenticated flows require valid saved storage state. A failed run can expose screenshots, traces, and failure diagnosis evidence. Missing or expired authentication is blocked rather than silently retried as public.

Flow definitions, approval state, revisions, and run history are separate concerns. Changing a definition may require explicit re-approval for production use.
