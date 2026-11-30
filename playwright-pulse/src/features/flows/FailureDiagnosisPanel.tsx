import { useState } from 'react';
import type { FlowDiagnosis, MaintenanceSuggestion } from '../../../../playwright-perf/src/aiFlowDiagnosis.ts';

type Props = { flowId: string; runId: string; currentRevision: string; onDraft: (diagnosis: FlowDiagnosis, suggestions: MaintenanceSuggestion[]) => void; onClose: () => void };

export function FailureDiagnosisPanel({ flowId, runId, currentRevision, onDraft, onClose }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [diagnosis, setDiagnosis] = useState<FlowDiagnosis>();
  const [decisions, setDecisions] = useState<Record<string, 'accept' | 'reject'>>({});
  const [edits, setEdits] = useState<Record<string, string>>({});
  const analyse = async () => {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/flows/ai/diagnose', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ flowId, runId }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Diagnosis unavailable');
      setDiagnosis(data.diagnosis);
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setLoading(false); }
  };
  const accepted = diagnosis?.suggestions.filter(item => decisions[item.id] === 'accept').map(item => {
    if (item.kind !== 'replace-locator' || !edits[item.id]) return item;
    const candidate = diagnosis.discoveryCandidates.find(candidate => candidate.selector === edits[item.id]);
    return candidate ? { ...item, newTarget: candidate.selector, framePath: candidate.framePath } : item;
  }) ?? [];
  const current = diagnosis?.definitionRevision === currentRevision;
  return <section aria-label="Failure diagnosis" className="mt-3 space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/20">
    <div className="flex items-center justify-between"><h4 className="font-semibold">AI failure diagnosis</h4><button type="button" onClick={onClose} className="rounded border px-2 py-1">Close</button></div>
    <p className="text-xs text-slate-600 dark:text-slate-300">Evidence from this run, recent successful runs, saved DOM discovery, screenshot and trace may be sent to the configured AI provider. The analysis is a hypothesis until independently verified.</p>
    {!diagnosis && <button type="button" disabled={loading} onClick={() => void analyse()} className="rounded bg-teal-400 px-3 py-1.5 font-semibold text-slate-950 disabled:opacity-50">{loading ? 'Analysing…' : 'Analyse failure'}</button>}
    {error && <p role="alert" className="text-rose-700">{error}</p>}
    {diagnosis && <>
      <p><strong>{diagnosis.category.replaceAll('-', ' ')}</strong> · {diagnosis.confidence} confidence · AI hypothesis</p>
      <p>{diagnosis.summary}</p>
      {!!diagnosis.affectedSteps.length && <p>Affected steps: {diagnosis.affectedSteps.join(', ')}</p>}
      {!!diagnosis.uncertainty.length && <div><strong>Uncertainties</strong><ul className="ml-5 list-disc">{diagnosis.uncertainty.map((item, index) => <li key={index}>{item}</li>)}</ul></div>}
      <details><summary className="cursor-pointer font-medium">Supporting evidence ({diagnosis.evidence.length})</summary><ul className="mt-1 ml-5 list-disc">{diagnosis.evidence.map(item => <li key={item.id}><strong>{item.source}:</strong> {item.detail}</li>)}</ul><div className="mt-2 flex gap-3">{diagnosis.screenshot && <a href={`/api/flows/artifact/${diagnosis.screenshot}`} target="_blank" rel="noreferrer" className="text-teal-700 underline">Screenshot</a>}{diagnosis.trace && <a href={`/api/flows/artifact/${diagnosis.trace}`} className="text-teal-700 underline">Trace</a>}</div></details>
      {!current && <p className="rounded bg-amber-100 p-2 text-amber-900">This run used revision {diagnosis.definitionRevision.slice(0, 12)}. The saved flow has changed; open the current flow before applying maintenance.</p>}
      <div className="space-y-2"><h5 className="font-semibold">Proposed changes</h5>{diagnosis.suggestions.length === 0 && <p>No safe edit was supported by the evidence.</p>}{diagnosis.suggestions.map(item => <article key={item.id} className="rounded border border-amber-200 bg-white p-2 dark:border-amber-900 dark:bg-slate-900">
        <p><strong>{item.summary}</strong> · step {item.stepId}</p><p className="mt-1 text-xs">{item.reason}</p>
        {item.kind === 'replace-locator' ? <div className="mt-2 text-xs"><p>Current: <code>{item.oldTarget}</code></p><label className="flex flex-col gap-1">Proposed locator<select aria-label={`Edit locator for ${item.id}`} value={edits[item.id] ?? item.newTarget} onChange={event => setEdits(values => ({ ...values, [item.id]: event.target.value }))} className="rounded border p-1 dark:bg-slate-800">{diagnosis.discoveryCandidates.map((candidate, index) => <option key={index} value={candidate.selector}>{candidate.selector}{candidate.framePath.length ? ` · ${candidate.framePath.join(' > ')}` : ''}</option>)}</select></label><p>Changing an action locator removes its prior interaction approval.</p></div> : <p className="mt-1 text-xs">{item.kind === 'manual-review' ? 'Editing guidance only; change the flow manually in the editor.' : item.kind === 'add-wait' ? 'Adds an observable visibility precondition for review.' : 'Adds an unverified check for review.'}</p>}
        <div className="mt-2 flex gap-2"><button type="button" disabled={!current} onClick={() => setDecisions(values => ({ ...values, [item.id]: 'accept' }))} aria-pressed={decisions[item.id] === 'accept'} className="rounded border px-2 py-1 disabled:opacity-50">Accept</button><button type="button" onClick={() => setDecisions(values => ({ ...values, [item.id]: 'reject' }))} aria-pressed={decisions[item.id] === 'reject'} className="rounded border px-2 py-1">Reject</button><span className="text-xs text-slate-500">{decisions[item.id] ?? 'Pending review'}</span></div>
      </article>)}</div>
      <button type="button" disabled={!current || !accepted.length} onClick={() => onDraft(diagnosis, accepted)} className="rounded bg-teal-400 px-3 py-2 font-semibold text-slate-950 disabled:opacity-50">Open accepted changes as draft</button>
      <p className="text-xs">The diff is shown in the existing editor. Saving and running require the same validation and production approvals as any other flow.</p>
    </>}
  </section>;
}
