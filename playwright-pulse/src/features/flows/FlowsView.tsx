import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Trash2,
  Video,
  MousePointer,
  FileDown,
  Sparkles,
  Play,
  Layers,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  ArrowRight,
  ArrowLeft,
  Search,
  Plus,
  MoreHorizontal,
  Pencil,
  Folder,
  FolderOpen,
  FolderPlus,
  Tag,
  Hash,
  Terminal,
  FileText,
  Clock,
  X,
  Globe2,
  Lock,
  GripVertical
} from 'lucide-react';
import { FlowEditor } from './FlowEditor';
import { flowStepLabel } from './flowStepLabel';
import { AiGenerationPanel } from './AiGenerationPanel';
import { FailureDiagnosisPanel } from './FailureDiagnosisPanel';
import type { AiFlowResult } from '../../../../playwright-perf/src/aiFlowGeneration.ts';
import type { FlowDiagnosis, MaintenanceSuggestion } from '../../../../playwright-perf/src/aiFlowDiagnosis.ts';
import { applyDiagnosisSuggestions } from '../../../../playwright-perf/src/flowMaintenance.ts';
import type { FlowDefinitionV1 } from '../../../../playwright-perf/src/flowSchema.ts';
import type { FlowIssue, FlowValidation } from '../../../../playwright-perf/src/flowValidation.ts';

type Run = {
  id: string;
  startedAt: string;
  status: string;
  category?: string;
  durationMs?: number;
  definitionRevision?: string;
  reason?: string;
  apiRequests?: {
    timestamp: string;
    method: string;
    url: string;
    status: 'permitted' | 'blocked' | 'telemetry' | 'get';
    payload?: string;
  }[];
  steps: {
    id: string;
    name: string;
    status: string;
    detail?: string;
    durationMs?: number;
    action?: { kind: string; status: string; durationMs: number; detail?: string };
    assertions?: { phase: string; index: number; kind: string; status: string; durationMs: number; detail?: string }[];
  }[];
  screenshot?: string;
  trace?: string;
};

type Flow = {
  id: string;
  name: string;
  productId: string;
  collection?: string;
  tags?: string[];
  mode: string;
  schemaVersion?: number;
  revision?: string;
  currentRevision: string;
  editorFlow: FlowDefinitionV1;
  approvalStatus?: string;
  approvalIssues?: string[];
  targetUrl?: string;
  accountScope?: string;
  journeyApproval?: any;
  lifecycle?: string;
  parameters?: { name: string; type: string; purpose: string; default?: string | number | boolean; required?: boolean }[];
  validation?: FlowValidation;
  history: Run[];
  running: boolean;
};

type Product = { id: string; name: string; modes: string[] };
type Recording = { id: string; productId: string; mode: 'public' | 'auth'; count: number };
type ArchivedFlow = { flowId: string; productId: string; history: Run[] };

const canRunFlow = (flow: Flow) => flow.validation?.executable !== false && flow.approvalStatus !== 'blocked';
const runStatusColor = (status: string) => status === 'passed' || status === 'Ready'
  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
  : status === 'blocked' || status === 'Blocked' || status === 'failed'
  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
  : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300';

function RunLogsModal({
  flowName,
  runs,
  initialRunId,
  onClose
}: {
  flowName: string;
  runs: Run[];
  initialRunId?: string;
  onClose: () => void;
}) {
  const [selectedRunId, setSelectedRunId] = useState<string>(initialRunId || runs[0]?.id || '');
  const activeRun = runs.find(r => r.id === selectedRunId) || runs[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
      <div className="flex h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900/90">
          <div className="flex items-center gap-2">
            <Terminal className="h-5 w-5 text-teal-600 dark:text-teal-400" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Run Logs & Execution History
              </h2>
              <p className="text-xs text-slate-500 truncate max-w-md">
                {flowName} · {runs.length} {runs.length === 1 ? 'run recorded' : 'runs recorded'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body: Run Selector Sidebar + Detailed Logs Panel */}
        <div className="grid min-h-0 flex-1 grid-cols-[240px_1fr]">
          {/* Runs List Sidebar */}
          <div className="border-r border-slate-200 bg-slate-50/50 p-3 overflow-y-auto dark:border-slate-800 dark:bg-slate-950/40 space-y-2">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block px-1">
              Runs Timeline
            </span>
            {runs.map((r, i) => {
              const isSelected = r.id === activeRun?.id;

              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRunId(r.id)}
                  className={`w-full text-left rounded-lg p-2.5 transition-colors border ${
                    isSelected
                      ? 'border-teal-500 bg-white shadow-xs dark:bg-slate-800 dark:border-teal-400'
                      : 'border-transparent hover:bg-white/80 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`rounded px-1.5 py-0.5 text-xs font-bold uppercase tracking-wider ${runStatusColor(r.status)}`}
                    >
                      {r.status}
                    </span>
                    {i === 0 && (
                      <span className="text-xs font-semibold text-teal-600 dark:text-teal-400 uppercase">
                        Latest
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                    {new Date(r.startedAt).toLocaleTimeString()}
                  </p>
                  <p className="text-xs text-slate-400">
                    {new Date(r.startedAt).toLocaleDateString()}
                    {r.durationMs !== undefined && ` · ${r.durationMs}ms`}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Log Detail Panel */}
          <div className="flex min-h-0 flex-col overflow-y-auto p-4 space-y-4">
            {activeRun ? (
              <>
                {/* Run Summary Banner */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-bold uppercase tracking-wider ${runStatusColor(activeRun.status)}`}
                      >
                        {activeRun.status}
                      </span>
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {activeRun.id}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Started: {new Date(activeRun.startedAt).toLocaleString()}
                      {activeRun.durationMs !== undefined && ` · Total duration: ${activeRun.durationMs} ms`}
                    </p>
                    {activeRun.definitionRevision && (
                      <p className="text-xs font-mono text-slate-400">
                        Revision SHA: {activeRun.definitionRevision.slice(0, 16)}...
                      </p>
                    )}
                  </div>
                </div>

                {/* Error/Blocked Reason callout if present */}
                {activeRun.reason && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3 text-xs dark:border-rose-900/40 dark:bg-rose-950/20">
                    <span className="font-bold uppercase tracking-wider text-rose-800 dark:text-rose-300 block mb-1">
                      Execution Message / Failure Reason
                    </span>
                    <pre className="font-mono text-rose-900 dark:text-rose-200 whitespace-pre-wrap text-xs">
                      {activeRun.reason}
                    </pre>
                  </div>
                )}

                {/* API & Network Requests Log */}
                {activeRun.apiRequests && activeRun.apiRequests.length > 0 && (
                  <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                        <Globe2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                        API & Network Requests ({activeRun.apiRequests.length})
                      </span>
                      <span className="text-xs text-slate-400">Captured in Replay Guard</span>
                    </div>
                    <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                      {activeRun.apiRequests.map((req, reqIdx) => {
                        const isPermitted = req.status === 'permitted';
                        const isBlocked = req.status === 'blocked';
                        const isTelemetry = req.status === 'telemetry';

                        return (
                          <div
                            key={reqIdx}
                            className={`rounded-lg border p-2 text-xs font-mono flex flex-col gap-1 ${
                              isPermitted
                                ? 'border-emerald-200 bg-emerald-50/50 text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/20 dark:text-emerald-200'
                                : isBlocked
                                ? 'border-rose-200 bg-rose-50/50 text-rose-950 dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-rose-200'
                                : isTelemetry
                                ? 'border-slate-200 bg-slate-100/50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400'
                                : 'border-blue-200 bg-blue-50/50 text-blue-950 dark:border-blue-900/60 dark:bg-blue-950/20 dark:text-blue-200'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 truncate">
                                <span className={`rounded px-1.5 py-0.5 text-xs font-bold uppercase tracking-wider ${
                                  req.method === 'POST' ? 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200' : 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200'
                                }`}>
                                  {req.method}
                                </span>
                                <span className="font-semibold truncate">{req.url}</span>
                              </div>
                              <span className={`text-xs font-bold uppercase tracking-wider shrink-0 rounded px-1 py-0.5 ${
                                isPermitted
                                  ? 'bg-emerald-200 text-emerald-900 dark:bg-emerald-800 dark:text-emerald-100'
                                  : isBlocked
                                  ? 'bg-rose-200 text-rose-900 dark:bg-rose-800 dark:text-rose-100'
                                  : isTelemetry
                                  ? 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200'
                                  : 'bg-blue-200 text-blue-900 dark:bg-blue-800 dark:text-blue-100'
                              }`}>
                                {req.status === 'permitted' ? '✓ Permitted' : req.status === 'blocked' ? '✗ Blocked' : req.status === 'telemetry' ? 'Telemetry' : 'GET'}
                              </span>
                            </div>
                            {req.payload && (
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate font-sans">
                                payload: {req.payload}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Detailed Step-by-Step Execution Logs */}
                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Step Logs & Assertions ({activeRun.steps.length})
                  </h3>

                  {activeRun.steps.length === 0 ? (
                    <p className="text-xs text-slate-400 italic">No individual step logs recorded for this run.</p>
                  ) : (
                    activeRun.steps.map((step, idx) => {
                      const stepPassed = step.status === 'passed';
                      const stepBlocked = step.status === 'blocked';

                      return (
                        <div
                          key={step.id || idx}
                          className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/70 space-y-2 shadow-xs"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                Step {idx + 1}: {step.name || step.id}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-xs font-bold ${
                                  stepPassed
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                    : stepBlocked
                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                    : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                                }`}
                              >
                                {step.status}
                              </span>
                            </div>
                            {step.durationMs !== undefined && (
                              <span className="text-xs text-slate-400 font-mono">
                                {step.durationMs}ms
                              </span>
                            )}
                          </div>

                          {/* Action Log */}
                          {step.action && (
                            <div className="rounded-lg bg-slate-50 p-2 text-xs dark:bg-slate-900/60 font-mono flex items-center justify-between text-slate-600 dark:text-slate-300">
                              <span>
                                Action <strong>{step.action.kind}</strong>: {step.action.status}
                                {step.action.detail ? ` - ${step.action.detail}` : ''}
                              </span>
                              <span className="text-xs text-slate-400">{step.action.durationMs}ms</span>
                            </div>
                          )}

                          {/* Assertions Logs */}
                          {step.assertions && step.assertions.length > 0 && (
                            <div className="space-y-1 pt-1">
                              <span className="text-xs font-bold uppercase tracking-wider text-slate-400 block">
                                Transition Checks & Assertions:
                              </span>
                              {step.assertions.map((a, aIdx) => (
                                <div
                                  key={aIdx}
                                  className="flex items-start justify-between rounded bg-slate-50 px-2 py-1 text-xs dark:bg-slate-900/40 text-slate-700 dark:text-slate-300 font-mono text-xs"
                                >
                                  <div>
                                    <span className="text-teal-600 dark:text-teal-400 font-semibold mr-1.5">
                                      [{a.phase}] {a.kind}:
                                    </span>
                                    <span
                                      className={
                                        a.status === 'passed'
                                          ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                          : 'text-rose-600 dark:text-rose-400 font-semibold'
                                      }
                                    >
                                      {a.status}
                                    </span>
                                    {a.detail && <span className="text-slate-500 ml-2 font-sans truncate">{a.detail}</span>}
                                  </div>
                                  <span className="text-xs text-slate-400 ml-2 shrink-0">{a.durationMs}ms</span>
                                </div>
                              ))}
                            </div>
                          )}

                          {step.detail && (
                            <p className="text-xs text-rose-600 dark:text-rose-400 font-mono bg-rose-50 dark:bg-rose-950/30 p-2 rounded">
                              {step.detail}
                            </p>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-400">Select a run from the left panel to inspect its logs.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function FlowSummary({ definition, savedFlow, dirty, busy, onOpenSteps, onRun, onSave, onRename, onUpdateDescription }: {
  definition: FlowDefinitionV1;
  savedFlow?: Flow;
  dirty: boolean;
  busy: boolean;
  onOpenSteps: () => void;
  onRun: () => void;
  onSave: () => void;
  onRename?: () => void;
  onUpdateDescription?: (newDescription: string) => void;
}) {
  const [showLogsModal, setShowLogsModal] = useState(false);
  const [editingDescription, setEditingDescription] = useState(false);
  const [descDraft, setDescDraft] = useState(definition.description || '');

  useEffect(() => {
    setDescDraft(definition.description || '');
  }, [definition.description]);

  const saveDescription = () => {
    setEditingDescription(false);
    if (descDraft.trim() !== (definition.description || '')) {
      onUpdateDescription?.(descDraft.trim());
    }
  };
  const checks = definition.steps.flatMap(step => [
    ...(step.preconditions ?? []), ...(step.expectedTransition ?? []),
    ...(step.assertions ?? []), ...(step.postconditions ?? [])
  ]);
  const actionCount = definition.steps.filter(step => !!step.action).length;
  const captureCount = definition.steps.reduce((count, step) => count + (step.captures?.length ?? 0), 0);
  const actionTypes = [...new Set(definition.steps.flatMap(step => step.action ? [step.action.kind] : []))];
  const checkTypes = [...new Set(checks.map(check => check.kind))];
  const lastRun = savedFlow?.history[0];
  const allRuns = savedFlow?.history || [];

  return (
    <article aria-label="Flow summary" className="min-h-[580px] rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {/* Run Logs Pop-up Modal */}
      {showLogsModal && allRuns.length > 0 && (
        <RunLogsModal
          flowName={definition.name || definition.id}
          runs={allRuns}
          initialRunId={lastRun?.id}
          onClose={() => setShowLogsModal(false)}
        />
      )}

      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div className="min-w-0 max-w-2xl flex-1">
          <p className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">Flow overview</p>
          <div className="mt-1 flex items-center gap-2">
            <h2 className="break-words text-xl font-bold text-slate-900 dark:text-slate-100">{definition.name || 'Untitled flow'}</h2>
            {onRename && (
              <button
                type="button"
                onClick={onRename}
                aria-label={`Rename ${definition.name}`}
                title="Rename flow"
                className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-teal-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:hover:bg-slate-800 dark:hover:text-teal-400 transition-colors"
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Editable Flow Description */}
          <div className="mt-1.5">
            {editingDescription ? (
              <div className="space-y-1.5">
                <textarea
                  autoFocus
                  rows={2}
                  value={descDraft}
                  onChange={e => setDescDraft(e.target.value)}
                  placeholder="Add a description explaining what this functional journey verifies..."
                  className="w-full rounded-lg border border-teal-500 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none shadow-xs dark:border-teal-400 dark:bg-slate-950 dark:text-slate-200 resize-y"
                  onKeyDown={e => {
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                      saveDescription();
                    } else if (e.key === 'Escape') {
                      setEditingDescription(false);
                      setDescDraft(definition.description || '');
                    }
                  }}
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={saveDescription}
                    className="rounded bg-teal-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-teal-700"
                  >
                    Save description
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDescription(false);
                      setDescDraft(definition.description || '');
                    }}
                    className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <span className="text-xs text-slate-400">Ctrl+Enter to save, Esc to cancel</span>
                </div>
              </div>
            ) : (
              <div className="group flex items-start gap-2">
                <p
                  onClick={() => setEditingDescription(true)}
                  className="cursor-pointer text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  title="Click to edit description"
                >
                  {definition.description || <span className="italic text-slate-400">No description yet. Click to add one...</span>}
                </p>
                <button
                  type="button"
                  onClick={() => setEditingDescription(true)}
                  aria-label="Edit description"
                  title="Edit flow description"
                  className="opacity-0 group-hover:opacity-100 shrink-0 rounded p-0.5 text-slate-400 hover:text-teal-600 dark:hover:text-teal-400 transition-opacity"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{definition.id} · {definition.mode === 'auth' ? 'Authenticated' : 'Public'} · {definition.source}</p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${dirty ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' : savedFlow && canRunFlow(savedFlow) ? 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>{dirty ? 'Unsaved changes' : savedFlow && canRunFlow(savedFlow) ? 'Ready to run' : savedFlow?.approvalStatus === 'blocked' ? 'Interaction approval needed' : 'Needs review'}</span>
      </div>
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" onClick={onOpenSteps} className="inline-flex items-center gap-2 rounded-lg bg-teal-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-teal-400"><Layers className="h-4 w-4" aria-hidden="true" />View journey steps<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></button>
        {dirty && <button type="button" onClick={onSave} disabled={busy} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">Save now</button>}
        {savedFlow && <button type="button" onClick={onRun} disabled={busy || dirty || !canRunFlow(savedFlow)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"><Play className="h-3.5 w-3.5" aria-hidden="true" />Run flow</button>}
        {allRuns.length > 0 && (
          <button
            type="button"
            onClick={() => setShowLogsModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Terminal className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            View Run Logs ({allRuns.length})
          </button>
        )}
      </div>
      {!dirty && savedFlow?.approvalIssues?.length ? <details className="mt-2 text-xs text-amber-700 dark:text-amber-300"><summary className="cursor-pointer">Run blocked: {savedFlow.approvalIssues[0]}{savedFlow.approvalIssues.length > 1 ? ` (and ${savedFlow.approvalIssues.length - 1} more approval issues)` : ''}</summary><ol className="mt-2 list-decimal space-y-1 pl-5">{savedFlow.approvalIssues.map((issue, index) => <li key={`${index}-${issue}`}>{issue}</li>)}</ol></details> : null}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {([['Steps', definition.steps.length], ['Actions', actionCount], ['Checks', checks.length], ['Parameters', definition.parameters.length]] as const).map(([label, count]) => <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/50"><p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{label}</p><p className="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100">{count}</p></div>)}
      </div>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <section className="rounded-lg border border-slate-200 p-4 dark:border-slate-700"><h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">What it covers</h3><dl className="mt-3 space-y-2 text-xs"><div className="flex justify-between gap-3"><dt className="text-slate-500 dark:text-slate-400">Interactions</dt><dd className="text-right font-medium text-slate-800 dark:text-slate-200">{actionTypes.length ? actionTypes.join(', ') : 'Checks only'}</dd></div><div className="flex justify-between gap-3"><dt className="text-slate-500 dark:text-slate-400">Acceptance checks</dt><dd className="text-right font-medium text-slate-800 dark:text-slate-200">{checkTypes.length ? checkTypes.join(', ') : 'None yet'}</dd></div><div className="flex justify-between gap-3"><dt className="text-slate-500 dark:text-slate-400">Runtime captures</dt><dd className="font-medium text-slate-800 dark:text-slate-200">{captureCount}</dd></div></dl></section>
        <section className="rounded-lg border border-slate-200 p-4 dark:border-slate-700">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Latest run</h3>
            {allRuns.length > 0 && (
              <button
                type="button"
                onClick={() => setShowLogsModal(true)}
                className="text-xs font-semibold text-teal-600 hover:underline dark:text-teal-400 flex items-center gap-1"
              >
                <Terminal className="h-3 w-3" />
                View logs
              </button>
            )}
          </div>
          {lastRun ? (
            <div className="mt-3 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span
                  className={`rounded px-2 py-0.5 font-bold uppercase tracking-wider text-xs ${runStatusColor(lastRun.status)}`}
                >
                  {lastRun.status}
                </span>
                <span className="text-slate-400 text-xs font-mono">
                  {lastRun.durationMs !== undefined ? `${lastRun.durationMs}ms` : ''}
                </span>
              </div>
              <p className="text-slate-500 dark:text-slate-400">
                {new Date(lastRun.startedAt).toLocaleString()}
              </p>
              {lastRun.reason && (
                <p className="text-rose-600 dark:text-rose-400 font-mono text-xs truncate bg-rose-50 dark:bg-rose-950/20 p-1.5 rounded">
                  {lastRun.reason}
                </p>
              )}
              {lastRun.apiRequests && lastRun.apiRequests.length > 0 && (
                <div className="space-y-1 pt-1 border-t border-slate-200/60 dark:border-slate-800">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                      <Globe2 className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                      API Calls ({lastRun.apiRequests.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowLogsModal(true)}
                      className="text-teal-600 hover:underline text-xs"
                    >
                      View details
                    </button>
                  </div>
                  <div className="space-y-1">
                    {lastRun.apiRequests.slice(0, 3).map((apiReq, idx) => (
                      <div key={idx} className="flex items-center justify-between text-xs font-mono bg-slate-100 dark:bg-slate-800/60 px-1.5 py-0.5 rounded truncate">
                        <span className="font-bold text-teal-700 dark:text-teal-300 mr-1.5">{apiReq.method}</span>
                        <span className="truncate flex-1 text-slate-600 dark:text-slate-400">{apiReq.url.replace(/^https?:\/\/[^/]+/, '')}</span>
                        <span className={`ml-1 font-bold ${apiReq.status === 'permitted' ? 'text-emerald-600' : apiReq.status === 'blocked' ? 'text-rose-600' : 'text-slate-400'}`}>
                          {apiReq.status === 'permitted' ? '✓' : apiReq.status === 'blocked' ? '✗' : '•'}
                        </span>
                      </div>
                    ))}
                    {lastRun.apiRequests.length > 3 && (
                      <p className="text-xs text-slate-400 italic">
                        +{lastRun.apiRequests.length - 3} more API requests
                      </p>
                    )}
                  </div>
                </div>
              )}
              {allRuns.length > 1 && (
                <p className="text-xs text-slate-400 pt-1 border-t border-slate-200/60 dark:border-slate-800">
                  {allRuns.length - 1} earlier {allRuns.length - 1 === 1 ? 'run' : 'runs'} available in history
                </p>
              )}
            </div>
          ) : (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">This flow has not been run yet.</p>
          )}
        </section>
      </div>
    </article>
  );
}

export function FlowsView({
  selectedProductId,
  onSelectProduct,
  activeMode: parentActiveMode,
  onModeChange: parentOnModeChange,
  selectedBrowser = 'chromium',
}: {
  selectedProductId: string;
  onSelectProduct: (id: string) => void;
  activeMode?: 'public' | 'auth';
  onModeChange?: (mode: 'public' | 'auth') => void;
  selectedBrowser?: string;
}) {
  const [products, setProducts] = useState<Product[]>([]);
  const [flows, setFlows] = useState<Flow[]>([]);
  const [archived, setArchived] = useState<ArchivedFlow[]>([]);
  const [running, setRunning] = useState<string | null>(null);
  const [runningAll, setRunningAll] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [parameterValues, setParameterValues] = useState<Record<string, string | boolean>>({});
  const [editor, setEditor] = useState<FlowDefinitionV1 | null>(null);
  const [editorRevision, setEditorRevision] = useState<string | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [editorLegacy, setEditorLegacy] = useState(false);
  const [editorValidation, setEditorValidation] = useState<FlowValidation>();
  const [editorIssues, setEditorIssues] = useState<FlowIssue[]>([]);
  const [editorApproval, setEditorApproval] = useState<string>();
  const [previewRun, setPreviewRun] = useState<Run | undefined>();
  const [activeExecutionRun, setActiveExecutionRun] = useState<Run | undefined>();
  const [diagnosingRun, setDiagnosingRun] = useState<string | null>(null);
  const [maintenanceBase, setMaintenanceBase] = useState<FlowDefinitionV1>();
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [selectedRecording, setSelectedRecording] = useState('');
  const [managing, setManaging] = useState(false);
  const [pageMenuOpen, setPageMenuOpen] = useState(false);
  const [recordingActive, setRecordingActive] = useState(false);
  const recordingFinalizeRef = useRef(false);
  const [flowSearch, setFlowSearch] = useState('');
  const [previewFlowId, setPreviewFlowId] = useState<string | null>(null);
  const [sidebarView, setSidebarView] = useState<'flows' | 'steps'>('flows');
  const [wideEditorView, setWideEditorView] = useState(false);
  const [showCreationOptions, setShowCreationOptions] = useState(false);
  const [journeySearch, setJourneySearch] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(''), 5000);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  useEffect(() => {
    if (sidebarView === 'steps' && editor) setShowCreationOptions(false);
  }, [sidebarView, editor?.id]);
  const [selectedStepIndex, setSelectedStepIndex] = useState(0);
  const [draggedJourneyStep, setDraggedJourneyStep] = useState<number | null>(null);
  useEffect(() => {
    if (!editor || !editorDirty) return;
    try {
      localStorage.setItem(`flow-draft-${editor.id}`, JSON.stringify({ timestamp: new Date().toISOString(), flow: editor }));
    } catch {
      // Browser storage can be unavailable; the unsaved editor state remains in memory.
    }
  }, [editor, editorDirty]);
  const [stepNavigationRequest, setStepNavigationRequest] = useState(0);
  const [renamingFlow, setRenamingFlow] = useState<Flow | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState('');
  const [dismissedEditorFor, setDismissedEditorFor] = useState<string | null>(null);
  const [liveDrawerOpen, setLiveDrawerOpen] = useState(false);
  const [liveStatus, setLiveStatus] = useState<{
    flowId: string;
    headed: boolean;
    paused: boolean;
    logs: Array<{ timestamp?: string; stepIndex: number; totalSteps: number; stepId: string; stepName: string; status: string; detail?: string; assertion?: { phase: string; index: number; kind: string; status: string; detail?: string } }>;
  } | null>(null);
  const liveLogsRef = useRef<HTMLDivElement | null>(null);
  const [liveLogsAutoScroll, setLiveLogsAutoScroll] = useState(true);
  const [recordMins] = useState(3);
  const [localActiveMode, setLocalActiveMode] = useState<'public' | 'auth'>('public');
  const activeMode = parentActiveMode ?? localActiveMode;
  const setActiveMode = (mode: 'public' | 'auth') => {
    setLocalActiveMode(mode);
    parentOnModeChange?.(mode);

    // Update browser URL query params immediately
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.pathname = '/flows';
      url.searchParams.set('page', selectedProductId);
      url.searchParams.set('browser', selectedBrowser);
      url.searchParams.set('auth', mode);
      window.history.replaceState({}, '', url.pathname + url.search);
    }
  };
  const [selectedCollection, setSelectedCollection] = useState<string>('all');
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [searchScope, setSearchScope] = useState<'all' | 'folders' | 'flows' | 'tags'>('all');
  const [collapsedCollections, setCollapsedCollections] = useState<Record<string, boolean>>({});
  const [customCollections, setCustomCollections] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem('vestmind_pulse_folders');
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });
  const [folderToDelete, setFolderToDelete] = useState<{ name: string; flowCount: number } | null>(null);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [isAddingCollection, setIsAddingCollection] = useState(false);
  const pageMenuRef = useRef<HTMLDivElement>(null);

  const saveCustomCollections = (folders: string[]) => {
    setCustomCollections(folders);
    try {
      localStorage.setItem('vestmind_pulse_folders', JSON.stringify(folders));
    } catch {
      // ignore
    }
  };

  const handleCreateFolder = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (!customCollections.includes(trimmed)) {
      const updated = [...customCollections, trimmed].sort();
      saveCustomCollections(updated);
    }
    setNotice(`Folder "${trimmed}" created.`);
  };

  const confirmDeleteFolder = async (folderName: string, deleteFlowsToo: boolean) => {
    setManaging(true);
    setError('');
    try {
      // Remove folder from custom list
      const updatedCustom = customCollections.filter(f => f !== folderName);
      saveCustomCollections(updatedCustom);

      // Find all flows currently in this folder
      const flowsInFolder = selectedFlows.filter(
        f => (f.editorFlow?.collection || f.collection) === folderName
      );

      if (deleteFlowsToo) {
        // Delete each flow
        for (const flow of flowsInFolder) {
          const response = await fetch(`/api/flows/${encodeURIComponent(flow.id)}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ expectedRevision: flow.currentRevision })
          });
          if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            throw new Error(data.error || `Failed to delete flow ${flow.name}`);
          }
        }
        setNotice(`Deleted folder "${folderName}" and its ${flowsInFolder.length} flow(s).`);
      } else {
        // Unfile flows (remove collection tag)
        for (const flow of flowsInFolder) {
          const updated = { ...flow.editorFlow, collection: undefined };
          await api('/api/flows/save', { flow: updated, expectedRevision: flow.currentRevision });
        }
        setNotice(`Deleted folder "${folderName}". ${flowsInFolder.length} flow(s) moved to unfiled root.`);
      }

      await refresh();
      setFolderToDelete(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setManaging(false);
    }
  };

  useEffect(() => {
    if (!pageMenuOpen) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!pageMenuRef.current?.contains(event.target as Node)) setPageMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPageMenuOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [pageMenuOpen]);

  const refresh = async () => {
    try {
      const response = await fetch('/api/flows');
      const contentType = response.headers.get('content-type') || '';
      if (!response.ok || !contentType.toLowerCase().includes('json')) {
        throw new Error(
          response.status === 404 || !contentType.toLowerCase().includes('json')
            ? 'Flow runner is available in the local dashboard.'
            : `Unable to load flows (${response.status})`
        );
      }
      const data = await response.json();
      setProducts(data.products || []);
      setFlows(data.flows || []);
      setArchived(data.archived ?? []);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const run = async (flow: Flow, options: { headed?: boolean; inputs?: Record<string, string | number | boolean>; embedded?: boolean } = {}) => {
    setRunning(flow.id);
    setLiveStatus(null);
    setActiveExecutionRun({ id: `pending-${flow.id}`, startedAt: new Date().toISOString(), status: 'running', steps: flow.editorFlow.steps.map(step => ({ id: step.id, name: step.name, status: 'pending' })) });
    setLiveDrawerOpen(!options.embedded);
    setError('');
    setNotice('');
    try {
      const inputs: Record<string, string | number | boolean> = { ...(options.inputs ?? {}) };
      for (const parameter of flow.parameters ?? []) {
        if (inputs[parameter.name] !== undefined) continue;
        const value = parameterValues[`${flow.id}:${parameter.name}`];
        if (value === undefined || value === '') continue;
        inputs[parameter.name] = parameter.type === 'number' ? Number(value) : value;
      }
      const response = await fetch('/api/flows/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ flowId: flow.id, inputs, headed: options.headed ?? true })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `Run failed (${response.status})`);
      setActiveExecutionRun(data.run);
      await refresh();
    } catch (cause) {
      setActiveExecutionRun(current => current ? { ...current, status: 'failed', reason: cause instanceof Error ? cause.message : String(cause) } : current);
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRunning(null);
    }
  };

  const remove = async (flow: Flow) => {
    if (!window.confirm(`Delete "${flow.name}" from ${products.find(product => product.id === flow.productId)?.name ?? flow.productId}? Past run files will be kept.`))
      return;
    setDeleting(flow.id);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/flows/${encodeURIComponent(flow.id)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedRevision: flow.currentRevision })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `Delete failed (${response.status})`);
      await refresh();
      if (editor?.id === flow.id) {
        setEditor(null);
        setSidebarView('flows');
        setFlowUrl(null);
      }
      if (previewFlowId === flow.id) setPreviewFlowId(null);
      setNotice(`Deleted "${flow.name}". Past run files were kept.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setDeleting(null);
    }
  };

  // Poll live execution status when a flow is running or drawer is open
  useEffect(() => {
    if (!running && !liveDrawerOpen) return;
    const interval = setInterval(async () => {
      try {
        const res = await fetch('/api/flows/run/status');
        if (!res.ok) return;
        const data = await res.json();
        if (data.status) setLiveStatus(data.status);
      } catch {
        // ignore polling errors
      }
    }, 400);
    return () => clearInterval(interval);
  }, [running, liveDrawerOpen]);

  // Follow live output until the user scrolls away from the bottom. Returning
  // to the bottom re-enables following new entries automatically.
  useEffect(() => {
    if (!liveDrawerOpen || !liveLogsAutoScroll) return;
    const container = liveLogsRef.current;
    if (!container) return;
    container.scrollTop = container.scrollHeight;
  }, [liveDrawerOpen, liveStatus?.logs.length, liveLogsAutoScroll]);

  const handleLiveLogsScroll = () => {
    const container = liveLogsRef.current;
    if (!container) return;
    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    setLiveLogsAutoScroll(distanceFromBottom <= 36);
  };

  useEffect(() => {
    if (running) setLiveLogsAutoScroll(true);
  }, [running]);

  const togglePause = async () => {
    if (!liveStatus) return;
    try {
      const endpoint = liveStatus.paused ? '/api/flows/run/resume' : '/api/flows/run/pause';
      const res = await fetch(endpoint, { method: 'POST' });
      if (res.ok) {
        setLiveStatus(prev => prev ? { ...prev, paused: !prev.paused } : null);
      }
    } catch {
      // ignore
    }
  };

  const triggerAssistNow = async () => {
    try {
      await fetch('/api/flows/run/assist', { method: 'POST' });
    } catch {
      // ignore
    }
  };

  const stopLiveRun = async () => {
    try {
      await fetch('/api/flows/run/stop', { method: 'POST' });
      setLiveStatus(prev => prev ? { ...prev, paused: false } : null);
    } catch {
      // ignore
    }
  };

  const selectedProduct = products.find(product => product.id === selectedProductId) ?? products[0];
  const selectedFlows = flows.filter(flow => flow.productId === selectedProduct?.id);
  const previewedFlow = selectedFlows.find(flow => flow.id === previewFlowId);
  const summarySavedFlow = previewedFlow ?? selectedFlows.find(flow => flow.id === editor?.id);
  const summaryDefinition = summarySavedFlow && summarySavedFlow.id !== editor?.id ? summarySavedFlow.editorFlow : editor ?? summarySavedFlow?.editorFlow;
  const summaryDirty = !!editor && summaryDefinition === editor && editorDirty;
  const setFlowUrl = (flowId: string | null) => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (flowId) url.searchParams.set('flow', flowId);
    else url.searchParams.delete('flow');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  };
  useEffect(() => setSelectedStepIndex(0), [editor?.id]);
  useEffect(() => {
    if (editor || !selectedProduct || dismissedEditorFor === selectedProduct.id || !selectedFlows.length) return;
    const requestedFlowId = typeof window !== 'undefined' ? new URL(window.location.href).searchParams.get('flow') : null;
    // The homepage is a valid landing state. Only restore an editor when the
    // URL explicitly identifies a flow; never open the first flow implicitly.
    if (!requestedFlowId) return;
    const first = selectedFlows.find(flow => flow.id === requestedFlowId);
    if (!first) return;
    if (!first.editorFlow) return;
    setEditor(structuredClone(first.editorFlow));
    setSidebarView('steps');
    setFlowUrl(first.id);
    setEditorRevision(first.currentRevision);
    setEditorDirty(false);
    setEditorLegacy(first.schemaVersion !== 1);
    setEditorValidation(first.validation);
    setEditorApproval(first.approvalStatus);
  }, [selectedProduct?.id, flows, editor, dismissedEditorFor]);
  const runnableFlows = selectedFlows.filter(flow => canRunFlow(flow) && !(editorDirty && editor?.id === flow.id));
  const runAll = async () => {
    setRunningAll(true);
    try {
      for (const flow of runnableFlows) await run(flow);
    } finally {
      setRunningAll(false);
    }
  };

  const busy = !!running || !!deleting || runningAll || managing || flows.some(flow => flow.running);

  const api = async (pathname: string, body: unknown) => {
    const response = await fetch(pathname, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('json')) {
      throw new Error(`Server returned unexpected response for ${pathname} (${response.status})`);
    }
    const raw = await response.text();
    let data: any = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch { throw new Error(`Server returned invalid JSON for ${pathname} (${response.status})`); }
    if (!response.ok) {
      if (data.validation) setEditorValidation(data.validation);
      throw new Error(data.error || `Request failed (${response.status})`);
    }
    return data;
  };

  const moveToCollection = async (flow: Flow, collectionName: string | undefined) => {
    if (editorDirty && editor?.id === flow.id) {
      setError('Save or discard unsaved changes before moving this flow.');
      return;
    }
    setManaging(true);
    setError('');
    try {
      const updatedEditorFlow = { ...flow.editorFlow, collection: collectionName || undefined };
      const data = await api('/api/flows/save', { flow: updatedEditorFlow, expectedRevision: flow.currentRevision });
      await refresh();
      if (editor?.id === flow.id) {
        setEditor(data.flow);
        setEditorRevision(data.flow.revision);
      }
      setNotice(`Moved "${flow.name}" to ${collectionName ? `"${collectionName}"` : 'root (Unfiled)'}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setManaging(false);
    }
  };

  const updateFlowDescription = async (flow: Flow, description: string) => {
    setManaging(true);
    setError('');
    try {
      const updatedEditorFlow = { ...flow.editorFlow, description };
      const data = await api('/api/flows/save', { flow: updatedEditorFlow, expectedRevision: flow.currentRevision });
      await refresh();
      if (editor?.id === flow.id) {
        setEditor(data.flow);
        setEditorRevision(data.flow.revision);
      }
      setNotice(`Updated description for "${flow.name}".`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setManaging(false);
    }
  };

  const startRename = (flow: Flow) => {
    if (editorDirty && editor?.id === flow.id) {
      setError('Save or discard the unsaved changes before renaming this flow.');
      return;
    }
    setRenamingFlow(flow);
    setRenameValue(flow.name);
    setRenameError('');
  };

  const submitRename = async () => {
    if (!renamingFlow) return;
    const name = renameValue.trim();
    if (!name || name.length > 120) { setRenameError('Enter a name between 1 and 120 characters.'); return; }
    setManaging(true);
    setRenameError('');
    try {
      const data = await api('/api/flows/rename', { flowId: renamingFlow.id, name, expectedRevision: renamingFlow.currentRevision });
      await refresh();
      if (editor?.id === renamingFlow.id) {
        setEditor({ ...editor, name: data.flow.name, revision: data.currentRevision });
        setEditorRevision(data.currentRevision);
      }
      setRenamingFlow(null);
      setNotice(`Renamed flow to "${data.flow.name}".`);
    } catch (cause) {
      setRenameError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setManaging(false);
    }
  };

  // Method 1: Create Manually -> opens unified FlowEditor with discovered elements
  const createManually = () => {
    if (!selectedProduct) return;
    const mode = selectedProduct.modes.includes(activeMode)
      ? activeMode
      : selectedProduct.modes.includes('public')
      ? 'public'
      : 'auth';
    const draft: FlowDefinitionV1 = {
      schemaVersion: 1,
      id: `${selectedProduct.id}-flow-${crypto.randomUUID().slice(0, 8)}`,
      revision: '',
      productId: selectedProduct.id,
      name: `${selectedProduct.name} Custom Journey`,
      description: 'Manually composed user flow using discovered elements.',
      mode,
      source: 'manual',
      lifecycle: 'draft',
      parameters: [],
      generators: [],
      tags: [mode],
      steps: [
        {
          id: `step-${crypto.randomUUID().slice(0, 8)}`,
          name: 'First Step',
          risk: 'read-only',
          assertions: []
        }
      ]
    };
    setEditor(draft);
    setSidebarView('steps');
    setDismissedEditorFor(null);
    setEditorRevision(null);
    setEditorDirty(true);
    setEditorLegacy(false);
    setEditorValidation(undefined);
    setEditorIssues([]);
    setEditorApproval('blocked');
    setImportOpen(false);
    setMaintenanceBase(undefined);
    setNotice('New flow draft created. Select discovered elements from the middle panel to build your steps.');
  };

  // Method 2: Record in Browser -> opens live headed browser, user performs actions, flushes to unified FlowEditor
  const startRecording = async () => {
    if (!selectedProduct) return;
    setError('');
    setNotice('');
    setRecordingActive(true);
    recordingFinalizeRef.current = false;
    try {
      const mode = selectedProduct.modes.includes(activeMode)
        ? activeMode
        : selectedProduct.modes.includes('public')
        ? 'public'
        : 'auth';
      const response = await fetch('/api/flows/record/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId: selectedProduct.id, mode, watchMinutes: recordMins })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to start browser recording');
      setNotice(`Browser opened for "${selectedProduct.name}". Perform your journey naturally, then click "Finish & Convert Recording" when done.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setRecordingActive(false);
    }
  };

  // Auto-detect when recording browser window finishes or is stopped via the in-browser HUD
  useEffect(() => {
    if (!recordingActive || !selectedProduct) return;
    let seenActive = false;
    const interval = setInterval(async () => {
      try {
        const res = await fetch('/api/flows/record/status');
        const data = await res.json();
        if (res.ok && data.active === true) {
          seenActive = true;
        }
        // Only trigger auto-import once the process has been confirmed active and then closes
        if (res.ok && data.active === false && seenActive) {
          clearInterval(interval);
          void stopRecordingAndImport();
        }
      } catch {
        // ignore polling error
      }
    }, 1500);
    return () => clearInterval(interval);
  }, [recordingActive, selectedProduct]);

  const stopRecordingAndImport = async () => {
    if (!selectedProduct || recordingFinalizeRef.current) return;
    recordingFinalizeRef.current = true;
    setManaging(true);
    setError('');
    try {
      await fetch('/api/flows/record/stop', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
      setNotice('Stopping browser session and converting interactions into a unified flow...');
      await new Promise(r => setTimeout(r, 2000));
      const mode = selectedProduct.modes.includes(activeMode)
        ? activeMode
        : selectedProduct.modes.includes('auth')
        ? 'auth'
        : 'public';
      const recordingId = `${selectedProduct.id}.${mode}`;
      const data = await api('/api/flows/import', { recordingId });
      if (!data?.flow?.id) throw new Error('Recording import completed without creating a flow. The recording was preserved; retry import from the saved recording list.');
      setEditor(data.flow);
      setSidebarView('steps');
      setEditorRevision(null);
      setEditorDirty(true);
      setEditorLegacy(false);
      setEditorValidation(data.validation);
      setEditorIssues(data.issues ?? []);
      setEditorApproval('blocked');
      setRecordingActive(false);
      setNotice(`Recorded journey converted into unified flow "${data.flow.name || data.flow.id}". Review the suggested checks.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setRecordingActive(false);
    } finally {
      setManaging(false);
      recordingFinalizeRef.current = false;
    }
  };

  // Method 3: Import from Recording -> loads saved interactive watch into unified FlowEditor
  const openImport = async () => {
    setSelectedRecording('');
    setImportOpen(true);
    setManaging(true);
    setError('');
    try {
      const response = await fetch('/api/flows/recordings');
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Recordings unavailable');
      setRecordings(data.recordings ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setManaging(false);
    }
  };

  const importSelected = async () => {
    if (!selectedRecording) return;
    setManaging(true);
    setError('');
    try {
      const data = await api('/api/flows/import', { recordingId: selectedRecording });
      setEditor(data.flow);
      setSidebarView('steps');
      setEditorRevision(null);
      setEditorDirty(true);
      setEditorLegacy(false);
      setEditorValidation(data.validation);
      setEditorIssues(data.issues ?? []);
      setEditorApproval('blocked');
      setImportOpen(false);
      setNotice(`Imported recording "${selectedRecording}" into unified editor. Ready for review.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setManaging(false);
    }
  };

  // Method 4: Generate with AI -> generates flow from prompt and accepts into unified FlowEditor
  const acceptGenerated = (result: AiFlowResult) => {
    onSelectProduct(result.flow.productId);
    setEditor(result.flow);
    setSidebarView('steps');
    setEditorRevision(null);
    setEditorDirty(true);
    setEditorLegacy(false);
    setEditorValidation(result.validation);
    setEditorIssues(result.issues.map(explanation => ({ field: 'AI review', code: 'ai-review', explanation })));
    setEditorApproval('blocked');
    setAiOpen(false);
    setImportOpen(false);
    setPreviewRun(undefined);
    setMaintenanceBase(undefined);
    setNotice(`AI-generated flow "${result.flow.name}" loaded into unified editor. Review expectations and approvals before running.`);
  };

  useEffect(() => {
    if (!editorDirty || !editor) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [editorDirty, editor]);

  const exitEditorToAllFlows = async () => {
    if (editorDirty && editor) {
      if (window.confirm('You have an unsaved flow draft. Save draft before returning to All flows?')) {
        await saveEditor();
      } else if (!window.confirm('Discard unsaved changes and return to All flows?')) {
        return;
      }
    }
    setEditor(null);
    setFlowUrl(null);
    setSidebarView('flows');
    setDismissedEditorFor(selectedProduct.id);
    setPreviewRun(undefined);
    setMaintenanceBase(undefined);
  };

  const edit = (flow: Flow) => {
    setPreviewFlowId(null);
    setDismissedEditorFor(null);
    setEditor(structuredClone(flow.editorFlow));
    setSidebarView('steps');
    setEditorRevision(flow.currentRevision);
    setEditorDirty(false);
    setEditorLegacy(flow.schemaVersion !== 1);
    setEditorValidation(flow.validation);
    setEditorIssues([]);
    setEditorApproval(flow.approvalStatus);
    setImportOpen(false);
    setMaintenanceBase(undefined);
    setActiveExecutionRun(undefined);
    setLiveStatus(null);
  };

  const openFlow = (flow: Flow) => {
    if (editor?.id === flow.id) {
      setPreviewFlowId(null);
      setSidebarView('steps');
      setFlowUrl(flow.id);
      return;
    }
    if (editorDirty && !window.confirm('Discard the unsaved flow draft and open this flow?')) return;
    edit(flow);
    setFlowUrl(flow.id);
  };

  const saveEditor = async () => {
    if (!editor) return;
    setManaging(true);
    setError('');
    try {
      const data = await api('/api/flows/save', { flow: editor, expectedRevision: editorRevision });
      setEditor(data.flow);
      setEditorRevision(data.flow.revision);
      setEditorDirty(false);
      setEditorLegacy(false);
      setEditorValidation(data.validation);
      setEditorApproval('blocked');
      setMaintenanceBase(undefined);
      await refresh();
      setNotice(`Saved ${data.flow.name || data.flow.id}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setManaging(false);
    }
  };

  const validateEditor = async () => {
    if (!editor) return;
    setManaging(true);
    setError('');
    try {
      const data = await api('/api/flows/validate', { flow: editor });
      setEditor(data.flow);
      setEditorValidation(data.validation);
      if (data.validation?.valid) {
        setNotice('✅ Validation successful: Flow structure is valid and ready.');
      } else {
        setError(`Validation found issues: ${data.validation?.errors?.map((e: any) => e.explanation).join(', ') || 'Review required'}`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setManaging(false);
    }
  };

  const reviewEditor = async () => {
    if (!editor || !editorRevision) return;
    setManaging(true);
    setError('');
    try {
      const data = await api('/api/flows/review', { flowId: editor.id, expectedRevision: editorRevision });
      setEditor(data.flow);
      setEditorRevision(data.flow.revision);
      setEditorDirty(false);
      await refresh();
      setNotice('Checks marked reviewed. Approve this revision separately before running it against production.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setManaging(false);
    }
  };

  const duplicate = async (flow: Flow) => {
    setManaging(true);
    setError('');
    try {
      const data = await api('/api/flows/duplicate', { flowId: flow.id });
      await refresh();
      setEditor(data.flow);
      setSidebarView('steps');
      setEditorRevision(data.flow.revision);
      setEditorDirty(false);
      setEditorLegacy(false);
      setEditorValidation(undefined);
      setEditorIssues([]);
      setEditorApproval('blocked');
      setNotice('Copy created as a draft. Approval references were removed.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setManaging(false);
    }
  };

  const moveFlow = async (index: number, delta: number) => {
    const target = index + delta;
    if (!selectedProduct || target < 0 || target >= selectedFlows.length) return;
    setManaging(true);
    setError('');
    try {
      const order = selectedFlows.map(flow => flow.id);
      const expectedOrder = [...order];
      [order[index], order[target]] = [order[target], order[index]];
      await api('/api/flows/reorder', { productId: selectedProduct.id, order, expectedOrder });
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setManaging(false);
    }
  };

  const openMaintenanceDraft = (diagnosis: FlowDiagnosis, suggestions: MaintenanceSuggestion[]) => {
    const current = flows.find(flow => flow.id === diagnosis.flowId);
    if (!current || current.currentRevision !== diagnosis.definitionRevision) {
      setError('The saved flow changed since this run; reload and review the current revision.');
      return;
    }
    try {
      const revised = applyDiagnosisSuggestions({ ...diagnosis, suggestions }, suggestions.map(item => item.id), current.editorFlow);
      setMaintenanceBase(structuredClone(current.editorFlow));
      setEditor(revised);
      setSidebarView('steps');
      setEditorRevision(current.currentRevision);
      setEditorDirty(true);
      setEditorLegacy(false);
      setEditorValidation(undefined);
      setEditorApproval('blocked');
      setPreviewRun(undefined);
      setEditorIssues(
        suggestions
          .filter(item => item.kind === 'manual-review')
          .map(item => ({ field: `Step ${item.stepId}`, stepId: item.stepId, code: 'ai-guidance', explanation: item.summary }))
      );
      setNotice('Maintenance suggestions opened as an unsaved draft. Review the diff and validate before saving.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const verifyEditor = async () => {
    if (!editor) return;
    setManaging(true);
    setError('');
    setPreviewRun(undefined);
    try {
      const data = await api('/api/flows/ai/verify', {
        flow: editor,
        inputs: {},
        baseRevision: maintenanceBase ? editorRevision : undefined
      });
      setPreviewRun(data.run);
      setNotice(`Draft verification: ${data.run.status}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setManaging(false);
    }
  };

  const creationCard = 'group relative flex min-h-[124px] w-full items-start gap-3 overflow-hidden rounded-xl border p-4 text-left shadow-sm transition-[background-color,border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 dark:focus-visible:ring-offset-slate-950';
  const neutralCard = `${creationCard} border-slate-200 bg-gradient-to-br from-white to-slate-50 text-slate-900 hover:border-teal-300 hover:from-teal-50 hover:to-white dark:border-slate-700 dark:from-[#20354d] dark:to-[#192b42] dark:text-slate-50 dark:hover:border-teal-500/70 dark:hover:from-[#244258] dark:hover:to-[#1a3547]`;
  const iconTile = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-400/20 dark:bg-teal-400/10 dark:text-teal-300';
  const arrowTile = 'absolute bottom-3 right-3 flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-600 transition-transform group-hover:translate-x-0.5 dark:bg-slate-600/40 dark:text-slate-100';

  return (
    <section className="space-y-6 text-slate-900 dark:text-slate-100">
      {/* Top Header Bar — keep the editor focused once a journey is open. */}
      {!(sidebarView === 'steps' && editor) && <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Flows</h1>
          <p className="text-sm text-slate-500">Choose a page to inspect, create or run its functional user journeys.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {sidebarView === 'steps' && editor && !showCreationOptions && !recordingActive && (
            <button type="button" onClick={() => setShowCreationOptions(true)} className="inline-flex h-11 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-teal-700 hover:bg-teal-50 dark:border-slate-700 dark:bg-slate-900 dark:text-teal-300 dark:hover:bg-slate-800"><Plus className="h-4 w-4" aria-hidden="true" />Create a new journey</button>
          )}
          {/* Mode Switch (Public / Auth) matching BrowserProfileBar design */}
          <div role="radiogroup" aria-label="Flow execution mode" className="flex shrink-0 items-center gap-1 rounded-2xl border border-slate-300 bg-slate-100 p-1 dark:border-[#29364d] dark:bg-[#101827]">
            {(['public', 'auth'] as const).map(mode => {
              const active = activeMode === mode;
              const Icon = mode === 'public' ? Globe2 : Lock;
              const isSupported = selectedProduct?.modes.includes(mode);

              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setActiveMode(mode)}
                  title={!isSupported ? `This page does not configure ${mode} mode in pages.json` : undefined}
                  className={`inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-xl border px-3 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                    active
                      ? 'border-slate-300 bg-white text-teal-700 shadow-xs dark:border-[#34455f] dark:bg-[#192438] dark:text-[#45e1cf]'
                      : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-[#9aaaca] dark:hover:text-white'
                  } ${!isSupported ? 'opacity-50' : ''}`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{mode === 'public' ? 'Public' : 'Authenticated'}</span>
                </button>
              );
            })}
          </div>

          <button
            onClick={() => void runAll()}
            disabled={busy || !runnableFlows.length}
            title="Run all validated flows for the selected page"
            className="flex h-11 items-center gap-1.5 rounded-lg bg-teal-500 px-4 font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50 transition-colors shadow-sm"
          >
            <Play className="h-4 w-4 fill-current" /> Run all flows ({runnableFlows.length})
          </button>
        </div>
      </div>}

      {!(sidebarView === 'steps' && editor && !showCreationOptions && !recordingActive) && <section aria-label="Create a new journey" className="space-y-4 rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 via-white to-teal-50/50 p-5 shadow-sm dark:border-slate-700 dark:from-[#14283d] dark:via-[#12243a] dark:to-[#101e31] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><h2 className="text-lg font-bold text-slate-900 dark:text-slate-50 sm:text-xl">Create a new journey</h2>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">Start a new flow using your preferred method.</p></div>
          {sidebarView === 'steps' && editor && !recordingActive && <button type="button" onClick={() => setShowCreationOptions(false)} className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-300">Hide options</button>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <button type="button" aria-label={recordingActive ? 'Finish & Convert Recording' : 'Record in browser'} disabled={!selectedProduct || (busy && !recordingActive)} onClick={() => recordingActive ? void stopRecordingAndImport() : void startRecording()} className={recordingActive ? `${creationCard} border-rose-300 bg-gradient-to-br from-rose-50 to-white text-slate-900 hover:from-rose-100 hover:to-white dark:border-rose-500/60 dark:from-[#3d2535] dark:to-[#242b40] dark:text-slate-50 dark:hover:from-[#492938] dark:hover:to-[#2a3045]` : `${creationCard} border-teal-300 bg-gradient-to-br from-teal-50 to-white text-slate-900 hover:border-teal-500 hover:from-teal-100 hover:to-teal-50 dark:border-teal-500/70 dark:from-[#11534f] dark:to-[#16374a] dark:text-slate-50 dark:hover:from-[#14635d] dark:hover:to-[#194253]`}>
            <span className={`${iconTile} ${recordingActive ? 'border-rose-200 bg-rose-100 text-rose-700 dark:border-rose-400/30 dark:bg-rose-400/10 dark:text-rose-300' : ''}`}><Video className="h-6 w-6" aria-hidden="true" /></span>
            <span className="min-w-0 pr-5"><span className="block text-sm font-bold leading-5">{recordingActive ? 'Finish recording' : 'Record in browser'}</span><span className="mt-2 block text-xs leading-relaxed text-slate-600 dark:text-slate-200">{recordingActive ? 'Convert the journey you just recorded into a draft flow.' : 'Perform a journey naturally on your website in a live browser.'}</span></span>
            {recordingActive && <span className="absolute right-3 top-3 rounded-full bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">Live</span>}
            <span className={arrowTile}><ArrowRight className="h-4 w-4" aria-hidden="true" /></span>
          </button>
          <button type="button" aria-label="Create Manually" disabled={busy || !selectedProduct} onClick={createManually} className={neutralCard}>
            <span className={iconTile}><MousePointer className="h-6 w-6" aria-hidden="true" /></span>
            <span className="min-w-0 pr-5"><span className="block text-sm font-bold leading-5">Create manually</span><span className="mt-2 block text-xs leading-relaxed text-slate-600 dark:text-slate-200">Build your flow step by step using discovered elements.</span></span>
            <span className={arrowTile}><ArrowRight className="h-4 w-4" aria-hidden="true" /></span>
          </button>
          <button type="button" aria-label="Import from Recording" disabled={busy || !selectedProduct} onClick={() => void openImport()} className={neutralCard}>
            <span className={iconTile}><FileDown className="h-6 w-6" aria-hidden="true" /></span>
            <span className="min-w-0 pr-5"><span className="block text-sm font-bold leading-5">Import recording</span><span className="mt-2 block text-xs leading-relaxed text-slate-600 dark:text-slate-200">Reuse a previously captured interactive session.</span></span>
            <span className={arrowTile}><ArrowRight className="h-4 w-4" aria-hidden="true" /></span>
          </button>
          <button type="button" aria-label="Generate with AI" disabled={busy || !selectedProduct} onClick={() => setAiOpen(true)} className={neutralCard}>
            <span className={iconTile}><Sparkles className="h-6 w-6" aria-hidden="true" /></span>
            <span className="min-w-0 pr-5"><span className="block text-sm font-bold leading-5">Generate with AI</span><span className="mt-2 block text-xs leading-relaxed text-slate-600 dark:text-slate-200">Describe the journey you want to test in plain English.</span></span>
            <span className={arrowTile}><ArrowRight className="h-4 w-4" aria-hidden="true" /></span>
          </button>
        </div>
      </section>}

      {/* Notifications / Errors */}
      {(error || notice) && <div className="pointer-events-none fixed right-4 top-20 z-[var(--layer-dropdown)] flex w-[min(92vw,420px)] flex-col gap-2" aria-live="polite">
        {error && <div role="alert" className="pointer-events-auto rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 shadow-lg dark:border-rose-900/60 dark:bg-rose-950/80 dark:text-rose-200"><div className="flex items-start justify-between gap-3"><span>{error}</span><button type="button" aria-label="Dismiss error" onClick={() => setError('')} className="text-xs font-semibold">Dismiss</button></div></div>}
        {notice && <div role="status" className="pointer-events-auto rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 shadow-lg dark:border-emerald-900/60 dark:bg-emerald-950/80 dark:text-emerald-200">{notice}</div>}
      </div>}

      {/* AI Modal Panel */}
      {aiOpen && <AiGenerationPanel products={products} selectedProductId={selectedProduct?.id ?? ''} onGenerated={acceptGenerated} onClose={() => setAiOpen(false)} />}

      {/* Import Modal / Picker */}
      {importOpen && (
        <div className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
          <label className="flex flex-col gap-1 text-xs font-medium">
            Saved recording from interactive watch
            <select
              aria-label="Existing recording"
              className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-800"
              value={selectedRecording}
              onChange={event => setSelectedRecording(event.target.value)}
            >
              <option value="">Select recording...</option>
              {recordings
                .filter(item => item.productId === selectedProduct?.id)
                .map(item => (
                  <option key={item.id} value={item.id}>
                    {item.id} · {item.count} actions
                  </option>
                ))}
            </select>
          </label>
          <button
            type="button"
            disabled={!selectedRecording || busy}
            onClick={() => void importSelected()}
            className="rounded bg-teal-500 px-3 py-1.5 text-xs font-bold text-slate-950 disabled:opacity-50"
          >
            Import into Editor
          </button>
          <button type="button" onClick={() => setImportOpen(false)} className="rounded border px-3 py-1.5 text-xs">
            Cancel
          </button>
          {!recordings.some(item => item.productId === selectedProduct?.id) && (
            <p className="w-full text-xs text-slate-500">
              No saved interactive watch recording for this page yet. Use "Record in browser" above to capture one!
            </p>
          )}
        </div>
      )}

      {selectedProduct && !(sidebarView === 'steps' && editor) && <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Page</span>
        <div ref={pageMenuRef} className="relative">
          <button type="button" aria-expanded={pageMenuOpen} aria-haspopup="listbox" onClick={() => setPageMenuOpen(open => !open)} className="inline-flex min-w-44 items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900 hover:border-teal-400 hover:bg-teal-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700">
            {selectedProduct.name}<ChevronDown className="h-4 w-4" aria-hidden="true" />
          </button>
          {pageMenuOpen && <div role="listbox" aria-label="Switch page" className="absolute left-0 z-30 mt-1 w-64 rounded-lg border border-slate-200 bg-white p-1 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            {products.map(product => <button key={product.id} type="button" role="option" aria-selected={product.id === selectedProduct.id} onClick={() => { if (editorDirty && !window.confirm('Discard the unsaved flow draft and switch pages?')) return; onSelectProduct(product.id); setEditor(null); setFlowUrl(null); setSidebarView('flows'); setPreviewFlowId(null); setDismissedEditorFor(null); setFlowSearch(''); setImportOpen(false); setPageMenuOpen(false); }} className={`flex w-full items-center justify-between rounded px-2 py-2 text-left text-sm ${product.id === selectedProduct.id ? 'bg-teal-50 font-semibold text-teal-800 dark:bg-teal-950 dark:text-teal-300' : 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800'}`}><span>{product.name}</span><span className="text-xs text-slate-500">{flows.filter(flow => flow.productId === product.id).length}</span></button>)}
          </div>}
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400">{selectedProduct.id} · {selectedProduct.modes.join(' / ')}</span>
      </div>}

      {/* Page-level workspace: choose a flow at left, edit steps in the center, review readiness at right. */}
      {selectedProduct && <div className={`grid min-w-0 items-start gap-4 transition-[grid-template-columns] duration-1000 ease-out ${sidebarView === 'steps' && editor && wideEditorView ? 'xl:grid-cols-[0px_minmax(0,1fr)]' : 'xl:grid-cols-[minmax(280px,320px)_minmax(0,1fr)]'}`}>
        <aside
          aria-label={sidebarView === 'steps' && editor ? 'Journey steps' : 'Flows on selected page'}
          className={`min-w-0 rounded-xl border border-slate-200 bg-slate-50/90 p-4 transition-[opacity,transform,max-width,padding,border-color] duration-1000 ease-out dark:border-slate-800 dark:bg-slate-900/80 xl:sticky xl:top-4 xl:h-[calc(100vh-7rem)] xl:overflow-y-auto xl:self-start ${
            sidebarView === 'steps' && editor && wideEditorView
              ? 'pointer-events-none max-w-0 -translate-x-3 border-transparent p-0 opacity-0'
              : 'max-w-[320px] translate-x-0 opacity-100'
          }`}
        >
          {sidebarView === 'steps' && editor ? <nav aria-label="Steps in selected flow" className="space-y-3">
            <div className="xl:sticky xl:top-4 xl:z-10 flex items-center justify-between gap-2 bg-white py-2 dark:bg-slate-900">
              <button type="button" onClick={() => { void exitEditorToAllFlows(); }} className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:text-teal-300"><ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />All flows</button>
            </div>
            <div className="border-b border-slate-200 pb-3 dark:border-slate-700"><div className="flex items-start justify-between gap-2"><h2 className="min-w-0 break-words text-sm font-bold text-slate-900 dark:text-slate-100">{editor.name || 'Untitled flow'}</h2>{selectedFlows.find(flow => flow.id === editor.id) && <button type="button" onClick={() => startRename(selectedFlows.find(flow => flow.id === editor.id)!)} aria-label={`Rename ${editor.name}`} title="Rename flow" className="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:hover:bg-slate-700 dark:hover:text-teal-300"><Pencil className="h-3.5 w-3.5" aria-hidden="true" /></button>}</div><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Journey steps ({editor.steps.length})</p></div>
            <input aria-label="Search journey steps" value={journeySearch} onChange={event => setJourneySearch(event.target.value)} placeholder="Search steps" className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200" />
            <div className="space-y-1">{editor.steps.map((step, index) => {
              if (journeySearch.trim() && !flowStepLabel(step, index, editor.steps[index + 1]).toLowerCase().includes(journeySearch.trim().toLowerCase())) return null;
              const checks = [...(step.preconditions ?? []), ...(step.expectedTransition ?? []), ...(step.assertions ?? []), ...(step.postconditions ?? [])];
              const selected = index === Math.min(selectedStepIndex, Math.max(0, editor.steps.length - 1));
              return <button key={step.id} type="button" draggable aria-pressed={selected} title={`${step.name}. Drag to reorder`} onDragStart={() => setDraggedJourneyStep(index)} onDragEnd={() => setDraggedJourneyStep(null)} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (draggedJourneyStep !== null && draggedJourneyStep !== index) { const moving = editor.steps[draggedJourneyStep]; if (window.confirm(`Move “${moving?.name || `Step ${draggedJourneyStep + 1}`}” to position ${index + 1}?`)) { const steps = [...editor.steps]; const [moved] = steps.splice(draggedJourneyStep, 1); steps.splice(index, 0, moved); setEditor({ ...editor, steps }); setEditorDirty(true); setEditorValidation(undefined); setSelectedStepIndex(index); } } setDraggedJourneyStep(null); }} onClick={() => { setSelectedStepIndex(index); setStepNavigationRequest(value => value + 1); }} className={`flex min-h-10 w-full items-center gap-2 rounded-md border px-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${draggedJourneyStep === index ? 'opacity-50' : ''} ${selected ? 'border-teal-500 bg-teal-50 dark:border-teal-400 dark:bg-teal-950/30' : 'border-transparent hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-700 dark:hover:bg-slate-800/60'}`}><GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-slate-300" /><span className="w-5 shrink-0 text-xs font-semibold text-slate-400">{String(index + 1).padStart(2, '0')}</span><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300">{step.action?.kind === 'click' ? <MousePointer className="h-3.5 w-3.5" /> : step.action?.kind === 'waitFor' ? <Clock className="h-3.5 w-3.5" /> : step.action ? <Terminal className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}</span><span className="min-w-0 flex-1 line-clamp-2 text-sm font-medium leading-5 text-slate-900 dark:text-slate-100">{flowStepLabel(step, index, editor.steps[index + 1])}</span>{checks.length > 0 && <span className={`shrink-0 text-xs ${checks.some(check => !check.criterion.verified) ? 'text-amber-600' : 'text-slate-400'}`}>{checks.length}{checks.some(check => !check.criterion.verified) ? '!' : ''}</span>}</button>;
            })}</div>
            <button type="button" onClick={() => document.querySelector<HTMLButtonElement>('[data-flow-add-step]')?.click()} className="mt-1 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-slate-300 text-sm font-medium text-teal-700 hover:border-teal-400 hover:bg-teal-50 dark:border-slate-700 dark:text-teal-300 dark:hover:bg-teal-950/20"><Plus className="h-4 w-4" />Add step</button>
            {!editor.steps.length && <p className="rounded-lg border border-dashed border-slate-300 p-3 text-xs text-slate-500 dark:border-slate-700">No steps yet. Use Add step in the editor.</p>}
          </nav> : <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 min-w-0 truncate">
              Flows on {selectedProduct.name}
            </h2>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsAddingCollection(true)}
                title="New Collection Folder"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-teal-400 hover:text-teal-700"
              >
                <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Folder</span>
              </button>
              <button
                type="button"
                onClick={createManually}
                disabled={busy}
                className="inline-flex items-center gap-1 rounded-lg bg-teal-500 px-2.5 py-1 text-xs font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New flow
              </button>
            </div>
          </div>

          {/* Quick Collection Creation Input */}
          {isAddingCollection && (
            <div className="mt-3 flex items-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50/50 p-2 dark:border-teal-800 dark:bg-teal-950/20">
              <Folder className="h-4 w-4 text-teal-600 shrink-0" />
              <input
                type="text"
                autoFocus
                placeholder="Folder name (e.g. Smoke Tests)"
                value={newCollectionName}
                onChange={e => setNewCollectionName(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && newCollectionName.trim()) {
                    handleCreateFolder(newCollectionName.trim());
                    setNewCollectionName('');
                    setIsAddingCollection(false);
                  } else if (e.key === 'Escape') {
                    setIsAddingCollection(false);
                  }
                }}
                className="min-w-0 flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-xs text-slate-900 dark:text-slate-100 outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  if (newCollectionName.trim()) {
                    handleCreateFolder(newCollectionName.trim());
                    setNewCollectionName('');
                  }
                  setIsAddingCollection(false);
                }}
                className="rounded bg-teal-600 px-2 py-1 text-xs font-bold text-white hover:bg-teal-700"
              >
                Create
              </button>
              <button
                type="button"
                onClick={() => setIsAddingCollection(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs px-1"
              >
                ✕
              </button>
            </div>
          )}

          {/* Tags Filter Bar */}
          {(() => {
            const allTags = Array.from(
              new Set(
                selectedFlows.flatMap(f => {
                  const existingTags = f.editorFlow?.tags || f.tags || [];
                  const modeTag = f.mode || f.editorFlow?.mode;
                  return modeTag && !existingTags.includes(modeTag) ? [...existingTags, modeTag] : existingTags;
                }).filter(Boolean) as string[]
              )
            ).sort();

            if (allTags.length === 0) return null;

            return (
              <div className="mt-3 flex flex-wrap items-center gap-1 border-b border-slate-200 dark:border-slate-800 pb-2">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider mr-1 flex items-center gap-0.5">
                  <Tag className="h-3 w-3" /> Tags:
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedTag('all')}
                  className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold transition-colors ${
                    selectedTag === 'all'
                      ? 'bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200'
                      : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  Any
                </button>
                {allTags.map(tag => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setSelectedTag(selectedTag === tag ? 'all' : tag)}
                    className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-xs font-medium transition-colors ${
                      selectedTag === tag
                        ? 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300 border border-cyan-400'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    <Hash className="h-2.5 w-2.5 text-cyan-500" />
                    {tag}
                  </button>
                ))}
              </div>
            );
          })()}

          <div className="mt-3 space-y-1.5">
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-slate-500 dark:border-slate-700 dark:bg-slate-800">
              <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
              <input
                aria-label="Search flows, folders and tags"
                value={flowSearch}
                onChange={event => { setFlowSearch(event.target.value); setPreviewFlowId(null); }}
                placeholder={
                  searchScope === 'folders'
                    ? 'Search folders only...'
                    : searchScope === 'flows'
                    ? 'Search flows only...'
                    : searchScope === 'tags'
                    ? 'Search tags only...'
                    : 'Search flows, folders, or tags...'
                }
                className="min-w-0 flex-1 bg-transparent text-xs text-slate-900 outline-none placeholder:text-slate-500 dark:text-slate-100"
              />
              {flowSearch && (
                <button
                  type="button"
                  onClick={() => setFlowSearch('')}
                  className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  Clear
                </button>
              )}
            </label>

            {/* Search Scope Filter Buttons */}
            <div className="flex items-center gap-1.5 text-xs px-1 text-slate-500">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider mr-0.5">Filter by:</span>
              <button
                type="button"
                onClick={() => setSearchScope(searchScope === 'folders' ? 'all' : 'folders')}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 transition-colors ${
                  searchScope === 'folders'
                    ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300 font-semibold border border-amber-300 dark:border-amber-700'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <Folder className="h-3 w-3 text-amber-500" />
                Folders
              </button>
              <button
                type="button"
                onClick={() => setSearchScope(searchScope === 'flows' ? 'all' : 'flows')}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 transition-colors ${
                  searchScope === 'flows'
                    ? 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300 font-semibold border border-teal-300 dark:border-teal-700'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <Layers className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                Flows
              </button>
              <button
                type="button"
                onClick={() => setSearchScope(searchScope === 'tags' ? 'all' : 'tags')}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 transition-colors ${
                  searchScope === 'tags'
                    ? 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300 font-semibold border border-cyan-300 dark:border-cyan-700'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <Tag className="h-3 w-3 text-cyan-500" />
                Tags
              </button>
            </div>
          </div>

          <div className="mt-3 space-y-3">
            {editor && !selectedFlows.some(flow => flow.id === editor.id) && (
              <div className="rounded-lg border border-teal-400 bg-teal-50 p-3 dark:bg-teal-950/30">
                <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">{editor.name || 'Untitled draft'}</p>
                <p className="mt-1 text-xs text-teal-700 dark:text-teal-300">Unsaved draft</p>
              </div>
            )}

            {(() => {
              const query = flowSearch.trim().toLowerCase();

              // Filter flows matching search query based on selected scope
              const filteredFlows = selectedFlows.filter(flow => {
                const col = (flow.editorFlow?.collection || flow.collection || '').toLowerCase();
                const rawTags = (flow.editorFlow?.tags || flow.tags || []);
                const modeTag = flow.mode || flow.editorFlow?.mode;
                const flowAllTags = (modeTag && !rawTags.includes(modeTag) ? [...rawTags, modeTag] : rawTags);
                const tags = flowAllTags.map(t => t.toLowerCase());
                const name = flow.name.toLowerCase();
                const id = flow.id.toLowerCase();

                let matchesSearch = true;
                if (query) {
                  if (searchScope === 'folders') {
                    // Search in folder / collection name only
                    matchesSearch = col.includes(query);
                  } else if (searchScope === 'flows') {
                    // Search in flow name or ID only
                    matchesSearch = name.includes(query) || id.includes(query);
                  } else if (searchScope === 'tags') {
                    // Search in tags only
                    matchesSearch = tags.some(t => t.includes(query));
                  } else {
                    // Search all: flow name, ID, folder, tags
                    matchesSearch = name.includes(query) || id.includes(query) || col.includes(query) || tags.some(t => t.includes(query));
                  }
                }

                if (!matchesSearch) return false;

                // Check selected collection filter
                if (selectedCollection !== 'all') {
                  const flowCol = flow.editorFlow?.collection || flow.collection || '';
                  if (flowCol !== selectedCollection) return false;
                }

                // Check selected tag filter
                if (selectedTag !== 'all') {
                  const flowTags = flow.editorFlow?.tags || flow.tags || [];
                  if (!flowTags.includes(selectedTag)) return false;
                }

                return true;
              });

              // Group filtered flows by collection / folder
              const groups = new Map<string, Flow[]>();
              
              // Include empty custom folders if no query or if scope is all/folders and matches query
              for (const customFolder of customCollections) {
                if (!query || searchScope === 'all' || searchScope === 'folders') {
                  if (!query || customFolder.toLowerCase().includes(query)) {
                    groups.set(customFolder, []);
                  }
                }
              }

              for (const flow of filteredFlows) {
                const col = flow.editorFlow?.collection || flow.collection || '';
                const list = groups.get(col) || [];
                list.push(flow);
                groups.set(col, list);
              }

              // Sorted group keys (folders first, then unfiled root)
              const groupKeys = Array.from(groups.keys()).sort((a, b) => {
                if (!a) return 1;
                if (!b) return -1;
                return a.localeCompare(b);
              });

              // Distinct collection list for "Move to" menu
              const availableCollections = Array.from(
                new Set([
                  ...customCollections,
                  ...(selectedFlows.map(f => f.editorFlow?.collection || f.collection).filter(Boolean) as string[])
                ])
              ).sort();

              if (groupKeys.length === 0 || (groupKeys.length === 1 && groupKeys[0] === '' && (groups.get('') || []).length === 0)) {
                return (
                  <p className="text-xs text-slate-500 py-3 text-center">
                    {selectedFlows.length === 0 ? 'No flows for this page yet.' : 'No matching flows, folders, or tags.'}
                  </p>
                );
              }

              return groupKeys.map(colKey => {
                const groupFlows = groups.get(colKey) || [];
                const isCollapsed = Boolean(collapsedCollections[colKey]);
                const isFolder = Boolean(colKey);

                return (
                  <div key={colKey || '__root__'} className="space-y-1.5">
                    {/* Collection Header if in a folder */}
                    {isFolder && (
                      <div className="flex items-center justify-between py-1 px-1.5 bg-slate-100/70 dark:bg-slate-800/50 rounded-md border border-slate-200/60 dark:border-slate-700/60 group/folder">
                        <button
                          type="button"
                          onClick={() => setCollapsedCollections(c => ({ ...c, [colKey]: !c[colKey] }))}
                          className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200 hover:text-teal-600 dark:hover:text-teal-400 min-w-0"
                        >
                          {isCollapsed ? <Folder className="h-3.5 w-3.5 text-amber-500 shrink-0" /> : <FolderOpen className="h-3.5 w-3.5 text-amber-500 shrink-0" />}
                          <span className="truncate">{colKey}</span>
                          <span className="text-xs font-normal text-slate-500 shrink-0">({groupFlows.length})</span>
                          <ChevronDown className={`h-3 w-3 text-slate-400 shrink-0 transition-transform ${isCollapsed ? '-rotate-90' : ''}`} />
                        </button>
                        <div className="flex items-center gap-1 opacity-80 group-hover/folder:opacity-100">
                          <button
                            type="button"
                            onClick={() => setFolderToDelete({ name: colKey, flowCount: groupFlows.length })}
                            title={`Delete folder "${colKey}"`}
                            aria-label={`Delete folder ${colKey}`}
                            className="rounded p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Flow Cards within this Collection */}
                    {!isCollapsed && (
                      <div className={`space-y-1.5 ${isFolder ? 'pl-2 border-l-2 border-amber-200 dark:border-amber-800/50 ml-1.5' : ''}`}>
                        {groupFlows.length === 0 && isFolder && (
                          <p className="text-xs text-slate-400 dark:text-slate-500 italic py-1 px-2">
                            Empty folder. Drag or move flows here.
                          </p>
                        )}
                        {groupFlows.map(flow => {
                          const active = editor?.id === flow.id;
                          const last = flow.history[0];
                          const flowIndex = selectedFlows.findIndex(item => item.id === flow.id);

                          return (
                            <div
                              key={flow.id}
                              onMouseEnter={() => setPreviewFlowId(flow.id)}
                              onFocus={() => setPreviewFlowId(flow.id)}
                              className={`rounded-lg border p-2.5 transition-colors ${
                                previewFlowId === flow.id || (active && !previewFlowId)
                                  ? 'border-teal-500 bg-teal-50/70 dark:border-teal-400 dark:bg-teal-950/20'
                                  : 'border-slate-200 bg-slate-50/40 hover:border-teal-300 dark:border-slate-700 dark:bg-slate-800/40 dark:hover:border-teal-600'
                              }`}
                            >
                              <div className="flex items-start gap-1">
                                <button
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => openFlow(flow)}
                                  className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                                >
                                  <span className="block truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                                    {flow.name}
                                  </span>
                                  <span className="mt-0.5 block truncate text-xs text-slate-500 dark:text-slate-400">
                                    {flow.id}
                                  </span>
                                  {(() => {
                                    const rawTags = flow.editorFlow?.tags || flow.tags || [];
                                    const modeTag = flow.mode || flow.editorFlow?.mode;
                                    const displayTags = modeTag && !rawTags.includes(modeTag) ? [...rawTags, modeTag] : rawTags;
                                    if (displayTags.length === 0) return null;

                                    return (
                                      <div className="mt-1 flex flex-wrap gap-1">
                                        {displayTags.map(t => {
                                          const isModeTag = t === 'auth' || t === 'public';
                                          return (
                                            <span
                                              key={t}
                                              className={`inline-flex items-center gap-0.5 rounded px-1 py-0.2 text-xs font-mono border ${
                                                isModeTag
                                                  ? t === 'auth'
                                                    ? 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700'
                                                    : 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700'
                                                  : 'bg-slate-100 dark:bg-slate-800 text-cyan-700 dark:text-cyan-300 border-slate-200 dark:border-slate-700'
                                              }`}
                                            >
                                              #{t}
                                            </span>
                                          );
                                        })}
                                      </div>
                                    );
                                  })()}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => startRename(flow)}
                                  aria-label={`Rename ${flow.name}`}
                                  title="Rename flow"
                                  className="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:hover:bg-slate-700 dark:hover:text-teal-300"
                                >
                                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>

                              <div className="mt-2 flex items-center justify-between">
                                <span
                                  className={`rounded px-1.5 py-0.5 text-xs font-semibold ${runStatusColor(last?.status ?? (canRunFlow(flow) ? 'Ready' : flow.approvalStatus === 'blocked' ? 'Blocked' : 'Draft'))}`}
                                >
                                  {last?.status ?? (canRunFlow(flow) ? 'Ready' : flow.approvalStatus === 'blocked' ? 'Blocked' : 'Draft')}
                                </span>

                                <details
                                  className="relative open:z-50"
                                  onToggle={(e) => {
                                    const details = e.currentTarget;
                                    const menu = details.querySelector('[data-flow-menu]') as HTMLElement | null;
                                    const summary = details.querySelector('summary');
                                    if (!menu || !summary) return;
                                    if (details.open) {
                                      const rect = summary.getBoundingClientRect();
                                      const menuHeight = menu.offsetHeight || 240;
                                      const spaceBelow = window.innerHeight - rect.bottom;
                                      const top = spaceBelow < menuHeight + 12 ? Math.max(8, rect.top - menuHeight - 4) : rect.bottom + 4;
                                      menu.style.position = 'fixed';
                                      menu.style.top = `${top}px`;
                                      menu.style.left = `${Math.max(8, rect.right - 196)}px`;
                                    }
                                  }}
                                >
                                  <summary
                                    aria-label={`Actions for ${flow.name}`}
                                    className="cursor-pointer list-none rounded p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
                                  >
                                    <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                                  </summary>
                                  <div data-flow-menu className="fixed z-50 flex w-48 flex-col rounded-lg border border-slate-200 bg-white p-1 text-xs shadow-xl dark:border-slate-700 dark:bg-slate-800">
                                    <button
                                      type="button"
                                      onClick={() => void run(flow)}
                                      disabled={busy || !canRunFlow(flow) || (active && editorDirty)}
                                      className="rounded px-2 py-1.5 text-left hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-700"
                                    >
                                      Run
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void duplicate(flow)}
                                      disabled={busy}
                                      className="rounded px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700"
                                    >
                                      Duplicate
                                    </button>
                                    
                                    {/* Move to Collection Submenu */}
                                    <div className="border-t border-slate-200 dark:border-slate-700 my-1 pt-1">
                                      <span className="px-2 py-0.5 text-xs font-bold text-slate-400 uppercase tracking-wider block">
                                        Collection
                                      </span>
                                      {colKey && (
                                        <button
                                          type="button"
                                          onClick={() => void moveToCollection(flow, undefined)}
                                          className="w-full text-left rounded px-2 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
                                        >
                                          Remove from collection
                                        </button>
                                      )}
                                      {availableCollections
                                        .filter(c => c !== colKey)
                                        .map(col => (
                                          <button
                                            key={col}
                                            type="button"
                                            onClick={() => void moveToCollection(flow, col)}
                                            className="w-full text-left rounded px-2 py-1 truncate hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                                          >
                                            ðŸ“ Move to {col}
                                          </button>
                                        ))}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const name = window.prompt('Enter new collection name:');
                                          if (name?.trim()) void moveToCollection(flow, name.trim());
                                        }}
                                        className="w-full text-left rounded px-2 py-1 text-teal-600 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950 font-medium"
                                      >
                                        + New collection...
                                      </button>
                                    </div>

                                    {/* Edit Tags */}
                                    <div className="border-t border-slate-200 dark:border-slate-700 my-1 pt-1">
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          const currentTags = (flow.editorFlow?.tags || flow.tags || []).join(', ');
                                          const input = window.prompt('Enter comma-separated tags for this flow:', currentTags);
                                          if (input === null) return;
                                          const tags = input.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
                                          setManaging(true);
                                          setError('');
                                          try {
                                            const updatedFlow = { ...flow.editorFlow, tags: tags.length ? tags : undefined };
                                            const data = await api('/api/flows/save', { flow: updatedFlow, expectedRevision: flow.currentRevision });
                                            await refresh();
                                            if (editor?.id === flow.id) {
                                              setEditor(data.flow);
                                              setEditorRevision(data.flow.revision);
                                            }
                                            setNotice(`Updated tags for "${flow.name}".`);
                                          } catch (e) {
                                            setError(e instanceof Error ? e.message : String(e));
                                          } finally {
                                            setManaging(false);
                                          }
                                        }}
                                        className="w-full text-left rounded px-2 py-1 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-1"
                                      >
                                        <Tag className="h-3 w-3 text-cyan-500" />
                                        Edit tags...
                                      </button>
                                    </div>

                                    <div className="border-t border-slate-200 dark:border-slate-700 my-1 pt-1">
                                      <button
                                        type="button"
                                        onClick={() => void moveFlow(flowIndex, -1)}
                                        disabled={busy || flowIndex === 0}
                                        className="w-full rounded px-2 py-1 text-left hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-700"
                                      >
                                        Move up
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void moveFlow(flowIndex, 1)}
                                        disabled={busy || flowIndex === selectedFlows.length - 1}
                                        className="w-full rounded px-2 py-1 text-left hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-700"
                                      >
                                        Move down
                                      </button>
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => void remove(flow)}
                                      disabled={busy}
                                      className="rounded px-2 py-1.5 text-left text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950 border-t border-slate-200 dark:border-slate-700 mt-1"
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </details>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              });
            })()}
          </div>
          </>}
        </aside>
        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
          {sidebarView === 'steps' && editor ? (
            <FlowEditor
              key={editor.id}
              workspace
              externalStepNavigator
              onWorkspaceViewChange={setWideEditorView}
              selectedStepIndex={selectedStepIndex}
              onSelectStep={setSelectedStepIndex}
              stepNavigationRequest={stepNavigationRequest}
              flow={editor}
              maintenanceBase={maintenanceBase}
              validation={editorValidation}
              importIssues={editorIssues}
              approvalStatus={editorApproval}
              approvalIssues={editorDirty ? [] : flows.find(flow => flow.id === editor.id)?.approvalIssues}
              targetUrl={flows.find(flow => flow.id === editor.id)?.targetUrl}
              accountScope={flows.find(flow => flow.id === editor.id)?.accountScope}
              journeyApproval={flows.find(flow => flow.id === editor.id)?.journeyApproval}
              saved={!!editorRevision && !editorDirty}
              busy={busy}
              notice={undefined}
              error={undefined}
              legacy={editorLegacy}
              modes={products.find(product => product.id === editor.productId)?.modes ?? []}
              previewRun={previewRun}
              executionRun={activeExecutionRun}
              liveStatus={liveStatus}
              running={running === editor.id}
              onChange={flow => { setEditor(flow); setEditorDirty(true); setEditorValidation(undefined); setPreviewRun(undefined); setActiveExecutionRun(undefined); }}
              onSave={() => void saveEditor()}
              onValidate={() => void validateEditor()}
              onVerify={() => void verifyEditor()}
              onRun={options => { const current = flows.find(flow => flow.id === editor.id); if (current) void run(current, options); }}
              onResetRun={() => { setActiveExecutionRun(undefined); setLiveStatus(null); }}
              onReview={() => void reviewEditor()}
              onApproveJourney={(approvedBy, valueConstraints, allowedMutations) => { void (async () => { if (!editorRevision) return; setManaging(true); setError(''); try { await api('/api/flows/approve-journey', { flowId: editor.id, expectedRevision: editorRevision, approvedBy, valueConstraints, allowedMutations }); setEditorApproval('approved'); await refresh(); setNotice('Journey revision approved for production.'); } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); } finally { setManaging(false); } })(); }}
              onClose={() => { void exitEditorToAllFlows(); }}
            />
          ) : summaryDefinition ? (
            <FlowSummary
              definition={summaryDefinition}
              savedFlow={summarySavedFlow}
              dirty={summaryDirty}
              busy={busy}
              onOpenSteps={() => { if (summarySavedFlow) openFlow(summarySavedFlow); else setSidebarView('steps'); }}
              onRun={() => { if (summarySavedFlow) void run(summarySavedFlow); }}
              onSave={() => void saveEditor()}
              onRename={summarySavedFlow ? () => startRename(summarySavedFlow) : undefined}
              onUpdateDescription={summarySavedFlow ? desc => void updateFlowDescription(summarySavedFlow, desc) : undefined}
            />
          ) : (
            <div className="flex min-h-[420px] items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900/40">
              <p>Select a flow at left or create a new one to begin.</p>
            </div>
          )}
        </div>
      </div>}

      {!products.length && !error && <p className="text-xs text-slate-500">Loading products and flows…</p>}

      {/* Flows Listing for Selected Product */}
      {selectedProduct && (
        <section className="min-w-0 space-y-4">
          {!(sidebarView === 'steps' && editor) && <details className="rounded-xl border border-slate-200 bg-white p-3 text-sm dark:border-slate-800 dark:bg-slate-900"><summary className="cursor-pointer font-semibold text-slate-700 dark:text-slate-200">Run history</summary><div className="mt-3 space-y-4">
          {selectedFlows.length === 0 && (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm dark:border-slate-800 dark:bg-slate-900">
              <Layers className="h-8 w-8 mx-auto text-slate-400 mb-2" />
              <p className="font-semibold text-slate-700 dark:text-slate-300">No journeys saved for this page yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Choose any of the creation methods above: record in browser, build manually, import a recording, or generate with AI.
              </p>
            </div>
          )}

          {selectedFlows.map((flow, index) => {
            const last = flow.history[0];
            return (
              <article
                key={flow.id}
                className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 shadow-sm"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-slate-900 dark:text-slate-100">{flow.name}</h3>
                    <p className="text-xs text-slate-500">
                      {flow.mode} · {flow.id}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => edit(flow)}
                      disabled={busy}
                      className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void duplicate(flow)}
                      disabled={busy}
                      className="rounded border border-slate-300 px-2 py-1 text-xs font-medium hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700"
                    >
                      Duplicate
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${flow.name} up`}
                      onClick={() => void moveFlow(index, -1)}
                      disabled={busy || index === 0}
                      className="rounded border border-slate-300 px-2 py-1 text-xs font-medium disabled:opacity-50 dark:border-slate-700"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${flow.name} down`}
                      onClick={() => void moveFlow(index, 1)}
                      disabled={busy || index === selectedFlows.length - 1}
                      className="rounded border border-slate-300 px-2 py-1 text-xs font-medium disabled:opacity-50 dark:border-slate-700"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => void run(flow)}
                      disabled={busy || (editor?.id === flow.id && editorDirty) || !canRunFlow(flow)}
                      className="flex items-center gap-1 rounded-lg bg-teal-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      {running === flow.id || flow.running ? 'Running…' : 'Run'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void remove(flow)}
                      disabled={busy}
                      aria-label={`Delete ${flow.name}`}
                      title="Delete this flow definition"
                      className="rounded-lg border border-rose-300 p-1.5 text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <p className="mt-3 text-xs text-slate-600 dark:text-slate-400">
                  Status: <strong>{running === flow.id || flow.running ? 'Running' : last?.status ?? 'Never run'}</strong> · Last run:{' '}
                  {last ? new Date(last.startedAt).toLocaleString() : '—'}
                </p>

                {flow.schemaVersion === 1 && (
                  <p className="mt-1 text-xs text-slate-500">
                    {!flow.validation?.valid
                      ? 'Blocked: invalid definition'
                      : !flow.validation?.executable
                      ? 'Draft: acceptance review needed'
                      : flow.approvalStatus === 'approved'
                      ? 'Approved interaction references'
                      : flow.lifecycle === 'reviewed'
                      ? 'Validated criteria · interaction approval needed'
                      : 'Validated draft'}{' '}
                    · Interaction approval: {flow.approvalStatus ?? 'blocked'}
                  </p>
                )}
                {flow.approvalIssues?.length ? <details className="mt-1 text-xs text-amber-700 dark:text-amber-300"><summary className="cursor-pointer">Run blocked: {flow.approvalIssues[0]}{flow.approvalIssues.length > 1 ? ` (and ${flow.approvalIssues.length - 1} more approval issues)` : ''}</summary><ol className="mt-2 list-decimal space-y-1 pl-5">{flow.approvalIssues.map((issue, index) => <li key={`${index}-${issue}`}>{issue}</li>)}</ol></details> : null}

                {flow.validation && !flow.validation.valid && (
                  <p className="mt-2 text-xs text-rose-600">
                    Invalid definition: {flow.validation.errors.map(issue => `${issue.field}: ${issue.explanation}`).join('; ')}
                  </p>
                )}

                {!!flow.parameters?.length && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {flow.parameters.map(parameter => (
                      <label key={parameter.name} className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                        <span>{parameter.name} ({parameter.purpose})</span>
                        {parameter.type === 'boolean' ? (
                          <input
                            type="checkbox"
                            checked={Boolean(parameterValues[`${flow.id}:${parameter.name}`] ?? parameter.default)}
                            onChange={event =>
                              setParameterValues(values => ({ ...values, [`${flow.id}:${parameter.name}`]: event.target.checked }))
                            }
                          />
                        ) : (
                          <input
                            type={parameter.type === 'number' ? 'number' : 'text'}
                            value={String(parameterValues[`${flow.id}:${parameter.name}`] ?? parameter.default ?? '')}
                            onChange={event =>
                              setParameterValues(values => ({ ...values, [`${flow.id}:${parameter.name}`]: event.target.value }))
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-600 dark:bg-slate-800"
                          />
                        )}
                      </label>
                    ))}
                  </div>
                )}

                {last?.reason && <p className="mt-2 text-xs text-rose-600">{last.reason}</p>}

                <div className="mt-3 space-y-2">
                  <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Recent history</h4>
                  {flow.history.map(run => (
                    <details key={run.id} className="rounded border border-slate-200 p-2 text-xs dark:border-slate-800" open={run === last}>
                      <summary className="cursor-pointer font-medium">
                        {new Date(run.startedAt).toLocaleString()} · {run.status}
                        {run.durationMs !== undefined && ` · ${run.durationMs} ms`}
                      </summary>
                      {run.definitionRevision && (
                        <p className="mt-1 text-xs text-slate-400">
                          Executed revision {run.definitionRevision.slice(0, 10)} · {run.category ?? 'application'}
                        </p>
                      )}
                      <ol className="mt-2 list-inside list-decimal space-y-1">
                        {run.steps.map(step => (
                          <li key={step.id}>
                            {step.name}: {step.status}
                            {step.durationMs !== undefined && ` (${step.durationMs} ms)`}
                            {step.action && (
                              <p className="ml-4 text-slate-500">
                                Action {step.action.kind}: {step.action.status} ({step.action.durationMs} ms)
                                {step.action.detail && ` — ${step.action.detail}`}
                              </p>
                            )}
                            {step.assertions?.map(check => (
                              <p key={`${check.phase}-${check.index}`} className="ml-4 text-slate-500">
                                {check.phase} {check.kind}: {check.status} ({check.durationMs} ms)
                                {check.detail && ` — ${check.detail}`}
                              </p>
                            ))}
                            {step.detail && <p className="ml-4 text-rose-600">{step.detail}</p>}
                          </li>
                        ))}
                      </ol>
                      <div className="mt-2 flex gap-3">
                        {run.screenshot && (
                          <a className="text-teal-600 underline font-medium" href={`/api/flows/artifact/${run.screenshot}`} target="_blank" rel="noreferrer">
                            Screenshot
                          </a>
                        )}
                        {run.trace && (
                          <a className="text-teal-600 underline font-medium" href={`/api/flows/artifact/${run.trace}`}>
                            Playwright trace
                          </a>
                        )}
                        {run.status !== 'passed' && (
                          <button
                            type="button"
                            onClick={() => setDiagnosingRun(`${flow.id}:${run.id}`)}
                            className="rounded border border-slate-300 px-2 py-0.5 text-xs font-semibold dark:border-slate-700"
                          >
                            Analyse Failure
                          </button>
                        )}
                      </div>
                      {diagnosingRun === `${flow.id}:${run.id}` && (
                        <FailureDiagnosisPanel
                          flowId={flow.id}
                          runId={run.id}
                          currentRevision={flow.currentRevision}
                          onDraft={openMaintenanceDraft}
                          onClose={() => setDiagnosingRun(null)}
                        />
                      )}
                    </details>
                  ))}
                </div>
              </article>
            );
          })}

          {archived.filter(item => item.productId === selectedProduct.id).length > 0 && (
            <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <h3 className="font-semibold text-xs uppercase tracking-wider text-slate-500">Archived run history</h3>
              {archived
                .filter(item => item.productId === selectedProduct.id)
                .map(item => (
                  <details key={item.flowId} className="mt-2 rounded border border-slate-200 p-2 text-xs dark:border-slate-800">
                    <summary className="cursor-pointer">
                      {item.flowId} · {item.history.length} recent runs
                    </summary>
                    {item.history.map(run => (
                      <div key={run.id} className="mt-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                        <p>
                          {new Date(run.startedAt).toLocaleString()} · {run.status}
                          {run.reason && ` · ${run.reason}`}
                        </p>
                      </div>
                    ))}
                  </details>
                ))}
            </section>
          )}
          </div></details>}
        </section>
      )}

      {renamingFlow && <div role="presentation" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
        <form role="dialog" aria-modal="true" aria-labelledby="rename-flow-title" onSubmit={event => { event.preventDefault(); void submitRename(); }} onKeyDown={event => { if (event.key === 'Escape') setRenamingFlow(null); }} className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
          <h2 id="rename-flow-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">Rename flow</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Give this journey a name you can recognize. Its ID and run history stay the same.</p>
          <label htmlFor="rename-flow-name" className="mt-5 block text-xs font-semibold text-slate-700 dark:text-slate-300">Flow name</label>
          <input id="rename-flow-name" autoFocus value={renameValue} onChange={event => { setRenameValue(event.target.value); setRenameError(''); }} maxLength={120} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100" />
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">ID: {renamingFlow.id}</p>
          {renameError && <p role="alert" className="mt-3 text-xs text-rose-600 dark:text-rose-300">{renameError}</p>}
          <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setRenamingFlow(null)} disabled={managing} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">Cancel</button><button type="submit" disabled={managing || !renameValue.trim()} className="rounded-lg bg-teal-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50">{managing ? 'Saving...' : 'Save name'}</button></div>
        </form>
      </div>}

      {/* Delete Folder Confirmation Modal */}
      {folderToDelete && (
        <div role="presentation" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-folder-title"
            onKeyDown={e => { if (e.key === 'Escape') setFolderToDelete(null); }}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="rounded-full bg-rose-100 p-2 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400 shrink-0">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h3 id="delete-folder-title" className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Delete folder "{folderToDelete.name}"?
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  This folder currently contains{' '}
                  <strong className="text-slate-700 dark:text-slate-200">
                    {folderToDelete.flowCount} {folderToDelete.flowCount === 1 ? 'flow' : 'flows'}
                  </strong>
                  .
                </p>
              </div>
            </div>

            <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300 border border-amber-200 dark:border-amber-900/40">
              {folderToDelete.flowCount > 0 ? (
                <span>
                  You can choose to delete the folder while keeping its <strong>{folderToDelete.flowCount} flow(s)</strong> (moving them to unfiled root), or delete the folder and all its flows permanently.
                </span>
              ) : (
                <span>This folder is empty. Deleting it will remove it from your folder list.</span>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setFolderToDelete(null)}
                disabled={busy}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Cancel
              </button>

              {folderToDelete.flowCount > 0 && (
                <button
                  type="button"
                  onClick={() => void confirmDeleteFolder(folderToDelete.name, false)}
                  disabled={busy}
                  className="rounded-lg border border-teal-500 px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-teal-950/30"
                >
                  Keep flows (unfile)
                </button>
              )}

              <button
                type="button"
                onClick={() => void confirmDeleteFolder(folderToDelete.name, folderToDelete.flowCount > 0)}
                disabled={busy}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {folderToDelete.flowCount > 0
                  ? `Delete folder & ${folderToDelete.flowCount} flow(s)`
                  : 'Delete folder'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Live Run Execution Drawer (Side Drawer with Play/Pause and real-time step progress) */}
      {liveDrawerOpen && (
        <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col bg-white shadow-2xl border-l border-slate-200 dark:bg-slate-900 dark:border-slate-800">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
            <div className="flex items-center gap-2">
              <span className={`h-2.5 w-2.5 rounded-full ${running ? (liveStatus?.paused ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500 animate-pulse') : 'bg-slate-400'}`} />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {running ? (liveStatus?.paused ? 'Execution Paused' : 'Live Execution') : 'Run Finished'}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              {running && (
                <>
                  <button
                    type="button"
                    onClick={triggerAssistNow}
                    title="Click here to immediately point out the element on screen without waiting for timeout"
                    className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-2.5 py-1 text-xs font-bold text-slate-950 shadow-sm hover:bg-amber-400 transition-colors"
                  >
                    <span>ðŸ’¡</span> Help This Step
                  </button>
                  <button
                    type="button"
                    onClick={stopLiveRun}
                    title="Stop flow execution and close browser"
                    className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white shadow-sm hover:bg-rose-500 transition-colors"
                  >
                    <span>⏹</span> Stop
                  </button>
                  <button
                    type="button"
                    onClick={togglePause}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold shadow-sm transition-colors ${
                      liveStatus?.paused
                        ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                        : 'bg-slate-700 text-white hover:bg-slate-600'
                    }`}
                  >
                    {liveStatus?.paused ? (
                      <>
                        <Play className="h-3 w-3 fill-current" /> Resume
                      </>
                    ) : (
                      <>
                        <span className="font-bold">⏸</span> Pause
                      </>
                    )}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  const wasHeaded = Boolean(liveStatus?.headed);
                  const isRunFinished = !running;
                  setLiveDrawerOpen(false);
                  if (wasHeaded && isRunFinished) {
                    window.location.reload();
                  }
                }}
                className="rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Subheader info */}
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-100/60 px-4 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
            <span>Mode: <strong>{liveStatus?.headed ? 'ðŸ‘ï¸ Headed Browser' : 'Headless'}</strong></span>
            {liveStatus?.logs?.length ? (
              <span>Step {liveStatus.logs[liveStatus.logs.length - 1].stepIndex + 1} of {liveStatus.logs[liveStatus.logs.length - 1].totalSteps}</span>
            ) : (
              <span>Preparing environment...</span>
            )}
          </div>

          {/* Live Step Logs List */}
          <div
            ref={liveLogsRef}
            onScroll={handleLiveLogsScroll}
            className="flex-1 overflow-y-auto p-4 space-y-3 font-mono text-xs"
          >
            {(!liveStatus?.logs || liveStatus.logs.length === 0) ? (
              <div className="flex flex-col items-center justify-center h-48 text-center text-slate-400">
                <p>Launching browser and checking session state...</p>
                <span className="mt-2 text-xs text-slate-500">Headed window will appear on your desktop.</span>
              </div>
            ) : (
              liveStatus.logs.map((log, index) => (
                <div
                  key={`${index}-${log.timestamp}`}
                  className={`rounded-lg border p-2.5 transition-all ${
                    log.status === 'starting'
                      ? 'border-blue-300 bg-blue-50/50 dark:border-blue-800 dark:bg-blue-950/20 text-blue-900 dark:text-blue-200'
                      : log.status === 'passed'
                      ? 'border-emerald-300 bg-emerald-50/50 dark:border-emerald-800 dark:bg-emerald-950/20 text-emerald-900 dark:text-emerald-200'
                      : 'border-rose-300 bg-rose-50/50 dark:border-rose-800 dark:bg-rose-950/20 text-rose-900 dark:text-rose-200'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs">
                      Step {log.stepIndex + 1}: {log.stepName}
                    </span>
                    <span className="rounded px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wider">
                      {log.status}
                    </span>
                  </div>
                  {log.detail && (
                    <p className="mt-1.5 text-xs text-rose-700 dark:text-rose-300 break-words font-sans">
                      {log.detail}
                    </p>
                  )}
                </div>
              ))
            )}
            {!liveLogsAutoScroll && liveStatus?.logs?.length ? (
              <button
                type="button"
                onClick={() => {
                  setLiveLogsAutoScroll(true);
                  const container = liveLogsRef.current;
                  if (container) container.scrollTop = container.scrollHeight;
                }}
                className="sticky bottom-2 mx-auto block rounded-full bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-lg hover:bg-teal-500"
              >
                Jump to latest output
              </button>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
