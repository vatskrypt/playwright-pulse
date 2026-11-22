import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Edit3,
  RefreshCw,
  ShieldCheck,
  Trash2,
  ArrowLeftRight,
} from "lucide-react";

type Mode = "public" | "auth";
type InteractionEntry = {
  index: number;
  interaction: {
    approvalId?: string;
    name: string;
    action: string;
    selector: string;
    value?: string;
    frame?: string;
    waitMs?: number;
    operation?: string;
    expectedState?: {
      selector?: string;
      state?: string;
      text?: string;
      value?: string;
    };
    preconditions?: Array<{
      action: "click" | "hover" | "press";
      selector: string;
      value?: string;
      frame?: string;
      waitMs?: number;
    }>;
    closeAction?: { action?: string; selector?: string; value?: string };
    preconditionInteractionId?: string;
  };
  status: "approved" | "pending" | "missing";
  canApprove: boolean;
  reason: string | null;
  safety: string | null;
  allowedOperations: string[];
  prohibitedOperations: string[];
  candidateReason: string | null;
};

type SelectorPreview = {
  selector: string;
  count: number;
  unique: boolean;
  matches: Array<{
    tag: string;
    id: string | null;
    role: string | null;
    accessibleName: string | null;
    text: string;
    visible: boolean;
  }>;
  detectedPopup?: { name: string; selector: string; frame?: string } | null;
  dismissed?: boolean;
};

interface Props {
  pageId: string;
  mode: Mode;
  isStaticHost?: boolean;
}

function testPatternAgainstPreview(pattern: string, text: string): { matches: boolean; details: Array<{ token: string; passed: boolean }> } {
  if (!pattern.trim() || !text) return { matches: false, details: [] };
  const tokens = pattern.includes(',')
    ? pattern.split(',').map((t) => t.trim()).filter(Boolean)
    : [pattern.trim()];

  const details = tokens.map((token) => {
    if (/number/i.test(token)) {
      let regexStr = token
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/number(?:\.number)?/gi, '\\d+(?:[.,]\\d+)*');
      try {
        const rx = new RegExp(regexStr, 'i');
        return { token, passed: rx.test(text) };
      } catch {
        return { token, passed: false };
      }
    }
    return { token, passed: text.toLowerCase().includes(token.toLowerCase()) };
  });

  return { matches: details.every((d) => d.passed), details };
}

export function InteractionApprovalPanel({
  pageId,
  mode,
  isStaticHost = false,
}: Props) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [items, setItems] = useState<InteractionEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [setupIndex, setSetupIndex] = useState<number | null>(null);
  const [expectedSelector, setExpectedSelector] = useState("");
  const [expectedState, setExpectedState] = useState("");
  const [expectedText, setExpectedText] = useState("");
  const [expectedValue, setExpectedValue] = useState("");
  const [preconditionSelector, setPreconditionSelector] = useState("");
  const [preconditionInteractionId, setPreconditionInteractionId] = useState<string>("");
  const [closeSelector, setCloseSelector] = useState("");
  const [preview, setPreview] = useState<SelectorPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const getRecommendedState = (entry: InteractionEntry): string => {
    const item = entry.interaction;
    if (item.expectedState?.state) return item.expectedState.state;
    if (item.action === "type") return "visible";
    if (/skip|close|dismiss|hide|cancel/i.test(item.name)) return "hidden";
    if (/expand|accordion/i.test(item.name)) return "expanded";
    if (/check|toggle/i.test(item.name)) return "checked";
    if (/tab|pill|segment/i.test(item.name)) return "selected";
    return "visible";
  };

  const setupGuidance = (entry: InteractionEntry) => {
    const item = entry.interaction;
    if (item.action === "type")
      return "For typing, verify the input itself: use its selector, choose Visible, and confirm the value that should be present.";
    if (/close|dismiss|hide/i.test(item.name))
      return "For a close action, select the dialog or panel that should disappear and choose Hidden. The close button is usually not the expected selector.";
    if (/open|show/i.test(item.name))
      return "For an open action, select the dialog, panel, or content region that should appear and choose Visible. The opener button is usually not the expected selector.";
    if (/expand|accordion/i.test(item.name))
      return "For an accordion, select the control whose aria-expanded state changes and choose Expanded.";
    if (/check|toggle/i.test(item.name))
      return "For a toggle, select the checkbox or switch and choose Checked.";
    return "Select the element whose state should change after this action. For a panel or dialog, use the resulting panel; for a toggle, use the control.";
  };
  const refresh = useCallback(async () => {
    if (isStaticHost || !pageId) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/interactions/${encodeURIComponent(pageId)}?mode=${mode}`,
      );
      const data = await response.json();
      if (!response.ok || !data.success)
        throw new Error(
          data.error || "Could not load configured interactions.",
        );
      setItems(data.interactions || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [isStaticHost, pageId, mode]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Helper to trace full ancestor chain of prerequisite interactions
  const getPrerequisiteChain = (
    startInteraction: InteractionEntry['interaction'],
    overridePreconditionId?: string,
  ): InteractionEntry[] => {
    const chain: InteractionEntry[] = [];
    const visited = new Set<string>();
    let currentPreId = overridePreconditionId !== undefined
      ? overridePreconditionId
      : startInteraction.preconditionInteractionId;

    while (currentPreId && !visited.has(currentPreId)) {
      visited.add(currentPreId);
      const parent = items.find(
        (it) => (it.interaction.approvalId || `${pageId}-${mode}-${it.index}`) === currentPreId,
      );
      if (!parent) break;
      chain.unshift(parent); // Ancestor first
      currentPreId = parent.interaction.preconditionInteractionId;
    }
    return chain;
  };

  const updateApproval = async (entry: InteractionEntry, approve: boolean) => {
    const id = entry.interaction.approvalId;
    if (!id) return;

    let cascadeApprovalIds: string[] = [];
    if (approve) {
      const prerequisites = getPrerequisiteChain(entry.interaction);
      const unapprovedPrereqs = prerequisites.filter((p) => p.status !== 'approved');

      if (unapprovedPrereqs.length > 0) {
        const names = unapprovedPrereqs.map((p) => `"${p.interaction.name}"`).join(' → ');
        const confirmed = window.confirm(
          `This interaction depends on prerequisite action(s):\n\n${names}\n\nApproving this step requires approving its prerequisite chain. Do you want to approve all required prerequisite interactions as well?`
        );
        if (!confirmed) return;
        cascadeApprovalIds = unapprovedPrereqs.map((p) => p.interaction.approvalId!).filter(Boolean);
      }
    }

    setSavingId(id);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(
        `/api/interactions/${encodeURIComponent(pageId)}/${encodeURIComponent(id)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode, approve, cascadeApprovalIds }),
        },
      );
      const data = await response.json();
      if (!response.ok || !data.success)
        throw new Error(data.error || "Could not update interaction approval.");
      setMessage(
        `${entry.interaction.name}${cascadeApprovalIds.length > 0 ? ' (and prerequisites)' : ''}: ${approve ? "approved for production INP runs" : "approval revoked"}.`,
      );
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingId(null);
    }
  };

  const prepareApproval = async (index: number) => {
    setSavingId(`prepare-${index}`);
    setError(null);
    setMessage(null);
    try {
      const body = {
        mode,
        index,
        expectedState: {
          selector: expectedSelector.trim(),
          state: expectedState,
          ...(expectedText.trim() ? { text: expectedText.trim() } : {}),
          ...(expectedValue.trim() ? { value: expectedValue.trim() } : {}),
        },
        closeAction: closeSelector.trim()
          ? {
              action:
                closeSelector.trim().toLowerCase() === "escape"
                  ? "press"
                  : "click",
              selector:
                closeSelector.trim().toLowerCase() === "escape"
                  ? undefined
                  : closeSelector.trim(),
              value:
                closeSelector.trim().toLowerCase() === "escape"
                  ? "Escape"
                  : undefined,
              waitMs: 300,
            }
          : null,
        preconditionInteractionId: preconditionInteractionId || null,
        preconditions: preconditionSelector.trim()
          ? [
              {
                action:
                  preconditionSelector.trim().toLowerCase() === "escape"
                    ? "press"
                    : "click",
                selector: preconditionSelector.trim(),
                frame: items[index]?.interaction.frame || "main",
                waitMs: 300,
              },
            ]
          : null,
      };
      const response = await fetch(
        `/api/interactions/${encodeURIComponent(pageId)}/prepare`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const data = await response.json();
      if (!response.ok || !data.success)
        throw new Error(
          data.error || "Could not prepare this interaction for review.",
        );
      setMessage(
        `${data.interaction?.interaction?.name || "Interaction"} is ready for review. Approve it separately when the scope is correct.`,
      );
      setSetupIndex(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingId(null);
    }
  };

  const deleteInteraction = async (entry: InteractionEntry) => {
    if (
      !window.confirm(
        `Delete "${entry.interaction.name}" from configured interactions?`,
      )
    )
      return;
    setSavingId(`delete-${entry.index}`);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(
        `/api/interactions/${encodeURIComponent(pageId)}/${entry.index}?mode=${encodeURIComponent(mode)}`,
        {
          method: "DELETE",
        },
      );
      const data = await response.json();
      if (!response.ok || !data.success)
        throw new Error(data.error || "Could not delete interaction.");
      setMessage(`Deleted "${entry.interaction.name}".`);
      if (setupIndex === entry.index) setSetupIndex(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingId(null);
    }
  };

  const removeAllInteractions = async () => {
    if (
      !window.confirm(
        `Remove all ${items.length} configured interactions for ${pageId} (${mode})?`,
      )
    )
      return;
    setSavingId("remove-all");
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(
        `/api/interactions/${encodeURIComponent(pageId)}?mode=${encodeURIComponent(mode)}`,
        {
          method: "DELETE",
        },
      );
      const data = await response.json();
      if (!response.ok || !data.success)
        throw new Error(data.error || "Could not clear interactions.");
      setMessage(`Removed all ${data.count || items.length} interactions.`);
      setSetupIndex(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingId(null);
    }
  };
  const [otherModeCount, setOtherModeCount] = useState<number | null>(null);

  const otherMode: Mode = mode === "public" ? "auth" : "public";

  const fetchOtherModeCount = useCallback(async () => {
    if (isStaticHost || !pageId) return;
    try {
      const response = await fetch(
        `/api/interactions/${encodeURIComponent(pageId)}?mode=${otherMode}`,
      );
      const data = await response.json();
      if (response.ok && data.success && Array.isArray(data.interactions)) {
        setOtherModeCount(data.interactions.length);
      } else {
        setOtherModeCount(0);
      }
    } catch {
      setOtherModeCount(null);
    }
  }, [isStaticHost, pageId, otherMode]);

  useEffect(() => {
    void fetchOtherModeCount();
  }, [fetchOtherModeCount]);

  const syncInteractions = async (direction: "to-current" | "to-other") => {
    const sourceMode = direction === "to-current" ? otherMode : mode;
    const targetMode = direction === "to-current" ? mode : otherMode;

    const confirmed = window.confirm(
      `Sync interactions between ${sourceMode} and ${targetMode} for ${pageId}?\n\nThis will copy all configured interaction steps and approvals from "${sourceMode}" into "${targetMode}". Any previous interactions on "${targetMode}" will be overwritten. Proceed?`
    );
    if (!confirmed) return;

    setSavingId("sync-interactions");
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(
        `/api/interactions/${encodeURIComponent(pageId)}/sync`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sourceMode, targetMode }),
        },
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Could not sync interactions.");
      }
      setMessage(`Successfully synced ${data.count} interactions from ${sourceMode} to ${targetMode}.`);
      setSetupIndex(null);
      await refresh();
      await fetchOtherModeCount();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingId(null);
    }
  };

  const inspectSelector = async (
    selector: string,
    frame?: string,
    dismissPopup: boolean = false,
    customPreconditions?: Array<{ action: string; selector: string; value?: string; frame?: string; waitMs?: number }> | null,
  ) => {
    setPreviewLoading(true);
    setPreviewError(null);
    setPreview(null);
    try {
      const response = await fetch(
        `/api/interactions/${encodeURIComponent(pageId)}/inspect-selector`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode,
            selector,
            frame: frame || "main",
            dismissPopup,
            preconditions: customPreconditions,
          }),
        },
      );
      const data = await response.json();
      if (!response.ok || !data.success)
        throw new Error(data.error || "Could not inspect this selector.");
      setPreview(data);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : String(err));
    } finally {
      setPreviewLoading(false);
    }
  };

  const approvedCount = items.filter(
    (item) => item.status === "approved",
  ).length;

  return (
    <section className="overflow-hidden rounded-2xl border border-indigo-200 bg-white shadow-xs dark:border-indigo-900 dark:bg-slate-900">
      <div
        className={`flex flex-wrap items-center justify-between gap-3 bg-indigo-50/70 px-5 py-4 dark:bg-indigo-950/30 ${!isCollapsed ? "border-b border-indigo-100 dark:border-indigo-950" : ""}`}
      >
        <button
          type="button"
          onClick={() => setIsCollapsed((prev) => !prev)}
          className="flex flex-1 items-start gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-lg group cursor-pointer"
          aria-expanded={!isCollapsed}
        >
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-semibold text-slate-900 group-hover:text-indigo-600 dark:text-slate-100 dark:group-hover:text-indigo-400 transition-colors">
                Configured INP interactions
              </h2>
              {isCollapsed ? (
                <ChevronRight className="h-4 w-4 text-slate-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors" />
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              {pageId} / {mode} · {items.length} configured · {approvedCount}{" "}
              approved
            </p>
          </div>
        </button>
        {!isStaticHost && (
          <div className="flex items-center gap-2">
            {otherModeCount !== null && otherModeCount > 0 && (
              <button
                type="button"
                onClick={() => void syncInteractions("to-current")}
                disabled={loading || savingId !== null}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-50 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300 dark:hover:bg-teal-950/60"
                title={`Copy all ${otherModeCount} configured interactions from ${otherMode} to ${mode}`}
              >
                <ArrowLeftRight className="h-3.5 w-3.5" /> Sync from {otherMode} ({otherModeCount})
              </button>
            )}
            {items.length > 0 && (
              <button
                type="button"
                onClick={() => void removeAllInteractions()}
                disabled={loading || savingId !== null}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/60"
                title="Remove all configured interactions for this variant"
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove all
              </button>
            )}
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={loading || savingId !== null}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />{" "}
              Refresh
            </button>
          </div>
        )}
      </div>

      {!isCollapsed && (
        <>
          {isStaticHost ? (
            <p className="px-5 py-4 text-sm text-slate-600 dark:text-slate-400">
              Interaction review requires the local runner because approvals are
              stored in INTERACTION_APPROVAL.json.
            </p>
          ) : error ? (
            <div
              role="alert"
              className="m-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              {error}
            </div>
          ) : loading && items.length === 0 ? (
            <p className="px-5 py-6 text-sm text-slate-500">
              Loading configured interactions…
            </p>
          ) : items.length === 0 ? (
            <p className="px-5 py-6 text-sm text-slate-500">
              No scripted interactions are configured for this page variant.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {items.map((entry, index) => {
                const item = entry.interaction;
                const id = item.approvalId || `${pageId}-${mode}-${index}`;
                return (
                  <article key={id} className="space-y-3 px-5 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-medium text-slate-900 dark:text-slate-100">
                            {item.name}
                          </h3>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${entry.status === "approved" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" : entry.status === "missing" ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400" : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"}`}
                          >
                            {entry.status}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                          <p className="break-all font-mono text-[11px] text-slate-600 dark:text-slate-400">
                            {item.action} · {item.frame || "main"} ·{" "}
                            {item.selector}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              if (setupIndex !== index) {
                                setSetupIndex(index);
                                setExpectedState(
                                  item.expectedState?.state ||
                                    getRecommendedState(entry),
                                );
                                setExpectedText(item.expectedState?.text || "");
                                setExpectedValue(
                                  item.expectedState?.value ||
                                    (item.action === "type"
                                      ? item.value || ""
                                      : ""),
                                );
                              }
                              setExpectedSelector(item.selector);
                              setPreview(null);
                              setPreviewError(null);
                            }}
                            title="Paste to expected selector"
                            aria-label="Paste to expected selector"
                            className="inline-flex items-center justify-center rounded-md p-1 text-slate-400 hover:bg-indigo-50 hover:text-indigo-600 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-indigo-500 dark:text-slate-500 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-400"
                          >
                            <ClipboardPaste className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {(item.preconditionInteractionId || (item.preconditions && item.preconditions.length > 0)) && (
                          <div className="mt-1.5 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50/60 px-2.5 py-1 text-[11px] font-mono text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                            <span className="text-amber-600 dark:text-amber-400">↱ Prerequisite:</span>
                            <span>
                              {item.preconditionInteractionId
                                ? `Depends on "${items.find((it) => it.interaction.approvalId === item.preconditionInteractionId)?.interaction.name || item.preconditionInteractionId}"`
                                : `Click ${item.preconditions?.[0]?.selector}`}
                            </span>
                          </div>
                        )}

                        {item.closeAction && (
                          <div className="mt-1.5 flex items-center gap-2 rounded-md border border-indigo-100 bg-indigo-50/50 px-2.5 py-1 text-[11px] font-mono text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-300">
                            <span className="text-indigo-500 dark:text-indigo-400">
                              ↳ Sub-step (teardown):
                            </span>
                            <span>
                              {item.closeAction.action === "press"
                                ? "Press Escape"
                                : `Click ${item.closeAction.selector}`}
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {item.approvalId && (
                          <button
                            type="button"
                            disabled={savingId !== null}
                            onClick={() => {
                              setSetupIndex(
                                setupIndex === index ? null : index,
                              );
                              setExpectedSelector(
                                item.expectedState?.selector || item.selector,
                              );
                              setExpectedState(
                                item.expectedState?.state ||
                                  getRecommendedState(entry),
                              );
                              setExpectedText(item.expectedState?.text || "");
                              setExpectedValue(
                                item.expectedState?.value ||
                                  (item.action === "type"
                                    ? item.value || ""
                                    : ""),
                              );
                              setPreconditionInteractionId(item.preconditionInteractionId || "");
                              setPreconditionSelector(
                                item.preconditions?.[0]?.selector || ""
                              );
                              setCloseSelector(
                                item.closeAction?.selector ||
                                  (item.closeAction?.action === "press"
                                    ? "Escape"
                                    : ""),
                              );
                            }}
                            title="Edit expected result assertion"
                            className="inline-flex items-center gap-1 shrink-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800/60"
                          >
                            <Edit3 className="h-3.5 w-3.5" /> Edit
                          </button>
                        )}
                        {!item.approvalId ? (
                          <button
                            type="button"
                            disabled={savingId !== null}
                            onClick={() => {
                              setSetupIndex(
                                setupIndex === index ? null : index,
                              );
                              setExpectedSelector(
                                item.expectedState?.selector ||
                                  (item.action === "type" ? item.selector : ""),
                              );
                              setExpectedState(
                                item.expectedState?.state ||
                                  getRecommendedState(entry),
                              );
                              setExpectedText(item.expectedState?.text || "");
                              setExpectedValue(
                                item.expectedState?.value ||
                                  (item.action === "type"
                                    ? item.value || ""
                                    : ""),
                              );
                              setPreconditionInteractionId(item.preconditionInteractionId || "");
                              setPreconditionSelector(
                                item.preconditions?.[0]?.selector || ""
                              );
                              setCloseSelector(
                                item.closeAction?.selector ||
                                  (item.closeAction?.action === "press"
                                    ? "Escape"
                                    : ""),
                              );
                            }}
                            title="Assign an ID and create a pending review candidate"
                            className="shrink-0 rounded-lg border border-indigo-300 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-700 dark:text-indigo-300 dark:hover:bg-indigo-950/50"
                          >
                            Set up approval
                          </button>
                        ) : entry.status === "approved" ? (
                          <button
                            type="button"
                            disabled={savingId !== null}
                            onClick={() => void updateApproval(entry, false)}
                            className="shrink-0 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/50"
                          >
                            {savingId === id ? "Saving…" : "Revoke approval"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={
                              !entry.canApprove ||
                              savingId !== null ||
                              !item.approvalId
                            }
                            onClick={() => void updateApproval(entry, true)}
                            title={
                              entry.reason ||
                              "Approve this interaction for production INP runs"
                            }
                            className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-indigo-500 dark:hover:bg-indigo-400"
                          >
                            {savingId === id
                              ? "Saving…"
                              : "Approve for INP runs"}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={savingId !== null}
                          onClick={() => void deleteInteraction(entry)}
                          title="Delete this interaction from config/pages.json"
                          className="shrink-0 rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:border-slate-800 dark:text-slate-500 dark:hover:border-rose-900 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {setupIndex === index && (
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          void prepareApproval(index);
                        }}
                        className="space-y-3 rounded-lg border border-indigo-200 bg-indigo-50/60 p-3 dark:border-indigo-900 dark:bg-indigo-950/20"
                      >
                        <div>
                          <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            Define what this step must verify
                          </h4>
                          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                            {setupGuidance(entry)} This creates a pending
                            candidate only; approve it separately after review.
                          </p>
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                            Expected selector
                            <div className="mt-1 flex gap-2">
                              <input
                                required
                                value={expectedSelector}
                                onChange={(event) => {
                                  setExpectedSelector(event.target.value);
                                  setPreview(null);
                                  setPreviewError(null);
                                }}
                                placeholder="Selector for the resulting element"
                                className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                              <button
                                type="button"
                                disabled={
                                  previewLoading || !expectedSelector.trim()
                                }
                                onClick={() => {
                                  // Gather full chain of prerequisite actions so preview executes them before searching
                                  // Use the newly selected preconditionInteractionId from the form state if set
                                  const chain = getPrerequisiteChain(
                                    item,
                                    preconditionInteractionId || undefined,
                                  );
                                  const chainSteps = chain.map((c) => ({
                                    action: c.interaction.action || 'click',
                                    selector: c.interaction.selector,
                                    value: c.interaction.value,
                                    frame: c.interaction.frame || 'main',
                                    waitMs: c.interaction.waitMs || 300,
                                  }));
                                  if (preconditionSelector.trim() && !chainSteps.some(s => s.selector === preconditionSelector.trim())) {
                                    chainSteps.push({
                                      action: 'click',
                                      selector: preconditionSelector.trim(),
                                      value: undefined,
                                      frame: item.frame || 'main',
                                      waitMs: 300,
                                    });
                                  }
                                  void inspectSelector(
                                    expectedSelector,
                                    item.frame,
                                    false,
                                    chainSteps.length > 0 ? chainSteps : null
                                  );
                                }}
                                className="shrink-0 rounded-md border border-slate-300 px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-white disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-900"
                              >
                                {previewLoading
                                  ? "Checking…"
                                  : "Preview selector"}
                              </button>
                            </div>
                          </div>
                          <div>
                            <div className="flex items-center justify-between text-[11px] font-medium text-slate-700 dark:text-slate-300">
                              <span>Expected state</span>
                              {getRecommendedState(entry) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpectedState(getRecommendedState(entry))
                                  }
                                  className="text-[10px] font-semibold text-indigo-600 hover:text-indigo-800 dark:text-indigo-400"
                                  title="Set recommended state"
                                >
                                  Recommended: {getRecommendedState(entry)}
                                </button>
                              )}
                            </div>
                            <select
                              required
                              value={expectedState}
                              onChange={(event) =>
                                setExpectedState(event.target.value)
                              }
                              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            >
                              <option value="">Choose a state</option>
                              <option value="visible">Visible</option>
                              <option value="hidden">Hidden</option>
                              <option value="checked">Checked</option>
                              <option value="selected">Selected</option>
                              <option value="expanded">Expanded</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                              <div className="flex items-center justify-between">
                                <span>Expected text / pattern tags (optional)</span>
                                {preview && preview.matches?.[0]?.text && expectedText.trim() && (
                                  <span className="text-[10px] font-semibold">
                                    {(() => {
                                      const res = testPatternAgainstPreview(expectedText, preview.matches[0].text);
                                      return res.matches ? (
                                        <span className="text-emerald-600 dark:text-emerald-400">✓ All tags match live element</span>
                                      ) : (
                                        <span className="text-amber-600 dark:text-amber-400">⚠ Some tags do not match</span>
                                      );
                                    })()}
                                  </span>
                                )}
                              </div>
                              <input
                                value={expectedText}
                                onChange={(event) =>
                                  setExpectedText(event.target.value)
                                }
                                placeholder="e.g. Debt, Debt Stability Sleeve, number.%, ₹.number"
                                className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                              <span className="mt-0.5 block text-[10px] text-slate-500">
                                Separate with commas for multi-token matching (e.g. <code className="bg-slate-100 dark:bg-slate-800 px-1 rounded">Title, number.%, ₹.number</code>).
                              </span>
                            </label>

                            {preview && preview.matches?.[0]?.text && expectedText.trim() && (
                              <div className="mt-1 rounded border border-slate-200 bg-slate-50 p-2 text-[11px] dark:border-slate-800 dark:bg-slate-950/40">
                                <div className="text-[10px] font-medium text-slate-500 mb-1">Live Element Real-time Tag Verification:</div>
                                <div className="flex flex-wrap gap-1">
                                  {testPatternAgainstPreview(expectedText, preview.matches[0].text).details.map((d, dIdx) => (
                                    <span
                                      key={dIdx}
                                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono font-medium ${
                                        d.passed
                                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                          : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                      }`}
                                    >
                                      {d.passed ? '✓' : '✗'} {d.token}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}
                            {preview && preview.matches?.length > 0 && (
                              <div className="mt-1 flex flex-wrap items-center gap-1">
                                <span className="text-[10px] text-slate-500">
                                  Suggestions:
                                </span>
                                {preview.matches
                                  .filter((m) => m.text || m.accessibleName)
                                  .slice(0, 3)
                                  .map((m, mi) => {
                                    const val =
                                      m.text || m.accessibleName || "";
                                    return (
                                      <button
                                        key={mi}
                                        type="button"
                                        onClick={() => setExpectedText(val)}
                                        className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300"
                                      >
                                        "{val.slice(0, 25)}
                                        {val.length > 25 ? "…" : ""}"
                                      </button>
                                    );
                                  })}
                              </div>
                            )}
                          </div>
                          <div>
                            <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                              Expected value (optional)
                              <input
                                value={expectedValue}
                                onChange={(event) =>
                                  setExpectedValue(event.target.value)
                                }
                                className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </label>
                            {item.value && (
                              <div className="mt-1 flex items-center gap-1">
                                <span className="text-[10px] text-slate-500">
                                  Recorded:
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpectedValue(item.value || "")
                                  }
                                  className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300"
                                >
                                  "{item.value}"
                                </button>
                              </div>
                            )}
                          </div>
                                                    <div className="sm:col-span-2 space-y-2">
                            <div>
                              <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                                Link prerequisite interaction (chaining)
                                <select
                                  value={preconditionInteractionId}
                                  onChange={(e) => {
                                    const selectedId = e.target.value;
                                    setPreconditionInteractionId(selectedId);
                                    if (selectedId) {
                                      const matched = items.find((it) => (it.interaction.approvalId || `${pageId}-${mode}-${it.index}`) === selectedId);
                                      if (matched && !preconditionSelector) {
                                        setPreconditionSelector(matched.interaction.selector);
                                      }
                                    }
                                  }}
                                  className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                >
                                  <option value="">None (Standalone or custom selector below)</option>
                                  {items
                                    .filter((_, itIdx) => itIdx !== index)
                                    .map((other) => {
                                      const fallbackId = `${pageId}-${mode}-${other.index}`;
                                      const val = other.interaction.approvalId || fallbackId;
                                      return (
                                        <option key={val} value={val}>
                                          {other.interaction.name} ({other.interaction.selector}) [{other.status}]
                                        </option>
                                      );
                                    })}
                                </select>
                              </label>
                              <span className="mt-0.5 block text-[10px] text-slate-500">
                                Connect this interaction to run after another interaction. Any prerequisite will be presented for approval when approving this step.
                              </span>
                            </div>

                            <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
                              Precondition step selector (optional / auto-filled from prerequisite)
                              <div className="mt-1 flex items-center gap-2">
                                <input
                                  value={preconditionSelector}
                                  onChange={(event) =>
                                    setPreconditionSelector(event.target.value)
                                  }
                                  placeholder="Selector to click first (e.g. prerequisite button or tab)"
                                  className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                />
                                {items
                                  .filter((_, itIdx) => itIdx !== index)
                                  .slice(0, 3)
                                  .map((other) => (
                                    <button
                                      key={other.interaction.selector}
                                      type="button"
                                      onClick={() => {
                                        setPreconditionSelector(other.interaction.selector);
                                        if (other.interaction.approvalId) {
                                          setPreconditionInteractionId(other.interaction.approvalId);
                                        }
                                      }}
                                      title={`Use selector from "${other.interaction.name}"`}
                                      className="hidden sm:inline-block shrink-0 rounded bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-700 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300"
                                    >
                                      {other.interaction.name.length > 20
                                        ? other.interaction.name.slice(0, 18) + '…'
                                        : other.interaction.name}
                                    </button>
                                  ))}
                              </div>
                              <span className="mt-0.5 block text-[10px] text-slate-500">
                                Custom selector to execute before this interaction.
                              </span>
                            </label>
                          </div>
<div className="sm:col-span-2">
                            <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                              Auto-close / teardown step (optional)
                              <div className="mt-1 flex items-center gap-2">
                                <input
                                  value={closeSelector}
                                  onChange={(event) =>
                                    setCloseSelector(event.target.value)
                                  }
                                  placeholder="Selector for close button (e.g. button:has-text('×')) or 'Escape'"
                                  className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                />
                                {[
                                  'button:has-text("×")',
                                  'button[aria-label="Close"]',
                                  "Escape",
                                ].map((suggest) => (
                                  <button
                                    key={suggest}
                                    type="button"
                                    onClick={() => setCloseSelector(suggest)}
                                    className="hidden sm:inline-block shrink-0 rounded bg-indigo-50 px-2 py-1 text-[10px] font-medium text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300"
                                  >
                                    {suggest}
                                  </button>
                                ))}
                              </div>
                              <span className="mt-0.5 block text-[10px] text-slate-500">
                                If this action opens a modal, drawer, or
                                dropdown, specify the close button or
                                &lsquo;Escape&rsquo; to reset the UI before
                                subsequent steps.
                              </span>
                            </label>
                          </div>
                        </div>
                        <p className="text-[11px] leading-4 text-slate-600 dark:text-slate-400">
                          Choose the element whose result matters, not
                          automatically the button you click. Find a candidate
                          in DOM Discovery, paste its selector, then Preview:
                          one match is a good selector; zero means it is absent
                          on the loaded page; multiple means narrow it. For
                          “open dialog,” check the dialog and expect Visible;
                          for “close dialog,” check it and expect Hidden.
                          Preview never clicks or changes the page.
                        </p>
                        {previewError && (
                          <p
                            role="alert"
                            className="text-xs text-rose-700 dark:text-rose-300"
                          >
                            {previewError}
                          </p>
                        )}
                        {preview && (
                          <div
                            role="status"
                            className="space-y-2 rounded-md border border-slate-200 bg-white p-2.5 text-[11px] dark:border-slate-700 dark:bg-slate-900"
                          >
                            <div
                              className={`font-semibold ${preview.count === 1 ? "text-emerald-700 dark:text-emerald-400" : preview.count === 0 ? "text-amber-700 dark:text-amber-400" : "text-rose-700 dark:text-rose-400"}`}
                            >
                              {preview.count === 0
                                ? "No matches on the loaded page."
                                : preview.count === 1
                                  ? "One match on the loaded page."
                                  : `${preview.count} matches; narrow the selector to one element.`}
                            </div>
                            <p className="text-slate-600 dark:text-slate-400">
                              This preview does not perform the interaction. A
                              hidden or not-yet-rendered result may not be
                              visible until the action runs.
                            </p>

                            {preview.detectedPopup && (
                              <div className="mt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded border border-amber-300 bg-amber-50 p-2 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                                <div>
                                  <span className="font-medium">
                                    Element might be hidden behind a popup.
                                  </span>{" "}
                                  Detected:{" "}
                                  <span className="font-semibold">
                                    {preview.detectedPopup.name}
                                  </span>
                                  . Dismiss it first?
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void inspectSelector(
                                      expectedSelector,
                                      item.frame,
                                      true,
                                    )
                                  }
                                  disabled={previewLoading}
                                  className="shrink-0 rounded bg-amber-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-amber-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50 dark:bg-amber-500 dark:hover:bg-amber-600 cursor-pointer"
                                >
                                  {previewLoading
                                    ? "Dismissing…"
                                    : "Dismiss popup & re-preview"}
                                </button>
                              </div>
                            )}

                            {preview.dismissed && (
                              <div className="mt-1 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                                ✓ Dismissed tour/popup for this preview.
                              </div>
                            )}

                            {preview.matches.map((match, i) => (
                              <div
                                key={i}
                                className="mt-1.5 break-words font-mono text-slate-700 dark:text-slate-300"
                              >
                                {match.tag}
                                {match.id ? `#${match.id}` : ""}
                                {match.role ? ` · role ${match.role}` : ""}
                                {match.accessibleName
                                  ? ` · ${match.accessibleName}`
                                  : ""}
                                {match.text ? ` · “${match.text}”` : ""} ·{" "}
                                {match.visible ? "visible" : "hidden"}
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="submit"
                            disabled={
                              savingId !== null ||
                              !expectedSelector.trim() ||
                              !expectedState
                            }
                            className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-indigo-500 dark:hover:bg-indigo-400"
                          >
                            {savingId === `prepare-${index}`
                              ? "Saving…"
                              : item.approvalId
                                ? "Save updated candidate"
                                : "Create pending candidate"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSetupIndex(null)}
                            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-900"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="grid gap-3 text-xs md:grid-cols-2">
                      <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                        <div className="mb-1 font-semibold text-slate-700 dark:text-slate-300">
                          Expected result
                        </div>
                        <div className="break-all font-mono text-[11px] text-slate-600 dark:text-slate-400">
                          {item.expectedState
                            ? `${item.expectedState.state || "state"} · ${item.expectedState.selector || item.selector}`
                            : "No expected-state assertion"}
                        </div>
                        {item.closeAction && (
                          <div className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                            Teardown:{" "}
                            {item.closeAction.action === "press"
                              ? "Press Escape"
                              : `Click ${item.closeAction.selector}`}
                          </div>
                        )}
                        <div className="mt-1 text-slate-500">
                          Operation: {item.operation || "unspecified"} · Safety:{" "}
                          {entry.safety || "unclassified"}
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950/60">
                        <div className="mb-1 font-semibold text-slate-700 dark:text-slate-300">
                          Approval scope
                        </div>
                        <div className="text-emerald-700 dark:text-emerald-400">
                          Allowed:{" "}
                          {entry.allowedOperations.length
                            ? entry.allowedOperations.join(", ")
                            : "none specified"}
                        </div>
                        <div className="mt-1 text-rose-700 dark:text-rose-400">
                          Prohibited:{" "}
                          {entry.prohibitedOperations.length
                            ? entry.prohibitedOperations.join(", ")
                            : "none specified"}
                        </div>
                      </div>
                    </div>
                    {(entry.reason || entry.candidateReason) && (
                      <p className="flex items-start gap-1.5 text-xs text-amber-800 dark:text-amber-300">
                        {entry.status === "approved" ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>
                          {entry.status === "approved"
                            ? entry.candidateReason
                            : entry.reason}
                        </span>
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}
          <p className="border-t border-slate-100 px-5 py-3 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
            Approving enables this exact page, variant, selector, frame, action,
            and expected result for guarded production runs. It does not execute
            the interaction.
          </p>
        </>
      )}
    </section>
  );
}
