import React, { useState } from 'react';
import type { ElementInteractionMetadata } from '../../../playwright-perf/src/interactionSchema';
import type { verifyInteractionElement } from '../../../playwright-perf/src/verifyInteractionElement';

export type InteractionResult = Awaited<ReturnType<typeof verifyInteractionElement>>;
export function InteractionDetails({ metadata, result, preview, status }: {
  status?: string;
  metadata?: Partial<ElementInteractionMetadata>;
  result?: InteractionResult;
  preview?: { pageId: string; mode: string; id: string; selector: string };
}) {
  const [running, setRunning] = useState(false);
  const [tested, setTested] = useState<InteractionResult>();
  const [error, setError] = useState('');
  const current = tested || result;
  const displayStatus = ({ passed: 'Passed', failed: 'Failed', blocked: 'Blocked' } as Record<string, string>)[current?.status || status || ''] || 'Not Run';
  const test = async () => {
    setRunning(true); setError(''); setTested(undefined);
    try {
      const response = await fetch(`/api/discovery/${encodeURIComponent(preview!.pageId)}/test-interaction`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(preview),
      });
      const body = await response.json();
      if (!response.ok || !body.success) throw new Error(body.error || 'Interaction test failed');
      setTested(body.result);
    } catch (failure) { setError(String(failure)); }
    finally { setRunning(false); }
  };
  return <details className="mt-2 min-w-0 text-[11px] text-slate-600 dark:text-slate-300 [overflow-wrap:anywhere]">
    <summary className="cursor-pointer text-cyan-600 dark:text-cyan-400">Interaction Path · {displayStatus}</summary>
    <div className="space-y-2 pt-2">
      <p>Initial: {metadata?.initialVisibility || 'unknown'} · {metadata?.discoveryState || 'unknown'} · {metadata?.pathValidation || 'not-validated'}</p>
      <ol className="list-decimal pl-5 space-y-1">{metadata?.interactionPath?.map((step, index) => <li key={index}>
        {step.action}: <code>{step.target}</code>{step.framePath?.length ? ` (frame: ${step.framePath.join(' → ')})` : ''}
      </li>)}</ol>
      {!metadata?.interactionPath?.length && <p>No interaction prerequisites recorded.</p>}
      <p>Expected: {metadata?.expectedState || 'visible'}{current && ` · Actual: ${current.actualState} · ${current.durationMs}ms · Matches: ${current.matchCount}`}</p>
      {current?.error && <p className="text-rose-500">{current.error}</p>}
      {current?.steps.filter(step => step.status === 'failed').map(step => <p key={step.index} className="text-amber-500">Step {step.index + 1}: {step.action} {step.target} — {step.error}</p>)}
      {current && <p>URL: {current.url}</p>}
      {(['screenshot', 'trace'] as const).map(kind => current?.[kind]?.startsWith('interaction-artifacts/') && <a key={kind} className="mr-3 inline-block text-cyan-600 underline" href={`/data/${current[kind]}`} target="_blank" rel="noreferrer">{kind === 'trace' ? 'Download Playwright trace' : 'View screenshot'}</a>)}
      {current?.trace?.startsWith('local-artifact:') && <a className="inline-block text-cyan-600 underline" href={`/api/test-runner/report-file?path=${encodeURIComponent(current.trace.slice('local-artifact:'.length))}`} target="_blank" rel="noreferrer">Download trace (local server)</a>}
      {current?.screenshot?.startsWith('https://') && <a className="inline-block text-cyan-600 underline" href={current.screenshot} target="_blank" rel="noreferrer">View screenshot</a>}
      {metadata?.reviewReasons?.map(reason => <p key={reason} className="text-amber-500">{reason}</p>)}
      {preview && <button type="button" onClick={test} disabled={running || !metadata?.interactionPath} className="rounded border border-cyan-700 px-2 py-1 disabled:opacity-50">{running ? 'Testing…' : 'Test Interaction'}</button>}
      {error && <p role="alert" className="text-rose-500">{error}</p>}
    </div>
  </details>;
}
