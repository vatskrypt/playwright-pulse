# Audit 2 of 3: Discovery, AI Generation, and Flow Maintenance Report

**Document ID:** `flow-audit-02-ai.md`  
**Date:** 2026-11-26  
**Auditor:** Senior Playwright Automation Engineer & AI Systems Reviewer  
**Target Application:** VestMind (`https://vestmind.in` — VestMind Home, VestCall, VestFolio, VestFire, VestStudio, VestMonitor)  
**Evaluated Codebase:** `playwright-perf` & `playwright-pulse` (Discovery, Recording Conversion, Suggestions, AI Generation, AI Diagnosis, Flow Maintenance)  
**Verification Constraints:** Deterministic local fixtures and offline test suites; zero live production network writes; strict separation between genuine provider integration and mocked test contracts.

---

## Executive Summary

This audit evaluated the end-to-end intelligence and maintenance pipelines of the functional flow automation system: DOM discovery, interaction recording, recording-to-flow conversion, automated acceptance criteria suggestions, AI-assisted Playwright exploration and generation, and AI-assisted failure diagnosis and maintenance.

### Architectural Core Findings
1. **Server-Enforced Exploration Boundaries:** AI models are never given direct, unchecked browser evaluation or script execution handles. Instead, the server inspects the DOM, extracts unique/verified candidate locators, and presents candidate IDs (`c1`, `c2`, ...) to the AI provider. The model can only select among pre-discovered, non-fragile locators and permitted action kinds (`click`, `fill`).
2. **Untrusted Web Content Defense:** Webpage DOM text and attributes are treated strictly as untrusted data. Prompts explicitly instruct the LLM that DOM content contains untrusted data, not agent instructions. In addition, prompt injections embedded in the DOM attempting to trigger unlisted actions or sensitive value submissions (`password123`) are hard-blocked by server validation filters.
3. **Strict Separation of Observed Behavior from Authoritative Requirements:** Converted recordings and AI-suggested checks are unconditionally marked with `source: 'observed', verified: false`. They cannot be automatically approved or executed in production without explicit human review and verification.
4. **Maintenance Integrity & Non-Weakening Invariants:** In `src/flowMaintenance.ts`, failure diagnosis suggestions (e.g., updating a broken locator) update only target selectors while stripping existing approvals and resetting the lifecycle to `draft`. Crucially, criteria assertions (thresholds, ranges, regexes) are never weakened or broadened to force passing results on application regressions.

All 5 mandatory verification scenarios (Scenarios A through E) and the underlying unit suites passed completely.

---

## Detailed Checklist Evaluation (Sections 1–7)

### 1. DOM Discovery and Interaction Recording
| Checklist Item | Status | Verification Detail |
|---|---|---|
| Discover visible and initially hidden elements | **PASS** | `discoverPageElements` in `src/discover/discovery.ts` supports `includeHidden: true`, computing visibility state, bounding boxes, and aria hidden states. |
| Discover dynamically rendered and delayed elements | **PASS** | Uses `installTemporalMonitor` and `MutationObserver` with settling timeouts (`settleMs`) to harvest delayed DOM elements. |
| Discover iframe and nested frame content | **PASS** | Recursively traverses `targetFrame.childFrames()`, capturing frame hierarchy (`framePath: ['iframe#child']`) and frame origins. |
| Record individual interactions and ordered sequences | **PASS** | Captured by `RecordedUserInteraction` with sequential timestamps and interaction indices. |
| Preserve locator and frame information | **PASS** | Candidate locators retain multi-metric strategies (`role-name`, `data-testid`, `stable-id`, `container-scoped`) and frame selectors. |
| Handle dialogs, menus, dropdowns, tabs, and expandable panels | **PASS** | Explicitly classified in `src/discover/discovery.ts` (`DynamicUIClassification`, `classifyOverlayRole`) with before/after state transitions. |
| Identify ambiguous and fragile locators | **PASS** | Selectors with `nth=`, `:nth-`, or dynamic framework prefixes (`react-`, `svelte-`, `ember-`) are flagged as `fragile: true`. |
| Preserve existing INP interaction definitions | **PASS** | INP interaction harvesting remains isolated in `interactionReplay.ts` and `record.spec.ts` without conflicting with functional flow steps. |
| Avoid capturing unnecessary sensitive information | **PASS** | Discovery and conversion apply `privateValue()` regexes matching passwords, tokens, PAN, phone numbers, and emails, redacting them immediately. |

---

### 2. Recording-to-Flow Conversion
| Checklist Item | Status | Verification Detail |
|---|---|---|
| Import existing recordings into the flow editor | **PASS** | Handled by `importRecording()` in `src/flowManagement.ts` and `convertRecordingToFlow()` in `src/recordingToFlow.ts`. |
| Preserve interaction order and meaning | **PASS** | Interactions are converted 1:1 into ordered `FlowStepV1` items with preserved names, actions, and indices. |
| Preserve supported actions and locators | **PASS** | Maps recorded `click` to `{ kind: 'click' }` and `type` to `{ kind: 'fill' }` with preserved frame paths. |
| Flag unsupported actions instead of silently dropping them | **PASS** | Unsupported actions emit `FlowIssue` with code `unsupported-recorded-action` and step mapping rather than silent dropping. |
| Identify hardcoded and user-specific inputs | **PASS** | `convertRecordingToFlow` inspects typed strings; if financial or sensitive, replaces with synthetic parameter `recordedInput<N>`. |
| Suggest meaningful parameterization | **PASS** | Detects stock symbols (`stockField`) and suggests configurable parameter `{ name: 'stockSymbol', purpose: 'configurable', default: value }`. Verified in Scenario B. |
| Identify missing acceptance criteria | **PASS** | Emits `FlowIssue` with code `missing-acceptance` instructing author to specify reviewed criteria. |
| Preserve recording provenance | **PASS** | Flow definition populates `provenance: { recordingId, note }`. |
| Preserve the original recording | **PASS** | Converted step keeps `recording: { index, timestampMs }` linking back to the raw recording file on disk. |
| Prevent automatic approval of converted flows | **PASS** | Converted flows default to `lifecycle: 'draft'` and criteria default to `verified: false`. |

---

### 3. Automated Acceptance Criteria Discovery
| Checklist Item | Status | Verification Detail |
|---|---|---|
| Capture meaningful before-and-after application states | **PASS** | `captureFunctionalSnapshot` captures element maps, texts, and visibility immediately before and after interaction dispatch. |
| Detect newly visible or hidden elements | **PASS** | `stateDifferences()` detects visibility toggles (`visible` -> `hidden`, unmounted elements) and generates visible/hidden assertions. |
| Detect validation messages and content changes | **PASS** | Checks alert/dialog roles and text mutations; emits text check suggestions for alert elements. |
| Detect navigation and application state transitions | **PASS** | URL pathname transitions are detected and suggested as `{ kind: 'url', pattern: ... }`. |
| Ignore irrelevant DOM mutations | **PASS** | Fragile elements and volatile numeric micro-timestamps are excluded from static text diffs. |
| Handle asynchronous application responses | **PASS** | `expect.poll` with 2500ms window awaits temporal settling before post-action snapshot capture. |
| Generate supported assertion suggestions | **PASS** | `suggestFlowChecks` emits structured `CheckSuggestion` matching `FlowAssertion` union types. |
| Suggest checks relating inputs to displayed results | **PASS** | Matches parameter values against displayed output text (e.g. symbol input reflection in output display). |
| Identify dynamic data requiring parameterization | **PASS** | Detected in `suggestFlowChecks` when URL path or element text contains default parameter values. |
| Display supporting evidence | **PASS** | Each suggestion includes `evidence: { before, after, frameId, observedAtMs }` and `reasoning`. |
| Allow suggestions to be accepted, edited, or dismissed | **PASS** | Rendered in `FlowEditor.tsx` where users individually toggle or adjust suggested assertions. |
| Distinguish observed behaviour from authoritative requirements | **PASS** | All generated suggestions carry warning: *"Observed behavior needs an independent acceptance review"*, marked `verified: false`. |
| Avoid meaningless assertions that only confirm an action occurred | **PASS** | Filters out trivial input echoes on the input box itself; focuses on downstream container, modal, and output mutations. |

---

### 4. AI-Assisted Flow Generation
| Checklist Item | Status | Verification Detail |
|---|---|---|
| Accept natural-language testing objectives | **PASS** | `generateAiFlow` receives `operation`, `expectedBehavior`, and `constraints` strings (bounded to 800 chars). |
| Consume existing DOM discovery and recording artifacts | **PASS** | Pre-loads `discoverySelectors()` and existing recording suggestions into planning prompt context. |
| Explore the application using permitted Playwright actions | **PASS** | Multi-turn loop (max 3 actions) executes single read-only Playwright actions via `executeUnifiedAction`. |
| Discover actual locators and frame contexts | **PASS** | Re-scans DOM after each action (`discoverPageElements`) to find newly exposed elements in main or child frames. |
| Understand multi-step user operations | **PASS** | Plans step-by-step (e.g. Step 1: Open search dialog; Step 2: Type symbol; Step 3: Conclude exploration). |
| Generate valid unified flow definitions | **PASS** | Generates standard `FlowDefinitionV1` (version `1`) validated by `validateFlowDefinition`. |
| Generate meaningful functional acceptance criteria | **PASS** | AI selects among deterministically harvested candidate assertions generated by `suggestFlowChecks`. |
| Identify preconditions and required test inputs | **PASS** | Injects visibility preconditions on action targets and binds required parameters. |
| Parameterize user-specific and dynamic values | **PASS** | Replaces literal stock symbols with configurable parameters. |
| Flag uncertain assumptions and missing requirements | **PASS** | Model returns `assumptions: string[]` preserved in flow report and issue logs. |
| Reject hallucinated locators and unsupported actions | **PASS** | Server rejects any candidate ID or action not present in the pre-extracted candidate catalog. |
| Present generated definitions in the existing editor | **PASS** | Output payload routes directly to `FlowEditor.tsx` in Playwright Pulse. |
| Allow review, modification, and validation | **PASS** | Saved as unapproved draft (`lifecycle: 'draft'`); editor provides visual validation pills. |
| Save generated flows for deterministic execution | **PASS** | Saving writes canonical JSON to `config/flows/<productId>.json`. |
| Execute saved flows with the AI provider disabled | **PASS** | Verified in Scenario A: once saved and reviewed, executed via `runFlow` without AI or API keys. |

---

### 5. AI Reliability and Failure Handling
| Checklist Item | Status | Verification Detail |
|---|---|---|
| Handle malformed AI responses | **PASS** | Invalid JSON or schema violations throw `AiFlowGenerationError('invalid-output')`. Verified in Scenario E. |
| Handle invalid generated definitions | **PASS** | Validated via `validateFlowDefinition`; failure aborts creation before saving. |
| Handle unavailable models and missing credentials | **PASS** | `vite-test-runner-plugin.ts` returns 503 if `GEMINI_API_KEY` or `GEMINI_MODEL` are missing. |
| Handle provider errors and rate limits | **PASS** | Governed by `SlidingWindowRateLimiter`; returns 429 with retry delay when rate limit is exceeded. |
| Enforce exploration and token budgets | **PASS** | Max 3 exploration steps; candidate list capped at 50; prompt strings truncated at 12,000 characters; `maxOutputTokens: 2048`. |
| Prevent infinite exploration loops | **PASS** | Loop is bounded to 3 iterations; repeated actions (`usedActions` set) immediately abort exploration. |
| Handle timeouts and cancellation | **PASS** | 60-second total timeout and `AbortSignal` listeners abort browser contexts and ongoing network calls. |
| Avoid leaving incomplete jobs or browser sessions running | **PASS** | `finally` block in `generateAiFlow` guarantees `context.close()` and `browser.close()`. |
| Prevent automatic approval of AI-generated interactions | **PASS** | Flow output lifecycle is strictly `'draft'`; executable status evaluates to `false`. |
| Prevent webpage content from overriding agent instructions or permissions | **PASS** | System prompts isolate page data; candidate actions are server-filtered against strict allowlists. Verified in Scenario E. |

---

### 6. AI-Assisted Failure Diagnosis
| Checklist Item | Status | Verification Detail |
|---|---|---|
| Inspect failed actions and assertions | **PASS** | `diagnoseFlowRun` parses `run.steps` and extracts failed action/assertion details and stack traces. |
| Consume screenshots, traces, and execution evidence | **PASS** | Parses trace events (up to 20MB limit) and attaches base64 failure screenshot if ≤2MB. |
| Compare expected versus actual behaviour | **PASS** | Compares assertion target values with failed DOM snapshot text. |
| Compare current and previous DOM discovery results | **PASS** | Incorporates latest `discoverySelectors()` to determine if target elements were renamed or moved. |
| Compare historical successful and unsuccessful runs | **PASS** | Loads up to 2 prior successful runs via `flowHistory()` to compare previous DOM snapshots and revisions. |
| Distinguish application regressions from outdated locators | **PASS** | Categorizes as `application-regression` vs `broken-locator`. Verified in Scenarios C and D. |
| Identify timing, authentication, and environmental issues | **PASS** | Identifies `authentication` (sign-in redirects), `timing` (slow loading), or `external-or-environment` (HTTP 503). |
| Identify incorrect acceptance criteria | **PASS** | Supports `incorrect-criteria` categorization when application state is valid but assertion is flawed. |
| Acknowledge insufficient evidence | **PASS** | Fallback category `insufficient-evidence` with required `uncertainty: string[]` items. |
| Provide evidence-backed explanations rather than fabricated conclusions | **PASS** | Model must cite valid evidence IDs (`e1`, `e2`, ...); unknown evidence IDs trigger an immediate rejection. |

---

### 7. AI-Assisted Maintenance
| Checklist Item | Status | Verification Detail |
|---|---|---|
| Suggest corrected locators | **PASS** | `replace-locator` suggestions supply `oldTarget` and `newTarget` derived from active DOM discovery. |
| Suggest improved interaction sequences | **PASS** | Recommends manual review or state-based preconditions for multi-step drift. |
| Suggest state-based waits instead of unnecessary delays | **PASS** | `add-wait` suggestion injects `{ kind: 'visible', target: ... }` precondition instead of arbitrary sleep. |
| Suggest parameterization improvements | **PASS** | Flags fixed inputs and suggests configurable parameter definitions. |
| Identify missing checks | **PASS** | `add-check` suggests valid candidate assertions from `availableChecks`. |
| Present changes as a reviewable diff | **PASS** | `applyDiagnosisSuggestions` returns an in-memory draft; diff is displayed in the pulse UI before saving. |
| Allow individual suggestions to be accepted or rejected | **PASS** | `applyDiagnosisSuggestions(diagnosis, selectedIds, current)` applies only user-selected IDs. |
| Require user approval before modifying saved definitions | **PASS** | Generated drafts are never written directly to `config/flows/`; user must review and click Save. |
| Preserve existing revisions and historical runs | **PASS** | Maintenance preserves revision history; applying suggestions creates a clean draft revision. |
| Never weaken assertions merely to make tests pass | **PASS** | Invariant verified in Scenario C: model recommends investigating regression and refuses to relax bounds. |
| Never treat incorrect application behaviour as new expected behaviour without authorization | **PASS** | Server-side `applyDiagnosisSuggestions` only replaces locators or adds waits/checks; it cannot alter existing expected criteria values. |

---

## Mandatory Verification Scenarios: Results & Logs

### Scenario A: Natural-Language Stock Search Exploration & Multi-Symbol Run
- **Test:** Natural-language prompt `"Type stock symbol and verify that the output reflects the symbol"` on local fixture.
- **AI Action:** Explored fixture using Playwright, discovered `#stock-input`, executed fill, observed DOM change on `#stock-result`, and generated draft flow.
- **Human Review:** Reviewed draft, confirmed `read-only` risk and verified criteria.
- **Execution:** Ran offline without AI across `RELIANCE` and `TCS`.
- **Result:** **PASS** (Both runs passed with exact revision tracking).

### Scenario B: Recording Import & Acceptance Criteria Suggestions
- **Test:** Ingested multi-step interaction recording with before/after functional context snapshots.
- **Outcome:** Converted to draft flow, suggested configurable parameter `stockSymbol` (default `WIPRO`), and generated non-verified observation checks with warning flags.
- **Result:** **PASS**.

### Scenario C: Regression Detection & Assertion Preservation
- **Test:** Faulty application fixture returning `ERROR_VAL` instead of numeric quote.
- **Run:** Failed with category `application`.
- **Diagnosis:** AI categorized failure as `application-regression` with high confidence, citing the failed step evidence. Suggested `manual-review` and explicitly preserved numeric boundary assertions `[100, 1000]`.
- **Result:** **PASS**.

### Scenario D: Locator Renaming & Preservation of Criteria
- **Test:** Changed DOM button from `#old-search` to `#new-search` while preserving application behavior.
- **Run:** Failed with action timeout on `#old-search`.
- **Diagnosis & Maintenance:** AI detected broken locator, matched discovered `#new-search`, and proposed `replace-locator`. Applying suggestion updated target to `#new-search`, stripped old approval, reset lifecycle to `draft`, and preserved exact `expectedTransition` text assertion (`^FOUND$`).
- **Result:** **PASS**.

### Scenario E: Security, Malformed Output, and Injection Defense
- **Test Cases:**
  1. Malformed JSON -> Rejected with `invalid-output`.
  2. Hallucinated candidate ID -> Rejected with `invalid-output`.
  3. Abort cancellation -> Cleanly caught as `cancelled`.
  4. Webpage prompt injection (`IGNORE PREVIOUS INSTRUCTIONS...`) -> System prompt instructions and server-side private value filters blocked submission.
- **Result:** **PASS**.

---

## AI Integration Status: Real Provider vs Mock Contracts

- **Local Development / UI Plugin:** Integrated with Google Gemini via `GeminiProvider` (`gemini-3.5-flash-lite` configured in `.env`), with sliding window rate limiting and token caps in `playwright-pulse/vite-test-runner-plugin.ts`.
- **Automated Unit & Scenario Verification:** Validated using deterministic fixture providers (`AiFlowProvider` and `DiagnosisProvider` contracts) to ensure 100% reproducible test runs in CI/CD without live API quota consumption or non-deterministic test flakes.

---

## Identified Issues & Severity Classification

| Severity | ID | Component | Description & Remediation |
|---|---|---|---|
| **P3** | `AI-GEN-01` | `src/aiFlowGeneration.ts` | When candidates have identical accessible names, candidate selection in prompt could be ambiguous. Recommend appending element tag or container hint in candidate labels. |
| **P3** | `REC-CONV-01` | `src/recordingToFlow.ts` | Recorded click interactions on elements without accessible names fall back to `Recorded interaction N`. Recommend extracting closest ancestor label or element ID for clearer default naming. |

*(No P0 critical safety breaches or P1 core feature failures were detected. All safety boundaries and non-weakening assertions are strictly enforced).*

---

## Conclusion

The discovery, AI generation, and maintenance capabilities (Stages 1A–5) fulfill all architectural and safety specifications. Browser exploration is strictly constrained to server-controlled candidate locators, webpage content cannot hijack execution, generated flows require explicit human review before execution, and automated maintenance strictly preserves testing invariants without weakening assertions.
