import React, { useMemo, useState } from 'react';
import type { MonitorAcceptedReport } from '../types/monitor';
import { buildProfileComparison } from '../data/profileComparison';

export function ProfileComparison({ pageId, reports, onBack }: { pageId: string; reports: MonitorAcceptedReport[]; onBack: () => void }) {
  const [left, setLeft] = useState(reports[0]?.identity.batchId ?? '');
  const [right, setRight] = useState(reports[1]?.identity.batchId ?? '');
  const model = useMemo(() => buildProfileComparison(pageId, reports, left, right), [pageId, reports, left, right]);
  return <section aria-labelledby="profile-comparison" className="space-y-4">
    <button type="button" onClick={onBack} className="rounded px-2 py-1 text-sm underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">Back to Page Detail</button>
    <h1 id="profile-comparison" className="text-xl font-semibold">Compare accepted reports</h1>
    {model.reason ? <p role="status" className="rounded border p-4 text-sm text-slate-600">{model.reason}</p> : <>
      <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-medium">Report A<select aria-label="Comparison report A" value={left} onChange={(e) => setLeft(e.target.value)} className="rounded border px-2 py-1">{reports.map((r) => <option key={r.identity.batchId} value={r.identity.batchId}>{r.identity.browser} · {r.identity.profileFingerprint} · {r.identity.batchId}</option>)}</select></label><label className="grid gap-1 text-sm font-medium">Report B<select aria-label="Comparison report B" value={right} onChange={(e) => setRight(e.target.value)} className="rounded border px-2 py-1">{reports.map((r) => <option key={r.identity.batchId} value={r.identity.batchId}>{r.identity.browser} · {r.identity.profileFingerprint} · {r.identity.batchId}</option>)}</select></label></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-sm"><caption className="sr-only">Metrics for two independently accepted reports</caption><thead><tr className="border-b text-left"><th className="p-2">Metric</th><th className="p-2">{model.entries[0].label}</th><th className="p-2">{model.entries[1].label}</th><th className="p-2">Difference</th></tr></thead><tbody>{Object.entries(model.entries[0].metrics).map(([name, metric]) => <tr key={name} className="border-b"><th className="p-2 text-left uppercase">{name}</th><td className="p-2">{metric.left === null ? 'Unavailable' : `${metric.left} ${metric.unit}`}</td><td className="p-2">{metric.right === null ? 'Unavailable' : `${metric.right} ${metric.unit}`}</td><td className="p-2">{metric.difference === null ? metric.status === 'incompatible' ? 'Incompatible' : 'Not comparable' : `${metric.difference > 0 ? '+' : ''}${metric.difference} ${metric.unit}`}</td></tr>)}</tbody></table></div>
    </>}
  </section>;
}
