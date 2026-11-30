import { useReducer, useEffect, useCallback } from 'react';
import type { FlowDefinitionV1, FlowStepV1 } from '../../../../playwright-perf/src/flowSchema.ts';
import type { JourneyApproval, ApprovedNetworkMutation } from '../../../../playwright-perf/src/journeyApproval.ts';
import type { MutationCandidate, MutationEvidenceReport } from '../../../../playwright-perf/src/journeyApprovalEvidence.ts';

export interface FlowEditorState {
  // Production Execution Safeguards & Journey Approval state
  journeyApprover: string;
  suggestedMutations: MutationCandidate[];
  selectedMutations: Set<string>;
  mutationMaxCounts: Record<string, string>;
  prohibitedMutations: MutationCandidate[];
  telemetryMutationCount: number;
  mutationEvidenceNotice: string;
  detectingMutations: boolean;
  hasAutofilledApproval: boolean;
  inputLimits: Record<string, { min: string; max: string; override?: string }>;

  // Runtime temporary input overrides
  hotInputs: Record<string, string>;
}

export type FlowEditorAction =
  | { type: 'RESET_FLOW'; flowId: string }
  | { type: 'SET_HOT_INPUT'; name: string; value: string }
  | { type: 'SET_ALL_HOT_INPUTS'; inputs: Record<string, string> }
  | { type: 'SET_JOURNEY_APPROVER'; approver: string }
  | { type: 'SET_SUGGESTED_MUTATIONS'; candidates: MutationCandidate[] }
  | { type: 'TOGGLE_MUTATION_SELECTION'; key: string }
  | { type: 'SET_ALL_MUTATION_SELECTIONS'; keys: Set<string> }
  | { type: 'SET_MUTATION_MAX_COUNT'; key: string; count: string }
  | { type: 'SET_MUTATION_EVIDENCE'; candidates: MutationCandidate[]; prohibited: MutationCandidate[]; telemetryCount: number; notice: string }
  | { type: 'SET_DETECTING_MUTATIONS'; detecting: boolean }
  | { type: 'SET_INPUT_LIMITS'; limits: Record<string, { min: string; max: string; override?: string }> }
  | { type: 'SYNC_FROM_APPROVAL'; approver?: string; candidates?: MutationCandidate[]; limits?: Record<string, { min: string; max: string; override?: string }> };

function flowEditorReducer(state: FlowEditorState, action: FlowEditorAction): FlowEditorState {
  switch (action.type) {
    case 'RESET_FLOW':
      return {
        ...state,
        hotInputs: {},
        suggestedMutations: [],
        selectedMutations: new Set(),
        mutationMaxCounts: {},
        prohibitedMutations: [],
        telemetryMutationCount: 0,
        mutationEvidenceNotice: '',
        hasAutofilledApproval: false,
      };

    case 'SET_HOT_INPUT':
      return {
        ...state,
        hotInputs: { ...state.hotInputs, [action.name]: action.value }
      };

    case 'SET_ALL_HOT_INPUTS':
      return {
        ...state,
        hotInputs: action.inputs
      };

    case 'SET_JOURNEY_APPROVER':
      return {
        ...state,
        journeyApprover: action.approver
      };

    case 'SET_SUGGESTED_MUTATIONS':
      return {
        ...state,
        suggestedMutations: action.candidates
      };

    case 'TOGGLE_MUTATION_SELECTION': {
      const next = new Set(state.selectedMutations);
      if (next.has(action.key)) next.delete(action.key);
      else next.add(action.key);
      return { ...state, selectedMutations: next };
    }

    case 'SET_ALL_MUTATION_SELECTIONS':
      return {
        ...state,
        selectedMutations: action.keys
      };

    case 'SET_MUTATION_MAX_COUNT':
      return {
        ...state,
        mutationMaxCounts: { ...state.mutationMaxCounts, [action.key]: action.count }
      };

    case 'SET_MUTATION_EVIDENCE':
      return {
        ...state,
        suggestedMutations: action.candidates,
        prohibitedMutations: action.prohibited,
        telemetryMutationCount: action.telemetryCount,
        mutationEvidenceNotice: action.notice,
        selectedMutations: new Set(),
        mutationMaxCounts: Object.fromEntries(
          action.candidates.map(c => [
            `${c.mutation.method} ${c.mutation.pathPattern}`,
            String(c.observedCount)
          ])
        ),
        detectingMutations: false
      };

    case 'SET_DETECTING_MUTATIONS':
      return {
        ...state,
        detectingMutations: action.detecting
      };

    case 'SET_INPUT_LIMITS':
      return {
        ...state,
        inputLimits: action.limits
      };

    case 'SYNC_FROM_APPROVAL':
      return {
        ...state,
        journeyApprover: action.approver || state.journeyApprover,
        suggestedMutations: action.candidates && action.candidates.length > 0 ? action.candidates : state.suggestedMutations,
        inputLimits: action.limits ? { ...state.inputLimits, ...action.limits } : state.inputLimits,
        hasAutofilledApproval: true
      };

    default:
      return state;
  }
}

const initialEditorState: FlowEditorState = {
  journeyApprover: '',
  suggestedMutations: [],
  selectedMutations: new Set(),
  mutationMaxCounts: {},
  prohibitedMutations: [],
  telemetryMutationCount: 0,
  mutationEvidenceNotice: '',
  detectingMutations: false,
  hasAutofilledApproval: false,
  inputLimits: {},
  hotInputs: {}
};

/**
 * Unified state hook for FlowEditor to eliminate state duplication and race conditions
 */
export function useFlowEditor(
  flow: FlowDefinitionV1,
  journeyApproval?: JourneyApproval | null
) {
  const [state, dispatch] = useReducer(flowEditorReducer, initialEditorState);

  // Reset editor state when switching between different flow IDs
  useEffect(() => {
    dispatch({ type: 'RESET_FLOW', flowId: flow.id });
  }, [flow.id]);

  // Synchronize approval state from server or localStorage
  useEffect(() => {
    if (journeyApproval) {
      const candidates: MutationCandidate[] = Array.isArray(journeyApproval.allowedMutations)
        ? (journeyApproval.allowedMutations as ApprovedNetworkMutation[]).map(mutation => ({
            mutation,
            runId: 'existing-approval',
            observedAt: journeyApproval.approvedAt ?? '',
            flowRevision: journeyApproval.revisionSha,
            currentRevision: journeyApproval.revisionSha === flow.revision,
            observedCount: mutation.maxCount ?? 1,
            status: 'observed',
            evidenceSource: 'structured-event'
          }))
        : [];

      const limits: Record<string, { min: string; max: string }> = {};
      if (Array.isArray(journeyApproval.valueConstraints)) {
        for (const vc of journeyApproval.valueConstraints) {
          if (vc.stepId && (vc.minValue !== undefined || vc.maxValue !== undefined)) {
            limits[vc.stepId] = {
              min: vc.minValue !== undefined ? String(vc.minValue) : '',
              max: vc.maxValue !== undefined ? String(vc.maxValue) : ''
            };
          }
        }
      }

      dispatch({
        type: 'SYNC_FROM_APPROVAL',
        approver: journeyApproval.approvedBy,
        candidates: candidates.length > 0 ? candidates : undefined,
        limits: Object.keys(limits).length > 0 ? limits : undefined
      });
    } else if (!state.hasAutofilledApproval) {
      try {
        const cached = localStorage.getItem(`journey-approval-cache-${flow.id}`);
        const lastApprover = localStorage.getItem('vestmind_last_journey_approver');
        let parsedCandidates: MutationCandidate[] | undefined;
        let approver = lastApprover || undefined;
        let limits: Record<string, { min: string; max: string; override?: string }> | undefined;

        if (cached) {
          const data = JSON.parse(cached);
          if (data.approvedBy) approver = data.approvedBy;
          if (Array.isArray(data.allowedMutations) && data.allowedMutations.length > 0) {
            parsedCandidates = (data.allowedMutations as ApprovedNetworkMutation[]).map(mutation => ({
              mutation,
              runId: 'saved-selection',
              observedAt: '',
              currentRevision: false,
              observedCount: mutation.maxCount ?? 1,
              status: 'observed',
              evidenceSource: 'structured-event'
            }));
          }
          if (data.inputLimits) limits = data.inputLimits;
        }

        dispatch({
          type: 'SYNC_FROM_APPROVAL',
          approver,
          candidates: parsedCandidates,
          limits
        });
      } catch {
        // ignore storage parse errors safely
      }
    }
  }, [journeyApproval, flow.id, flow.revision, state.hasAutofilledApproval]);

  const setHotInput = useCallback((name: string, value: string) => {
    dispatch({ type: 'SET_HOT_INPUT', name, value });
  }, []);

  const setJourneyApprover = useCallback((approver: string) => {
    dispatch({ type: 'SET_JOURNEY_APPROVER', approver });
  }, []);

  const toggleMutation = useCallback((key: string) => {
    dispatch({ type: 'TOGGLE_MUTATION_SELECTION', key });
  }, []);

  const setMutationMaxCount = useCallback((key: string, count: string) => {
    dispatch({ type: 'SET_MUTATION_MAX_COUNT', key, count });
  }, []);

  const setSuggestedMutations = useCallback((candidates: MutationCandidate[]) => {
    dispatch({ type: 'SET_SUGGESTED_MUTATIONS', candidates });
  }, []);

  const setDetectingMutations = useCallback((detecting: boolean) => {
    dispatch({ type: 'SET_DETECTING_MUTATIONS', detecting });
  }, []);

  const setMutationEvidence = useCallback((candidates: MutationCandidate[], prohibited: MutationCandidate[], telemetryCount: number, notice: string) => {
    dispatch({ type: 'SET_MUTATION_EVIDENCE', candidates, prohibited, telemetryCount, notice });
  }, []);

  return {
    state,
    dispatch,
    setHotInput,
    setJourneyApprover,
    toggleMutation,
    setMutationMaxCount,
    setSuggestedMutations,
    setDetectingMutations,
    setMutationEvidence
  };
}
