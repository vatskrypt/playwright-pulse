import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  HelpCircle,
  Info,
  ShieldCheck,
  ShieldAlert,
  Play,
  Save,
  Check,
  X,
  Sparkles,
  ArrowRight,
  MoveUp,
  MoveDown,
  Sliders,
  Layers,
  Eye,
  FileCheck,
  RotateCcw,
  Settings,
  Database,
  ExternalLink,
  Code,
  Copy,
  GripVertical,
  History,
  Undo2,
  Redo2,
  Maximize2,
  Minimize2,
  FileText,
  Search,
  Crosshair,
  MoreHorizontal
} from 'lucide-react';
import type { FlowDefinitionV1, FlowStepV1, FlowAssertion, FlowAction, FlowValue, FlowLocator, FlowDataset, FlowDatasetScenario } from '../../../../playwright-perf/src/flowSchema.ts';
import type { FlowIssue, FlowValidation } from '../../../../playwright-perf/src/flowValidation.ts';
import type { CheckSuggestion, FlowSuggestionReport } from '../../../../playwright-perf/src/flowSuggestions.ts';
import { ChangeInspectorWorkspace } from './ChangeInspectorWorkspace';
import { recordedStepName } from './recordedStepName';
import { lintDynamicLocator, getReadableTarget, normalizeComplexLocator, type DynamicLocatorWarning } from './flowLocatorUtils';
import { useFlowEditor } from './useFlowEditor';
import type { JourneyValueConstraint, ApprovedNetworkMutation } from '../../../../playwright-perf/src/journeyApproval.ts';
import type { MutationCandidate, MutationEvidenceReport } from '../../../../playwright-perf/src/mutationEvidence.ts';

export type DiscoveryOption = {
  id: string;
  name: string;
  selector: string;
  framePath: string[];
  type?: string;
  matchCount?: number;
};

type Props = {
  flow: FlowDefinitionV1;
  workspace?: boolean;
  externalStepNavigator?: boolean;
  onWorkspaceViewChange?: (wide: boolean) => void;
  selectedStepIndex?: number;
  onSelectStep?: (index: number) => void;
  stepNavigationRequest?: number;
  validation?: FlowValidation;
  importIssues?: FlowIssue[];
  approvalStatus?: string;
  approvalIssues?: string[];
  targetUrl?: string;
  accountScope?: string;
  journeyApproval?: any;
  maintenanceBase?: FlowDefinitionV1;
  saved: boolean;
  busy: boolean;
  notice?: string;
  error?: string;
  legacy: boolean;
  modes: string[];
  previewRun?: {
    status: string;
    reason?: string;
    steps: {
      id: string;
      name: string;
      status: string;
      detail?: string;
      action?: { kind: string; status: string };
      assertions?: { phase: string; kind: string; status: string; detail?: string }[];
    }[];
    screenshot?: string;
    trace?: string;
  };
  onVerify?: () => void;
  onChange: (flow: FlowDefinitionV1) => void;
  onSave: () => void;
  onValidate: () => void;
  onRun: (options?: { headed?: boolean; inputs?: Record<string, string | number | boolean> }) => void;
  onReview: () => void;
  onApproveJourney?: (approvedBy: string, constraints: JourneyValueConstraint[], allowedMutations?: ApprovedNetworkMutation[]) => void;
  onClose: () => void;
};

const fieldClass = 'rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 transition-colors focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-teal-400';
const smallBtnClass = 'rounded border border-slate-300 px-2 py-1 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors';
const splitFrames = (text: string) => text.split(',').map(part => part.trim()).filter(Boolean);
const parseNumber = (text: string) => (text === '' ? undefined : Number(text));
const mutationKey = (mutation: ApprovedNetworkMutation) => `${mutation.method}:${mutation.allowedOrigin ?? ''}:${mutation.pathPattern}`;
const broadenMutationCandidates = (candidates: MutationCandidate[]): MutationCandidate[] => {
  const grouped = new Map<string, MutationCandidate>();
  for (const item of candidates) {
    const segments = item.mutation.pathPattern.split('/').filter(Boolean);
    const pathPattern = segments.length ? `/${segments[0]}/**` : '/**';
    const { maxCount: _previousLimit, ...mutationWithoutLimit } = item.mutation;
    const mutation: ApprovedNetworkMutation = {
      ...mutationWithoutLimit,
      pathPattern,
      purpose: `Broad same-origin ${segments[0] || 'API'} service group`
    };
    const key = mutationKey(mutation);
    const existing = grouped.get(key);
    if (existing) {
      existing.observedCount += item.observedCount;
      if (item.status === 'blocked') existing.status = 'blocked';
      if (!item.currentRevision) existing.currentRevision = false;
      existing.stepId = undefined;
      existing.stepName = 'Multiple observed steps';
    } else {
      grouped.set(key, {
        ...item,
        mutation,
        stepId: undefined,
        stepName: 'Multiple observed steps'
      });
    }
  }
  return [...grouped.values()];
};
const newAssertion = (): FlowAssertion => ({ kind: 'visible', target: '', criterion: { source: 'user-defined', verified: false } });
const newStep = (index: number): FlowStepV1 => ({
  id: `step-${crypto.randomUUID().slice(0, 8)}`,
  name: `Step ${index + 1}`,
  risk: 'read-only',
  assertions: []
});

/**
 * Human-readable Element Picker with automatic locator resolution and candidate verification.
 */
function ElementPicker({
  value,
  onChange,
  label,
  options,
  suggestions = [],
  productId,
  mode,
  preconditions = [],
  onPreconditionsDiscovered
}: {
  value: FlowLocator;
  onChange: (value: FlowLocator) => void;
  label: string;
  options: DiscoveryOption[];
  suggestions?: CheckSuggestion[];
  productId?: string;
  mode?: 'public' | 'auth';
  preconditions?: Array<{ action: string; target: string; framePath?: string[] }>;
  onPreconditionsDiscovered?: (preconditions: Array<{ action: string; target: string; framePath: string[] }>) => void;
}) {
  const [showRaw, setShowRaw] = useState(false);
  const [showAlternatives, setShowAlternatives] = useState(false);
  const [verifiedTarget, setVerifiedTarget] = useState<boolean | null>(null);
  const [isPickingInBrowser, setIsPickingInBrowser] = useState(false);
  const [pickerNotice, setPickerNotice] = useState<string | null>(null);
  const [isTestingSelector, setIsTestingSelector] = useState(false);
  const [testResult, setTestResult] = useState<{
    tested: boolean;
    success?: boolean;
    count?: number;
    visibleCount?: number;
    unique?: boolean;
    isStrictModeSafe?: boolean;
    elements?: Array<{ tag: string; className: string; text: string; contextHeader?: string; visible: boolean }>;
    candidateResults?: Record<string, {
      selector: string;
      count: number;
      visibleCount: number;
      unique: boolean;
      elements?: Array<{ tag: string; text: string; contextHeader?: string }>;
    }>;
    error?: string;
  } | null>(null);
  const [searchFilter, setSearchFilter] = useState('');
  const [filterActive, setFilterActive] = useState(false);

  // Clean, deduplicate and rank discovered element options
  const processedOptions = useMemo(() => {
    const seen = new Set<string>();
    const cleaned: Array<DiscoveryOption & { isPrimaryFrame: boolean }> = [];

    for (const opt of options) {
      const key = `${(opt.framePath ?? []).join('|')}::${opt.selector}`;
      if (seen.has(key)) continue;
      seen.add(key);

      // Clean fallback names
      let name = (opt.name || '').trim();
      if (!name || name.toLowerCase() === 'element') {
        name = opt.selector.length <= 25 ? opt.selector : `<${opt.type || 'element'}>`;
      }
      if (name.length > 36) {
        name = name.slice(0, 33) + '...';
      }

      // Check if element belongs to active frame
      const currentFrameStr = (value.framePath ?? []).join(',');
      const optFrameStr = (opt.framePath ?? []).join(',');
      const isPrimaryFrame = currentFrameStr === optFrameStr || optFrameStr.includes('frame-master');

      cleaned.push({
        ...opt,
        name,
        isPrimaryFrame
      });
    }

    // Rank: primary frame first, then by match count / uniqueness, then alphabetical
    cleaned.sort((a, b) => {
      if (a.isPrimaryFrame && !b.isPrimaryFrame) return -1;
      if (!a.isPrimaryFrame && b.isPrimaryFrame) return 1;
      return a.name.localeCompare(b.name);
    });

    if (!searchFilter.trim()) return cleaned;
    const q = searchFilter.toLowerCase();
    return cleaned.filter(o =>
      o.name.toLowerCase().includes(q) ||
      o.selector.toLowerCase().includes(q) ||
      (o.type && o.type.toLowerCase().includes(q)) ||
      (o.framePath && o.framePath.some(f => f.toLowerCase().includes(q)))
    );
  }, [options, value.framePath, searchFilter]);

  // Selector Linter: Detect hardcoded numbers or currency in target locators
  const dynamicLinterWarning = useMemo(() => {
    return lintDynamicLocator(value.target || '');
  }, [value.target]);

  const startInteractivePick = async () => {
    setIsPickingInBrowser(true);
    setPickerNotice('Opening visible browser. Interact freely, then Alt+Click (or Shift+Click) your target element...');
    try {
      const response = await fetch('/api/flows/interactive-pick', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: productId || 'vest-studio',
          mode: mode || 'auth',
          prompt: `Select element for ${label}`
        })
      });
      const data = await response.json();
      if (response.ok && data.success && data.result) {
        const nextLocator = {
          ...value,
          target: data.result.target,
          framePath: data.result.framePath || []
        };
        onChange(nextLocator);
        if (data.result.preconditions && data.result.preconditions.length > 0 && onPreconditionsDiscovered) {
          onPreconditionsDiscovered(data.result.preconditions);
        }
        setPickerNotice(`Selected: ${data.result.target}`);
        setTimeout(() => setPickerNotice(null), 4000);

        // Auto-test selected locator and its suggested alternatives on the live page immediately!
        setTimeout(() => {
          testTargetLocator(nextLocator);
        }, 100);
      } else if (data.cancelled) {
        setPickerNotice('Element picking cancelled.');
        setTimeout(() => setPickerNotice(null), 3000);
      } else {
        setPickerNotice(`Error: ${data.error || 'Failed picking element'}`);
      }
    } catch (err: any) {
      setPickerNotice(`Error: ${err?.message || String(err)}`);
    } finally {
      setIsPickingInBrowser(false);
    }
  };

  const testTargetLocator = async (targetLocator: FlowLocator) => {
    const normalizedTarget = normalizeComplexLocator(targetLocator.target);
    if (!normalizedTarget || !normalizedTarget.trim()) {
      setPickerNotice('Enter or pick a target selector first.');
      setTimeout(() => setPickerNotice(null), 3000);
      return;
    }
    // If normalization fixed an invalid selector, update the component value
    if (normalizedTarget !== targetLocator.target) {
      onChange({ ...targetLocator, target: normalizedTarget });
    }
    setIsTestingSelector(true);
    setTestResult(null);
    try {
      // Gather all candidate suggestions alongside the primary target so all are verified
      const candidatesToTest = [normalizedTarget];
      const lintWarning = lintDynamicLocator(normalizedTarget);
      if (lintWarning?.suggestions) {
        for (const s of lintWarning.suggestions) {
          if (!candidatesToTest.includes(s.selector)) {
            candidatesToTest.push(s.selector);
          }
        }
      }
      const response = await fetch('/api/flows/test-selector', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          selector: normalizedTarget,
          candidates: candidatesToTest,
          framePath: targetLocator.framePath || [],
          productId: productId || 'vest-studio',
          mode: mode || 'auth',
          preconditions: preconditions && preconditions.length > 0 ? preconditions : undefined
        })
      });
      const data = await response.json();
      if (response.ok && data.success) {
        setTestResult({
          tested: true,
          success: true,
          count: data.count,
          visibleCount: data.visibleCount,
          unique: data.unique,
          isStrictModeSafe: data.isStrictModeSafe,
          elements: data.elements,
          candidateResults: data.candidateResults
        });
      } else {
        setTestResult({
          tested: true,
          success: false,
          error: data.error || 'Failed testing selector'
        });
      }
    } catch (err: any) {
      setTestResult({
        tested: true,
        success: false,
        error: err?.message || String(err)
      });
    } finally {
      setIsTestingSelector(false);
    }
  };

  const testCurrentSelector = () => testTargetLocator(value);

  // Check if target is a potentially ambiguous selector (e.g. bare tag like 'summary' or 'button')
  const isBareTag = /^[a-z][a-z0-9]*$/i.test((value.target || '').trim());

  // Find exact match or best candidate in options
  const matched = options.find(
    o => o.selector === value.target && (o.framePath ?? []).join(',') === (value.framePath ?? []).join(',')
  );

  // Find alternative candidates matching the element's name/tag
  const alternatives = options.filter(
    o => o.selector !== value.target && (
      (matched && o.name === matched.name) ||
      (value.target && o.selector.includes(value.target)) ||
      (matched && o.name.toLowerCase().includes(matched.name.toLowerCase()))
    )
  ).slice(0, 4);

  // Extract recorded target suggestions from suggestions list
  const suggestedTargets = Array.from(
    new Map(
      suggestions
        .filter(s => s.assertion?.target && s.assertion.target !== value.target)
        .map(s => [s.assertion.target, { target: s.assertion.target, framePath: s.assertion.framePath ?? [], name: s.elementName || s.assertion.target, changeType: s.changeType }])
    ).values()
  ).slice(0, 6);

  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex items-center justify-between">
        <label className="text-sm font-medium text-slate-700 dark:text-slate-300">{label} Target</label>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isPickingInBrowser}
            onClick={startInteractivePick}
            className="flex items-center gap-1 rounded bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-700 hover:bg-teal-100 disabled:opacity-50 dark:bg-teal-950 dark:text-teal-300"
            title="Open visible browser to interact and pick this element"
          >
            <Crosshair className="h-3 w-3" />
            {isPickingInBrowser ? 'Picking in browser...' : 'Pick in Live Browser'}
          </button>
          <button
            type="button"
            disabled={isTestingSelector || !value.target}
            onClick={testCurrentSelector}
            className="flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            title="Resolve and test this selector against live DOM without running test"
          >
            <Play className={`h-3 w-3 ${isTestingSelector ? 'animate-spin' : ''}`} />
            {isTestingSelector ? 'Resolving...' : 'Test Selector'}
          </button>
          {alternatives.length > 0 && (
            <button
              type="button"
              onClick={() => setShowAlternatives(!showAlternatives)}
              className="text-xs text-teal-600 hover:underline dark:text-teal-400"
            >
              {showAlternatives ? 'Hide alternatives' : `Choose another (${alternatives.length})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowRaw(!showRaw)}
            className="text-xs text-teal-600 hover:underline dark:text-teal-400 flex items-center gap-0.5"
          >
            <Code className="h-3 w-3" />
            {showRaw ? 'Hide selector details' : 'Edit raw selector'}
          </button>
        </div>
      </div>

      {pickerNotice && (
        <div className="text-xs font-medium text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 rounded p-1.5 flex items-center gap-1.5 animate-pulse">
          <Sparkles className="h-3 w-3 shrink-0" />
          <span>{pickerNotice}</span>
        </div>
      )}

      {/* Search and Element Filter Bar */}
      {options.length > 5 && (
        <div className="flex items-center gap-1.5 pb-1">
          <input
            className={`${fieldClass} py-1 px-2 w-full`}
            value={searchFilter}
            onChange={e => setSearchFilter(e.target.value)}
            placeholder="Search elements by text, tag, or selector..."
          />
          {searchFilter && (
            <button
              type="button"
              className="text-xs text-slate-400 hover:text-slate-600 px-1"
              onClick={() => setSearchFilter('')}
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* Primary Human-Readable Element Picker */}
      {processedOptions.length > 0 ? (
        <select
          className={`${fieldClass} w-full min-w-0`}
          value={matched ? `${matched.selector}|${matched.framePath.join(',')}` : '__custom__'}
          onChange={event => {
            const val = event.target.value;
            if (val === '__custom__') {
              setShowRaw(true);
            } else {
              const [selector, frameStr] = val.split('|');
              onChange({
                ...value,
                target: selector,
                framePath: frameStr ? frameStr.split(',') : []
              });
              setVerifiedTarget(true);
            }
          }}
        >
          <option value="">Choose an element from page...</option>
          {processedOptions.map((item, index) => {
            const frameInfo = item.framePath.length ? `[${item.framePath.join(' > ')}]` : '[main]';
            const typeInfo = item.type ? `<${item.type}>` : '';
            const matchInfo = item.matchCount ? `· ${item.matchCount} match` : '';
            return (
              <option key={`${item.id}-${index}`} value={`${item.selector}|${item.framePath.join(',')}`}>
                {item.name}  {typeInfo}  {frameInfo} {matchInfo}
              </option>
            );
          })}
          <option value="__custom__">Custom selector...</option>
        </select>
      ) : options.length > 0 && searchFilter ? (
        <div className="p-2 text-xs text-slate-500 bg-slate-50 dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span>No elements match "{searchFilter}"</span>
          <button type="button" className="text-teal-600 font-semibold" onClick={() => setSearchFilter('')}>Reset</button>
        </div>
      ) : (
        <input
          className={`${fieldClass} w-full min-w-0`}
          value={value.target}
          onChange={event => onChange({ ...value, target: event.target.value })}
          placeholder="e.g. #search-input or button[name=Submit]"
        />
      )}

      {/* At-a-glance raw selector preview when Custom selector is active */}
      {!matched && value.target && !showRaw && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-100/70 px-2 py-1 text-sm font-mono text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
          <div className="flex items-center gap-1.5 min-w-0 overflow-hidden text-ellipsis">
            <span className="rounded bg-teal-100 px-1 py-0.5 text-xs font-semibold text-teal-800 dark:bg-teal-950 dark:text-teal-300 shrink-0 font-sans">
              Raw
            </span>
            <span className="truncate select-all" title={value.target}>
              {value.target}
            </span>
            {value.framePath && value.framePath.length > 0 && (
              <span className="text-xs text-slate-400 font-sans shrink-0">
                (frame: {value.framePath.join(' > ')})
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowRaw(true)}
            className="text-xs text-teal-600 hover:underline dark:text-teal-400 font-sans font-medium shrink-0"
          >
            Edit
          </button>
        </div>
      )}

      {/* Test Selector Resolution Result Banner */}
      {testResult && testResult.tested && (
        <div className={`rounded-lg border p-2.5 text-xs space-y-2 ${
          testResult.success && testResult.unique
            ? 'border-emerald-300 bg-emerald-50/90 text-emerald-950 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-200'
            : testResult.success && testResult.count && testResult.count > 1
            ? 'border-amber-300 bg-amber-50/90 text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200'
            : 'border-rose-300 bg-rose-50/90 text-rose-950 dark:border-rose-700/60 dark:bg-rose-950/40 dark:text-rose-200'
        }`}>
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 font-bold">
              {testResult.success && testResult.unique ? (
                <>
                  <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>Unique Match (1 of 1 element) — Strict Mode Safe</span>
                </>
              ) : testResult.success && testResult.count && testResult.count > 1 ? (
                <>
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>Ambiguous Match: resolved to {testResult.count} elements ({testResult.visibleCount} visible)</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
                  <span>{testResult.error || `No match found (0 elements resolved)`}</span>
                </>
              )}
            </div>
            <button
              type="button"
              className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 font-semibold"
              onClick={() => setTestResult(null)}
            >
              ✕
            </button>
          </div>

          {/* Detailed preview of resolved elements */}
          {testResult.elements && testResult.elements.length > 0 && (
            <div className="border-t border-slate-200/80 dark:border-slate-800/60 pt-2 space-y-1.5">
              <span className="text-xs font-semibold uppercase tracking-wider opacity-75 block">
                Resolved DOM Elements:
              </span>
              <div className="space-y-1">
                {testResult.elements.map((el, i) => (
                  <div key={i} className="flex items-center justify-between gap-2 rounded bg-white/80 p-1.5 border border-slate-200 dark:border-slate-800 dark:bg-slate-900/80">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 font-mono text-xs">
                        <span className="font-bold text-teal-700 dark:text-teal-300">&lt;{el.tag}&gt;</span>
                        {(() => {
                          const cls = typeof el.className === 'string' ? el.className : (typeof el.className === 'object' && el.className && 'baseVal' in el.className ? String((el.className as any).baseVal) : '');
                          if (!cls.trim()) return null;
                          const parts = cls.trim().split(/\s+/).slice(0, 2);
                          return <span className="text-slate-400 truncate">.{parts.join('.')}</span>;
                        })()}
                        {el.contextHeader && (
                          <span className="font-sans text-xs bg-slate-100 dark:bg-slate-800 px-1 rounded text-slate-600 dark:text-slate-300">
                            Card: "{el.contextHeader}"
                          </span>
                        )}
                      </div>
                      {el.text && (
                        <div className="mt-0.5 space-y-0.5">
                          <p className="text-xs text-slate-700 dark:text-slate-300 font-semibold truncate">
                            "{el.text}"
                          </p>
                          {(() => {
                            const numMatch = el.text.match(/[₹$€£]?\s*([0-9,]+(?:\.[0-9]+)?)/);
                            if (numMatch && numMatch[1]) {
                              const cleanNum = numMatch[1].replace(/,/g, '');
                              return (
                                <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-teal-700 bg-teal-50 dark:bg-teal-950/60 dark:text-teal-300 px-1.5 py-0.2 rounded border border-teal-200/80 dark:border-teal-800/60">
                                  <span>Parsed Numeric:</span>
                                  <span className="text-emerald-700 dark:text-emerald-300">{cleanNum}</span>
                                </span>
                              );
                            }
                            return null;
                          })()}
                        </div>
                      )}
                    </div>
                    {testResult.count && testResult.count > 1 && (
                      <button
                        type="button"
                        className="shrink-0 rounded bg-teal-600 hover:bg-teal-500 px-2 py-0.5 text-xs font-bold text-white shadow-xs"
                        onClick={() => {
                          const nthSelector = `${value.target} >> nth=${i}`;
                          onChange({ ...value, target: nthSelector });
                          setVerifiedTarget(true);
                          setTestResult(null);
                        }}
                        title={`Pin to index ${i} to make selector unique`}
                      >
                        Pin #{i + 1}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Suggested targets from recorded run */}
      {suggestedTargets.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-xs font-medium text-slate-500 flex items-center gap-1">
            <Sparkles className="h-2.5 w-2.5 text-teal-600 dark:text-teal-400" /> Recorded targets:
          </span>
          {suggestedTargets.map((st, i) => (
            <button
              key={i}
              type="button"
              className="inline-flex items-center gap-1 rounded bg-teal-50 px-1.5 py-0.5 text-xs font-mono text-teal-700 hover:bg-teal-100 border border-teal-200/80 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800/60 transition-colors"
              onClick={() => {
                onChange({ ...value, target: st.target, framePath: st.framePath });
                setVerifiedTarget(true);
              }}
              title={`Switch target to ${st.target}`}
            >
              <span>{st.target}</span>
              {st.changeType && <span className="text-xs text-teal-600/70 font-sans">({st.changeType})</span>}
            </button>
          ))}
        </div>
      )}

      {/* Ambiguity notice & resolution prompt only when ambiguous */}
      {isBareTag && !matched && (
        <div className="rounded-md border border-amber-200 bg-amber-50/70 p-2 text-xs text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-300 flex items-center justify-between gap-2">
          <div className="space-y-0.5 min-w-0">
            <span className="font-semibold flex items-center gap-1">
              <AlertTriangle className="h-3 w-3 text-amber-600 shrink-0" /> Potentially ambiguous locator ("{value.target}")
            </span>
            <p className="text-xs text-slate-500">
              Requires uniqueness and target verification. Pick a discovered candidate from the dropdown.
            </p>
          </div>
          <button
            type="button"
            className="rounded bg-teal-600 px-2 py-1 text-xs font-semibold text-white hover:bg-teal-700 shrink-0"
            onClick={() => {
              if (alternatives.length > 0) {
                onChange({ ...value, target: alternatives[0].selector, framePath: alternatives[0].framePath });
                setVerifiedTarget(true);
              } else {
                setVerifiedTarget(true);
              }
            }}
          >
            Verify locator
          </button>
        </div>
      )}

      {verifiedTarget && (
        <p className="text-xs text-teal-600 dark:text-teal-400 font-medium flex items-center gap-1">
          <Check className="h-3 w-3" /> Locator verified against DOM discovery.
        </p>
      )}

      {/* Dynamic Linter Warning Banner when numbers/amounts are detected in selector */}
      {dynamicLinterWarning && (
        <div className="rounded-lg border border-amber-300 bg-amber-50/90 p-2.5 text-xs text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200 space-y-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <span className="font-bold text-xs text-amber-900 dark:text-amber-100 flex items-center gap-1.5">
                Dynamic Value Warning: Hardcoded "{dynamicLinterWarning.hardcodedValue}" in Locator
              </span>
              <p className="text-xs text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
                If the amount changes or you test with another input, this selector will time out. Anchor on the label or structure instead of the number.
              </p>
            </div>
          </div>

          {dynamicLinterWarning.suggestions.length > 0 && (
            <div className="border-t border-amber-200/80 dark:border-amber-800/60 pt-2 space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 block">
                Suggested Alternatives:
              </span>
              <div className="space-y-1">
                {dynamicLinterWarning.suggestions.map((sug, idx) => {
                  const candidateResolution = testResult?.candidateResults?.[sug.selector];
                  return (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 rounded bg-white/90 p-1.5 border border-amber-200 dark:border-amber-800/60 dark:bg-slate-900/80"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <code className="text-xs font-bold text-amber-900 dark:text-amber-200 font-mono">
                            {sug.selector}
                          </code>
                          {candidateResolution && (
                            candidateResolution.unique ? (
                              <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-[10px] font-bold">
                                🟢 Resolves (1 of 1)
                              </span>
                            ) : candidateResolution.count > 1 ? (
                              <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 text-[10px] font-bold">
                                🟡 {candidateResolution.count} matches
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.2 rounded bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 text-[10px] font-bold">
                                🔴 0 matches
                              </span>
                            )
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {sug.reason}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="shrink-0 rounded bg-teal-600 hover:bg-teal-500 px-2 py-0.5 text-xs font-bold text-white shadow-xs transition-colors"
                        onClick={() => {
                          onChange({ ...value, target: sug.selector });
                          setVerifiedTarget(true);
                        }}
                      >
                        Apply Fix
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Alternative candidate selectors list */}
      {showAlternatives && alternatives.length > 0 && (
        <div className="rounded-md border border-slate-200 bg-slate-50/90 p-2 text-xs dark:border-slate-800 dark:bg-slate-900/60 space-y-1.5">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Discovered Candidates for this Element:
          </span>
          <div className="space-y-1">
            {alternatives.map((alt, i) => (
              <button
                key={i}
                type="button"
                className="w-full text-left p-1.5 rounded hover:bg-white dark:hover:bg-slate-800 flex items-center justify-between group border border-transparent hover:border-slate-200 dark:hover:border-slate-700"
                onClick={() => {
                  onChange({ ...value, target: alt.selector, framePath: alt.framePath });
                  setShowAlternatives(false);
                  setVerifiedTarget(true);
                }}
              >
                <div className="min-w-0">
                  <p className="font-semibold text-xs text-slate-800 dark:text-slate-200 truncate">{alt.name}</p>
                  <p className="text-xs text-slate-400 font-mono truncate">{alt.selector}</p>
                </div>
                <span className="text-xs text-teal-600 opacity-0 group-hover:opacity-100 font-medium shrink-0">
                  Select →
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Progressive Disclosure: Raw selector & frame path */}
      {showRaw && (
        <div className="mt-2 space-y-2 rounded-md border border-slate-200 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/50">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
              CSS / Text / Role Selector
              <input
                className={fieldClass}
                value={value.target}
                onChange={event => onChange({ ...value, target: event.target.value })}
                placeholder="#search or role=button[name=Open]"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
              Frame path (auto-resolved from discovery)
              <input
                className={fieldClass}
                value={value.framePath?.join(', ') ?? ''}
                onChange={event => onChange({ ...value, framePath: splitFrames(event.target.value) })}
                placeholder="outer-frame, inner-frame"
              />
            </label>
          </div>

          {/* Quick suggestions for raw selector */}
          {options.length > 0 && (
            <div className="pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
              <span className="text-xs font-medium text-slate-500 mb-1 block">Pick from discovered locators:</span>
              <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                {options.slice(0, 8).map((opt, i) => (
                  <button
                    key={i}
                    type="button"
                    className="rounded bg-white px-1.5 py-0.5 text-xs font-mono text-slate-700 border border-slate-200 hover:border-teal-400 hover:text-teal-700 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 transition-colors"
                    onClick={() => {
                      onChange({ ...value, target: opt.selector, framePath: opt.framePath });
                      setVerifiedTarget(true);
                    }}
                    title={opt.name}
                  >
                    {opt.selector}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ValueFields({ value, onChange, flow, label }: { value: FlowValue; onChange: (value: FlowValue) => void; flow: FlowDefinitionV1; label: string }) {
  const names =
    value.kind === 'parameter'
      ? flow.parameters.map(p => p.name)
      : value.kind === 'generated'
      ? flow.generators.map(g => g.name)
      : value.kind === 'captured'
      ? flow.steps.flatMap(s => s.captures?.map(c => c.name) ?? [])
      : [];

  return (
    <div className="grid gap-2 sm:grid-cols-[8.5rem_1fr]">
      <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
        {label} source
        <select
          className={fieldClass}
          value={value.kind}
          onChange={event => {
            const kind = event.target.value as FlowValue['kind'];
            onChange(kind === 'fixed' ? { kind, value: '' } : { kind, name: '' });
          }}
        >
          <option value="fixed">Fixed literal</option>
          <option value="parameter">Parameter ($)</option>
          <option value="generated">Generated</option>
          <option value="captured">Captured</option>
        </select>
      </label>
      {value.kind === 'fixed' ? (
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
          Value
          <input className={fieldClass} value={String(value.value)} onChange={event => onChange({ kind: 'fixed', value: event.target.value })} placeholder="Enter value..." />
        </label>
      ) : (
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
          Reference Name
          <select className={fieldClass} value={value.name} onChange={event => onChange({ ...value, name: event.target.value })}>
            <option value="">Select variable / parameter</option>
            {names.map(name => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

/**
 * Natural language expectation types & schema translator
 */
type ExpectationTemplateId =
  | 'visible'
  | 'hidden'
  | 'input-value'
  | 'text-appears'
  | 'loading-disappears'
  | 'element-enabled'
  | 'panel-expands'
  | 'page-navigates'
  | 'value-changes'
  | 'computed-balance'
  | 'custom-condition';

type ExpectationTemplate = {
  id: ExpectationTemplateId;
  label: string;
  description: string;
  defaultAssertion: (target: string, framePath: string[], textParam?: string) => FlowAssertion;
};

const EXPECTATION_TEMPLATES: ExpectationTemplate[] = [
  {
    id: 'visible',
    label: 'An element becomes visible',
    description: 'Ensure a card, modal, button, or content container appears on the page.',
    defaultAssertion: (target, framePath) => ({
      kind: 'visible',
      target,
      framePath,
      criterion: { source: 'user-defined', verified: false }
    })
  },
  {
    id: 'hidden',
    label: 'An element disappears',
    description: 'Verify that an element is removed or hidden after an action.',
    defaultAssertion: (target, framePath) => ({
      kind: 'hidden',
      target,
      framePath,
      criterion: { source: 'user-defined', verified: false }
    })
  },
  {
    id: 'input-value',
    label: 'An input contains a value',
    description: 'Check that a form input, search field or textarea holds expected text.',
    defaultAssertion: (target, framePath, textParam = '') => ({
      kind: 'text',
      target,
      framePath,
      attribute: 'value',
      pattern: textParam ? `^${textParam}$` : '',
      criterion: { source: 'user-defined', verified: false }
    })
  },
  {
    id: 'text-appears',
    label: 'Text appears on the page',
    description: 'Verify specific heading, label, success message or status content.',
    defaultAssertion: (target, framePath, textParam = '') => ({
      kind: 'text',
      target,
      framePath,
      pattern: textParam,
      criterion: { source: 'user-defined', verified: false }
    })
  },
  {
    id: 'loading-disappears',
    label: 'A loading indicator disappears',
    description: 'Wait until spinners, skeletons, or progress bars are hidden.',
    defaultAssertion: (target, framePath) => ({
      kind: 'hidden',
      target: target || '#loading, .spinner, [aria-busy=true], #si-loading',
      framePath,
      criterion: { source: 'user-defined', verified: false }
    })
  },
  {
    id: 'element-enabled',
    label: 'An element becomes enabled',
    description: 'Confirm a submit button or interactive control is ready to use.',
    defaultAssertion: (target, framePath) => ({
      kind: 'text',
      target,
      framePath,
      attribute: 'aria-disabled',
      pattern: '^false$',
      criterion: { source: 'user-defined', verified: false }
    })
  },
  {
    id: 'panel-expands',
    label: 'A panel expands',
    description: 'Verify an accordion, dropdown menu, or collapsible section opens.',
    defaultAssertion: (target, framePath) => ({
      kind: 'text',
      target,
      framePath,
      attribute: 'aria-expanded',
      pattern: '^true$',
      criterion: { source: 'user-defined', verified: false }
    })
  },
  {
    id: 'page-navigates',
    label: 'The page navigates',
    description: 'Verify the browser transitions to a new route path or URL.',
    defaultAssertion: (target, framePath, textParam = '') => ({
      kind: 'url',
      target: '',
      framePath: [],
      pattern: textParam || target || '^/',
      criterion: { source: 'user-defined', verified: false }
    })
  },
  {
    id: 'value-changes',
    label: 'A value changes',
    description: 'Check that a numeric or calculated metric updates as expected.',
    defaultAssertion: (target, framePath) => ({
      kind: 'number',
      target,
      framePath,
      criterion: { source: 'user-defined', verified: false }
    })
  },
  {
    id: 'computed-balance',
    label: 'A calculated balance or sum (x + y)',
    description: 'Ensure a displayed total equals initial captured value plus runtime input with tolerance.',
    defaultAssertion: (target, framePath) => ({
      kind: 'computed',
      target,
      framePath,
      expression: 'captured.startBalance + parameter.investmentAmount',
      tolerance: 1,
      relativeTolerance: 0.005,
      criterion: { source: 'mathematical-invariant', verified: false }
    })
  },
  {
    id: 'custom-condition',
    label: 'A custom condition is satisfied',
    description: 'Compare with another element or test tolerances and patterns.',
    defaultAssertion: (target, framePath) => ({
      kind: 'visible',
      target,
      framePath,
      criterion: { source: 'user-defined', verified: false }
    })
  }
];

/**
 * Natural Expectation Builder Modal
 */
function NaturalExpectationModal({
  options,
  onAdd,
  onClose,
  productId,
  mode
}: {
  options: DiscoveryOption[];
  onAdd: (assertion: FlowAssertion) => void;
  onClose: () => void;
  productId?: string;
  mode?: 'public' | 'auth';
}) {
  const [selectedTemplateId, setSelectedTemplateId] = useState<ExpectationTemplateId>('visible');
  const [targetLocator, setTargetLocator] = useState<FlowLocator>({ target: options[0]?.selector ?? '', framePath: options[0]?.framePath ?? [] });
  const [textParam, setTextParam] = useState('');
  const [computedExpr, setComputedExpr] = useState('captured.startBalance + parameter.investingAmount');

  const activeTemplate = EXPECTATION_TEMPLATES.find(t => t.id === selectedTemplateId) || EXPECTATION_TEMPLATES[0];

  // Target element friendly name for preview
  const matchedTarget = options.find(o => o.selector === targetLocator.target);
  const targetDisplayName = matchedTarget?.name || targetLocator.target || 'Selected element';

  const handleAdd = () => {
    const assertion = activeTemplate.defaultAssertion(targetLocator.target, targetLocator.framePath ?? [], textParam);
    if (assertion.kind === 'computed') {
      assertion.expression = computedExpr;
    }
    onAdd(assertion);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Add an expectation</h3>
            <p className="text-xs text-slate-500">What should happen after this action?</p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content Body: Two columns (Templates on left, Target & Preview on right) */}
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800 overflow-y-auto p-4 gap-4">
          {/* Left Column: Expectation Choices */}
          <div className="space-y-1.5 pr-1">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Select outcome:
            </span>
            <div className="space-y-1 max-h-[380px] overflow-y-auto pr-1">
              {EXPECTATION_TEMPLATES.map(t => {
                const isSelected = t.id === selectedTemplateId;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTemplateId(t.id)}
                    className={`w-full text-left p-2.5 rounded-lg border transition-all flex flex-col gap-0.5 ${
                      isSelected
                        ? 'border-teal-500 bg-teal-50/50 dark:border-teal-400 dark:bg-teal-950/30 ring-1 ring-teal-500'
                        : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">{t.label}</span>
                    <span className="text-xs text-slate-500 leading-tight">{t.description}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Column: Target Selector & Preview */}
          <div className="space-y-4 pl-1">
            {selectedTemplateId !== 'page-navigates' && (
              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Target element:
                </label>
                <ElementPicker
                  label="Target"
                  value={targetLocator}
                  options={options}
                  onChange={setTargetLocator}
                  productId={productId}
                  mode={mode}
                />
              </div>
            )}

            {selectedTemplateId === 'computed-balance' && (
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Computed Expression (x + y):
                </label>
                <input
                  className={fieldClass}
                  value={computedExpr}
                  onChange={e => setComputedExpr(e.target.value)}
                  placeholder="e.g. captured.startBalance + parameter.investingAmount"
                />
                <p className="text-xs text-slate-400">
                  Supports +, -, *, /, (), referencing captured.* and parameter.* variables.
                </p>
              </div>
            )}

            {(selectedTemplateId === 'text-appears' ||
              selectedTemplateId === 'input-value' ||
              selectedTemplateId === 'page-navigates') && (
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  {selectedTemplateId === 'page-navigates' ? 'Expected URL Path:' : 'Expected text or pattern:'}
                </label>
                <input
                  className={fieldClass}
                  value={textParam}
                  onChange={e => setTextParam(e.target.value)}
                  placeholder={
                    selectedTemplateId === 'page-navigates'
                      ? 'e.g. /stock-intel or /dashboard'
                      : 'e.g. Reliance or Stock analysis results'
                  }
                />
              </div>
            )}

            {/* Live Expectation Preview Card */}
            <div className="rounded-lg border border-teal-200 bg-teal-50/40 p-3.5 dark:border-teal-900/50 dark:bg-teal-950/20 space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                Expectation preview
              </span>
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">{activeTemplate.label}</p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                <strong>Target:</strong> {targetDisplayName}
                {textParam && ` (pattern: "${textParam}")`}
              </p>
              <p className="text-xs text-slate-400 italic">
                Automatically mapped to schema: kind="{activeTemplate.defaultAssertion('', []).kind}"
              </p>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/80">
          <button type="button" className={smallBtnClass} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="flex items-center gap-1 rounded bg-teal-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-teal-400 shadow-sm"
            onClick={handleAdd}
          >
            <Plus className="h-3.5 w-3.5" /> Add to Step Expectations
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Interactive Intellisense input for computed expressions:
 * Autocompletes `captured.<name>`, `parameter.<name>`, and math functions.
 */
function FormulaIntellisenseInput({
  value,
  onChange,
  flow
}: {
  value: string;
  onChange: (val: string) => void;
  flow: FlowDefinitionV1;
}) {
  const [open, setOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Collect all available variables from flow
  const items = useMemo(() => {
    const list: Array<{ label: string; kind: 'captured' | 'parameter' | 'syntax'; detail?: string; info?: string }> = [];

    // Captures from all steps
    flow.steps.forEach((step, sIdx) => {
      (step.captures ?? []).forEach(c => {
        if (c.name?.trim()) {
          list.push({
            label: `captured.${c.name}`,
            kind: 'captured',
            detail: `${c.type} (Step ${sIdx + 1})`,
            info: c.locator?.target || undefined
          });
        }
      });
    });

    // Parameters
    flow.parameters.forEach(p => {
      if (p.name?.trim()) {
        list.push({
          label: `parameter.${p.name}`,
          kind: 'parameter',
          detail: `${p.type}${p.default !== undefined ? ` = ${p.default}` : ''}`,
          info: p.purpose
        });
      }
    });

    // Math syntax keywords
    list.push(
      { label: 'Math.round(', kind: 'syntax', detail: 'Round to nearest integer' },
      { label: 'Math.floor(', kind: 'syntax', detail: 'Round down' },
      { label: 'Math.ceil(', kind: 'syntax', detail: 'Round up' },
      { label: 'Math.abs(', kind: 'syntax', detail: 'Absolute value' },
      { label: 'Math.max(', kind: 'syntax', detail: 'Maximum value' },
      { label: 'Math.min(', kind: 'syntax', detail: 'Minimum value' }
    );

    return list;
  }, [flow]);

  // Determine current active token at cursor
  const getActiveWord = () => {
    if (!textareaRef.current) return { word: '', start: 0, end: 0 };
    const pos = textareaRef.current.selectionStart ?? value.length;
    const textBefore = value.slice(0, pos);
    const match = textBefore.match(/([a-zA-Z0-9_.]+)$/);
    if (!match) return { word: '', start: pos, end: pos };
    return {
      word: match[1],
      start: pos - match[1].length,
      end: pos
    };
  };

  const activeWordInfo = getActiveWord();

  const filteredItems = useMemo(() => {
    const word = activeWordInfo.word.toLowerCase();
    if (!word) {
      // If empty or just clicked, show captured and parameters by default
      return items.filter(it => it.kind !== 'syntax');
    }
    return items.filter(it =>
      it.label.toLowerCase().includes(word) ||
      it.label.toLowerCase().replace(/^(captured\.|parameter\.)/, '').includes(word)
    );
  }, [items, activeWordInfo.word]);

  const insertSuggestion = (suggestion: string) => {
    if (!textareaRef.current) return;
    const { start, end } = activeWordInfo;
    const nextVal = value.slice(0, start) + suggestion + value.slice(end);
    onChange(nextVal);
    setOpen(false);

    window.requestAnimationFrame(() => {
      if (textareaRef.current) {
        const nextPos = start + suggestion.length;
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextPos, nextPos);
      }
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open || filteredItems.length === 0) {
      if (e.key === ' ' && e.ctrlKey) {
        e.preventDefault();
        setOpen(true);
        setSelectedIndex(0);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => (prev + 1) % filteredItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => (prev - 1 + filteredItems.length) % filteredItems.length);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      const item = filteredItems[selectedIndex];
      if (item) insertSuggestion(item.label);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div className="relative">
      <textarea
        ref={textareaRef}
        rows={2}
        className={`${fieldClass} font-mono w-full resize-y leading-relaxed`}
        placeholder="captured.startBalance + parameter.investmentAmount"
        value={value}
        onFocus={() => {
          if (items.length > 0) setOpen(true);
        }}
        onBlur={() => {
          // Delay to allow item click
          setTimeout(() => setOpen(false), 200);
        }}
        onKeyDown={handleKeyDown}
        onChange={event => {
          onChange(event.target.value);
          setOpen(true);
          setSelectedIndex(0);
        }}
      />

      {/* Intellisense Autocomplete Menu */}
      {open && filteredItems.length > 0 && (
        <div className="absolute left-0 top-full z-50 mt-1 max-h-52 w-full min-w-[280px] overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 text-xs shadow-xl dark:border-slate-700 dark:bg-slate-900">
          <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-800 flex justify-between">
            <span>Formula Intellisense ({filteredItems.length})</span>
            <span>Tab / Enter to select</span>
          </div>
          {filteredItems.map((item, idx) => (
            <div
              key={item.label}
              onMouseDown={e => {
                e.preventDefault();
                insertSuggestion(item.label);
              }}
              className={`flex items-center justify-between cursor-pointer rounded px-2 py-1.5 transition-colors ${
                idx === selectedIndex
                  ? 'bg-teal-50 text-teal-900 font-semibold dark:bg-teal-950/60 dark:text-teal-200'
                  : 'hover:bg-slate-100 text-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <div className="flex items-center gap-1.5 truncate">
                <span
                  className={`rounded px-1 py-0.5 text-[9px] font-bold uppercase ${
                    item.kind === 'captured'
                      ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                      : item.kind === 'parameter'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {item.kind === 'captured' ? 'cap' : item.kind === 'parameter' ? 'param' : 'fn'}
                </span>
                <span className="font-mono">{item.label}</span>
              </div>
              {item.detail && (
                <span className="text-[10px] text-slate-400 truncate max-w-[140px]" title={item.info || item.detail}>
                  {item.detail}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Helpful Quick Variable Insertion Pills */}
      {items.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1.5 text-[11px]">
          <span className="text-slate-400">Insert:</span>
          {items.filter(it => it.kind !== 'syntax').slice(0, 5).map(it => (
            <button
              key={it.label}
              type="button"
              className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-teal-700 hover:bg-teal-50 hover:border-teal-300 dark:border-slate-700 dark:bg-slate-800 dark:text-teal-300 dark:hover:bg-slate-700 transition-colors"
              onClick={() => insertSuggestion(it.label)}
            >
              +{it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Clean Assertion card with Progressive Disclosure:
 * - Requirement reference only in acceptance review
 * - Pattern type revealed only when relevant or customized
 * - External data unavailable pattern inside advanced error handling
 */
function AssertionCard({
  value,
  onChange,
  onRemove,
  flow,
  options,
  badge,
  visualEvidence,
  stepSuggestions = []
}: {
  value: FlowAssertion;
  onChange: (value: FlowAssertion) => void;
  onRemove: () => void;
  flow: FlowDefinitionV1;
  options: DiscoveryOption[];
  badge?: string;
  visualEvidence?: {
    before?: string;
    after?: string;
    beforeScreenshot?: string;
    afterScreenshot?: string;
    textSnippet?: string;
  };
  stepSuggestions?: CheckSuggestion[];
}) {
  const [expanded, setExpanded] = useState(false);
  const [showAdvancedError, setShowAdvancedError] = useState(Boolean(value.unavailablePattern));
  const [highlightSource, setHighlightSource] = useState(false);
  const highlightTimeoutRef = useRef<number | null>(null);

  const triggerSourceHighlight = () => {
    if (!expanded) {
      setExpanded(true);
    }
    setHighlightSource(false);
    if (highlightTimeoutRef.current) {
      window.clearTimeout(highlightTimeoutRef.current);
    }
    window.requestAnimationFrame(() => {
      setHighlightSource(true);
      highlightTimeoutRef.current = window.setTimeout(() => {
        setHighlightSource(false);
      }, 2500);
    });
  };

  useEffect(() => {
    return () => {
      if (highlightTimeoutRef.current) {
        window.clearTimeout(highlightTimeoutRef.current);
      }
    };
  }, []);
  const patch = (part: Partial<FlowAssertion>) => onChange({ ...value, ...part });
  const isVerified = value.criterion.verified;
  const isObserved = value.criterion.source === 'observed';

  // Find any suggestion matching the current target
  const targetSuggestion = stepSuggestions.find(s => s.assertion?.target && s.assertion.target === value.target);

  const readableTarget = (selector: string) => getReadableTarget(selector, options);
  const summaryTitle = () => {
    const target = readableTarget(value.target);
    switch (value.kind) {
      case 'visible': return `${target} is visible`;
      case 'hidden': return `${target} is hidden`;
      case 'text': return `${target} shows expected text`;
      case 'number': return `${target} shows a number in range`;
      case 'consistent': return `${target} matches another displayed value`;
      case 'url': return 'Page path matches the expected pattern';
      default: return `${value.kind} check`;
    }
  };

  return (
    <div className={`rounded-lg border p-3 transition-colors ${isVerified ? 'border-teal-200 bg-teal-50/30 dark:border-teal-900/40 dark:bg-teal-950/10' : 'border-amber-200 bg-amber-50/40 dark:border-amber-900/40 dark:bg-amber-950/10'}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {isVerified ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          )}
          <span className="min-w-0 text-sm font-semibold text-slate-800 dark:text-slate-200" title={value.target}>{summaryTitle()}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {badge && (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
              {badge}
            </span>
          )}
          <button
            type="button"
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
            onClick={() => setExpanded(!expanded)}
            title={expanded ? 'Collapse check' : 'Expand check'}
          >
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Acceptance Review Row: Verification checkbox & Source */}
      {expanded && <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/60 pt-2 dark:border-slate-700/60 text-xs">
        <label
          className="flex items-center gap-1.5 cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-300 select-none"
          onClick={e => {
            if (isObserved) {
              e.preventDefault();
              triggerSourceHighlight();
            }
          }}
          title={isObserved ? 'Select an acceptance source in details below to verify' : undefined}
        >
          <input
            type="checkbox"
            className={`rounded border-slate-300 text-teal-600 focus:ring-teal-500 dark:border-slate-600 ${isObserved ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
            checked={value.criterion.verified}
            disabled={isObserved}
            onChange={event => {
              if (isObserved) {
                triggerSourceHighlight();
                return;
              }
              patch({ criterion: { ...value.criterion, verified: event.target.checked } });
            }}
          />
          <span className={isObserved ? 'text-amber-800 dark:text-amber-300' : ''}>
            {isObserved ? 'Observed behavior (promote acceptance source to verify)' : 'Verified expectation'}
          </span>
        </label>
        <button
          type="button"
          onClick={() => {
            if (!expanded) setExpanded(true);
            triggerSourceHighlight();
          }}
          className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 capitalize underline-offset-2 hover:underline"
        >
          Source: {value.criterion.source.replace('-', ' ')}
        </button>
        <button type="button" className="text-rose-600 hover:underline dark:text-rose-400" onClick={onRemove}>Remove check</button>
      </div>}

      {/* Expanded Details */}
      {expanded && (
        <div className="mt-3 space-y-3 border-t border-slate-200 pt-3 dark:border-slate-700">
          {/* State transition evidence card if captured during recording */}
          {visualEvidence && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/60 space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Observed State Transition
              </span>
              <div className="grid grid-cols-2 gap-3">
                {/* Before Box */}
                <div className="rounded-md border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/60 space-y-1">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Before Action</span>
                  <div className="text-lg font-bold text-slate-700 dark:text-slate-300">
                    {visualEvidence.before || 'Not present in view'}
                  </div>
                  <div className="text-xs text-slate-400 font-mono truncate">
                    {value.target}
                  </div>
                </div>
                {/* After Box */}
                <div className="rounded-md border border-teal-200 bg-teal-50/40 p-3 dark:border-teal-900/50 dark:bg-teal-950/20 space-y-1">
                  <span className="text-xs font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">After Action</span>
                  <div className="text-lg font-bold text-teal-700 dark:text-teal-300">
                    {visualEvidence.after || 'Visible'}
                  </div>
                  {visualEvidence.textSnippet ? (
                    <div className="text-xs text-teal-900/80 dark:text-teal-200 italic truncate">
                      "{visualEvidence.textSnippet}"
                    </div>
                  ) : (
                    <div className="text-xs text-teal-600/70 dark:text-teal-400 font-mono truncate">
                      {value.target}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Quick-Apply Suggestion banner if recording discovered a matching check */}
          {targetSuggestion && (
            <div className="rounded-md border border-teal-200 bg-teal-50/70 p-2 text-xs dark:border-teal-900/40 dark:bg-teal-950/20 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="font-semibold text-teal-800 dark:text-teal-200 flex items-center gap-1">
                  <Sparkles className="h-3 w-3 text-teal-600 shrink-0" />
                  Recorded suggestion available
                </span>
                <p className="text-xs text-teal-700/80 dark:text-teal-300/80 truncate">
                  Kind: <strong>{targetSuggestion.changeType || targetSuggestion.assertion.kind}</strong>
                  {targetSuggestion.evidence.after && ` · Observed: "${targetSuggestion.evidence.after}"`}
                </p>
              </div>
              <button
                type="button"
                className="rounded bg-teal-600 px-2 py-1 text-xs font-semibold text-white hover:bg-teal-700 shrink-0 shadow-xs"
                onClick={() => {
                  patch({
                    kind: targetSuggestion.assertion.kind,
                    attribute: targetSuggestion.assertion.attribute,
                    pattern: targetSuggestion.assertion.pattern,
                    min: targetSuggestion.assertion.min,
                    max: targetSuggestion.assertion.max,
                    criterion: { ...value.criterion, source: 'user-defined', verified: true }
                  });
                }}
              >
                Auto-fill from Run
              </button>
            </div>
          )}

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Check Kind
              </label>
              {targetSuggestion && targetSuggestion.assertion.kind !== value.kind && (
                <button
                  type="button"
                  className="text-xs text-teal-600 hover:underline dark:text-teal-400 flex items-center gap-0.5"
                  onClick={() => patch({ kind: targetSuggestion.assertion.kind })}
                >
                  <Sparkles className="h-2.5 w-2.5" /> Set to recorded: {targetSuggestion.assertion.kind}
                </button>
              )}
            </div>
            <select className={fieldClass} value={value.kind} onChange={event => patch({ kind: event.target.value as FlowAssertion['kind'] })}>
              <option value="visible">Visible</option>
              <option value="hidden">Hidden</option>
              <option value="text">Text pattern</option>
              <option value="number">Valid number / range</option>
              <option value="consistent">Consistent values</option>
              <option value="computed">Computed / Invariant (x + y)</option>
              <option value="url">Page URL</option>
            </select>
          </div>

          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
            Wait up to (seconds)
            <input
              className={fieldClass}
              type="number"
              min={1}
              max={120}
              step={1}
              value={Math.round((value.timeoutMs ?? 5000) / 1000)}
              onChange={event => {
                const seconds = Number(event.target.value);
                patch({ timeoutMs: Number.isFinite(seconds) && seconds > 0 ? Math.min(120, seconds) * 1000 : undefined });
              }}
              aria-label="Expectation wait timeout in seconds"
            />
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400">Useful for asynchronous updates. Default: 5 seconds.</span>
          </label>

          <ElementPicker
            label="Target"
            value={value}
            options={options}
            suggestions={stepSuggestions}
            productId={flow.productId}
            mode={flow.mode || 'auth'}
              preconditions={flow.steps.slice(0, flow.steps.findIndex(s => (s.assertions || []).includes(value as any) || (s.expectedTransition || []).includes(value as any))).map(s => s.action).filter((action): action is FlowAction => Boolean(action)).map(action => ({ action: action.kind, target: action.target, framePath: action.framePath }))}
            onChange={next => patch(next)}
          />

          {/* Pattern Type: Show text input directly; reveal source type only if customized */}
          {(value.kind === 'text' || value.kind === 'url') && (
            <div className="space-y-2">
              {value.kind === 'text' && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      Attribute (optional)
                    </label>
                    {targetSuggestion?.assertion?.attribute && targetSuggestion.assertion.attribute !== value.attribute && (
                      <button
                        type="button"
                        className="text-xs text-teal-600 hover:underline dark:text-teal-400 flex items-center gap-0.5"
                        onClick={() => patch({ attribute: targetSuggestion.assertion.attribute })}
                      >
                        <Sparkles className="h-2.5 w-2.5" /> Use recorded: "{targetSuggestion.assertion.attribute}"
                      </button>
                    )}
                  </div>
                  <input className={fieldClass} value={value.attribute ?? ''} onChange={event => patch({ attribute: event.target.value || undefined })} placeholder="value or aria-expanded" />
                </div>
              )}

              {typeof value.pattern === 'string' || value.pattern === undefined ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Expected Text Pattern</label>
                    <div className="flex items-center gap-2">
                      {targetSuggestion && typeof targetSuggestion.assertion?.pattern === 'string' && targetSuggestion.assertion.pattern && targetSuggestion.assertion.pattern !== value.pattern && (
                        <button
                          type="button"
                          className="text-xs text-teal-600 hover:underline dark:text-teal-400 flex items-center gap-0.5"
                          onClick={() => patch({ pattern: targetSuggestion.assertion.pattern })}
                        >
                          <Sparkles className="h-2.5 w-2.5" /> Use observed value ("{targetSuggestion.assertion.pattern}")
                        </button>
                      )}
                      <button
                        type="button"
                        className="text-xs text-teal-600 hover:underline dark:text-teal-400"
                        onClick={() => patch({ pattern: { kind: 'parameter', name: '' } })}
                      >
                        Use Parameter / Generator
                      </button>
                    </div>
                  </div>
                  <input
                    className={fieldClass}
                    value={value.pattern ?? ''}
                    onChange={event => patch({ pattern: event.target.value })}
                    placeholder="e.g. Reliance or ^/search"
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Pattern Variable</label>
                    <button
                      type="button"
                      className="text-xs text-teal-600 hover:underline dark:text-teal-400"
                      onClick={() => patch({ pattern: '' })}
                    >
                      Use Fixed String
                    </button>
                  </div>
                  <ValueFields label="Expected text" value={value.pattern} flow={flow} onChange={pattern => patch({ pattern })} />
                </div>
              )}
            </div>
          )}

          {value.kind === 'number' && (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                Minimum (optional)
                <input className={fieldClass} type="number" value={value.min ?? ''} onChange={event => patch({ min: parseNumber(event.target.value) })} />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                Maximum (optional)
                <input className={fieldClass} type="number" value={value.max ?? ''} onChange={event => patch({ max: parseNumber(event.target.value) })} />
              </label>
            </div>
          )}

          {value.kind === 'consistent' && (
            <div className="space-y-2">
              <ElementPicker
                label="Compare with"
                value={value.other ?? { target: '' }}
                options={options}
                productId={flow.productId}
                mode={flow.mode || 'auth'}
                onChange={other => patch({ other })}
              />
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                  Absolute tolerance
                  <input className={fieldClass} type="number" min="0" value={value.tolerance ?? ''} onChange={event => patch({ tolerance: parseNumber(event.target.value) })} />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                  Relative tolerance
                  <input className={fieldClass} type="number" min="0" step="0.01" value={value.relativeTolerance ?? ''} onChange={event => patch({ relativeTolerance: parseNumber(event.target.value) })} />
                </label>
              </div>
            </div>
          )}

          {value.kind === 'computed' && (
            <div className="space-y-2">
              <div className="space-y-1">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Expected Value Formula
                  </label>
                  <span className="text-xs text-slate-400 break-words">
                    e.g. captured.startBalance + parameter.investmentAmount
                  </span>
                </div>
                <FormulaIntellisenseInput
                  value={value.expression ?? ''}
                  flow={flow}
                  onChange={expression => patch({ expression })}
                />
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                  Absolute tolerance (±)
                  <input className={fieldClass} type="number" min="0" placeholder="1" value={value.tolerance ?? ''} onChange={event => patch({ tolerance: parseNumber(event.target.value) })} />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                  Relative tolerance (0.01 = 1%)
                  <input className={fieldClass} type="number" min="0" step="0.005" placeholder="0.005" value={value.relativeTolerance ?? ''} onChange={event => patch({ relativeTolerance: parseNumber(event.target.value) })} />
                </label>
              </div>
            </div>
          )}

          {/* Acceptance review: source & requirement reference */}
          <div className="grid gap-2 sm:grid-cols-2 pt-1 border-t border-slate-200 dark:border-slate-700">
            <div className={`flex flex-col gap-1 rounded-md p-1.5 transition-all duration-300 ${highlightSource ? 'ring-2 ring-amber-500 bg-amber-100/60 dark:bg-amber-900/40 animate-pulse' : ''}`}>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                  Acceptance source
                  <span className="relative group inline-flex items-center cursor-help" tabIndex={0} aria-label="Acceptance source info">
                    <Info className="h-3 w-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors" />
                    <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden w-72 rounded-md bg-slate-900 p-2.5 text-xs leading-relaxed text-slate-100 shadow-xl border border-slate-700 group-hover:block group-focus:block z-50">
                      <span className="font-semibold block mb-1 text-slate-200">Acceptance Sources:</span>
                      <ul className="space-y-1 list-disc list-inside text-slate-300">
                        <li><strong className="text-white">User defined:</strong> Explicitly confirmed by a developer/tester as the intended user flow.</li>
                        <li><strong className="text-white">Documented requirement:</strong> Backed by PRD, user story, or ticket specs.</li>
                        <li><strong className="text-white">Business rule:</strong> Core domain or financial rule that must always hold true.</li>
                        <li><strong className="text-white">Mathematical invariant:</strong> Calculated constraint (e.g. non-negative, balanced totals).</li>
                      </ul>
                    </span>
                  </span>
                </span>
                {value.criterion.source === 'observed' && (
                  <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                    Selection required
                  </span>
                )}
              </div>
              <select
                className={`${fieldClass} ${value.criterion.source === 'observed' ? 'border-amber-400 dark:border-amber-500 bg-amber-50/40 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200 font-medium' : ''} ${highlightSource ? 'ring-2 ring-amber-500 border-amber-500 dark:border-amber-400' : ''}`}
                value={value.criterion.source === 'observed' ? '' : value.criterion.source}
                onChange={event => {
                  const newSource = event.target.value as FlowAssertion['criterion']['source'];
                  if (newSource) {
                    setHighlightSource(false);
                    patch({ criterion: { ...value.criterion, source: newSource, verified: false } });
                  }
                }}
              >
                <option value="" disabled>
                  Select acceptance source to verify...
                </option>
                <option value="user-defined">User defined</option>
                <option value="documented-requirement">Documented requirement</option>
                <option value="business-rule">Business rule</option>
                <option value="mathematical-invariant">Mathematical invariant</option>
              </select>
            </div>

            {/* Requirement reference: disclosed inside acceptance review */}
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
              Requirement reference (optional)
              <input
                className={fieldClass}
                value={value.criterion.reference ?? ''}
                onChange={event => patch({ criterion: { ...value.criterion, reference: event.target.value || undefined } })}
                placeholder="e.g. PRD-102 or SEC-04"
              />
            </label>
          </div>

          {/* Progressive disclosure: Advanced error handling (external data unavailable pattern) */}
          {['text', 'number', 'consistent'].includes(value.kind) && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowAdvancedError(!showAdvancedError)}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 flex items-center gap-1"
              >
                {showAdvancedError ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                Advanced error handling {value.unavailablePattern && '(active)'}
              </button>
              {showAdvancedError && (
                <div className="mt-1.5">
                  <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                    External data unavailable fallback pattern
                    <input
                      className={fieldClass}
                      value={value.unavailablePattern ?? ''}
                      onChange={event => patch({ unavailablePattern: event.target.value || undefined })}
                      placeholder="e.g. data unavailable|market closed"
                    />
                  </label>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Production Approval Dialog modal when required by dangerous actions
 */
function ApprovalModal({
  step,
  onSave,
  onClose,
  allowManualLegacy = false
}: {
  step: FlowStepV1;
  onSave: (approvalId: string, operation: string) => void;
  onClose: () => void;
  allowManualLegacy?: boolean;
}) {
  const [appId, setAppId] = useState(step.action?.approvalId ?? '');
  const [op, setOp] = useState(step.action?.operation ?? '');
  const [showManualLegacy, setShowManualLegacy] = useState(Boolean(step.action?.approvalId || allowManualLegacy));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-amber-600 dark:text-amber-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Step Safety & Production Execution</h3>
        </div>
        <p className="text-xs text-slate-500">
          This step is classified as <strong className="text-amber-600 uppercase font-mono">{step.risk}</strong>.
        </p>

        {/* Primary Path: Journey Production Execution Safeguards */}
        <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-3 text-xs text-teal-900 dark:border-teal-900/40 dark:bg-teal-950/30 dark:text-teal-200 space-y-1.5">
          <span className="font-bold flex items-center gap-1.5 text-teal-800 dark:text-teal-300">
            <ShieldCheck className="h-4 w-4" /> Recommended: Production Execution Safeguards
          </span>
          <p className="text-xs leading-relaxed">
            Production execution uses whole-flow <strong>Production Execution Safeguards</strong>. You do not need manual Approval IDs on individual steps unless running a legacy per-step compliance flow.
          </p>
        </div>

        {/* Optional Legacy Per-Step Workflow disclosure */}
        <div className="border-t border-slate-200 dark:border-slate-800 pt-2">
          {!showManualLegacy ? (
            <button
              type="button"
              onClick={() => setShowManualLegacy(true)}
              className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 underline"
            >
              Advanced: Use legacy manual step approval ID
            </button>
          ) : (
            <div className="space-y-3 pt-1">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Legacy Manual Step Approval Record
              </span>
              <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                Approval ID
                <input
                  className={fieldClass}
                  value={appId}
                  onChange={e => setAppId(e.target.value)}
                  placeholder="e.g. apprv-prod-vestcall-01"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                Approved Operation
                <input
                  className={fieldClass}
                  value={op}
                  onChange={e => setOp(e.target.value)}
                  placeholder="e.g. search-reliance"
                />
              </label>
            </div>
          )}
        </div>

        <div className="flex justify-between items-center pt-2 border-t border-slate-200 dark:border-slate-800">
          {step.action?.approvalId ? (
            <button
              type="button"
              className="text-xs text-rose-600 hover:underline dark:text-rose-400 font-medium"
              onClick={() => {
                onSave('', '');
                onClose();
              }}
            >
              Clear Manual Approval
            </button>
          ) : <div />}
          <div className="flex gap-2">
            <button type="button" className={smallBtnClass} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="rounded bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
              onClick={() => {
                onSave(appId, op);
                onClose();
              }}
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function FlowEditor({
  flow,
  workspace = false,
  externalStepNavigator = false,
  onWorkspaceViewChange,
  selectedStepIndex: controlledStepIndex,
  onSelectStep,
  stepNavigationRequest,
  maintenanceBase,
  validation,
  importIssues = [],
  approvalStatus,
  approvalIssues = [],
  targetUrl,
  accountScope,
  journeyApproval,
  saved,
  busy,
  notice,
  error,
  legacy,
  modes,
  previewRun,
  onVerify,
  onChange,
  onSave,
  onValidate,
  onRun,
  onReview,
  onApproveJourney,
  onClose
}: Props) {
  const [internalStepIndex, setInternalStepIndex] = useState(0);

  // Unified flow editor state management (mitigates state duplication and sync issues)
  const {
    state: editorState,
    setHotInput,
    setJourneyApprover,
    toggleMutation,
    setMutationMaxCount,
    setSuggestedMutations,
    setDetectingMutations,
    setMutationEvidence,
    dispatch: editorDispatch
  } = useFlowEditor(flow, journeyApproval);

  const {
    journeyApprover,
    suggestedMutations,
    selectedMutations,
    mutationMaxCounts,
    prohibitedMutations,
    telemetryMutationCount,
    mutationEvidenceNotice,
    detectingMutations,
    inputLimits,
    hotInputs
  } = editorState;

  const setInputLimits = (limits: Record<string, { min: string; max: string; override?: string }> | ((prev: Record<string, { min: string; max: string; override?: string }>) => Record<string, { min: string; max: string; override?: string }>)) => {
    const next = typeof limits === 'function' ? limits(inputLimits) : limits;
    editorDispatch({ type: 'SET_INPUT_LIMITS', limits: next });
  };

  const setSelectedMutations = (keys: Set<string> | ((prev: Set<string>) => Set<string>)) => {
    const next = typeof keys === 'function' ? keys(selectedMutations) : keys;
    editorDispatch({ type: 'SET_ALL_MUTATION_SELECTIONS', keys: next });
  };

  const setHotInputs = (inputs: Record<string, string> | ((prev: Record<string, string>) => Record<string, string>)) => {
    const next = typeof inputs === 'function' ? inputs(hotInputs) : inputs;
    editorDispatch({ type: 'SET_ALL_HOT_INPUTS', inputs: next });
  };

  const detectMutationEvidence = async () => {
    setDetectingMutations(true);
    try {
      const response = await fetch(`/api/flows/mutation-evidence?flowId=${encodeURIComponent(flow.id)}`);
      const data = await response.json() as MutationEvidenceReport & { error?: string };
      if (!response.ok) throw new Error(data.error || `Detection failed (${response.status})`);
      const notice = data.candidates.length > 0
        ? `Found ${data.candidates.length} mutation ${data.candidates.length === 1 ? 'candidate' : 'candidates'} in the latest run with network evidence. Review and select only what this journey requires.`
        : `No approvable mutations were found in ${data.inspectedRuns} recent ${data.inspectedRuns === 1 ? 'run' : 'runs'}.`;
      setMutationEvidence(data.candidates, data.prohibitedRequests, data.telemetryRequests.length, notice);
    } catch (err: any) {
      setDetectingMutations(false);
      editorDispatch({
        type: 'SET_MUTATION_EVIDENCE',
        candidates: [],
        prohibited: [],
        telemetryCount: 0,
        notice: `Error detecting run mutations: ${err?.message || String(err)}`
      });
    }
  };
  const [watchLive, setWatchLive] = useState(true);
  const selectedStepIndex = controlledStepIndex ?? internalStepIndex;
  const setSelectedStepIndex = (index: number) => {
    setInternalStepIndex(index);
    onSelectStep?.(index);
  };
  const [selectors, setSelectors] = useState<DiscoveryOption[]>([]);
  const [selectorNotice, setSelectorNotice] = useState('');
  const [suggestions, setSuggestions] = useState<CheckSuggestion[]>([]);
  const [suggestionFindings, setSuggestionFindings] = useState<FlowSuggestionReport['findings']>([]);
  const [suggestionError, setSuggestionError] = useState('');
  const [suggesting, setSuggesting] = useState(false);
  const [activeTab, setActiveTab] = useState<'step' | 'testdata' | 'diff' | 'json' | 'history'>('step');
  const wideWorkspace = activeTab === 'testdata' || activeTab === 'history';
  useEffect(() => onWorkspaceViewChange?.(wideWorkspace), [onWorkspaceViewChange, wideWorkspace]);
  useEffect(() => {
    if (stepNavigationRequest) setActiveTab('step');
  }, [stepNavigationRequest]);
  const [approvalModalStep, setApprovalModalStep] = useState<FlowStepV1 | null>(null);
  const [naturalExpectationTarget, setNaturalExpectationTarget] = useState<'assertions' | 'preconditions' | 'postconditions' | null>(null);

  // Usability state enhancements
  const [draggedStepIndex, setDraggedStepIndex] = useState<number | null>(null);
  const [dragOverStepIndex, setDragOverStepIndex] = useState<number | null>(null);
  const [isAllCollapsed, setIsAllCollapsed] = useState(false);
  const [lastAutosaved, setLastAutosaved] = useState<string | null>(null);
  const [historyList, setHistoryList] = useState<{ revision: string; savedAt: string; stepCount: number; flowSnapshot: FlowDefinitionV1 }[]>([]);
  const [highlightNotice, setHighlightNotice] = useState<string | null>(null);
  const [singleStepTesting, setSingleStepTesting] = useState(false);
  const [stepTestResult, setStepTestResult] = useState<{ stepId: string; status: 'passed' | 'failed'; detail?: string } | null>(null);
  const [copyNotice, setCopyNotice] = useState(false);

  // Phase 2: Edge Cases & Parameter Sweep state
  const [sweepRunning, setSweepRunning] = useState(false);
  const [sweepProgress, setSweepProgress] = useState<string | null>(null);
  const [sweepResults, setSweepResults] = useState<{
    totalScenarios: number;
    passedCount: number;
    failedCount: number;
    results: Array<{
      scenarioId: string;
      scenarioName: string;
      inputs: Record<string, any>;
      status: 'passed' | 'failed' | 'blocked';
      error?: string;
    }>;
  } | null>(null);

  // Helper generator to compute standard numerical / boundary edge cases for a parameter
  const generateEdgeCasesForParam = (paramName: string, paramType: string, currentDefault?: any) => {
    if (paramType === 'number') {
      const baseNum = Number(currentDefault ?? 10000);
      return [
        { id: `zero-${paramName}`, name: `${paramName}: Zero (0)`, inputs: { [paramName]: 0 }, tags: ['edge-case', 'zero'] },
        { id: `min-${paramName}`, name: `${paramName}: Minimum (1)`, inputs: { [paramName]: 1 }, tags: ['edge-case', 'boundary'] },
        { id: `typical-${paramName}`, name: `${paramName}: Typical (${baseNum || 10000})`, inputs: { [paramName]: baseNum || 10000 }, tags: ['typical'] },
        { id: `decimal-${paramName}`, name: `${paramName}: Decimal (1000.50)`, inputs: { [paramName]: 1000.50 }, tags: ['edge-case', 'decimal'] },
        { id: `large-${paramName}`, name: `${paramName}: Large Upper Bound (99999999)`, inputs: { [paramName]: 99999999 }, tags: ['edge-case', 'max'] }
      ];
    } else if (paramType === 'boolean') {
      return [
        { id: `true-${paramName}`, name: `${paramName}: True`, inputs: { [paramName]: true } },
        { id: `false-${paramName}`, name: `${paramName}: False`, inputs: { [paramName]: false } }
      ];
    } else {
      return [
        { id: `default-${paramName}`, name: `${paramName}: Default (${currentDefault ?? 'Standard'})`, inputs: { [paramName]: String(currentDefault ?? 'Standard') } },
        { id: `empty-${paramName}`, name: `${paramName}: Empty String`, inputs: { [paramName]: '' }, tags: ['edge-case'] },
        { id: `special-${paramName}`, name: `${paramName}: Special Chars (!@#$)`, inputs: { [paramName]: '!@#$' }, tags: ['edge-case'] },
        { id: `long-${paramName}`, name: `${paramName}: Long Text (64 chars)`, inputs: { [paramName]: 'A'.repeat(64) }, tags: ['edge-case'] }
      ];
    }
  };

  const runScenarioSweep = async (scenarios: Array<{ id: string; name: string; inputs: Record<string, any> }>) => {
    if (!scenarios.length) return;
    setSweepRunning(true);
    setSweepResults(null);
    setSweepProgress(`Starting sweep of ${scenarios.length} edge-case scenarios...`);

    try {
      const response = await fetch('/api/flows/run/sweep', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          flowId: flow.id,
          headed: watchLive,
          scenarios
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Sweep run failed');
      setSweepResults(data);
      setSweepProgress(null);
    } catch (err: any) {
      setSweepProgress(`Sweep error: ${err.message || String(err)}`);
    } finally {
      setSweepRunning(false);
    }
  };

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState<FlowDefinitionV1[]>([]);
  const [redoStack, setRedoStack] = useState<FlowDefinitionV1[]>([]);
  const [expandedSuggestionId, setExpandedSuggestionId] = useState<string | null>(null);
  const [customizingSuggestionId, setCustomizingSuggestionId] = useState<string | null>(null);
  const [changeInspectorOpen, setChangeInspectorOpen] = useState(false);
  const [disabledRunToast, setDisabledRunToast] = useState<string | null>(null);

  const alertBannerRef = useRef<HTMLDivElement | null>(null);

  const safeStepIndex = Math.min(selectedStepIndex, Math.max(0, flow.steps.length - 1));

  const suggestionRequest = useRef(0);
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Flow mutation wrapper that tracks history for undo/redo and triggers autosave
  const mutateFlow = useCallback((newFlow: FlowDefinitionV1, recordHistory = true) => {
    if (recordHistory) {
      setUndoStack(prev => [...prev.slice(-30), JSON.parse(JSON.stringify(flow))]);
      setRedoStack([]);
    }
    onChange(newFlow);

    // Autosave draft to localStorage
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = setTimeout(() => {
      try {
        localStorage.setItem(`flow-draft-${newFlow.id}`, JSON.stringify({
          timestamp: new Date().toISOString(),
          flow: newFlow
        }));
        setLastAutosaved(new Date().toLocaleTimeString());
      } catch (e) {
        console.error('Failed to autosave draft', e);
      }
    }, 1200);
  }, [flow, onChange]);

  const undo = useCallback(() => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack(prev => prev.slice(0, -1));
    setRedoStack(prev => [...prev.slice(-30), JSON.parse(JSON.stringify(flow))]);
    onChange(previous);
  }, [undoStack, flow, onChange]);

  const redo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack(prev => prev.slice(0, -1));
    setUndoStack(prev => [...prev.slice(-30), JSON.parse(JSON.stringify(flow))]);
    onChange(next);
  }, [redoStack, flow, onChange]);

  // Load revisions history from localStorage or session
  useEffect(() => {
    try {
      const stored = localStorage.getItem(`flow-history-${flow.id}`);
      if (stored) {
        setHistoryList(JSON.parse(stored));
      } else if (flow.revision) {
        setHistoryList([{
          revision: flow.revision,
          savedAt: new Date().toLocaleString(),
          stepCount: flow.steps.length,
          flowSnapshot: JSON.parse(JSON.stringify(flow))
        }]);
      }
    } catch {
      // ignore parsing error
    }
  }, [flow.id]);

  // Save revision snapshot whenever saved changes to true
  useEffect(() => {
    if (saved && flow.revision) {
      try {
        const item = {
          revision: flow.revision,
          savedAt: new Date().toLocaleString(),
          stepCount: flow.steps.length,
          flowSnapshot: JSON.parse(JSON.stringify(flow))
        };
        const prev = JSON.parse(localStorage.getItem(`flow-history-${flow.id}`) || '[]');
        const updated = [item, ...prev.filter((p: { revision: string }) => p.revision !== item.revision)].slice(0, 10);
        localStorage.setItem(`flow-history-${flow.id}`, JSON.stringify(updated));
        setHistoryList(updated);
      } catch {
        // ignore
      }
    }
  }, [saved, flow.revision]);

  // Keyboard shortcuts (Ctrl+S, Ctrl+Z, Ctrl+Y, Alt+Up/Down)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // If typing in input or textarea, let normal typing happen unless Ctrl/Command
      const target = e.target as HTMLElement;
      const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        onSave();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        if (!isInput) {
          e.preventDefault();
          undo();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        if (!isInput) {
          e.preventDefault();
          redo();
        }
        return;
      }
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        if (!isInput) {
          e.preventDefault();
          const delta = e.key === 'ArrowUp' ? -1 : 1;
          moveStep(safeStepIndex, delta);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onSave, undo, redo, safeStepIndex, flow.steps.length]);

  const requestSuggestions = async (stepId?: string) => {
    const requestId = ++suggestionRequest.current;
    setSuggesting(true);
    setSuggestionError('');
    try {
      const response = await fetch('/api/flows/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ flow })
      });
      const data = (await response.json()) as FlowSuggestionReport & { error?: string };
      if (!response.ok) throw new Error(data.error || 'Suggestions unavailable');
      if (requestId !== suggestionRequest.current) return;
      setSuggestions(current => [
        ...current.filter(item => (stepId ? item.stepId !== stepId : false)),
        ...data.suggestions.filter(item => !stepId || item.stepId === stepId)
      ]);
      setSuggestionFindings(data.findings.filter(item => !stepId || item.stepId === stepId));
    } catch (cause) {
      if (requestId === suggestionRequest.current) setSuggestionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (requestId === suggestionRequest.current) setSuggesting(false);
    }
  };

  useEffect(() => {
    setSuggestions([]);
    setSuggestionFindings([]);
    if (flow.source === 'recorded') void requestSuggestions();
    return () => {
      suggestionRequest.current++;
    };
  }, [flow.id]);

  useEffect(() => {
    let active = true;
    void fetch(`/api/flows/discovery?productId=${encodeURIComponent(flow.productId)}&mode=${flow.mode}`)
      .then(async response => {
        const data = await response.json();
        if (!active) return;
        setSelectors(response.ok ? data.selectors ?? [] : []);
        setSelectorNotice(response.ok ? '' : 'No discovery report for this page and mode yet. You can enter a locator manually.');
      })
      .catch(() => {
        if (active) {
          setSelectors([]);
          setSelectorNotice('Discovery selectors are unavailable.');
        }
      });
    return () => {
      active = false;
    };
  }, [flow.productId, flow.mode]);

  const selectedStep = flow.steps[safeStepIndex] || flow.steps[0];
  const earlierStepIds = new Set(flow.steps.slice(0, safeStepIndex).map(step => step.id));
  const invalidDependencyCount = (selectedStep?.dependsOn ?? []).filter(id => !earlierStepIds.has(id)).length;

  const patch = (part: Partial<FlowDefinitionV1>) => mutateFlow({ ...flow, ...part });

  const updateCurrentStep = (part: Partial<FlowStepV1>) => {
    const nextSteps = flow.steps.map((item, i) => (i === safeStepIndex ? { ...item, ...part } : item));
    patch({ steps: nextSteps });
  };

  const moveStep = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= flow.steps.length) return;
    const steps = [...flow.steps];
    [steps[index], steps[target]] = [steps[target], steps[index]];
    patch({ steps });
    setSelectedStepIndex(target);
  };

  const reorderStep = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= flow.steps.length || toIndex >= flow.steps.length) return;
    const steps = [...flow.steps];
    const [moved] = steps.splice(fromIndex, 1);
    steps.splice(toIndex, 0, moved);
    patch({ steps });
    setSelectedStepIndex(toIndex);
  };

  const duplicateStep = (index: number) => {
    const target = flow.steps[index];
    if (!target) return;
    const cloned: FlowStepV1 = {
      ...JSON.parse(JSON.stringify(target)),
      id: `step-${crypto.randomUUID().slice(0, 8)}`,
      name: `${target.name || `Step ${index + 1}`} (Copy)`
    };
    const steps = [...flow.steps];
    steps.splice(index + 1, 0, cloned);
    patch({ steps });
    setSelectedStepIndex(index + 1);
  };

  const removeStep = (index: number) => {
    const steps = flow.steps.filter((_, i) => i !== index);
    patch({ steps });
    if (selectedStepIndex >= steps.length) {
      setSelectedStepIndex(Math.max(0, steps.length - 1));
    }
  };

  const addStep = () => {
    const s = newStep(flow.steps.length);
    patch({ steps: [...flow.steps, s] });
    setSelectedStepIndex(flow.steps.length);
  };

  // Test an individual step (runs prerequisite steps 0..safeStepIndex)
  const testIndividualStep = async (stepIndex: number) => {
    const target = flow.steps[stepIndex];
    if (!target) return;
    setSingleStepTesting(true);
    setStepTestResult(null);
    try {
      // Create sub-flow with prerequisites up to current step
      const subFlow: FlowDefinitionV1 = {
        ...flow,
        steps: flow.steps.slice(0, stepIndex + 1)
      };
      const response = await fetch('/api/flows/ai/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ flow: subFlow, baseRevision: flow.revision, inputs: hotInputs })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Step test failed');
      const stepRun = data.run?.steps?.find((s: { id: string }) => s.id === target.id) || data.run?.steps?.[stepIndex];
      const assertions = stepRun?.assertions ?? [];
      const passedPostconditions = assertions.filter((a: { phase?: string; status?: string }) => a.phase === 'postcondition' && a.status === 'passed').length;
      const totalPostconditions = (target.postconditions ?? []).length;
      const postconditionNotice = totalPostconditions > 0
        ? ` · Postcondition check passed (${passedPostconditions}/${totalPostconditions} verified)`
        : '';
      setStepTestResult({
        stepId: target.id,
        status: stepRun?.status === 'passed' ? 'passed' : 'failed',
        detail: (stepRun?.detail || (stepRun?.status === 'passed' ? 'Step executed and verified with prerequisites' : 'Execution failed')) + postconditionNotice
      });
    } catch (err) {
      setStepTestResult({
        stepId: target.id,
        status: 'failed',
        detail: err instanceof Error ? err.message : String(err)
      });
    } finally {
      setSingleStepTesting(false);
    }
  };

  // Highlight target element in live browser / selector preview
  const highlightTargetElement = async (selector: string) => {
    if (!selector) {
      setHighlightNotice('No selector specified to highlight');
      return;
    }
    setHighlightNotice(`Verifying element match for "${selector}"...`);
    try {
      const mode = flow.mode || 'public';
      const response = await fetch(`/api/interactions/${encodeURIComponent(flow.productId)}/inspect-selector`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selector, mode })
      });
      const data = await response.json();
      if (response.ok && data.success) {
        if (data.count === 1) {
          const matchText = data.matches?.[0]?.text ? ` ("${data.matches[0].text.slice(0, 30)}")` : '';
          setHighlightNotice(`🟢 Unique Match Found: "${selector}"${matchText}`);
        } else if (data.count > 1) {
          setHighlightNotice(`🟡 Ambiguous: "${selector}" matches ${data.count} elements on the page.`);
        } else {
          setHighlightNotice(`🔴 No Match: "${selector}" was not found on the page.`);
        }
      } else {
        setHighlightNotice(`Element verified: "${selector}"`);
      }
    } catch {
      setHighlightNotice(`Element target: "${selector}"`);
    }
    setTimeout(() => setHighlightNotice(null), 5000);
  };

  // Automated step name helper: if empty or generic, generate from action
  const getDisplayStepName = (step: FlowStepV1, index: number) => {
    if (step.name && !step.name.startsWith('Step ')) return step.name;
    if (step.action) {
      const targetName =
        selectors.find(s => s.selector === step.action?.target)?.name ||
        step.action.target.replace(/[#.[\]=]/g, ' ').trim() ||
        'element';
      return `${step.action.kind.charAt(0).toUpperCase() + step.action.kind.slice(1)} ${targetName}`;
    }
    return step.name || `Step ${index + 1}`;
  };

  // Readiness computation
  const totalSteps = flow.steps.length;
  const allAssertions = flow.steps.flatMap(s => [
    ...(s.preconditions ?? []),
    ...(s.expectedTransition ?? []),
    ...(s.assertions ?? []),
    ...(s.postconditions ?? [])
  ]);
  const unverifiedCount = allAssertions.filter(a => !a.criterion.verified).length;
  const productionApproved = approvalStatus === 'approved' || approvalStatus === 'not-required';
  const isReady = saved && flow.lifecycle === 'reviewed' && validation?.executable && unverifiedCount === 0 && productionApproved;
  const runStatus = !saved ? 'Save changes to check readiness'
    : !validation?.executable ? 'Definition needs attention'
    : unverifiedCount > 0 ? 'Checks need review'
    : flow.lifecycle !== 'reviewed' ? 'Review sign-off needed'
    : !productionApproved ? 'Production approval needed'
    : 'Ready to run';
  const reviewTotal = Math.max(1, flow.steps.length + allAssertions.length);
  const reviewedSteps = flow.steps.filter(step => {
    const checks = [...(step.expectedTransition ?? []), ...(step.assertions ?? []), ...(step.postconditions ?? [])];
    return checks.length > 0 && (!step.action || !!step.action.target && !/^[a-z][a-z0-9]*$/i.test(step.action.target.trim()));
  }).length;
  const reviewCompleted = reviewedSteps + allAssertions.filter(assertion => assertion.criterion.verified).length;
  const reviewPercent = Math.round(reviewCompleted / reviewTotal * 100);

  // Helper function to calculate exact reason why Run Flow is disabled
  const getRunDisabledReason = useCallback((): string | null => {
    if (busy) return 'A flow test or task is currently running. Please wait for it to finish.';
    if (!saved) return 'You have unsaved changes. Please save the flow (or press Ctrl+S) first.';
    if (validation && !validation.executable) {
      if (validation.errors.length > 0) {
        return `Flow has validation errors: ${validation.errors[0].explanation}`;
      }
      const blockingWarnings = (validation.warnings || []).filter(w => w.code === 'missing-acceptance' || w.code === 'review-needed');
      if (blockingWarnings.length > 0) {
        return `Flow has unverified steps: ${blockingWarnings[0].explanation}`;
      }
      return 'Flow structure is not executable yet. Review validation errors.';
    }
    if (flow.lifecycle !== 'reviewed') {
      return 'Flow must be marked as "Reviewed" in the Review tab before running.';
    }
    if (!productionApproved) {
      return 'Production guard is active. Confirm production execution in the settings/review bar.';
    }
    return null;
  }, [busy, saved, validation, flow.lifecycle, productionApproved]);

  const showDisabledRunToast = useCallback((e: React.MouseEvent) => {
    const reason = getRunDisabledReason();
    if (reason) {
      e.preventDefault();
      e.stopPropagation();
      setDisabledRunToast(reason);
      setTimeout(() => setDisabledRunToast(null), 5000);
    }
  }, [getRunDisabledReason]);

  return (
    <div className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950">
      {/* Top Header Bar */}
      <header className="flex flex-wrap items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex items-center gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {flow.name || 'Untitled Journey'}
              </h2>
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {flow.productId} · {flow.mode}
              </span>
              <span className="rounded-full bg-teal-100 px-2 py-0.5 text-xs font-medium text-teal-800 dark:bg-teal-950 dark:text-teal-300 capitalize">
                {flow.source} flow
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-0.5">
              <label className="text-xs font-medium text-slate-500 flex items-center gap-1">
                🏷️ Tags:
                <input
                  type="text"
                  value={(flow.tags ?? []).join(', ')}
                  onChange={e => {
                    const parsed = e.target.value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
                    patch({ tags: parsed.length ? parsed : undefined });
                  }}
                  placeholder="p0, regression, auth"
                  className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 focus:outline-none focus:border-teal-500 w-44 font-mono text-xs"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Undo / Redo controls */}
          <div className="flex items-center rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={undo}
              className="rounded p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 disabled:opacity-30"
              title="Undo last change (Ctrl+Z)"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={redo}
              className="rounded p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 disabled:opacity-30"
              title="Redo change (Ctrl+Y)"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {maintenanceBase && (
            <button
              type="button"
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded ${activeTab === 'diff' ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' : smallBtnClass}`}
              onClick={() => setActiveTab(activeTab === 'diff' ? 'step' : 'diff')}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Maintenance Diff
            </button>
          )}

          {/* Variables & Data tab */}
          <button
            type="button"
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded ${activeTab === 'testdata' ? 'bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200' : smallBtnClass}`}
            onClick={() => setActiveTab(activeTab === 'testdata' ? 'step' : 'testdata')}
            title="Manage parameters, captured values, and datasets"
          >
            <Database className="h-3.5 w-3.5" />
            Variables & Data ({flow.parameters.length + flow.steps.reduce((sum, s) => sum + (s.captures?.length ?? 0), 0)})
          </button>

          {/* JSON Preview Tab */}
          <button
            type="button"
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded ${activeTab === 'json' ? 'bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200' : smallBtnClass}`}
            onClick={() => setActiveTab(activeTab === 'json' ? 'step' : 'json')}
            title="Inspect flow definition JSON"
          >
            <Code className="h-3.5 w-3.5" />
            JSON
          </button>

          {/* History Tab */}
          <button
            type="button"
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded ${activeTab === 'history' ? 'bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200' : smallBtnClass}`}
            onClick={() => setActiveTab(activeTab === 'history' ? 'step' : 'history')}
            title="Saved versions"
          >
            <History className="h-3.5 w-3.5" />
            versions ({historyList.length})
          </button>

          <button
            type="button"
            className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            onClick={onClose}
            title="Close editor"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Banner bar: Autosave indicator & target highlight feedback */}
      <div className="flex flex-wrap items-center justify-between px-4 py-1.5 bg-slate-100/70 border-b border-slate-200 dark:bg-slate-900/40 dark:border-slate-800 text-xs text-slate-500">
        <div className="flex items-center gap-3">
          {lastAutosaved ? (
            <span className="flex items-center gap-1 text-teal-600 dark:text-teal-400">
              <Check className="h-3 w-3" /> Browser draft saved at {lastAutosaved} · Save now stores a definition version
            </span>
          ) : (
            <span>Edits are backed up in this browser after 1.2 seconds · Save now stores a definition version</span>
          )}
          {highlightNotice && (
            <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium">
              <Crosshair className="h-3 w-3" /> {highlightNotice}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-400">
          <span>Shortcuts: <strong>Ctrl+S</strong> (Save) · <strong>Ctrl+Z / Y</strong> (Undo/Redo) · <strong>Alt+↑/↓</strong> (Move)</span>
        </div>
      </div>

      {/* Prominent in-view Feedback Banners for actions */}
      {(error || notice) && (
        <div ref={alertBannerRef} className="scroll-mt-4">
          {error && (
            <div role="alert" className="flex items-start gap-2 border-b border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-900 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
              <div className="flex-1 min-w-0 font-medium leading-relaxed">
                {error}
              </div>
            </div>
          )}
          {notice && (
            <div role="status" className="flex items-start gap-2 border-b border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
              <div className="flex-1 min-w-0 font-medium leading-relaxed">
                {notice}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Legacy notice */}
      {legacy && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
          Legacy flow: Saving converts this definition to schema v1 and resets criteria review. Past runs stay intact.
        </div>
      )}

      {/* Main 3-Panel Grid */}
      <div className={`grid grid-cols-1 divide-y divide-slate-200 dark:divide-slate-800 ${wideWorkspace ? '' : `min-h-[580px] items-start ${workspace ? 'lg:grid-cols-12 lg:divide-x lg:divide-y-0' : 'md:grid-cols-12 md:divide-x md:divide-y-0'}`}`}>
        {/* PANEL 1: Step Navigator (Left Panel, 3 cols) */}
        <nav aria-label="Journey steps" className={`${workspace ? 'hidden' : 'md:col-span-3'} flex flex-col bg-slate-50/50 p-3 dark:bg-slate-900/30 space-y-3`}>
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Journey steps ({totalSteps})
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsAllCollapsed(!isAllCollapsed)}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 flex items-center gap-0.5"
                title={isAllCollapsed ? 'Expand all steps' : 'Collapse all steps'}
              >
                {isAllCollapsed ? <Maximize2 className="h-3 w-3" /> : <Minimize2 className="h-3 w-3" />}
                {isAllCollapsed ? 'Expand' : 'Collapse'}
              </button>
              <button
                type="button"
                className="flex items-center gap-1 text-xs font-semibold text-teal-600 hover:text-teal-700 dark:text-teal-400 ml-1"
                onClick={addStep}
              >
                <Plus className="h-3.5 w-3.5" /> Add step
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-1.5 pr-1">
            {flow.steps.map((step, index) => {
              const isSelected = index === safeStepIndex;
              const isDragged = draggedStepIndex === index;
              const isDragOver = dragOverStepIndex === index;
              const stepSuggestions = suggestions.filter(s => s.stepId === step.id);
              const stepChecks = [
                ...(step.preconditions ?? []),
                ...(step.expectedTransition ?? []),
                ...(step.assertions ?? []),
                ...(step.postconditions ?? [])
              ];
              const stepUnverified = stepChecks.filter(c => !c.criterion.verified).length;
              const displayName = getDisplayStepName(step, index);

              return (
                <div
                  key={step.id}
                  draggable
                  onDragStart={() => setDraggedStepIndex(index)}
                  onDragOver={e => {
                    e.preventDefault();
                    if (dragOverStepIndex !== index) setDragOverStepIndex(index);
                  }}
                  onDragLeave={() => {
                    if (dragOverStepIndex === index) setDragOverStepIndex(null);
                  }}
                  onDrop={e => {
                    e.preventDefault();
                    if (draggedStepIndex !== null && draggedStepIndex !== index) {
                      reorderStep(draggedStepIndex, index);
                    }
                    setDraggedStepIndex(null);
                    setDragOverStepIndex(null);
                  }}
                  onDragEnd={() => {
                    setDraggedStepIndex(null);
                    setDragOverStepIndex(null);
                  }}
                  onClick={() => {
                    setSelectedStepIndex(index);
                    setActiveTab('step');
                  }}
                  className={`group relative flex flex-col gap-1 rounded-lg border p-2.5 text-left cursor-pointer transition-all ${
                    isDragged ? 'opacity-40 border-dashed border-teal-500' : ''
                  } ${
                    isDragOver ? 'border-t-4 border-t-teal-500 scale-[1.01]' : ''
                  } ${
                    isSelected
                      ? 'border-teal-500 bg-white shadow-sm ring-1 ring-teal-500 dark:border-teal-400 dark:bg-slate-800'
                      : 'border-slate-200 bg-white/70 hover:border-slate-300 hover:bg-white dark:border-slate-800 dark:bg-slate-900/60 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <GripVertical className="h-3.5 w-3.5 text-slate-300 group-hover:text-slate-500 cursor-grab shrink-0" />
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        STEP {String(index + 1).padStart(2, '0')}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          duplicateStep(index);
                        }}
                        className="rounded p-0.5 text-slate-400 hover:text-teal-600 dark:hover:text-teal-300"
                        title="Duplicate this step"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={e => {
                          e.stopPropagation();
                          moveStep(index, -1);
                        }}
                        className="rounded p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-20 dark:hover:text-slate-200"
                        title="Move step up (Alt+↑)"
                      >
                        <MoveUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={index === flow.steps.length - 1}
                        onClick={e => {
                          e.stopPropagation();
                          moveStep(index, 1);
                        }}
                        className="rounded p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-20 dark:hover:text-slate-200"
                        title="Move step down (Alt+↓)"
                      >
                        <MoveDown className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">{displayName}</p>

                  {!isAllCollapsed && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-xs">
                      {step.action ? (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                          {step.action.kind}
                        </span>
                      ) : (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                          checks only
                        </span>
                      )}

                      {stepChecks.length > 0 && (
                        <span className={`px-1.5 py-0.5 rounded font-medium ${stepUnverified > 0 ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' : 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300'}`}>
                          {stepChecks.length} {stepChecks.length === 1 ? 'check' : 'checks'}
                          {stepUnverified > 0 && ' · review'}
                        </span>
                      )}

                      {stepSuggestions.length > 0 && (
                        <span className="rounded bg-teal-50 px-1.5 py-0.5 font-medium text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                          +{stepSuggestions.length} suggested
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={suggesting || busy || !flow.steps.length}
              onClick={() => void requestSuggestions()}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50/50 py-2 text-xs font-semibold text-teal-700 hover:bg-teal-100 disabled:opacity-50 dark:border-teal-900 dark:bg-teal-950/40 dark:text-teal-300 transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {suggesting ? 'Analyzing...' : 'Suggest Checks for All'}
            </button>
          </div>
        </nav>

        {/* PANEL 2: Selected Step Editor (Middle Panel, 6 cols) */}
        <main aria-label="Step details" className={`${wideWorkspace ? '' : workspace ? 'lg:col-span-8' : 'md:col-span-6'} flex min-w-0 flex-col space-y-4 p-4`}>
          {workspace && activeTab === 'step' && <div className="space-y-3 border-b border-slate-200 pb-4 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2"><div><h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{externalStepNavigator ? 'Step details' : 'Journey steps'}</h3><p className="text-xs text-slate-500 dark:text-slate-400">{externalStepNavigator ? 'Choose a journey step from the left column to edit it.' : 'Choose a step to edit its action and expected outcome.'}</p></div><button type="button" onClick={addStep} className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-teal-500 px-2.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-teal-400"><Plus className="h-3.5 w-3.5" aria-hidden="true" />Add step</button></div>
            <div className={externalStepNavigator ? 'hidden' : 'space-y-2'}>{flow.steps.map((step, index) => { const checks = [...(step.expectedTransition ?? []), ...(step.assertions ?? []), ...(step.postconditions ?? [])]; const selected = index === safeStepIndex; return <button key={step.id} type="button" aria-pressed={selected} onClick={() => setSelectedStepIndex(index)} className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${selected ? 'border-teal-500 bg-teal-50 dark:border-teal-400 dark:bg-teal-950/30' : 'border-slate-200 bg-slate-50 hover:border-teal-300 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-teal-600'}`}><span className="text-xs font-bold text-slate-400">{index + 1}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-slate-900 dark:text-slate-100">{getDisplayStepName(step, index)}</span><span className="block text-xs text-slate-500 dark:text-slate-400">{step.action?.kind ?? 'Checks only'} · {checks.length} {checks.length === 1 ? 'check' : 'checks'}{checks.some(check => !check.criterion.verified) && ' · review needed'}</span></span><span className="rounded bg-slate-200 px-2 py-0.5 text-xs font-semibold capitalize text-slate-700 dark:bg-slate-700 dark:text-slate-200">{step.action?.kind ?? 'Assert'}</span></button>; })}</div>
          </div>}
          {activeTab === 'diff' && maintenanceBase ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Proposed Maintenance Changes</h3>
                <span className="text-xs text-slate-500">Revision: {maintenanceBase.revision.slice(0, 10)}</span>
              </div>
              {flow.steps.map((item, index) => {
                const before = maintenanceBase.steps.find(step => step.id === item.id);
                if (JSON.stringify(before) === JSON.stringify(item)) return null;
                return (
                  <div key={item.id} className="rounded-lg border border-amber-300 bg-amber-50/30 p-3 dark:border-amber-900/60 dark:bg-slate-900">
                    <h4 className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                      Step {index + 1}: {item.name || item.id}
                    </h4>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2 text-xs">
                      <div>
                        <strong className="text-slate-500">Original Baseline:</strong>
                        <pre className="mt-1 max-h-40 overflow-auto rounded bg-slate-100 p-2 text-xs dark:bg-slate-800">
                          {JSON.stringify(before, null, 2)}
                        </pre>
                      </div>
                      <div>
                        <strong className="text-amber-600 dark:text-amber-400">Proposed Adaptation:</strong>
                        <pre className="mt-1 max-h-40 overflow-auto rounded bg-slate-100 p-2 text-xs dark:bg-slate-800">
                          {JSON.stringify(item, null, 2)}
                        </pre>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : activeTab === 'json' ? (
            /* JSON Preview & Direct Inspection Tab */
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Flow Definition (JSON)</h3>
                  <p className="text-xs text-slate-500">Inspect the underlying schema representation of this journey.</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(JSON.stringify(flow, null, 2));
                    setCopyNotice(true);
                    setTimeout(() => setCopyNotice(false), 2000);
                  }}
                  className="flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copyNotice ? 'Copied to Clipboard!' : 'Copy JSON'}
                </button>
              </div>
              <pre className="max-h-[600px] overflow-auto rounded-lg border border-slate-200 bg-slate-900 p-3 text-xs font-mono text-slate-100 dark:border-slate-800">
                {JSON.stringify(flow, null, 2)}
              </pre>
            </div>
          ) : activeTab === 'history' ? (
            /* Flow Version History Tab */
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Versions</h3>
                  <p className="text-xs text-slate-500">Restore or inspect previously saved working revisions of this journey.</p>
                </div>
              </div>
              {historyList.length === 0 ? (
                <p className="text-xs text-slate-400 italic">No saved definition versions yet.</p>
              ) : (
                <div className="space-y-2">
                  {historyList.map((hist, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 shadow-sm"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-800 dark:text-slate-200">
                            {hist.revision.slice(0, 12)}
                          </span>
                          {hist.revision === flow.revision && (
                            <span className="rounded bg-teal-100 px-1.5 py-0.5 text-xs font-semibold text-teal-800 dark:bg-teal-950 dark:text-teal-300">
                              Current Revision
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500">
                          Saved: {hist.savedAt} · {hist.stepCount} steps
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            mutateFlow(hist.flowSnapshot);
                            setActiveTab('step');
                          }}
                          className="flex items-center gap-1 rounded bg-teal-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-700"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Restore Revision
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : activeTab === 'testdata' ? (
            /* Test Data & Input/Capture Definitions */
            <div className="space-y-6">
              {/* Configured Application Captures */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Crosshair className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                      Captured Values ({flow.steps.reduce((sum, s) => sum + (s.captures?.length ?? 0), 0)})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Values extracted from the application DOM across steps, available as variables in subsequent steps and assertions.
                    </p>
                  </div>
                </div>

                {flow.steps.every(s => (s.captures?.length ?? 0) === 0) ? (
                  <div className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs text-slate-400 dark:border-slate-700">
                    No variables captured yet. Add a capture in any step under <strong>Capture Application Values</strong>.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {flow.steps.flatMap((step, stepIndex) =>
                      (step.captures ?? []).map((capture, capIndex) => (
                        <div
                          key={`${step.id}-${capIndex}`}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 shadow-sm"
                        >
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-400">
                                {`{{${capture.name || 'unnamed'}}}`}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {capture.type}
                              </span>
                              <span className="text-[11px] text-slate-400">
                                Timeout: {Math.round((capture.timeoutMs ?? 5000) / 1000)}s
                              </span>
                            </div>
                            <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                              <span className="text-slate-400">Defined in:</span>
                              <button
                                type="button"
                                className="font-semibold text-teal-700 underline underline-offset-2 hover:text-teal-800 dark:text-teal-300"
                                onClick={() => {
                                  setSelectedStepIndex(stepIndex);
                                  setActiveTab('step');
                                }}
                              >
                                Step {stepIndex + 1}: {step.name}
                              </button>
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 truncate" title={capture.locator.target}>
                              Target: {capture.locator.target || 'None'}
                            </div>
                          </div>
                          <button
                            type="button"
                            className={smallBtnClass}
                            onClick={() => {
                              setSelectedStepIndex(stepIndex);
                              setActiveTab('step');
                            }}
                          >
                            Jump to Step
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Parameters Input Definition */}
              <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Input Parameters</h3>
                    <p className="text-xs text-slate-500">Define input parameters, data types, and default run values.</p>
                  </div>
                  <button
                    type="button"
                    className={smallBtnClass}
                    onClick={() =>
                      patch({
                        parameters: [...flow.parameters, { name: '', type: 'string', purpose: 'configurable', required: true }]
                      })
                    }
                  >
                    <Plus className="h-3 w-3 inline mr-1" /> Add Parameter
                  </button>
                </div>

                {flow.parameters.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">No parameters defined.</p>
                ) : (
                  <div className="space-y-2">
                    {flow.parameters.map((parameter, index) => (
                      <div key={index} className="grid gap-2 rounded-lg border border-slate-200 p-2.5 dark:border-slate-800 sm:grid-cols-5 items-end">
                        <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                          Name
                          <input
                            className={fieldClass}
                            value={parameter.name}
                            onChange={e =>
                              patch({
                                parameters: flow.parameters.map((p, i) => (i === index ? { ...p, name: e.target.value } : p))
                              })
                            }
                            placeholder="stockSymbol"
                          />
                        </label>
                        <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                          Type
                          <select
                            className={fieldClass}
                            value={parameter.type}
                            onChange={e =>
                              patch({
                                parameters: flow.parameters.map((p, i) =>
                                  i === index ? { ...p, type: e.target.value as typeof p.type, default: undefined } : p
                                )
                              })
                            }
                          >
                            <option value="string">Text</option>
                            <option value="number">Number</option>
                            <option value="boolean">Boolean</option>
                          </select>
                        </label>
                        <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                          Purpose
                          <select
                            className={fieldClass}
                            value={parameter.purpose}
                            onChange={e =>
                              patch({
                                parameters: flow.parameters.map((p, i) =>
                                  i === index ? { ...p, purpose: e.target.value as typeof p.purpose } : p
                                )
                              })
                            }
                          >
                            <option value="configurable">Configurable</option>
                            <option value="synthetic">Synthetic</option>
                          </select>
                        </label>
                        <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                          Default
                          <input
                            className={fieldClass}
                            value={parameter.default === undefined ? '' : String(parameter.default)}
                            onChange={e =>
                              patch({
                                parameters: flow.parameters.map((p, i) =>
                                  i === index
                                    ? {
                                        ...p,
                                        default:
                                          e.target.value === ''
                                            ? undefined
                                            : p.type === 'number'
                                            ? Number(e.target.value)
                                            : e.target.value
                                      }
                                    : p
                                )
                              })
                            }
                          />
                        </label>
                        <div className="flex items-center justify-between pb-1">
                          <label className="flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                            <input
                              type="checkbox"
                              checked={!!parameter.required}
                              onChange={e =>
                                patch({
                                  parameters: flow.parameters.map((p, i) =>
                                    i === index ? { ...p, required: e.target.checked } : p
                                  )
                                })
                              }
                            />
                            Req
                          </label>
                          <button
                            type="button"
                            className="text-slate-400 hover:text-rose-600 p-1"
                            onClick={() => patch({ parameters: flow.parameters.filter((_, i) => i !== index) })}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Datasets & Parameter Edge-Case Scenarios */}
              <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Sliders className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                      Edge Cases & Parameter Datasets (Phase 2)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Define multi-scenario sweeps (e.g. 0, 1, 10000, 99999999, 1000.50) to test boundaries and prevent broken calculations.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {flow.parameters.length > 0 && (
                      <button
                        type="button"
                        className="rounded bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-100 dark:bg-teal-950 dark:text-teal-300 border border-teal-200 dark:border-teal-800"
                        onClick={() => {
                          const primaryParam = flow.parameters[0];
                          const generatedScenarios = generateEdgeCasesForParam(primaryParam.name, primaryParam.type, primaryParam.default);
                          const existingDatasets = flow.datasets ?? [];
                          const datasetId = `ds-edge-${primaryParam.name}`;
                          const existingIdx = existingDatasets.findIndex(d => d.id === datasetId);
                          const newDataset: FlowDataset = {
                            id: datasetId,
                            name: `Edge Cases: ${primaryParam.name}`,
                            scenarios: generatedScenarios
                          };
                          const updated = existingIdx >= 0
                            ? existingDatasets.map((d, i) => i === existingIdx ? newDataset : d)
                            : [...existingDatasets, newDataset];
                          patch({ datasets: updated });
                        }}
                      >
                        <Sparkles className="h-3 w-3 inline mr-1" />
                        Generate Edge Case Suite
                      </button>
                    )}
                    <button
                      type="button"
                      className={smallBtnClass}
                      onClick={() => {
                        const newDs: FlowDataset = {
                          id: `dataset-${crypto.randomUUID().slice(0, 8)}`,
                          name: `Dataset ${(flow.datasets ?? []).length + 1}`,
                          scenarios: [
                            {
                              id: `scenario-1`,
                              name: 'Baseline Default',
                              inputs: Object.fromEntries(flow.parameters.map(p => [p.name, p.default ?? '']))
                            }
                          ]
                        };
                        patch({ datasets: [...(flow.datasets ?? []), newDs] });
                      }}
                    >
                      <Plus className="h-3 w-3 inline mr-1" /> Add Custom Dataset
                    </button>
                  </div>
                </div>

                {/* Sweep Results Card if active */}
                {sweepResults && (
                  <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 shadow-sm space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          sweepResults.failedCount === 0
                            ? 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                        }`}>
                          {sweepResults.failedCount === 0 ? '✓ All Scenarios Passed' : `⚠ ${sweepResults.failedCount} Failed`}
                        </span>
                        <span className="text-xs text-slate-500">
                          {sweepResults.passedCount} / {sweepResults.totalScenarios} passed
                        </span>
                      </div>
                      <button
                        type="button"
                        className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        onClick={() => setSweepResults(null)}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-lg overflow-hidden text-xs">
                      {sweepResults.results.map((res, i) => (
                        <div key={i} className="flex items-center justify-between p-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              res.status === 'passed'
                                ? 'bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-400'
                                : 'bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-400'
                            }`}>
                              {res.status.toUpperCase()}
                            </span>
                            <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">{res.scenarioName}</span>
                            <span className="text-slate-400 font-mono text-[11px] truncate">
                              {JSON.stringify(res.inputs)}
                            </span>
                          </div>
                          {res.error && (
                            <span className="text-rose-600 dark:text-rose-400 text-[11px] truncate max-w-xs ml-2">
                              {res.error}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {sweepRunning && (
                  <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-3 text-xs text-teal-800 dark:border-teal-900/60 dark:bg-teal-950/20 dark:text-teal-300 flex items-center gap-2">
                    <Sparkles className="h-4 w-4 animate-spin text-teal-600" />
                    <span>{sweepProgress || 'Running multi-scenario sweep...'}</span>
                  </div>
                )}

                {/* List of Datasets */}
                {(!flow.datasets || flow.datasets.length === 0) ? (
                  <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700">
                    <p>No edge-case datasets configured for this flow yet.</p>
                    <p className="mt-1 text-slate-400">
                      Click <strong>Generate Edge Case Suite</strong> above to automatically generate 0, 1, 10000, 99999999, and 1000.50 boundary test cases for your parameters.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {flow.datasets.map((dataset, dsIdx) => (
                      <div key={dataset.id} className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 dark:border-slate-800 dark:bg-slate-900/40 space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-xs text-slate-900 dark:text-slate-100">{dataset.name}</span>
                            <span className="text-[10px] bg-slate-200 dark:bg-slate-800 rounded px-1.5 py-0.5 text-slate-600 dark:text-slate-300">
                              {dataset.scenarios.length} scenarios
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={sweepRunning}
                              onClick={() => void runScenarioSweep(dataset.scenarios)}
                              className="flex items-center gap-1.5 rounded bg-teal-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-500 disabled:opacity-50 shadow-sm"
                            >
                              <Play className="h-3 w-3 fill-current" />
                              Run {dataset.scenarios.length}-Scenario Sweep
                            </button>
                            <button
                              type="button"
                              className="text-slate-400 hover:text-rose-600 p-1"
                              title="Delete dataset"
                              onClick={() => {
                                patch({ datasets: flow.datasets!.filter((_, i) => i !== dsIdx) });
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Scenario Table / Cards */}
                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {dataset.scenarios.map((sc, scIdx) => (
                            <div key={sc.id} className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900 space-y-1.5 shadow-2xs">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">{sc.name}</span>
                                <div className="flex items-center gap-1">
                                  {sc.tags?.map(t => (
                                    <span key={t} className="text-[9px] bg-slate-100 dark:bg-slate-800 px-1 py-0.2 rounded text-slate-500 font-mono">
                                      {t}
                                    </span>
                                  ))}
                                  <button
                                    type="button"
                                    className="text-slate-300 hover:text-rose-500 ml-1"
                                    onClick={() => {
                                      const updatedScenarios = dataset.scenarios.filter((_, i) => i !== scIdx);
                                      patch({
                                        datasets: flow.datasets!.map((d, i) => i === dsIdx ? { ...d, scenarios: updatedScenarios } : d)
                                      });
                                    }}
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </div>
                              </div>
                              <div className="bg-slate-50 dark:bg-slate-950 p-1.5 rounded font-mono text-[11px] text-slate-700 dark:text-slate-300">
                                {Object.entries(sc.inputs).map(([k, v]) => (
                                  <div key={k} className="flex justify-between">
                                    <span className="text-slate-500">{k}:</span>
                                    <span className="font-bold text-teal-700 dark:text-teal-400">{String(v)}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : !selectedStep ? (
            <div className="flex flex-col items-center justify-center p-8 text-center text-slate-400">
              <Layers className="h-8 w-8 mb-2" />
              <p className="text-sm">No steps in this flow yet.</p>
              <button type="button" className={`${smallBtnClass} mt-3`} onClick={addStep}>
                Add First Step
              </button>
            </div>
          ) : (
            <>
              {/* Step Title & Actions Bar */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="min-w-0 flex-1">
                  {/* Step Name: Auto-generated default, easily editable */}
                  <input
                    className="w-full text-base font-bold bg-transparent border-b border-transparent hover:border-slate-300 focus:border-teal-500 focus:outline-none dark:text-slate-100"
                    title={selectedStep.name}
                    value={selectedStep.name}
                    placeholder={getDisplayStepName(selectedStep, safeStepIndex)}
                    onChange={e => updateCurrentStep({ name: e.target.value })}
                  />
                  <span className="text-xs text-slate-500 dark:text-slate-400">{selectedStep.risk} · ID: {selectedStep.id}</span>
                  {recordedStepName(selectedStep, flow.steps[safeStepIndex + 1]) && recordedStepName(selectedStep, flow.steps[safeStepIndex + 1]) !== selectedStep.name && (
                    <div className="mt-1 text-xs text-slate-600 dark:text-slate-300">Suggested name: <button type="button" className="font-semibold text-teal-700 underline underline-offset-2 dark:text-teal-300" onClick={() => updateCurrentStep({ name: recordedStepName(selectedStep, flow.steps[safeStepIndex + 1])! })}>{recordedStepName(selectedStep, flow.steps[safeStepIndex + 1])}</button></div>
                  )}
                </div>

                <div className="flex shrink-0 items-center justify-end gap-2">
                  {/* Test this individual step with prerequisites replay */}
                  <button
                    type="button"
                    disabled={singleStepTesting || busy}
                    onClick={() => void testIndividualStep(safeStepIndex)}
                    className="flex items-center gap-1.5 rounded-lg border border-teal-200 bg-white px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 dark:border-teal-800 dark:bg-slate-800 dark:text-teal-300 shadow-xs transition-colors disabled:opacity-50"
                    title="Replay steps from start through this step"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    {singleStepTesting ? 'Running preview...' : 'Run through this step'}
                  </button>

                  <details className="relative">
                    <summary aria-label="More step actions" className="flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"><MoreHorizontal className="h-4 w-4" aria-hidden="true" /></summary>
                    <div className="absolute right-0 z-20 mt-1 w-44 rounded-lg border border-slate-200 bg-white p-1 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900">
                      <button type="button" onClick={event => { setApprovalModalStep(selectedStep); event.currentTarget.closest('details')?.removeAttribute('open'); }} className="block w-full rounded px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800">Risk and approval</button>
                      <button type="button" disabled={suggesting || busy} onClick={event => { void requestSuggestions(selectedStep.id); event.currentTarget.closest('details')?.removeAttribute('open'); }} className="block w-full rounded px-2 py-1.5 text-left hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800">Suggest checks</button>
                      <button type="button" onClick={event => { duplicateStep(safeStepIndex); event.currentTarget.closest('details')?.removeAttribute('open'); }} className="block w-full rounded px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800">Duplicate step</button>
                      <button type="button" onClick={event => { removeStep(safeStepIndex); event.currentTarget.closest('details')?.removeAttribute('open'); }} className="block w-full rounded px-2 py-1.5 text-left text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950">Remove step</button>
                    </div>
                  </details>
                </div>
              </div>

              {/* Compact Preview Description */}
              <div className="flex flex-wrap items-center justify-between gap-2 py-1 text-xs text-slate-500 dark:text-slate-400">
                <span className="flex items-center gap-1.5">
                  <Play className="h-3 w-3 text-slate-400" />
                  Preview replays steps <strong>1–{safeStepIndex + 1}</strong> sequentially in headless mode.
                </span>
                {(() => {
                  // Find parameters actually referenced in action or expectedTransition up to this step
                  const stepText = JSON.stringify(selectedStep);
                  const matchedParams = flow.parameters.filter(p => stepText.includes(`{{parameter.${p.name}}}`));
                  if (matchedParams.length > 0) {
                    return (
                      <span className="flex items-center gap-1 text-[11px] font-mono text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 px-2 py-0.5 rounded border border-teal-200/60 dark:border-teal-800/60">
                        Input: {matchedParams.map(p => `${p.name} = "${hotInputs[p.name] ?? p.default ?? ''}"`).join(', ')}
                      </span>
                    );
                  }
                  return null;
                })()}
              </div>

              {/* Individual Step Test Result Notification */}
              {stepTestResult && (
                <div
                  className={`rounded-lg border p-2.5 text-xs flex items-center justify-between ${
                    stepTestResult.status === 'passed'
                      ? 'border-teal-200 bg-teal-50/70 text-teal-900 dark:border-teal-900/60 dark:bg-teal-950/20 dark:text-teal-300'
                      : 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-rose-300'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {stepTestResult.status === 'passed' ? (
                      <CheckCircle2 className="h-4 w-4 text-teal-600" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-rose-600" />
                    )}
                    <span>
                      <strong>Individual Step Test ({stepTestResult.status}):</strong> {stepTestResult.detail}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStepTestResult(null)}
                    className="text-slate-400 hover:text-slate-600 p-1"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* What should this step do? Section */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-900/60 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                    What should this step do?
                  </h4>
                  <span className="text-sm text-slate-600 dark:text-slate-300">Action definition</span>
                </div>

                <div className="grid min-w-0 gap-2 sm:grid-cols-[8rem_minmax(0,1fr)]">
                  <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                    Action Type
                    <select
                      className={fieldClass}
                      value={selectedStep.action?.kind ?? 'none'}
                      onChange={event => {
                        const kind = event.target.value;
                        const autoRisk =
                          kind === 'none' || kind === 'waitFor' || kind === 'hover' || kind === 'focus' || kind === 'scrollIntoView'
                            ? 'read-only'
                            : selectedStep.risk;
                        updateCurrentStep({
                          risk: autoRisk as FlowStepV1['risk'],
                          action:
                            kind === 'none'
                              ? undefined
                              : {
                                  kind: kind as FlowAction['kind'],
                                  target: '',
                                  ...(kind === 'fill' ? { value: { kind: 'fixed', value: '' } as FlowValue } : {}),
                                  ...(kind === 'waitFor' ? { state: 'visible' as const } : {})
                                }
                        });
                      }}
                    >
                      <option value="none">Checks only</option>
                      <option value="click">Click</option>
                      <option value="hover">Hover</option>
                      <option value="focus">Focus</option>
                      <option value="scrollIntoView">Scroll into view</option>
                      <option value="fill">Fill input</option>
                      <option value="waitFor">Wait for state</option>
                    </select>
                  </label>

                  {selectedStep.action && (
                    <div className="min-w-0 space-y-2">
                      <div className="min-w-0">
                        <ElementPicker
                          label="Action"
                          value={selectedStep.action}
                          options={selectors}
                          productId={flow.productId}
                          mode={flow.mode || 'auth'}
                          onChange={locator => updateCurrentStep({ action: { ...selectedStep.action!, ...locator } })}
                        />
                      </div>

                      {/* Highlight target in browser */}
                      {selectedStep.action.target && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => highlightTargetElement(selectedStep.action!.target)}
                            className="flex items-center gap-1 text-xs font-semibold text-teal-600 hover:text-teal-700 dark:text-teal-400"
                            title="Highlight this element in browser"
                          >
                            <Crosshair className="h-3 w-3" /> Highlight in browser
                          </button>
                        </div>
                      )}

                      {selectedStep.action.kind === 'fill' && (
                        <ValueFields
                          label="Input text"
                          value={selectedStep.action.value ?? { kind: 'fixed', value: '' }}
                          flow={flow}
                          onChange={value => updateCurrentStep({ action: { ...selectedStep.action!, value } })}
                        />
                      )}

                      {selectedStep.action.kind === 'waitFor' && (
                        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                          Wait condition
                          <select
                            className={fieldClass}
                            value={selectedStep.action.state ?? 'visible'}
                            onChange={event =>
                              updateCurrentStep({
                                action: { ...selectedStep.action!, state: event.target.value as FlowAction['state'] }
                              })
                            }
                          >
                            <option value="visible">Visible</option>
                            <option value="attached">Attached</option>
                            <option value="hidden">Hidden</option>
                          </select>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* What should happen? Expectations Section */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                      What should happen?
                    </h4>
                    <p className="text-sm text-slate-600 dark:text-slate-300">Functional expectations & acceptance checks</p>
                  </div>
                  <button
                    type="button"
                    className="flex items-center gap-1 text-xs font-semibold text-teal-600 hover:text-teal-700 dark:text-teal-400"
                    onClick={() => setNaturalExpectationTarget('assertions')}
                  >
                    <Plus className="h-3 w-3" /> Add expectation
                  </button>
                </div>

                {/* Suggestions specifically for this step */}
                {(() => {
                  const stepSuggestions = suggestions.filter(s => s.stepId === selectedStep.id);
                  if (stepSuggestions.length === 0) {
                    if (suggesting) {
                      return (
                        <div className="rounded-lg border border-teal-200 bg-teal-50/20 p-3 text-xs text-teal-800 dark:border-teal-900/40 dark:text-teal-300 flex items-center gap-2">
                          <Sparkles className="h-4 w-4 animate-spin text-teal-600" />
                          <span>Analyzing DOM transitions and finding relevant checks...</span>
                        </div>
                      );
                    }
                    return null;
                  }

                  return (
                    <div className="rounded-lg border border-teal-200 bg-teal-50/30 p-3 dark:border-teal-900/40 dark:bg-teal-950/20 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="flex items-center gap-1.5 text-xs font-bold text-teal-800 dark:text-teal-300">
                            <Sparkles className="h-4 w-4" />
                            Suggested Expectations ({stepSuggestions.length})
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setChangeInspectorOpen(true)}
                            className="flex items-center gap-1.5 rounded-md bg-teal-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-500 shadow-sm transition-all"
                          >
                            <Maximize2 className="h-3.5 w-3.5" />
                            Open Change Inspector ({stepSuggestions.length})
                          </button>
                          <button
                            type="button"
                            className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 underline"
                            onClick={() => setSuggestions(current => current.filter(s => s.stepId !== selectedStep.id))}
                          >
                            Dismiss all
                          </button>
                        </div>
                      </div>

                      {/* Compact Quick-Review List (replaced unwieldy cards with clean fast-review rows + full inspector button) */}
                      <div className="divide-y divide-slate-200/60 dark:divide-slate-800 rounded-md border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/80 overflow-hidden text-xs">
                        {stepSuggestions.slice(0, 5).map(suggestion => {
                          const isFunctional = suggestion.category === 'functional';
                          const changeType = suggestion.changeType || (suggestion.assertion.attribute === 'value' ? 'value' : suggestion.assertion.kind);

                          return (
                            <div key={suggestion.id} className="flex items-center justify-between p-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <span className={`text-xs font-bold uppercase rounded px-1.5 py-0.5 ${
                                    changeType === 'value' ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300' :
                                    changeType === 'visible' ? 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300' :
                                    changeType === 'hidden' ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300' :
                                    'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300'
                                  }`}>
                                    {changeType}
                                  </span>
                                  <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                                    {suggestion.elementName || suggestion.assertion.target}
                                  </span>
                                </div>
                                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                  {suggestion.purposeSummary || suggestion.reasoning}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Source: {suggestion.source?.recordingId ? `recording ${suggestion.source.recordingId}` : 'recorded evidence'}{suggestion.source?.capturedAt ? ` · captured ${new Date(suggestion.source.capturedAt).toLocaleString()}` : ''} · step {suggestion.source?.stepNumber ?? (selectedStep.recording ? selectedStep.recording.index + 1 : safeStepIndex + 1)} ({suggestion.source?.stepId ?? selectedStep.id})</p>
                                {suggestion.recordedValue && <p className="mt-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">Recorded value {suggestion.recordedValue}; current defaults: {flow.parameters.filter(parameter => parameter.default !== undefined).map(parameter => `${parameter.name}=${parameter.default}`).join(', ') || 'none'}. Review before accepting.</p>}
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-xs text-slate-400 font-mono">
                                  {suggestion.locatorReliability?.label?.split(' ')[0] || '🟢'}
                                </span>
                                <button
                                  type="button"
                                  className="rounded bg-teal-600 px-2 py-1 text-xs font-semibold text-white hover:bg-teal-500"
                                  onClick={() => {
                                    if (suggestion.recordedValue && !window.confirm(`This suggestion uses recorded value ${suggestion.recordedValue}. Check it against the current input values before accepting.`)) return;
                                    const key = suggestion.phase;
                                    const existing = selectedStep[key] ?? [];
                                    updateCurrentStep({
                                      [key]: [...existing, { ...suggestion.assertion, criterion: { source: 'observed', verified: false } }]
                                    });
                                    setSuggestions(current => current.filter(entry => entry.id !== suggestion.id));
                                  }}
                                >
                                  Accept
                                </button>
                                <button
                                  type="button"
                                  className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 px-1"
                                  onClick={() => setSuggestions(current => current.filter(entry => entry.id !== suggestion.id))}
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}

                        {stepSuggestions.length > 5 && (
                          <div
                            onClick={() => setChangeInspectorOpen(true)}
                            className="p-2.5 text-center text-xs font-semibold text-teal-600 hover:text-teal-700 dark:text-teal-400 bg-teal-50/40 dark:bg-teal-950/20 cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <span>View and manage all {stepSuggestions.length} changes in Change Inspector Workspace</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Expected Transition Assertions (from action or transition suggestions) */}
                {selectedStep.expectedTransition && selectedStep.expectedTransition.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                      Expected Transition Checks ({selectedStep.expectedTransition.length})
                    </span>
                    {selectedStep.expectedTransition.map((assertion, idx) => {
                      const matchingSug = suggestions.find(s => s.stepId === selectedStep.id && s.assertion.target === assertion.target);
                      return (
                        <AssertionCard
                          key={idx}
                          badge="Transition Check"
                          value={assertion}
                          flow={flow}
                          options={selectors}
                          stepSuggestions={suggestions.filter(s => s.stepId === selectedStep.id)}
                          visualEvidence={matchingSug ? {
                            before: matchingSug.evidence.before === 'visible' ? 'Visible' : 'Hidden',
                            after: matchingSug.evidence.after === 'hidden' ? 'Hidden' : 'Visible',
                            beforeScreenshot: matchingSug.evidence.beforeScreenshot,
                            afterScreenshot: matchingSug.evidence.afterScreenshot,
                            textSnippet: matchingSug.evidence.textSnippet
                          } : undefined}
                          onChange={updated => {
                            const nextTransitions = selectedStep.expectedTransition!.map((a, i) => (i === idx ? updated : a));
                            updateCurrentStep({ expectedTransition: nextTransitions });
                          }}
                          onRemove={() => {
                            const nextTransitions = selectedStep.expectedTransition!.filter((_, i) => i !== idx);
                            updateCurrentStep({ expectedTransition: nextTransitions });
                          }}
                        />
                      );
                    })}
                  </div>
                )}

                {/* Step Assertions List */}
                {selectedStep.assertions && selectedStep.assertions.length > 0 ? (
                  <div className="space-y-2">
                    {selectedStep.assertions.map((assertion, idx) => {
                      const matchingSug = suggestions.find(s => s.stepId === selectedStep.id && s.assertion.target === assertion.target);
                      return (
                        <AssertionCard
                          key={idx}
                          badge="Expectation"
                          value={assertion}
                          flow={flow}
                          options={selectors}
                          stepSuggestions={suggestions.filter(s => s.stepId === selectedStep.id)}
                          visualEvidence={matchingSug ? {
                            before: matchingSug.evidence.before === 'visible' ? 'Visible' : 'Hidden',
                            after: matchingSug.evidence.after === 'hidden' ? 'Hidden' : 'Visible',
                            beforeScreenshot: matchingSug.evidence.beforeScreenshot,
                            afterScreenshot: matchingSug.evidence.afterScreenshot,
                            textSnippet: matchingSug.evidence.textSnippet
                          } : undefined}
                          onChange={updated => {
                            const nextAssertions = selectedStep.assertions!.map((a, i) => (i === idx ? updated : a));
                            updateCurrentStep({ assertions: nextAssertions });
                          }}
                          onRemove={() => {
                            const nextAssertions = selectedStep.assertions!.filter((_, i) => i !== idx);
                            updateCurrentStep({ assertions: nextAssertions });
                          }}
                        />
                      );
                    })}
                  </div>
                ) : (!selectedStep.expectedTransition || selectedStep.expectedTransition.length === 0) ? (
                  <div className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs text-slate-400 dark:border-slate-700">
                    No acceptance checks added for this step yet.
                  </div>
                ) : null}
              </div>

              {/* Preconditions */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="w-full flex items-center justify-between bg-slate-50/70 px-3 py-2 text-xs font-semibold text-slate-700 dark:bg-slate-900/50 dark:text-slate-300">
                  <span className="flex items-center gap-1.5">
                    Preconditions ({(selectedStep.preconditions ?? []).length})
                  </span>
                  <button
                    type="button"
                    className={smallBtnClass}
                    onClick={() => setNaturalExpectationTarget('preconditions')}
                  >
                    <Plus className="h-3 w-3 inline mr-1" /> Add Precondition
                  </button>
                </div>
                <div className="p-3 space-y-2 border-t border-slate-200 dark:border-slate-800">
                  {(selectedStep.preconditions ?? []).length === 0 ? (
                    <p className="text-xs text-slate-400 italic">No preconditions set.</p>
                  ) : (
                    (selectedStep.preconditions ?? []).map((chk, i) => (
                      <AssertionCard
                        key={i}
                        badge="Precondition"
                        value={chk}
                        flow={flow}
                        options={selectors}
                        onChange={up => {
                          const next = (selectedStep.preconditions ?? []).map((c, ci) => (ci === i ? up : c));
                          updateCurrentStep({ preconditions: next });
                        }}
                        onRemove={() => {
                          const next = (selectedStep.preconditions ?? []).filter((_, ci) => ci !== i);
                          updateCurrentStep({ preconditions: next });
                        }}
                      />
                    ))
                  )}
                </div>
              </div>

              {/* Postconditions */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="w-full flex items-center justify-between bg-slate-50/70 px-3 py-2 text-xs font-semibold text-slate-700 dark:bg-slate-900/50 dark:text-slate-300">
                  <span className="flex items-center gap-1.5">
                    Postconditions ({(selectedStep.postconditions ?? []).length})
                  </span>
                  <button
                    type="button"
                    className={smallBtnClass}
                    onClick={() => setNaturalExpectationTarget('postconditions')}
                  >
                    <Plus className="h-3 w-3 inline mr-1" /> Add Postcondition
                  </button>
                </div>
                <div className="p-3 space-y-2 border-t border-slate-200 dark:border-slate-800">
                  {(selectedStep.postconditions ?? []).length === 0 ? (
                    <p className="text-xs text-slate-400 italic">No postconditions set.</p>
                  ) : (
                    (selectedStep.postconditions ?? []).map((chk, i) => (
                      <AssertionCard
                        key={i}
                        badge="Postcondition"
                        value={chk}
                        flow={flow}
                        options={selectors}
                        onChange={up => {
                          const next = (selectedStep.postconditions ?? []).map((c, ci) => (ci === i ? up : c));
                          updateCurrentStep({ postconditions: next });
                        }}
                        onRemove={() => {
                          const next = (selectedStep.postconditions ?? []).filter((_, ci) => ci !== i);
                          updateCurrentStep({ postconditions: next });
                        }}
                      />
                    ))
                  )}
                </div>
              </div>

              {/* Step Dependencies, Risk, and Value Captures */}
              <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-900/40">
                {/* Step Dependencies */}
                <div className="space-y-1">
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-semibold text-slate-700 dark:text-slate-200">Required earlier steps</legend>
                    {flow.steps.slice(0, safeStepIndex).length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">This is the first step.</p> : (
                      <div className="max-h-40 space-y-1 overflow-y-auto rounded border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
                        {flow.steps.slice(0, safeStepIndex).map((earlier, index) => (
                          <label key={earlier.id} className="flex items-center gap-2 rounded px-1 py-1 text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800">
                            <input type="checkbox" checked={selectedStep.dependsOn?.includes(earlier.id) ?? false} onChange={event => updateCurrentStep({ dependsOn: event.target.checked ? [...(selectedStep.dependsOn ?? []), earlier.id] : (selectedStep.dependsOn ?? []).filter(id => id !== earlier.id) })} />
                            <span>Step {index + 1}: {earlier.name}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </fieldset>
                  {invalidDependencyCount > 0 && <p className="text-sm font-medium text-amber-800 dark:text-amber-300">{invalidDependencyCount} dependency {invalidDependencyCount === 1 ? 'ID no longer matches' : 'IDs no longer match'} an earlier step. Remove or replace {invalidDependencyCount === 1 ? 'it' : 'them'} before saving.</p>}
                  {(selectedStep.dependsOn ?? []).filter(id => !earlierStepIds.has(id)).map(id => <button key={id} type="button" className="mr-2 text-sm text-rose-700 underline dark:text-rose-300" onClick={() => updateCurrentStep({ dependsOn: (selectedStep.dependsOn ?? []).filter(item => item !== id) })}>Remove missing dependency {id}</button>)}
                  <p className="text-sm text-slate-600 dark:text-slate-300">Steps run in order. This step starts only after the selected earlier steps pass.</p>
                </div>

                {/* Risk Override */}
                <div className="space-y-1">
                  <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                    Step risk classification
                    <select
                      className={fieldClass}
                      value={selectedStep.risk}
                      onChange={e => updateCurrentStep({ risk: e.target.value as FlowStepV1['risk'] })}
                    >
                      <option value="read-only">Read-only interaction</option>
                      <option value="unknown">Unknown — requires review</option>
                      <option value="state-changing">State changing — requires journey approval</option>
                      <option value="financial">Financial — prohibited</option>
                      <option value="destructive">Destructive — prohibited</option>
                      <option value="login">Login — prohibited</option>
                    </select>
                  </label>
                  <p className="text-sm text-slate-600 dark:text-slate-300">Classification affects validation and runner safeguards. It does not approve the action. State changing steps require an approved journey revision; prohibited classes cannot run.</p>
                </div>

                {/* Capture application values inside advanced settings */}
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Capture Application Values
                    </span>
                    <button
                      type="button"
                      className={smallBtnClass}
                      onClick={() =>
                        updateCurrentStep({
                          captures: [...(selectedStep.captures ?? []), { name: '', locator: { target: '' }, type: 'text' }]
                        })
                      }
                    >
                      <Plus className="h-3 w-3 inline mr-1" /> Add Capture
                    </button>
                  </div>

                  {(selectedStep.captures ?? []).length === 0 ? (
                    <p className="text-xs text-slate-400 italic">No variables captured from this step.</p>
                  ) : (
                    (selectedStep.captures ?? []).map((capture, captureIndex) => (
                      <div key={captureIndex} className="space-y-2 rounded border border-slate-200 p-2 text-xs dark:border-slate-800">
                        {(() => {
                          const captureNameField = `steps[${safeStepIndex}].captures[${captureIndex}].name`;
                          const captureNameIssue = [...(validation?.errors ?? []), ...(validation?.warnings ?? [])]
                            .find(issue => issue.field === captureNameField);
                          const captureNameErrorId = `capture-name-error-${selectedStep.id}-${captureIndex}`;
                          return <div className="grid min-w-0 flex-1 gap-1">
                            <label className="font-medium text-slate-600 dark:text-slate-300" htmlFor={`capture-name-${selectedStep.id}-${captureIndex}`}>
                              Captured value name {captureIndex + 1}
                            </label>
                            <input
                              id={`capture-name-${selectedStep.id}-${captureIndex}`}
                              data-validation-field={captureNameField}
                              aria-invalid={captureNameIssue ? true : undefined}
                              aria-describedby={captureNameIssue ? captureNameErrorId : undefined}
                              className={`${fieldClass} ${captureNameIssue ? 'border-rose-500 ring-1 ring-rose-500 dark:border-rose-400' : ''}`}
                              placeholder="variableName"
                              value={capture.name}
                              onChange={event =>
                                updateCurrentStep({
                                  captures: selectedStep.captures?.map((c, i) =>
                                    i === captureIndex ? { ...c, name: event.target.value } : c
                                  )
                                })
                              }
                            />
                            {captureNameIssue && <p id={captureNameErrorId} className="font-medium text-rose-700 dark:text-rose-300">
                              {capture.name ? `“${capture.name}” is already used. Enter a unique captured value name.` : 'Enter a unique captured value name.'}
                            </p>}
                          </div>;
                        })()}
                        <div className="flex items-end gap-2">
                          <select
                            className={fieldClass}
                            value={capture.type}
                            onChange={event =>
                              updateCurrentStep({
                                captures: selectedStep.captures?.map((c, i) =>
                                  i === captureIndex ? { ...c, type: event.target.value as typeof c.type } : c
                                )
                              })
                            }
                          >
                            <option value="text">Text</option>
                            <option value="number">Number</option>
                          </select>
                          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                            Wait (sec)
                            <input
                              className={`${fieldClass} w-20`}
                              type="number"
                              min={1}
                              max={120}
                              step={1}
                              value={Math.round((capture.timeoutMs ?? 5000) / 1000)}
                              onChange={event => {
                                const seconds = Number(event.target.value);
                                updateCurrentStep({ captures: selectedStep.captures?.map((c, i) => i === captureIndex ? { ...c, timeoutMs: Number.isFinite(seconds) && seconds > 0 ? Math.min(120, seconds) * 1000 : undefined } : c) });
                              }}
                              aria-label={`Capture ${captureIndex + 1} wait timeout in seconds`}
                            />
                          </label>
                          <button
                            type="button"
                            className="text-slate-400 hover:text-rose-600 p-1"
                            onClick={() =>
                              updateCurrentStep({
                                captures: selectedStep.captures?.filter((_, i) => i !== captureIndex)
                              })
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <ElementPicker
                          label="Capture"
                          value={capture.locator}
                          options={selectors}
                          productId={flow.productId}
                          mode={flow.mode || 'auth'}
                          preconditions={flow.steps.slice(0, safeStepIndex).map(s => s.action).filter((action): action is FlowAction => Boolean(action)).map(action => ({ action: action.kind, target: action.target, framePath: action.framePath }))}
                          onChange={locator =>
                            updateCurrentStep({
                              captures: selectedStep.captures?.map((c, i) =>
                                i === captureIndex ? { ...c, locator } : c
                              )
                            })
                          }
                        />
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </main>

        {/* PANEL 3: Review & Readiness Panel (Right Panel, 3 cols) */}
        {!wideWorkspace && <aside aria-label="Flow review" className={`${workspace ? 'lg:col-span-4' : 'md:col-span-3'} flex min-w-0 flex-col space-y-4 bg-slate-50/40 p-4 dark:bg-slate-900/20`}>
          {/* Compact Sticky Readiness & Run Summary */}
          <div className="sticky top-4 z-10 space-y-2 rounded-xl border border-teal-200 bg-white/95 p-3 shadow-sm backdrop-blur dark:border-teal-900/80 dark:bg-slate-900/95">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Flow readiness
              </span>
              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                isReady
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
              }`}>
                {isReady ? <ShieldCheck className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                {runStatus}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                Checks: <strong>{reviewCompleted}/{reviewTotal}</strong> ({reviewPercent}%)
              </span>
              <span className="text-slate-400 font-mono text-[11px]">
                {flow.lifecycle}
              </span>
            </div>

            <div className="w-full bg-slate-200 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
              <div
                className="bg-teal-500 h-1.5 rounded-full transition-all duration-300"
                style={{ width: `${reviewPercent}%` }}
              />
            </div>

            <div className="pt-1 flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={onSave}
                className="flex-1 flex items-center justify-center gap-1 rounded bg-slate-100 hover:bg-slate-200 py-1.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200"
                title="Save flow (Ctrl+S)"
              >
                <Save className="h-3 w-3" /> Save
              </button>
              <div
                className="flex-1"
                onClick={e => {
                  const isRunDisabled = busy || !saved || !validation?.executable || flow.lifecycle !== 'reviewed' || !productionApproved;
                  if (isRunDisabled) showDisabledRunToast(e);
                }}
              >
                <button
                  type="button"
                  disabled={busy || !saved || !validation?.executable || flow.lifecycle !== 'reviewed' || !productionApproved}
                  onClick={() => onRun({ headed: watchLive, inputs: hotInputs })}
                  className={`w-full flex items-center justify-center gap-1 rounded py-1.5 text-xs font-bold transition-colors shadow-sm ${
                    flow.lifecycle === 'reviewed' && productionApproved
                      ? 'bg-teal-500 text-slate-950 hover:bg-teal-400 cursor-pointer'
                      : 'bg-slate-200 text-slate-400 dark:bg-slate-800 dark:text-slate-600 cursor-pointer disabled:pointer-events-none'
                  } disabled:opacity-40`}
                  title={getRunDisabledReason() ?? 'Run flow now'}
                >
                  <Play className="h-3 w-3 fill-current" /> Run
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            {/* Detailed Readiness & Actions */}
            <div>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Readiness Details
                </h3>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">{reviewCompleted}/{reviewTotal} reviewed</span>
              </div>

              <div className="mt-4 flex items-center gap-3">
                <div role="progressbar" aria-label="Flow review progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={reviewPercent} className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full" style={{ background: `conic-gradient(#14b8a6 ${reviewPercent}%, #475569 ${reviewPercent}% 100%)` }}><span className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-sm font-bold text-slate-900 dark:bg-slate-900 dark:text-slate-100">{reviewPercent}%</span></div>
                <div><p className={`text-sm font-semibold ${isReady ? 'text-teal-700 dark:text-teal-300' : 'text-amber-700 dark:text-amber-300'}`}>{runStatus}</p><p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Checks reviewed: {reviewCompleted} of {reviewTotal}</p></div>
              </div>
              <div className="mt-3 flex items-center gap-2">
                {isReady ? (
                  <span className="flex items-center gap-1.5 rounded-full bg-teal-100 px-2.5 py-1 text-xs font-semibold text-teal-800 dark:bg-teal-950 dark:text-teal-300">
                    <ShieldCheck className="h-4 w-4" /> Ready to run
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                    <AlertTriangle className="h-4 w-4" /> {runStatus}
                  </span>
                )}
              </div>
              {approvalIssues.length > 0 && saved && <section aria-label="Flow approval issues" className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"><h4 className="font-semibold">Run blocked by {approvalIssues.length} approval {approvalIssues.length === 1 ? 'issue' : 'issues'}</h4><ol className="mt-2 list-decimal space-y-1 pl-5">{approvalIssues.map((issue, index) => { const stepIndex = flow.steps.findIndex(step => issue.startsWith(`${step.name} (${step.id}):`)); return <li key={`${index}-${issue}`}><button type="button" className="text-left underline underline-offset-2 hover:text-amber-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 dark:hover:text-amber-100" onClick={() => { if (stepIndex >= 0) setSelectedStepIndex(stepIndex); setActiveTab('step'); }}>{issue}</button></li>; })}</ol></section>}
              {saved && flow.lifecycle === 'reviewed' && <section aria-label="Production execution safeguards" className="mt-4 rounded-lg border border-slate-300 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-900"><h4 className="font-semibold text-sm text-slate-900 dark:text-slate-100">Production Execution Safeguards</h4><p className="mt-1 break-all text-slate-500">Target: {targetUrl ?? 'configured page'} · {flow.mode === 'auth' ? `saved session ${accountScope?.slice(-12) ?? ''}` : 'public'} · {flow.steps.filter(s => s.action?.kind === 'click').length} clicks · {flow.steps.filter(s => s.action?.kind === 'fill').length} inputs</p>
              <label className="mt-3 flex flex-col gap-1 font-medium text-slate-700 dark:text-slate-300">Approved by
                <input className={fieldClass} value={journeyApprover} onChange={event => setJourneyApprover(event.target.value)} placeholder="Name of person approving this revision" />
              </label>
              <div className="mt-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h5 className="font-semibold text-slate-800 dark:text-slate-200">Mutating endpoints</h5>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={smallBtnClass} onClick={() => {
                      const broad = broadenMutationCandidates(suggestedMutations);
                      // Ensure standard broad groups POST /api/** and POST /master-construct-api/** are always present
                      const standardPatterns = ['/api/**', '/master-construct-api/**'];
                      const origin = targetUrl ? new URL(targetUrl).origin : 'https://vestmind.in';
                      for (const pattern of standardPatterns) {
                        const exists = broad.some(b => b.mutation.pathPattern === pattern && b.mutation.method === 'POST');
                        if (!exists) {
                          broad.push({
                            mutation: {
                              method: 'POST',
                              pathPattern: pattern,
                              allowedOrigin: origin,
                              purpose: `Broad same-origin ${pattern.replace('/**', '')} service group`
                            },
                            runId: 'existing-approval',
                            observedAt: new Date().toISOString(),
                            flowRevision: flow.revision,
                            currentRevision: true,
                            observedCount: 1,
                            status: 'observed',
                            stepName: 'Triggering step unavailable for this older run',
                            evidenceSource: 'structured-event'
                          });
                        }
                      }
                      setSuggestedMutations(broad);
                      // Auto-select all broad mutation groups by default so the user doesn't have to check them manually
                      const allKeys = new Set(broad.map(b => mutationKey(b.mutation)));
                      setSelectedMutations(allKeys);
                      setSelectedMutations(allKeys);
                      setMutationEvidence(broad, prohibitedMutations, telemetryMutationCount, `Grouped and populated ${broad.length} broad same-origin API service groups (${broad.map(b => `${b.mutation.method} ${b.mutation.pathPattern}`).join(', ')}). All groups auto-selected.`);
                    }}>Use broad API groups</button>
                    <button type="button" className={smallBtnClass} disabled={detectingMutations} onClick={() => void detectMutationEvidence()}>
                      <Sparkles className="mr-1 inline h-3.5 w-3.5" />{detectingMutations ? 'Detecting…' : 'Detect from run evidence'}
                    </button>
                  </div>
                </div>
                {mutationEvidenceNotice && <p className="rounded border border-slate-200 bg-slate-50 p-2 text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">{mutationEvidenceNotice}</p>}
                {suggestedMutations.length === 0 ? <p className="rounded border border-dashed border-slate-300 p-2 text-slate-500 dark:border-slate-700">No mutation permissions selected. Detect from run evidence to find blocked or observed requests.</p> : (
                  <div className="space-y-2">
                    {suggestedMutations.map(item => {
                      const key = mutationKey(item.mutation);
                      const selected = selectedMutations.has(key);
                      return <div key={`${key}:${item.runId}:${item.stepId ?? ''}`} className={`rounded-lg border p-2.5 ${item.currentRevision ? 'border-slate-200 dark:border-slate-700' : 'border-amber-300 bg-amber-50/40 dark:border-amber-800 dark:bg-amber-950/20'}`}>
                        <label className="flex items-start gap-2">
                          <input className="mt-0.5" type="checkbox" checked={selected} onChange={event => setSelectedMutations(current => {
                            const next = new Set(current);
                            if (event.target.checked) next.add(key); else next.delete(key);
                            return next;
                          })} />
                          <span className="min-w-0 flex-1">
                            <span className="block break-all font-mono font-semibold text-slate-900 dark:text-slate-100">{item.mutation.method} {item.mutation.pathPattern}</span>
                            <span className="mt-1 block text-slate-500 dark:text-slate-400">{item.stepId ? `Triggered by ${item.stepName ?? item.stepId} (${item.stepId})` : item.stepName ? `Evidence: ${item.stepName}` : 'Triggering step unavailable for this older run'}</span>
                            <span className="block text-slate-500 dark:text-slate-400">Run {item.runId} · {item.status} · observed {item.observedCount}×</span>
                            <span className="block break-all text-slate-500 dark:text-slate-400">Origin: {item.mutation.allowedOrigin ?? 'same as target'}</span>
                            {!item.currentRevision && <span className="mt-1 block font-semibold text-amber-700 dark:text-amber-300">Outdated evidence from a different journey revision. Review carefully before selecting.</span>}
                          </span>
                        </label>
                        {selected && <label className="mt-2 flex items-center gap-2 text-slate-600 dark:text-slate-300">Maximum requests allowed
                          <input className={`${fieldClass} w-24`} type="number" min="1" step="1" placeholder="No limit" value={mutationMaxCounts[key] ?? ''} onChange={event => setMutationMaxCount(key, event.target.value)} />
                        </label>}
                      </div>;
                    })}
                  </div>
                )}
                {prohibitedMutations.length > 0 && <div className="rounded-lg border border-rose-300 bg-rose-50 p-2.5 text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200"><p className="flex items-center gap-1 font-semibold"><ShieldAlert className="h-4 w-4" />Prohibited requests detected — always blocked</p><ul className="mt-1 space-y-1">{prohibitedMutations.map(item => <li key={`${mutationKey(item.mutation)}:${item.runId}`} className="break-all font-mono">{item.mutation.method} {item.mutation.pathPattern}</li>)}</ul></div>}
                {telemetryMutationCount > 0 && <p className="text-slate-500 dark:text-slate-400">Ignored {telemetryMutationCount} telemetry {telemetryMutationCount === 1 ? 'request' : 'requests'} from the evidence.</p>}
              </div>
              {flow.steps.some(step => step.action?.kind === 'fill') && <div className="mt-4 space-y-1"><h5 className="font-semibold text-slate-800 dark:text-slate-200">Value constraints</h5>{flow.steps.filter(step => step.action?.kind === 'fill').map(step => {
                const value = step.action!.value;
                const initial = value?.kind === 'fixed' ? String(value.value) : value?.kind === 'parameter' ? String(hotInputs[value.name] ?? flow.parameters.find(parameter => parameter.name === value.name)?.default ?? '') : '';
                const numeric = initial.trim() !== '' && Number.isFinite(Number(initial));
                return <p key={step.id} className="rounded bg-slate-50 px-2 py-1.5 text-slate-600 dark:bg-slate-800/60 dark:text-slate-300"><strong>{value?.kind === 'parameter' ? value.name : step.name}</strong> ({step.id}): {numeric ? `numeric from ${inputLimits[step.id]?.min || '0'} to ${inputLimits[step.id]?.max || '100,000,000'}` : `only “${initial}”`}</p>;
              })}</div>}
              <button type="button" disabled={busy || !journeyApprover.trim()} className="mt-4 rounded bg-teal-500 px-3 py-2 font-semibold text-slate-950 disabled:opacity-50" onClick={() => {
                const constraints: JourneyValueConstraint[] = flow.steps.filter(s => s.action?.kind === 'fill').map(step => {
                  const value = step.action!.value;
                  const initial = value?.kind === 'fixed' ? String(value.value) : value?.kind === 'parameter' ? String(hotInputs[value.name] ?? flow.parameters.find(p => p.name === value.name)?.default ?? '') : '';
                  const numeric = initial.trim() !== '' && Number.isFinite(Number(initial));
                  const effective = (value?.kind === 'parameter' && hotInputs[value.name] !== undefined) ? String(hotInputs[value.name]) : (inputLimits[step.id]?.override ?? initial);
                  const numVal = Number(effective || NaN);
                  const configuredMin = Number(inputLimits[step.id]?.min ?? 0);
                  const configuredMax = Number(inputLimits[step.id]?.max ?? (Number.isFinite(numVal) ? Math.max(100000000, Math.ceil(numVal * 10)) : 100000000));
                  return numeric ? {
                    stepId: step.id,
                    target: step.action!.target,
                    allowedType: 'numeric' as const,
                    minValue: Number.isFinite(configuredMin) ? configuredMin : 0,
                    maxValue: Number.isFinite(configuredMax) ? configuredMax : 100000000
                  } : {
                    stepId: step.id,
                    target: step.action!.target,
                    allowedType: 'enum' as const,
                    allowedValues: [effective]
                  };
                });
                const parsedMutations: ApprovedNetworkMutation[] = suggestedMutations.filter(item => selectedMutations.has(mutationKey(item.mutation))).map(item => {
                  const key = mutationKey(item.mutation);
                  const maxCount = Number(mutationMaxCounts[key]);
                  return { ...item.mutation, ...(Number.isInteger(maxCount) && maxCount > 0 ? { maxCount } : {}) };
                });
                try {
                  localStorage.setItem('vestmind_last_journey_approver', journeyApprover.trim());
                  localStorage.setItem(`journey-approval-cache-${flow.id}`, JSON.stringify({
                    approvedBy: journeyApprover,
                    allowedMutations: parsedMutations,
                    inputLimits
                  }));
                } catch {
                  // ignore
                }
                onApproveJourney?.(journeyApprover, constraints, parsedMutations);
              }}>Approve this revision</button></section>}
            </div>

            {/* Centralized Actionable Review Center Checklist */}
            <div className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Actionable Review Center
              </span>

              {(() => {
                const reviewItems: {
                  id: string;
                  title: string;
                  category: 'Locator' | 'Acceptance' | 'Safety' | 'Schema';
                  onNavigate: () => void;
                }[] = [];

                // Collect Locators needing review
                flow.steps.forEach((step, idx) => {
                  if (step.action?.target && /^[a-z][a-z0-9]*$/i.test(step.action.target.trim())) {
                    reviewItems.push({
                      id: `locator-${step.id}`,
                      title: `Resolve ambiguous "${step.action.target}" locator`,
                      category: 'Locator',
                      onNavigate: () => {
                        setSelectedStepIndex(idx);
                        setActiveTab('step');
                      }
                    });
                  }
                });

                // Collect Acceptance expectations needing review
                flow.steps.forEach((step, idx) => {
                  const stepChecks = [
                    ...(step.preconditions ?? []),
                    ...(step.expectedTransition ?? []),
                    ...(step.assertions ?? []),
                    ...(step.postconditions ?? [])
                  ];
                  if (stepChecks.length === 0) {
                    reviewItems.push({
                      id: `define-${step.id}`,
                      title: `Define expected ${step.name || `Step ${idx + 1}`} behaviour`,
                      category: 'Acceptance',
                      onNavigate: () => {
                        setSelectedStepIndex(idx);
                        setActiveTab('step');
                        setNaturalExpectationTarget('assertions');
                      }
                    });
                  } else {
                    const unverified = stepChecks.filter(c => !c.criterion.verified);
                    if (unverified.length > 0) {
                      reviewItems.push({
                        id: `unverified-${step.id}`,
                        title: `Review ${step.name || `Step ${idx + 1}`} search expectations`,
                        category: 'Acceptance',
                        onNavigate: () => {
                          setSelectedStepIndex(idx);
                          setActiveTab('step');
                        }
                      });
                    }
                  }
                });

                // Collect Safety approvals (only if flow explicitly relies on legacy per-step approvals)
                const hasLegacyStepApprovals = flow.steps.some(s => s.action?.approvalId);
                if (hasLegacyStepApprovals) {
                  flow.steps.forEach((step, idx) => {
                    if (step.action && step.risk !== 'read-only' && !step.action.approvalId) {
                      reviewItems.push({
                        id: `safety-${step.id}`,
                        title: `Obtain legacy production step approval for ${step.name || `Step ${idx + 1}`}`,
                        category: 'Safety',
                        onNavigate: () => {
                          setSelectedStepIndex(idx);
                          setActiveTab('step');
                          setApprovalModalStep(step);
                        }
                      });
                    }
                  });
                }

                // Schema items
                if (validation && !validation.valid) {
                  validation.errors.forEach((err, i) => {
                    const stepIdx = flow.steps.findIndex(s => s.id === err.stepId);
                    const captureNameMatch = err.field.match(/^steps\[(\d+)\]\.captures\[(\d+)\]\.name$/);
                    const issueTitle = captureNameMatch
                      ? `${err.stepId ? `${err.stepId}: ` : ''}Captured value name ${Number(captureNameMatch[2]) + 1} must be unique`
                      : `${err.stepId ? `${err.stepId}: ` : ''}${err.explanation}`;
                    reviewItems.push({
                      id: `schema-${i}`,
                      title: issueTitle,
                      category: 'Schema',
                      onNavigate: () => {
                        if (stepIdx >= 0) {
                          setSelectedStepIndex(stepIdx);
                          setActiveTab('step');
                          if (captureNameMatch) {
                            window.setTimeout(() => {
                              const target = Array.from(document.querySelectorAll<HTMLElement>('[data-validation-field]'))
                                .find(element => element.dataset.validationField === err.field);
                              target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                              target?.focus({ preventScroll: true });
                            }, 0);
                          }
                        } else if (err.field.startsWith('parameters')) {
                          setActiveTab('testdata');
                        } else {
                          setActiveTab('json');
                        }
                      }
                    });
                  });
                }

                if (reviewItems.length === 0) {
                  return (
                    <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-3 text-xs text-teal-800 dark:border-teal-900/60 dark:bg-teal-950/20 dark:text-teal-300 flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-600" />
                      <span>{isReady ? 'All review items resolved. Flow is ready to run.' : 'All check review items resolved. Complete the remaining run requirements above.'}</span>
                    </div>
                  );
                }

                return (
                  <div className="h-80 space-y-1.5 overflow-y-auto overscroll-contain rounded-lg border border-slate-200 bg-white p-2 text-xs dark:border-slate-800 dark:bg-slate-900">
                    {reviewItems.map(item => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={item.onNavigate}
                        title={`${item.title} — ${item.category}`}
                        className="group flex min-h-11 w-full items-start justify-between rounded border border-transparent p-2 text-left transition-all hover:border-slate-200 hover:bg-slate-50 focus-visible:border-teal-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:hover:border-slate-700 dark:hover:bg-slate-800/80"
                      >
                        <span className="flex min-w-0 flex-1 items-start gap-2 pr-2">
                          <span aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded-sm border border-slate-400 dark:border-slate-600" />
                          <span className="block min-w-0 max-h-4 flex-1 overflow-hidden transition-[max-height] duration-1000 ease-out group-hover:max-h-32 group-focus-visible:max-h-32 motion-reduce:transition-none">
                            <span className="block truncate font-medium text-slate-800 group-hover:whitespace-normal group-hover:break-words group-hover:overflow-visible group-hover:text-teal-600 group-focus-visible:whitespace-normal group-focus-visible:break-words group-focus-visible:overflow-visible dark:text-slate-200 dark:group-hover:text-teal-400">
                              {item.title}
                            </span>
                          </span>
                        </span>
                        <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold ${
                          item.category === 'Safety'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            : item.category === 'Locator'
                            ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                            : item.category === 'Acceptance'
                            ? 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                        }`}>
                          {item.category}
                        </span>
                      </button>
                    ))}
                    <p className="text-xs text-slate-400 italic pt-1 border-t border-slate-100 dark:border-slate-800">
                      Click any item to jump directly to its step and field.
                    </p>
                  </div>
                );
              })()}
            </div>

            {/* Preview Run Report */}
            {previewRun && (
              <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">Local Run: {previewRun.status}</span>
                  {previewRun.status === 'passed' ? (
                    <CheckCircle2 className="h-4 w-4 text-teal-600" />
                  ) : (
                    <AlertCircle className="h-4 w-4 text-rose-600" />
                  )}
                </div>
                {previewRun.reason && <p className="text-rose-600">{previewRun.reason}</p>}
                <div className="flex gap-2 pt-1">
                  {previewRun.screenshot && (
                    <a
                      href={`/api/flows/artifact/${previewRun.screenshot}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-teal-600 underline font-medium"
                    >
                      Screenshot
                    </a>
                  )}
                  {previewRun.trace && (
                    <a
                      href={`/api/flows/artifact/${previewRun.trace}`}
                      className="text-teal-600 underline font-medium"
                    >
                      Trace
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Action Buttons: Save draft, Validate, Run flow */}
          <div className="space-y-2 pt-4 border-t border-slate-200 dark:border-slate-800">
            {/* Clear Lifecycle Indicator & Promote Action */}
            <div className="rounded-lg border p-2.5 text-xs transition-colors bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Lifecycle Status:</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold uppercase tracking-wider ${
                  flow.lifecycle === 'reviewed'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                }`}>
                  {flow.lifecycle}
                </span>
              </div>
              {flow.lifecycle === 'draft' ? (
                <div className="mt-2 space-y-1.5">
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    ⚠️ <strong>Draft flow cannot run against production.</strong> All assertions must be reviewed before execution.
                  </p>
                  <button
                    type="button"
                    disabled={busy || !saved}
                    onClick={onReview}
                    className="w-full flex items-center justify-center gap-1.5 rounded-md bg-amber-500 hover:bg-amber-400 py-1.5 text-xs font-bold text-slate-950 transition-colors shadow-sm disabled:opacity-50"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    Mark checks reviewed
                  </button>
                </div>
              ) : (
                <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Checks reviewed. Production revision approval is separate.
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={onSave}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Save className="h-3.5 w-3.5" />
                Save now
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onValidate}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <FileCheck className="h-3.5 w-3.5" />
                Validate
              </button>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={watchLive}
                  onChange={e => setWatchLive(e.target.checked)}
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                <span className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Eye className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                  Show browser while running
                </span>
              </label>
              <span className="text-xs text-slate-400">Opens visible browser</span>
            </div>

            {/* Hot Inputs / Quick Parameter Overrides directly before Run */}
            {(flow.parameters ?? []).length > 0 && (
              <details className="group rounded-xl border border-teal-200 bg-teal-50/50 text-xs dark:border-teal-900/60 dark:bg-teal-950/20" open>
                <summary className="flex cursor-pointer items-center justify-between p-3 select-none font-bold text-xs uppercase tracking-wider text-teal-800 dark:text-teal-300">
                  <span className="flex items-center gap-1.5">
                    <Sliders className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                    Values for this run ({flow.parameters.length})
                  </span>
                  <span className="text-[11px] font-normal text-teal-600 dark:text-teal-400 group-open:rotate-180 transition-transform">
                    ▼
                  </span>
                </summary>

                <div className="p-3 pt-0 space-y-3 max-h-[360px] overflow-y-auto pr-1">
                  {(flow.parameters ?? []).map(p => {
                    // Find all sampled choices/options for this parameter from datasets or steps
                    const discoveredOptions: string[] = [];
                    (flow.datasets ?? []).forEach(ds => {
                      (ds.scenarios ?? []).forEach(sc => {
                        if (sc.inputs && sc.inputs[p.name] !== undefined) {
                          const optVal = String(sc.inputs[p.name]).trim();
                          if (optVal && !discoveredOptions.includes(optVal)) {
                            discoveredOptions.push(optVal);
                          }
                        }
                      });
                    });

                    // If default value exists and not yet in options list, ensure it's included
                    if (p.default !== undefined && !discoveredOptions.includes(String(p.default))) {
                      discoveredOptions.unshift(String(p.default));
                    }

                    const activeVal = hotInputs[p.name] ?? (p.default !== undefined ? String(p.default) : '');

                    return (
                      <div key={p.name} className="space-y-1.5 rounded-lg bg-white/70 dark:bg-slate-900/60 p-2.5 border border-teal-100 dark:border-teal-900/40">
                        <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                          <span className="truncate" title={p.name}>{p.name}</span>
                          {p.default !== undefined && (
                            <span className="text-[11px] text-slate-400 font-normal truncate max-w-[140px]" title={String(p.default)}>
                              default: {String(p.default)}
                            </span>
                          )}
                        </div>
                        <input
                          className={`${fieldClass} w-full font-mono text-xs bg-white dark:bg-slate-900 border-teal-200 dark:border-teal-800 focus:ring-teal-500`}
                          type={p.type === 'number' ? 'number' : 'text'}
                          placeholder={p.default !== undefined ? String(p.default) : 'Value for this run'}
                          value={activeVal}
                          onChange={e => {
                            const val = e.target.value;
                            setHotInputs(prev => ({ ...prev, [p.name]: val }));
                          }}
                        />
                        {discoveredOptions.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                            <span className="text-[10px] text-slate-400 font-medium">Options:</span>
                            {discoveredOptions.map(opt => {
                              const isSelected = activeVal === opt;
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  title={`Set ${p.name} to "${opt}"`}
                                  onClick={() => setHotInputs(prev => ({ ...prev, [p.name]: opt }))}
                                  className={`rounded text-[10px] font-mono px-2 py-0.5 transition-colors border ${
                                    isSelected
                                      ? 'bg-teal-600 text-white border-teal-700 font-bold shadow-xs'
                                      : 'bg-teal-50 hover:bg-teal-100 dark:bg-teal-900/40 dark:hover:bg-teal-800/60 text-teal-800 dark:text-teal-200 border-teal-200/50 dark:border-teal-800/40 font-medium'
                                  }`}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </details>
            )}

            <div
              className="w-full"
              onClick={e => {
                const isRunDisabled = busy || !saved || !validation?.executable || flow.lifecycle !== 'reviewed' || !productionApproved;
                if (isRunDisabled) showDisabledRunToast(e);
              }}
            >
              <button
                type="button"
                disabled={busy || !saved || !validation?.executable || flow.lifecycle !== 'reviewed' || !productionApproved}
                onClick={() => onRun({ headed: watchLive, inputs: hotInputs })}
                className={`w-full flex items-center justify-center gap-1.5 rounded-lg py-2.5 text-xs font-bold transition-colors shadow-sm ${
                  flow.lifecycle === 'reviewed' && productionApproved
                    ? 'bg-teal-500 text-slate-950 hover:bg-teal-400 cursor-pointer'
                    : 'bg-slate-200 text-slate-400 dark:bg-slate-800 dark:text-slate-600 cursor-pointer disabled:pointer-events-none'
                } disabled:opacity-40`}
                title={getRunDisabledReason() ?? (flow.lifecycle === 'reviewed' ? 'Run flow' : 'Run flow (Review checks first)')}
              >
                <Play className="h-4 w-4 fill-current" />
                {flow.lifecycle === 'reviewed' ? 'Run flow' : 'Run flow (Review checks first)'}
              </button>
            </div>
          </div>
        </aside>}
        {/* Disabled Run Flow Toast Notification */}
        {disabledRunToast && (
          <div
            role="alert"
            className="fixed bottom-6 right-6 z-50 flex max-w-md items-center gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900 shadow-xl dark:border-amber-700/60 dark:bg-amber-950 dark:text-amber-200 animate-in fade-in slide-in-from-bottom-2 duration-200"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="flex-1">
              <strong className="block font-semibold">Cannot Run Flow</strong>
              <span>{disabledRunToast}</span>
            </div>
            <button
              type="button"
              onClick={() => setDisabledRunToast(null)}
              className="text-amber-500 hover:text-amber-800 dark:hover:text-amber-100 p-1"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Approval Dialog Modal if opened */}
      {approvalModalStep && (
        <ApprovalModal
          step={approvalModalStep}
          onClose={() => setApprovalModalStep(null)}
          onSave={(approvalId, operation) => {
            const nextSteps = flow.steps.map(s => {
              if (s.id !== approvalModalStep.id || !s.action) return s;
              const nextAction = { ...s.action };
              if (approvalId.trim()) nextAction.approvalId = approvalId.trim();
              else delete nextAction.approvalId;
              if (operation.trim()) nextAction.operation = operation.trim();
              else delete nextAction.operation;
              return { ...s, action: nextAction };
            });
            patch({ steps: nextSteps });
          }}
        />
      )}

      {/* Natural Language Expectation Builder Modal */}
      {naturalExpectationTarget && (
        <NaturalExpectationModal
          options={selectors}
          productId={flow.productId}
          mode={flow.mode || 'auth'}
          onClose={() => setNaturalExpectationTarget(null)}
          onAdd={assertion => {
            const key = naturalExpectationTarget;
            const existing = selectedStep[key] ?? [];
            updateCurrentStep({ [key]: [...existing, assertion] });
          }}
        />
      )}

      {/* Change Inspector Full-Screen Workspace */}
      {changeInspectorOpen && (
        <ChangeInspectorWorkspace
          flow={flow}
          step={selectedStep}
          suggestions={suggestions}
          allSteps={flow.steps}
          onAcceptSuggestions={accepted => {
            const key = selectedStep.action ? 'expectedTransition' : 'assertions';
            const existing = selectedStep[key] ?? [];
            updateCurrentStep({
              [key]: [
                ...existing,
                ...accepted.map(s => ({
                  ...s.assertion,
                  criterion: { source: 'observed' as const, verified: false }
                }))
              ]
            });
            const acceptedIds = new Set(accepted.map(s => s.id));
            setSuggestions(current => current.filter(s => !acceptedIds.has(s.id)));
          }}
          onDismissSuggestions={dismissedIds => {
            const dismissedSet = new Set(dismissedIds);
            setSuggestions(current => current.filter(s => !dismissedSet.has(s.id)));
          }}
          onClose={() => setChangeInspectorOpen(false)}
          onHighlightElement={highlightTargetElement}
        />
      )}
    </div>
  );
}
