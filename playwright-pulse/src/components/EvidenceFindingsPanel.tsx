import React, { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  AlertCircle,
  Sparkles,
  CheckCircle2,
} from "lucide-react";
import type { NormalizedFinding } from "../diagnostics/normalize";

export function EvidenceFindingsPanel({
  findings,
}: {
  findings: NormalizedFinding[];
}) {
  const actionable = findings
    .filter((f) => f.status === "actionable")
    .slice(0, 5);
  const investigations = findings.filter((f) => f.status !== "actionable");
  const [open, setOpen] = useState<string | null>(actionable[0]?.id ?? null);
  const [copied, setCopied] = useState<string | null>(null);

  const copyPrompt = async (f: NormalizedFinding) => {
    const prompt = `Investigate this performance finding using the supplied browser evidence. Confirm the root cause before changing application code.\n\nFinding: ${f.title}\nMetric: ${f.metric}\nCulprit: ${f.culprit}\nEvidence: ${f.evidenceRefs.length ? f.evidenceRefs.join(", ") : "Unavailable"}\nAttribution confidence: ${f.confidence}\nSavings: ${f.savings.value === null ? "Not quantified" : `${f.savings.value} (${f.savings.method})`}\nRecommended investigation: ${f.nextAction}\nLimitations: Missing evidence must be resolved before claiming a fix.\nVerification: Re-run the same Playwright profile and compare the same metric.`;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(f.id);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setCopied("failed");
    }
  };

  return (
    <section aria-labelledby="evidence-findings" className="space-y-4">
      <div className="flex items-center justify-between">
        <h2
          id="evidence-findings"
          className="text-xl font-bold tracking-tight text-slate-900 dark:text-[#F1F5F9]"
        >
          Top fixes
        </h2>
        <span className="text-xs font-mono text-slate-500 dark:text-[#A8B6CC]">
          {actionable.length} verified{" "}
          {actionable.length === 1 ? "action" : "actions"}
        </span>
      </div>

      {actionable.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-5 text-sm text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-300">
          No evidence-backed actionable findings are available.
        </div>
      ) : (
        <div className="space-y-3">
          {actionable.map((f, i) => {
            const isOpen = open === f.id;
            return (
              <article
                key={f.id}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white transition-shadow hover:shadow-xs dark:border-[#2B3950] dark:bg-[#111A2D]"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`finding-${f.id}`}
                  onClick={() => setOpen(isOpen ? null : f.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setOpen(isOpen ? null : f.id);
                    }
                  }}
                  className="flex w-full items-start justify-between gap-4 p-5 text-left transition-colors hover:bg-slate-50/50 dark:hover:bg-[#19253B]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                >
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-bold font-mono text-slate-600 dark:bg-[#19253B] dark:text-[#A8B6CC]">
                      #{i + 1}
                    </span>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-slate-900 dark:text-[#F1F5F9]">
                          {f.title}
                        </span>
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-mono font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                          {f.metric}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-600 dark:bg-[#19253B] dark:text-[#A8B6CC]">
                          {f.confidence} confidence
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-[#A8B6CC] truncate max-w-xl">
                        Culprit:{" "}
                        <span className="font-mono text-slate-700 dark:text-slate-300">
                          {f.culprit}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    <div className="text-right">
                      <span className="block text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        {f.savings.value === null
                          ? "Not quantified"
                          : `${f.savings.value}`}
                      </span>
                      {f.savings.value !== null && (
                        <span className="block text-[10px] text-slate-400">
                          ({f.savings.method})
                        </span>
                      )}
                    </div>
                    {isOpen ? (
                      <ChevronDown className="h-4 w-4 text-slate-400" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    )}
                  </div>
                </button>

                {isOpen && (
                  <div
                    id={`finding-${f.id}`}
                    className="space-y-4 border-t border-slate-100 bg-slate-50/50 p-5 text-sm dark:border-[#2B3950] dark:bg-[#19253B]/30"
                  >
                    <div className="space-y-1.5">
                      <span className="text-xs font-bold tracking-wide uppercase text-slate-500 dark:text-[#A8B6CC]">
                        Recommended Action
                      </span>
                      <p className="leading-relaxed text-slate-700 dark:text-[#F1F5F9]">
                        {f.nextAction}
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-xs font-bold tracking-wide uppercase text-slate-500 dark:text-[#A8B6CC]">
                        Evidence References
                      </span>
                      <div className="rounded-lg border border-slate-200 bg-white p-3 font-mono text-xs text-slate-600 dark:border-[#2B3950] dark:bg-[#111A2D] dark:text-[#A8B6CC]">
                        {f.evidenceRefs.length
                          ? f.evidenceRefs.join(", ")
                          : "Evidence unavailable"}
                      </div>
                    </div>

                    <div className="flex items-center justify-end pt-2">
                      <button
                        type="button"
                        onClick={() => void copyPrompt(f)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#2B3950] dark:bg-[#111A2D] dark:text-[#F1F5F9] dark:hover:bg-[#19253B] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                      >
                        {copied === f.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>Copy as AI Prompt</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {investigations.length > 0 && (
        <details className="group rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-[#2B3950] dark:bg-[#111A2D]">
          <summary className="cursor-pointer font-semibold text-slate-800 dark:text-[#F1F5F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded">
            Needs investigation ({investigations.length})
          </summary>
          <ul className="mt-3 space-y-2 pl-4 text-xs text-slate-600 dark:text-[#A8B6CC] list-disc">
            {investigations.map((f) => (
              <li key={f.id}>
                <span className="font-semibold text-slate-800 dark:text-[#F1F5F9]">
                  {f.title}:
                </span>{" "}
                {f.evidenceRefs.length
                  ? f.evidenceRefs.join(", ")
                  : "missing evidence"}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
