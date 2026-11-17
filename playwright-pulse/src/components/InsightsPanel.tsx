import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  ChevronDown,
  ChevronRight,
  Download,
  Info,
  Lightbulb,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import type { ExplainResult } from '../ai/types';
import type { Insight, Section, Severity } from '../insights';

const SEVERITY_CONFIG: Record<
  Severity,
  {
    label: string;
    badgeClass: string;
    dotClass: string;
    borderClass: string;
    Icon: React.FC<{ className?: string }>;
  }
> = {
  critical: {
    label: 'Critical',
    badgeClass:
      'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/60 dark:text-rose-200',
    dotClass: 'bg-rose-500',
    borderClass: 'border-rose-200 dark:border-rose-800/50',
    Icon: AlertCircle,
  },
  warning: {
    label: 'Warning',
    badgeClass:
      'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/60 dark:text-amber-200',
    dotClass: 'bg-amber-500',
    borderClass: 'border-amber-200 dark:border-amber-800/50',
    Icon: AlertTriangle,
  },
  info: {
    label: 'Info',
    badgeClass:
      'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-500/40 dark:bg-sky-950/60 dark:text-sky-200',
    dotClass: 'bg-sky-500',
    borderClass: 'border-sky-200 dark:border-sky-800/50',
    Icon: Info,
  },
};

export interface TopBottlenecksCardProps {
  insights: Insight[];
  onExportPage: () => void;
  onExportAll: () => void;
  aiResult?: ExplainResult | null;
  aiLoading?: boolean;
  onExplainAi?: (force?: boolean) => void;
  hasRequiredAiData?: boolean;
  isStaticHost?: boolean;
  onRunRequiredTests?: () => void;
}

const AI_ERROR_MESSAGES: Record<string, (retryAfter?: number) => string> = {
  disabled: () => 'AI Explain is disabled. Set GEMINI_API_KEY and GEMINI_MODEL in .env to enable.',
  rate_limited: (s) => `Rate limit reached.${s ? ` Try again in ${s}s.` : ' Please wait a moment.'}`,
  auth: () => 'Gemini API authentication failed. Check GEMINI_API_KEY.',
  timeout: () => 'Gemini API timed out. Please try again.',
  invalid_output: () => 'AI returned an invalid or ungrounded response. Try regenerating.',
  unavailable: () => 'AI service is temporarily unavailable. Please try again.',
};

export const TopBottlenecksCard: React.FC<TopBottlenecksCardProps> = ({
  insights,
  onExportPage,
  onExportAll,
  aiResult,
  aiLoading = false,
  onExplainAi,
  hasRequiredAiData = true,
  isStaticHost = false,
  onRunRequiredTests,
}) => {
  const [showPrivacyNote, setShowPrivacyNote] = useState(true);
  const [openVerifyIdx, setOpenVerifyIdx] = useState<Record<number, boolean>>({});
  const [missingDataModalOpen, setMissingDataModalOpen] = useState(false);
  const [showPayload, setShowPayload] = useState(false);
  const [viewMode, setViewMode] = useState<'simple' | 'technical'>(() => {
    try {
      const saved = localStorage.getItem('pulse_insights_mode');
      return saved === 'technical' ? 'technical' : 'simple';
    } catch {
      return 'simple';
    }
  });
  const setMode = (m: 'simple' | 'technical') => {
    setViewMode(m);
    try {
      localStorage.setItem('pulse_insights_mode', m);
    } catch {
      // ignore
    }
  };
  const top3 = insights.slice(0, 3);

  const isDisabled = aiResult && !aiResult.ok && aiResult.reason === 'disabled';

  const handleExplainClick = () => {
    if (!hasRequiredAiData) {
      setMissingDataModalOpen(true);
      return;
    }
    onExplainAi?.(false);
  };

  return (
    <section
      aria-label="Top 3 bottlenecks"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/90"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Top {top3.length} Bottlenecks
          </h2>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
            {insights.length} total insight{insights.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="group"
            aria-label="Insights reading mode"
            className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'simple'}
              onClick={() => setMode('simple')}
              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                viewMode === 'simple'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Simple
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'technical'}
              onClick={() => setMode('technical')}
              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                viewMode === 'technical'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Technical
            </button>
          </div>
          {onExplainAi && (
            <button
              type="button"
              disabled={aiLoading || Boolean(isDisabled)}
              title={isDisabled ? 'Set GEMINI_API_KEY and GEMINI_MODEL in .env to enable' : 'Explain bottlenecks with Gemini AI'}
              onClick={handleExplainClick}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-indigo-500/40 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-900/60"
            >
              {aiLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bot className="h-3.5 w-3.5" />}
              <span>{aiLoading ? 'Explaining…' : 'Explain with AI'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onExportPage}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export insights (.md)</span>
          </button>
          <button
            type="button"
            onClick={onExportAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <span>All pages</span>
          </button>
        </div>
      </div>

      {top3.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
          No rule-based bottlenecks detected for this page and browser.
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-3">
          {top3.map((item) => {
            const cfg = SEVERITY_CONFIG[item.severity];
            const SevIcon = cfg.Icon;
            return (
              <div
                key={item.id}
                className={`flex flex-col justify-between rounded-lg border p-3 ${cfg.borderClass} bg-slate-50/70 dark:bg-slate-950/50`}
              >
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${cfg.badgeClass}`}
                    >
                      <SevIcon className="h-3 w-3" />
                      <span>{cfg.label}</span>
                    </span>
                    {typeof item.impactMs === 'number' && item.impactMs > 0 && (
                      <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        ~{item.impactMs}ms impact
                      </span>
                    )}
                  </div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {viewMode === 'simple' && item.plainTitle ? item.plainTitle : item.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {viewMode === 'simple' && item.plainWhy ? item.plainWhy : item.evidence}
                  </p>
                </div>
                {item.confidence === 'low' && (
                  <div className="mt-2">
                    <span className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200">
                      Low confidence
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Privacy note */}
      {onExplainAi && showPrivacyNote && !isDisabled && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
          <span>
            Sends a sanitized summary of this page&apos;s lab metrics to Google&apos;s Gemini API. On the free tier, Google may use this data to improve its products.
          </span>
          <button
            type="button"
            aria-label="Hide privacy note"
            onClick={() => setShowPrivacyNote(false)}
            className="rounded p-0.5 hover:bg-slate-200 dark:hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Live region for AI status */}
      <div aria-live="polite" className="sr-only">
        {aiLoading ? 'Generating AI explanation' : aiResult?.ok ? 'AI explanation ready' : ''}
      </div>

      {/* AI Error State */}
      {aiResult && !aiResult.ok && (
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300">
          <span className="font-semibold">AI Explain:</span>{' '}
          {aiResult.reason === 'unavailable' && aiResult.message
            ? aiResult.message
            : AI_ERROR_MESSAGES[aiResult.reason]?.(aiResult.retryAfterSeconds) ?? aiResult.message ?? 'Unavailable.'}
        </div>
      )}

      {/* AI Generated Panel */}
      {aiResult && aiResult.ok && (
        <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 dark:border-indigo-800/50 dark:bg-indigo-950/20">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-indigo-900 dark:text-indigo-200">
              <Bot className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>
                AI-generated · {aiResult.meta.model} · {new Date(aiResult.meta.generatedAt).toLocaleTimeString()}
              </span>
              {aiResult.meta.cached && (
                <span className="rounded border border-indigo-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                  Cached
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {Boolean(aiResult.payload) && (
                <button
                  type="button"
                  onClick={() => setShowPayload((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-white px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-700 dark:bg-indigo-950 dark:text-indigo-200"
                >
                  <span>{showPayload ? 'Hide payload' : 'View payload'}</span>
                </button>
              )}
              {onExplainAi && (
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => onExplainAi(true)}
                  className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-white px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-700 dark:bg-indigo-950 dark:text-indigo-200"
                >
                  <RefreshCw className={`h-3 w-3 ${aiLoading ? 'animate-spin' : ''}`} />
                  <span>Regenerate</span>
                </button>
              )}
            </div>
          </div>

          <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-200">
            {viewMode === 'simple' ? aiResult.data.plainSummary : aiResult.data.technicalSummary}
            {viewMode === 'technical' &&
              aiResult.data.summaryUnverifiedFigures &&
              aiResult.data.summaryUnverifiedFigures.length > 0 && (
                <span
                  title={`Unverified figure(s): ${aiResult.data.summaryUnverifiedFigures.join(', ')}`}
                  className="ml-1.5 inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1 py-0.5 text-[10px] font-medium text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200"
                >
                  unverified figure
                </span>
              )}
          </p>
          <p className="mt-1 text-[11px] italic text-slate-500 dark:text-slate-400">
            Note: Root causes below are hypotheses — verify in DevTools or Playwright before making changes.
          </p>

          {aiResult.data.dataCaveats && aiResult.data.dataCaveats.length > 0 && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-xs text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/30 dark:text-amber-200">
              <div className="font-semibold text-[11px] uppercase tracking-wider">Data Caveats</div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
                {aiResult.data.dataCaveats.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </div>
          )}

          {showPayload && Boolean(aiResult.payload) && (
            <pre className="mt-3 max-h-72 overflow-auto rounded-lg border border-indigo-200 bg-white p-3 font-mono text-[11px] text-slate-700 dark:border-indigo-900/60 dark:bg-slate-950 dark:text-slate-300">
              {JSON.stringify(aiResult.payload, null, 2)}
            </pre>
          )}

          {aiResult.data.rootCauses.length > 0 && (
            <div className="mt-3 space-y-2">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                Root Cause Hypotheses
              </h4>
              {aiResult.data.rootCauses.map((rc, idx) => {
                const isOpen = Boolean(openVerifyIdx[idx]);
                return (
                  <div
                    key={`${rc.insightIds.join('-')}-${idx}`}
                    className="rounded-lg border border-indigo-200/80 bg-white p-2.5 text-xs dark:border-indigo-900/60 dark:bg-slate-950/60"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                        [{rc.insightIds.join(', ')}]
                      </span>
                      <div className="flex items-center gap-1.5">
                        {rc.cappedConfidence && (
                          <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200">
                            capped: low sample
                          </span>
                        )}
                        <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {rc.confidence} confidence
                        </span>
                      </div>
                    </div>
                    <p className="mt-1 text-slate-800 dark:text-slate-200">
                      {viewMode === 'simple' ? rc.plainExplanation : rc.hypothesis}
                      {viewMode === 'technical' && rc.unverifiedFigures && rc.unverifiedFigures.length > 0 && (
                        <span
                          title={`Unverified figure(s): ${rc.unverifiedFigures.join(', ')}`}
                          className="ml-1.5 inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1 py-0.5 text-[10px] font-medium text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200"
                        >
                          unverified figure
                        </span>
                      )}
                    </p>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenVerifyIdx((p) => ({ ...p, [idx]: !p[idx] }))}
                      className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:underline dark:text-indigo-300"
                    >
                      {isOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                      <span>{viewMode === 'simple' ? 'Show technical details' : `How to verify${rc.alternativeHypothesis ? ' & alternative' : ''}`}</span>
                    </button>
                    {isOpen && (
                      <div className="mt-1 space-y-1 rounded bg-slate-50 p-2 text-[11px] text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                        {rc.alternativeHypothesis && (
                          <p>
                            <span className="font-semibold">Alternative hypothesis:</span> {rc.alternativeHypothesis}
                          </p>
                        )}
                        <p>{rc.howToVerify}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {aiResult.data.topActions.length > 0 && (
            <div className="mt-3 space-y-1.5">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                Priority Actions
              </h4>
              <ol className="list-none space-y-1.5">
                {aiResult.data.topActions.map((act, idx) => (
                  <li
                    key={`${act.insightIds.join('-')}-${idx}`}
                    className="flex items-start justify-between gap-2 rounded-lg border border-indigo-200/80 bg-white px-3 py-2 text-xs dark:border-indigo-900/60 dark:bg-slate-950/60"
                  >
                    <div>
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {idx + 1}. {viewMode === 'simple' ? act.plainAction : act.action}
                      </span>
                      <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                        {viewMode === 'simple' ? (
                          <span>{act.visitorBenefit}</span>
                        ) : (
                          <>
                            [{act.insightIds.join(', ')}] · {act.expectedImpact}
                            {act.isEstimate && (
                              <span className="ml-1.5 rounded border border-slate-300 bg-slate-100 px-1 py-0.5 text-[10px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                estimate
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <span className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold capitalize text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {act.owner}
                      </span>
                      <span className="rounded border border-indigo-300 bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950 dark:text-indigo-200">
                        {viewMode === 'simple'
                          ? act.effort === 'S'
                            ? 'Quick fix'
                            : act.effort === 'M'
                              ? 'Moderate'
                              : 'Bigger job'
                          : `Effort: ${act.effort}`}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>

              {aiResult.data.coverage?.unaddressedInsightIds?.length > 0 && (
                <div className="mt-2 rounded-lg border border-slate-200 bg-white/80 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                  <span className="font-semibold">Not covered by AI:</span>{' '}
                  {aiResult.data.coverage.unaddressedInsightIds.join(', ')}
                </div>
              )}

              {aiResult.meta.payloadHash && (
                <div className="mt-2 text-[10px] font-mono text-slate-400 dark:text-slate-500">
                  Provenance: {aiResult.meta.model} · {aiResult.meta.promptVersion ?? 'v2'} · hash:{aiResult.meta.payloadHash.slice(0, 8)}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Missing Data Popup (local test runner prompt) */}
      {missingDataModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="missing-ai-data-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-500" />
                <h3 id="missing-ai-data-title" className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Required Telemetry Data Missing
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setMissingDataModalOpen(false)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {isStaticHost
                ? 'This page does not have enough measured vitals, navigation, or resource data for AI Explain. On the deployed dashboard, tests are run via GitHub Actions.'
                : 'This page does not have enough measured vitals, navigation, or resource data for AI Explain to give a reliable answer. Run the page tests locally first?'}
            </p>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMissingDataModalOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Close
              </button>
              {!isStaticHost && onRunRequiredTests && (
                <button
                  type="button"
                  onClick={() => {
                    setMissingDataModalOpen(false);
                    onRunRequiredTests();
                  }}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950"
                >
                  Run Page Tests
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

export interface SectionInsightsStripProps {
  insights: Insight[];
  sections: Section[];
  label?: string;
}

export const SectionInsightsStrip: React.FC<SectionInsightsStripProps> = ({
  insights,
  sections,
  label = 'Insights',
}) => {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const filtered = insights.filter((i) => sections.includes(i.section));
  if (filtered.length === 0) return null;

  const toggle = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div
      aria-label={label}
      className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-900/60"
    >
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        <Lightbulb className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
        <span>
          {label} ({filtered.length})
        </span>
      </div>

      <div className="space-y-1.5">
        {filtered.map((item) => {
          const isOpen = Boolean(expandedIds[item.id]);
          const cfg = SEVERITY_CONFIG[item.severity];
          const SevIcon = cfg.Icon;
          return (
            <div
              key={item.id}
              className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950/60"
            >
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => toggle(item.id)}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:hover:bg-slate-900"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${cfg.dotClass}`} aria-hidden="true" />
                  <SevIcon className="h-3.5 w-3.5 shrink-0 text-slate-600 dark:text-slate-300" />
                  <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </span>
                  {item.confidence === 'low' && (
                    <span className="shrink-0 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200">
                      Low confidence
                    </span>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-2 text-slate-500 dark:text-slate-400">
                  {typeof item.impactMs === 'number' && item.impactMs > 0 && (
                    <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                      ~{item.impactMs}ms
                    </span>
                  )}
                  {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                </span>
              </button>

              {isOpen && (
                <div className="space-y-2 border-t border-slate-200 px-3 py-2.5 text-xs dark:border-slate-800">
                  <p className="text-slate-700 dark:text-slate-200">
                    <span className="font-semibold">Evidence:</span> {item.evidence}
                  </p>
                  <p className="text-slate-600 dark:text-slate-300">
                    <span className="font-semibold">Why it matters:</span> {item.why}
                  </p>
                  {item.fix.length > 0 && (
                    <div>
                      <div className="font-semibold text-slate-800 dark:text-slate-200">How to fix:</div>
                      <ul className="mt-1 space-y-1 pl-4 text-slate-600 dark:text-slate-300 list-disc">
                        {item.fix.map((step, idx) => (
                          <li key={idx}>{step}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
