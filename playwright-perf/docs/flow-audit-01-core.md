# Audit 1 of 3: Functional Flow Architecture and Execution Report

**Document ID:** `flow-audit-01-core.md`  
**Date:** 2026-11-26  
**Auditor:** Senior QA Automation Engineer & Software Architect  
**Target Application:** VestMind (`https://vestmind.in` — VestMind Home, VestCall, VestFolio, VestFire, VestStudio, VestMonitor)  
**Evaluated Codebase:** `playwright-perf` & `playwright-pulse` (Stages 1A–5 of Flows Feature)  
**Execution Constraints Observed:** Local fixtures and offline unit tests only; zero live production network writes; strictly non-destructive inspection.

---

## Executive Summary

This audit evaluated the architecture, design, and execution mechanics of the newly introduced **Flows** feature across Stages 1A–5. The evaluation focused on architectural purity, unified schema conformance, user-agnostic execution, action and assertion robustness, error categorization, and historical determinism.

The implementation exhibits a disciplined, production-grade architecture. All flows—whether authored manually, imported from discovery recordings, or generated via AI—strictly normalize into the single `FlowDefinitionV1` schema (`src/flowSchema.ts`). Flow execution (`src/unifiedFlowExecution.ts`) is completely decoupled from AI dependencies, INP measurements, and hardcoded user credentials. Saved flows execute deterministically using existing Playwright interaction primitives and local fixture routing.

All 5 mandatory verification scenarios (Scenarios A through E) and the 276 unit tests across Chromium, Firefox, and WebKit passed with zero failures.

---

## Checklist Evaluation: Sections 1–6

### Section 1: Architecture
| Item | Status | Finding / Evidence |
|---|---|---|
| Manual, recorded, and AI-generated flows use the same schema | **PASS** | Validated in `src/flowSchema.ts`. All three sources (`manual`, `recorded`, `ai-generated`) validate against `FlowDefinitionV1` (version `1`). |
| All creation methods use the same editor and execution engine | **PASS** | `playwright-pulse/src/features/flows/FlowEditor.tsx` renders and edits `FlowDefinitionV1`. Execution is exclusively routed through `runFlow()` / `executeUnifiedSteps()` in `src/unifiedFlowExecution.ts`. |
| Existing locator, frame handling, and interaction utilities are reused | **PASS** | `src/unifiedFlowExecution.ts` directly reuses `interactionLocator`, `guardDiscoveryPage`, and `executeInteractionStep` from `src/interactionReplay.ts`. |
| Functional testing remains independent of INP measurement | **PASS** | Flow execution captures duration and step statuses; no Web Vitals observer or INP sampling is attached during flow execution. |
| Saved flows execute without AI or an AI API key | **PASS** | `runFlow()` contains zero AI imports or network calls. AI modules (`aiFlowGeneration.ts`, `aiFlowDiagnosis.ts`) are restricted to authoring/diagnosis endpoints. |
| Product URLs and authentication configuration remain centralized | **PASS** | Product configurations reside solely in `config/pages.json`. Flows only reference `productId` (`vest-fire`, `vest-monitor`, etc.) and `mode` (`public` / `auth`). |
| Unsupported capabilities are explicitly identified | **PASS** | `validateFlowDefinition` and `executeUnifiedAction` reject unsupported actions (`evaluate`, `dragAndDrop`, `fileUpload`, script injection) with clear diagnostic errors. |
| No unnecessary parallel systems have been introduced | **PASS** | Legacy flow definitions (`config/flows/vest-monitor.json`) are seamlessly imported/converted via `legacyFlowToDraft()` and use the identical execution pipeline. |

---

### Section 2: Flow Creation and Management
| Item | Status | Finding / Evidence |
|---|---|---|
| Create, edit, reload, duplicate, reorder, delete flows | **PASS** | Fully implemented in `src/flowManagement.ts` (`saveManagedFlow`, `duplicateManagedFlow`, `reorderManagedFlows`, `deleteManagedFlow`) and exposed via Vite dev server endpoints. Tested in `flowManagement.spec.ts` and Scenario D. |
| Revisions update and track correctly (canonical hashing) | **PASS** | `flowRevision()` calculates a deterministic SHA-256 hash over canonical JSON. Any modification generates a new hash; previous revisions are archived in `results/flow-revisions/<flowId>/<revision>.json`. |
| Concurrent edit / save collision detection | **PASS** | `saveManagedFlow()` accepts `expectedRevision`. If the disk revision differs, it throws an error rejecting overwrite (409 Conflict semantics). |
| Historical run results survive definition edits and deletion | **PASS** | Run results are stored in `results/flows/<flowId>/<runId>.json`. Deleting or updating a flow preserves the runs directory and historical run JSON. Verified in Scenario D. |
| Discovery recordings import as draft flows | **PASS** | `importRecording()` in `src/recordingToFlow.ts` converts recorded interactions into draft flows (`lifecycle: 'draft'`) and marks auto-generated criteria with `verified: false`. |
| Step ordering and dependency rules | **PASS** | Schema enforces `dependsOn` referencing earlier steps only. Forward or circular step references fail validation. |

---

### Section 3: User-Agnostic Execution & Parameterization
| Item | Status | Finding / Evidence |
|---|---|---|
| Parameter resolution (configurable & synthetic) | **PASS** | `bindFlowValues()` in `src/flowValues.ts` resolves `parameter`, `generated` (regex/faker/timestamp), and `captured` values in memory. |
| Zero hardcoded personal or sensitive credentials | **PASS** | Schema validator blocks hardcoded passwords, tokens, PAN, and credentials. Redaction runs during recording conversion. |
| Sensitive values omitted from saved run artifacts | **PASS** | Evaluated in Scenario A: runtime parameter values (e.g., symbol inputs) are sanitized and omitted from the saved run JSON on disk. |
| Data-driven execution (same flow definition across multiple inputs) | **PASS** | Verified in Scenario A: executed single definition across `RELIANCE` and `TCS` without altering definition or revision. |

---

### Section 4: Actions & Interactions
| Item | Status | Finding / Evidence |
|---|---|---|
| Supported interaction primitives (`click`, `hover`, `focus`, `fill`, `scrollIntoView`, `waitFor`) | **PASS** | Implemented in `executeUnifiedAction()`. Reuses Playwright core locator actions. |
| Prohibited actions blocked before interaction | **PASS** | Inspects element accessible labels, tag types, and roles. Blocks `login`, `buy`, `sell`, `pay`, `withdraw`, `transfer`, `delete`, `submit` forms before interaction. |
| Production safety gating & approval enforcement | **PASS** | Requires `lifecycle: 'reviewed'`, external approval reference (`approvalId`), read-only risk classification, and non-state-changing verification. Tested in `unifiedFlowExecution.spec.ts`. |
| Frame-aware interaction and locators | **PASS** | Frame paths (e.g. `['iframe#child']`) properly navigate iframe trees before dispatching actions. |

---

### Section 5: Assertions & Validations
| Item | Status | Finding / Evidence |
|---|---|---|
| Preconditions, transitions, postconditions, and assertions | **PASS** | All 4 assertion lifecycle stages execute in distinct phases. Preconditions guard the step; transitions verify action consequence; assertions test business invariants; postconditions verify end state. |
| Assertion kinds: visible, hidden, text, number, consistent | **PASS** | All kinds verified in `src/unifiedFlowExecution.ts`. Visible/hidden check DOM visibility; text supports exact and regex; number parses formatted currency/percentages; consistent compares two locators with numerical tolerance. |
| Strict numeric validation & currency handling | **PASS** | `numeric()` strips currency symbols (`₹, $, €, £`) and commas/percentages. Missing or unparseable text throws application error rather than defaulting to `0`. |
| External data unavailability separation | **PASS** | `unavailablePattern` checks if market/pricing widgets show "Data unavailable" or "N/A" and categorizes result as `external-data-unavailable` rather than application failure. Verified in Scenario C. |

---

### Section 6: Failure Diagnostics & Execution Evidence
| Item | Status | Finding / Evidence |
|---|---|---|
| Failure categorization (`application`, `environment`, `approval`, `external-data`, `invalid-definition`) | **PASS** | `FlowExecutionError` accurately buckets errors. 503 response yields `environment`; missing approval yields `approval`; assertion mismatch yields `application`; invalid schema yields `invalid-definition`. |
| Failure artifacts (Screenshots and Playwright Traces) | **PASS** | Captured on test failure and saved to `results/flows/<flowId>/artifacts/`. Verified in Scenario B. |
| Action completion vs assertion failure distinction | **PASS** | If an action succeeds but an assertion fails, `result.action.status` remains `passed` while `result.assertions[i].status` records `failed`. |

---

## Detailed Verification Scenarios: Results & Logs

### Scenario A: Multi-Symbol Parameterized Execution
- **Objective:** Create stock search flow manually, save it, and execute it using at least 2 different stock symbols without altering flow definition or revision.
- **Fixture:** Local HTTP fixture hosting search input and dynamic quote display.
- **Runs:**
  - Run 1 Symbol: `RELIANCE` → Status: `passed`, Revision: `bca9d9...`
  - Run 2 Symbol: `TCS` → Status: `passed`, Revision: `bca9d9...`
- **Privacy Check:** Result JSON checked via `JSON.stringify(run1Saved)` — verified zero leakage of `RELIANCE` into persisted definition or run manifest.
- **Outcome:** **PASS**

### Scenario B: Regression Detection on Faulty Fixture
- **Objective:** Modify fixture to return incorrect stock symbol and verify flow detects regression and collects diagnostic artifacts.
- **Fixture:** Faulty fixture returning `WRONG_CORP` and price `₹50.00`.
- **Run Result:** Status: `failed`, Category: `application`.
- **Diagnostic Artifacts:** Screenshot and `.zip` trace successfully written to disk.
- **Outcome:** **PASS**

### Scenario C: Invalid Inputs, Missing Elements, and Edge Cases
- **Objective:** Verify missing parameter error, locator timeout, and external data unavailability handling.
- **Cases Tested:**
  1. Missing required parameter `stockSymbol` → Result: `invalid-definition` with message `"Required flow parameter missing: stockSymbol"`.
  2. Non-existent locator `#non-existent-box` → Precondition assertion failed with timeout error.
  3. External market data unavailable (`N/A`) → Result: `external-data-unavailable`, category: `external-data`.
- **Outcome:** **PASS**

### Scenario D: Lifecycle Revision Immutability and History Persistence
- **Objective:** Execute flow V1, edit definition to V2, execute V2, delete flow. Verify history and revisions are preserved.
- **Steps Executed:**
  1. Save V1 (`revision_1`) → Run 1 executed (`passed`).
  2. Edit name to V2 (`revision_2`) → Run 2 executed (`passed`).
  3. Delete flow definition from disk.
- **Verifications:**
  - Active flow list no longer contains flow (`listFlows()` returns 0).
  - Both historical runs (`run1.id`, `run2.id`) preserved in `results/flows/`.
  - Both definitions (`revision_1.json`, `revision_2.json`) preserved in `flow-revisions/`.
- **Outcome:** **PASS**

### Scenario E: Backward Compatibility with Existing VestMonitor Flow
- **Objective:** Verify existing `config/flows/vest-monitor.json` loads and validates cleanly offline.
- **Outcome:** **PASS**. File loaded, structure conforms to `productId: 'vest-monitor'`, steps parsed cleanly by `listFlows()`.

---

## Identified Issues and Severities

| Severity | ID | Description | Remediation Recommendation |
|---|---|---|---|
| **P3** | `REV-VAL-01` | When editing an existing flow in `FlowEditor.tsx`, changing step order preserves step IDs, but manual re-ordering in JSON directly could invalidate forward `dependsOn` references. | Add immediate schema dependency tree linting in `FlowEditor.tsx` when dragging steps. |
| **P3** | `PAR-DESC-01` | `FlowDefinitionV1` parameter `purpose` defaults to `configurable`; if an AI-generated flow leaves `purpose` undefined, validator defaults safely, but TypeScript type is non-optional. | Ensure AI generation prompt explicitly populates `purpose: 'configurable'` for all parameters. |

*(Note: Zero P0, P1, or P2 blocking defects were discovered. Core architecture conforms to all functional and architectural specifications).*

---

## Conclusion

The functional flow architecture (Stages 1A–5) is robust, modular, and safe. It cleanly reuses the existing Playwright interaction infrastructure, enforces strong user-privacy boundaries, strictly separates functional testing from INP monitoring, and guarantees determinism without runtime AI dependencies.
