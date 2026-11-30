import { useEffect, useRef, useState } from 'react';
import type { AiFlowResult, AiFlowProgress } from '../../../../playwright-perf/src/aiFlowGeneration.ts';

type Product = { id: string; name: string; modes: string[] };
type JobState = { status: 'running' | 'cancelling' | 'complete' | 'failed' | 'cancelled'; events: AiFlowProgress[]; result?: AiFlowResult; error?: string };
const inputClass = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800';

export function AiGenerationPanel({ products, selectedProductId, onGenerated, onClose }: {
  products: Product[]; selectedProductId: string; onGenerated: (result: AiFlowResult) => void; onClose: () => void;
}) {
  const [productId, setProductId] = useState(selectedProductId || products[0]?.id || '');
  const product = products.find(item => item.id === productId);
  const [mode, setMode] = useState<'public' | 'auth'>('public');
  const [operation, setOperation] = useState('');
  const [expectedBehavior, setExpectedBehavior] = useState('');
  const [constraints, setConstraints] = useState('');
  const [jobId, setJobId] = useState('');
  const [job, setJob] = useState<JobState | null>(null);
  const [error, setError] = useState('');
  const delivered = useRef('');
  useEffect(() => { if (product && !product.modes.includes(mode)) setMode(product.modes.includes('public') ? 'public' : 'auth'); }, [productId, product?.modes.join(',')]);
  useEffect(() => {
    if (!jobId) return;
    let active = true;
    const poll = async () => {
      try {
        const response = await fetch(`/api/flows/ai/status?jobId=${encodeURIComponent(jobId)}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Generation status unavailable');
        if (!active) return;
        setJob(data);
        if (data.status === 'complete' && data.result && delivered.current !== jobId) { delivered.current = jobId; onGenerated(data.result); }
        if (data.status === 'failed' || data.status === 'cancelled') setError(data.error || (data.status === 'cancelled' ? 'Generation cancelled' : 'Generation failed'));
      } catch (cause) { if (active) setError(cause instanceof Error ? cause.message : String(cause)); }
    };
    void poll();
    const timer = window.setInterval(() => { if (!job || job.status === 'running' || job.status === 'cancelling') void poll(); }, 800);
    return () => { active = false; window.clearInterval(timer); };
  }, [jobId, job?.status]);
  const start = async () => {
    setError(''); setJob(null); setJobId(''); delivered.current = '';
    try {
      const response = await fetch('/api/flows/ai/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ productId, mode, operation, expectedBehavior, constraints }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Generation could not start');
      setJobId(data.jobId); setJob({ status: 'running', events: [] });
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  };
  const cancel = async () => {
    if (!jobId) return;
    try { await fetch('/api/flows/ai/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId }) }); setJob(current => current ? { ...current, status: 'cancelling' } : current); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  };
  const active = job?.status === 'running' || job?.status === 'cancelling';
  return <section aria-label="AI flow generation" className="space-y-4 rounded-xl border border-teal-300 bg-white p-4 dark:border-teal-800 dark:bg-slate-900">
    <div className="flex items-center justify-between"><div><h2 className="text-lg font-semibold">Generate with AI</h2><p className="text-xs text-slate-500">Creates an unapproved draft from bounded discovery. Review every action and check.</p></div><button type="button" className={inputClass} disabled={active} onClick={onClose}>Close</button></div>
    <div className="grid gap-3 sm:grid-cols-2"><label className="flex flex-col gap-1 text-sm">Product<select className={inputClass} value={productId} disabled={active} onChange={event => setProductId(event.target.value)}>{products.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="flex flex-col gap-1 text-sm">Mode<select className={inputClass} value={mode} disabled={active} onChange={event => setMode(event.target.value as 'public' | 'auth')}>{product?.modes.includes('public') && <option value="public">Public</option>}{product?.modes.includes('auth') && <option value="auth">Authenticated</option>}</select></label><label className="flex flex-col gap-1 text-sm sm:col-span-2">Operation to test<textarea className={inputClass} rows={2} maxLength={800} value={operation} disabled={active} onChange={event => setOperation(event.target.value)} placeholder="Open stock search and look up a symbol" /></label><label className="flex flex-col gap-1 text-sm sm:col-span-2">Expected behavior, optional<textarea className={inputClass} rows={2} maxLength={800} value={expectedBehavior} disabled={active} onChange={event => setExpectedBehavior(event.target.value)} placeholder="The result identifies the entered symbol" /></label><label className="flex flex-col gap-1 text-sm sm:col-span-2">Test constraints, optional<textarea className={inputClass} rows={2} maxLength={800} value={constraints} disabled={active} onChange={event => setConstraints(event.target.value)} placeholder="Use synthetic input; avoid account changes" /></label></div>
    <div className="flex gap-2"><button type="button" className="rounded-lg bg-teal-400 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50" disabled={active || !product || !operation.trim()} onClick={() => void start()}>Generate draft</button>{active && <button type="button" className={inputClass} onClick={() => void cancel()}>Cancel generation</button>}</div>
    {error && <p role="alert" className="rounded bg-rose-50 p-2 text-sm text-rose-700">{error}</p>}
    {job && <div role="status" className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800"><p className="font-semibold">Status: {job.status}</p><ol className="list-inside list-decimal space-y-1">{job.events.map((event, index) => <li key={index}>{event.phase}: {event.message}{event.interactions?.length ? <ul className="ml-5 list-inside list-disc">{event.interactions.map((item, itemIndex) => <li key={itemIndex}>{item.action} {item.selector} · {item.outcome}</li>)}</ul> : null}</li>)}</ol></div>}
  </section>;
}
