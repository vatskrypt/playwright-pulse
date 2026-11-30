import React, { useEffect, useMemo, useState } from 'react';
import { Gauge, LoaderCircle, XCircle, Check, ChevronDown, ChevronRight, Copy, Sparkles, CheckCircle2, AlertTriangle } from 'lucide-react';
import { buildMonitorReportFromPageAudit } from './adaptAuditToMonitor';
import { adaptErrors } from '../../data/adaptMonitorData';
import { buildFixesForPage, Fix, formatAiPrompt, FixSavingMethod } from '../../utils/fixEngine';
import { PerformanceWaterfall } from '../../components/PerformanceWaterfall';
import { ErrorsList } from '../../components/ErrorsList';
import { formatMsValue } from '../../utils/overviewRanking';

type NetworkRow = {
  url: string;
  type: string;
  status: number | null;
  failed: boolean;
  protocol?: string | null;
  priority?: string | null;
  timing?: {
    startTime?: number | null;
    requestStart?: number | null;
    responseStart?: number | null;
    responseEnd?: number | null;
    durationMs: number | null;
  };
  sizes?: { encodedBytes: number | null };
};

type ResourceDiagnostic = {
  url: string;
  type: string;
  bytes: number | null;
  compression?: { encoding: string | null; compressed: boolean; status: string } | null;
  cache?: { cacheControl: string | null; etag: boolean; status: string };
  font?: { durationMs: number | null; status: string } | null;
  image?: { bytes: number | null; status: string } | null;
};

type CriticalChain = {
  url: string;
  initiatorUrl: string | null;
  durationMs: number | null;
  renderBlockingCandidate: boolean;
};

type DuplicateFinding = {
  url: string;
  firstParty: boolean;
  duplicateCount: number;
};

type CpuTrace = {
  status: string;
  source: string;
  eventCount: number;
  totalDurationMs: number;
  attributedActivityCount?: number;
  unattributedActivityCount?: number;
  longTaskCandidates: Array<{ name: string; durationMs: number; category: string }>;
  categories: Record<string, number>;
  activities?: Array<{
    name: string;
    category: string;
    inclusiveMs: number;
    selfMs: number;
    timestampMs: number | null;
    functionName?: string | null;
    scriptUrl?: string | null;
    frameId?: string | null;
  }>;
  reason?: string;
};

type PerformanceGuidance = {
  ruleId: string;
  category: string;
  title: string;
  description: string;
  evidence: string;
  recommendation: string;
  candidateUrls: string[];
};

type MetricDiff = {
  name: string;
  baseline: number | null;
  current: number | null;
  delta: number | null;
  percentChange: number | null;
  direction: 'improved' | 'regressed' | 'unchanged' | 'inconclusive';
};

type AuditComparison = {
  baselineAuditId: string;
  currentAuditId: string;
  metrics: MetricDiff[];
  overallStatus: 'improved' | 'regressed' | 'neutral' | 'inconclusive';
  deltaRequests: number;
  deltaBytes: number;
};

type CoverageSummary = {
  status: string;
  source: string;
  totalBytes: number;
  usedBytes: number;
  unusedCandidates: Array<{ url: string; unusedBytes: number }>;
};

type Audit = {
  auditId: string;
  createdAt?: string;
  artifacts?: string[];
  status: string;
  config: {
    url: string;
    engine: string;
    profile: string;
    throttled: boolean;
    runs: number;
  };
  progress: { phase: string; percent: number; message: string };
  error?: { message: string };
};

type LighthouseCategory = { id: string; title: string; score: number | null };

const METHOD_LABELS: Record<FixSavingMethod, string> = {
  measured: 'Measured',
  'upper-bound': 'Upper bound',
  estimated: 'Estimated',
  heuristic: 'Heuristic',
};

const api = import.meta.env.VITE_API_URL || '/api';

export function PageAuditorView() {
  const [url, setUrl] = useState('');
  const [profile, setProfile] = useState('desktop');
  const [engine, setEngine] = useState('combined');
  const [throttled, setThrottled] = useState(true);
  const [runs, setRuns] = useState(1);
  const [audit, setAudit] = useState<Audit | null>(null);
  const [history, setHistory] = useState<Audit[]>([]);
  const [network, setNetwork] = useState<NetworkRow[]>([]);
  const [diagnostics, setDiagnostics] = useState<ResourceDiagnostic[]>([]);
  const [criticalChains, setCriticalChains] = useState<CriticalChain[]>([]);
  const [duplicateFindings, setDuplicateFindings] = useState<DuplicateFinding[]>([]);
  const [cpuTrace, setCpuTrace] = useState<CpuTrace | null>(null);
  const [codeCoverage, setCodeCoverage] = useState<{ javascript: CoverageSummary; css: CoverageSummary } | null>(null);
  const [cpuCategory, setCpuCategory] = useState('all');
  const [cpuSort, setCpuSort] = useState<'inclusive' | 'self' | 'start'>('inclusive');
  const [cpuAttributedOnly, setCpuAttributedOnly] = useState(false);
  const [activeOpportunity, setActiveOpportunity] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [opportunities, setOpportunities] = useState<Record<string, unknown[]>>({});
  const [guidance, setGuidance] = useState<PerformanceGuidance[]>([]);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [baselineAuditId, setBaselineAuditId] = useState<string>('');
  const [comparison, setComparison] = useState<AuditComparison | null>(null);
  const [rawArtifact, setRawArtifact] = useState<any>(null);
  const [lighthouseScores, setLighthouseScores] = useState<LighthouseCategory[]>([]);
  const [lighthouseHtmlPath, setLighthouseHtmlPath] = useState<string | null>(null);
  const [recentQuery, setRecentQuery] = useState('');
  const [recentOpen, setRecentOpen] = useState(false);

  // Fix engine state
  const [markedDoneIds, setMarkedDoneIds] = useState<Set<string>>(() => new Set());
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    void fetch(`${api}/page-auditor`).then(async (response) => {
      const data = await response.json();
      if (response.ok) setHistory(data.audits || []);
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!audit || !['queued', 'running'].includes(audit.status)) return;
    const timer = window.setInterval(() => {
      void fetch(`${api}/page-auditor/${audit.auditId}`).then(async (response) => {
        const data = await response.json();
        if (response.ok) setAudit(data.audit);
      }).catch(() => undefined);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [audit]);

  useEffect(() => {
    if (!audit || audit.status !== 'completed' || !audit.artifacts?.length) return;
    const navArtifact = audit.artifacts.find((item) => item.replace(/\\/g, '/').endsWith('navigation.json'));
    if (navArtifact) {
      const relative = navArtifact.replace(/\\/g, '/').split('/').slice(1).join('/');
      void fetch(`${api}/page-auditor/${audit.auditId}/artifacts/${relative}`).then((response) => response.ok ? response.json() : null).then((data) => {
        setRawArtifact(data);
        setNetwork(Array.isArray(data?.network) ? data.network : []);
        setDiagnostics(Array.isArray(data?.networkAnalysis?.resourceDiagnostics) ? data.networkAnalysis.resourceDiagnostics : []);
        setCriticalChains(Array.isArray(data?.networkAnalysis?.criticalChains) ? data.networkAnalysis.criticalChains : []);
        setDuplicateFindings(Array.isArray(data?.networkAnalysis?.duplicateAndThirdParty) ? data.networkAnalysis.duplicateAndThirdParty : []);
        setOpportunities(data?.networkAnalysis?.opportunities && typeof data.networkAnalysis.opportunities === 'object' ? data.networkAnalysis.opportunities : {});
        setGuidance(Array.isArray(data?.networkAnalysis?.guidance) ? data.networkAnalysis.guidance : []);
        setCpuTrace(data?.cpuTrace && typeof data.cpuTrace === 'object' ? data.cpuTrace : null);
        setCodeCoverage(data?.codeCoverage && typeof data.codeCoverage === 'object' ? data.codeCoverage : null);
      }).catch(() => {
        setRawArtifact(null);
        setNetwork([]);
        setDiagnostics([]);
        setCriticalChains([]);
        setDuplicateFindings([]);
        setOpportunities({});
        setGuidance([]);
        setCpuTrace(null);
        setCodeCoverage(null);
      });
    }

    const lhrArtifact = audit.artifacts.find((item) => item.replace(/\\/g, '/').endsWith('.lhr.json'));
    const htmlArtifact = audit.artifacts.find((item) => item.replace(/\\/g, '/').endsWith('.html'));
    if (htmlArtifact) {
      const relHtml = htmlArtifact.replace(/\\/g, '/').split('/').slice(1).join('/');
      setLighthouseHtmlPath(`${api}/page-auditor/${audit.auditId}/artifacts/${relHtml}`);
    } else {
      setLighthouseHtmlPath(null);
    }
    if (lhrArtifact) {
      const relLhr = lhrArtifact.replace(/\\/g, '/').split('/').slice(1).join('/');
      void fetch(`${api}/page-auditor/${audit.auditId}/artifacts/${relLhr}`).then((response) => response.ok ? response.json() : null).then((data) => {
        if (data?.categories && typeof data.categories === 'object') {
          const cats = Object.values(data.categories) as Array<{ id: string; title: string; score: number | null }>;
          setLighthouseScores(cats.map(c => ({ id: c.id, title: c.title, score: c.score })));
        } else {
          setLighthouseScores([]);
        }
      }).catch(() => setLighthouseScores([]));
    } else {
      setLighthouseScores([]);
    }
  }, [audit]);

  // Adapt raw Page Auditor data to Monitor format
  const monitorData = useMemo(() => {
    if (!rawArtifact || !audit) return null;
    return buildMonitorReportFromPageAudit(rawArtifact, audit.config);
  }, [rawArtifact, audit]);

  // Core Web Vitals tiles for Metrics at a Glance
  const vitalTiles = useMemo(() => {
    if (!monitorData?.browserReport?.vitals) return [];
    const v = monitorData.browserReport.vitals;
    const lcp = v.lcp?.status === 'measured' ? v.lcp.median : null;
    const inp = v.inp?.status === 'measured' ? v.inp.median : null;
    const cls = v.cls?.status === 'measured' ? v.cls.median : null;
    const ttfb = v.ttfb?.status === 'measured' ? v.ttfb.median : null;
    const fcp = v.fcp?.status === 'measured' ? v.fcp.median : null;

    return [
      {
        label: 'LCP',
        name: 'Largest Contentful Paint',
        value: lcp !== null ? formatMsValue(lcp) : 'Not measured',
        state: lcp === null ? 'unmeasured' : lcp <= 2500 ? 'good' : lcp <= 4000 ? 'needs-work' : 'poor',
        threshold: 2500,
        budgetDesc: '≤ 2.5s is good',
      },
      {
        label: 'INP',
        name: 'Interaction to Next Paint',
        value: inp !== null ? formatMsValue(inp) : 'Not measured (synthetic)',
        state: inp === null ? 'unmeasured' : inp <= 200 ? 'good' : inp <= 500 ? 'needs-work' : 'poor',
        threshold: 200,
        budgetDesc: '≤ 200ms is good',
      },
      {
        label: 'CLS',
        name: 'Cumulative Layout Shift',
        value: cls !== null ? cls.toFixed(3) : 'Not measured',
        state: cls === null ? 'unmeasured' : cls <= 0.1 ? 'good' : cls <= 0.25 ? 'needs-work' : 'poor',
        threshold: 0.1,
        budgetDesc: '≤ 0.1 is good',
      },
      {
        label: 'TTFB',
        name: 'Time to First Byte',
        value: ttfb !== null ? formatMsValue(ttfb) : 'Not measured',
        state: ttfb === null ? 'unmeasured' : ttfb <= 800 ? 'good' : ttfb <= 1800 ? 'needs-work' : 'poor',
        threshold: 800,
        budgetDesc: '≤ 800ms is good',
      },
      {
        label: 'FCP',
        name: 'First Contentful Paint',
        value: fcp !== null ? formatMsValue(fcp) : 'Not measured',
        state: fcp === null ? 'unmeasured' : fcp <= 1800 ? 'good' : fcp <= 3000 ? 'needs-work' : 'poor',
        threshold: 1800,
        budgetDesc: '≤ 1.8s is good',
      },
    ];
  }, [monitorData]);

  // Compute Top 5 fixes
  const topFixesResult = useMemo(() => {
    if (!monitorData || !audit) return { hasRun: false, top5: [] as Fix[], more: [] as Fix[] };
    const browserName = audit.config.profile === 'mobile' ? 'mobile-chromium' : 'chromium';
    return buildFixesForPage(
      audit.config.url,
      browserName,
      monitorData.browserReport,
      monitorData.insights,
      markedDoneIds
    );
  }, [monitorData, audit, markedDoneIds]);

  // Compute Errors list
  const errorsList = useMemo(() => {
    if (!monitorData) return [];
    return adaptErrors(
      { id: audit?.auditId || 'page-audit', name: audit?.config.url || 'Page Audit', url: audit?.config.url || '' } as any,
      monitorData.browserReport
    );
  }, [monitorData, audit]);

  useEffect(() => {
    if (topFixesResult.top5[0]?.id) {
      setExpandedIds(new Set([topFixesResult.top5[0].id]));
    }
  }, [topFixesResult.top5[0]?.id]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const copyText = (text: string, id: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  async function compareWithBaseline(baselineId: string) {
    if (!baselineId || !audit || !rawArtifact) {
      setComparison(null);
      return;
    }
    const bAudit = history.find((h) => h.auditId === baselineId);
    if (!bAudit || !bAudit.artifacts?.length) return;
    const bArtifactPath = bAudit.artifacts.find((item) => item.endsWith('navigation.json'));
    if (!bArtifactPath) return;
    try {
      const resp = await fetch(`${api}/page-auditor/${baselineId}/artifacts/${bArtifactPath.split('/').slice(1).join('/')}`);
      if (!resp.ok) return;
      const bData = await resp.json();
      
      const bMetrics = bData?.metrics || {};
      const cMetrics = rawArtifact?.metrics || {};
      const metricNames = Array.from(new Set([...Object.keys(bMetrics), ...Object.keys(cMetrics)]));
      let regressed = 0;
      let improved = 0;
      const metricDiffs: MetricDiff[] = metricNames.map((name) => {
        const bVal = bMetrics[name]?.value ?? null;
        const cVal = cMetrics[name]?.value ?? null;
        if (bVal == null || cVal == null) return { name, baseline: bVal, current: cVal, delta: null, percentChange: null, direction: 'inconclusive' };
        const delta = cVal - bVal;
        const percentChange = bVal === 0 ? null : (delta / bVal) * 100;
        let direction: MetricDiff['direction'] = 'unchanged';
        if (Math.abs(delta) < 0.001) direction = 'unchanged';
        else if (delta > 0) { direction = 'regressed'; regressed += 1; }
        else { direction = 'improved'; improved += 1; }
        return { name, baseline: bVal, current: cVal, delta, percentChange, direction };
      });
      const bNet = Array.isArray(bData?.network) ? bData.network : [];
      const cNet = network;
      const bBytes = bNet.reduce((sum: number, r: any) => sum + (r.sizes?.encodedBytes || 0), 0);
      const cBytes = cNet.reduce((sum: number, r: any) => sum + (r.sizes?.encodedBytes || 0), 0);
      setComparison({
        baselineAuditId: baselineId,
        currentAuditId: audit.auditId,
        metrics: metricDiffs,
        overallStatus: regressed > improved ? 'regressed' : improved > regressed ? 'improved' : regressed === 0 && improved === 0 ? 'neutral' : 'inconclusive',
        deltaRequests: cNet.length - bNet.length,
        deltaBytes: cBytes - bBytes
      });
    } catch {
      setComparison(null);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const response = await fetch(`${api}/page-auditor`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, profile, engine, throttled, runs })
      });
      const text = await response.text();
      let data: any = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        throw new Error(response.ok ? 'Server returned an invalid response format' : `Server error (${response.status}): ${text.slice(0, 120)}`);
      }
      if (!response.ok) throw new Error(data.error || `Could not create audit (${response.status})`);
      setAudit(data.audit);
      setHistory((items) => [data.audit, ...items.filter((item) => item.auditId !== data.audit.auditId)]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  function loadAudit(item: Audit) {
    setAudit(item);
    setUrl(item.config.url);
    setProfile(item.config.profile);
    setEngine(item.config.engine);
    setThrottled(item.config.throttled);
    setRuns(item.config.runs);
    setError('');
  }

  async function cancel() {
    if (!audit) return;
    const response = await fetch(`${api}/page-auditor/${audit.auditId}/cancel`, { method: 'POST' });
    const data = await response.json();
    if (response.ok) setAudit(data.audit);
  }

  const filteredHistory = history.filter((item) => item.config.url.toLowerCase().includes(recentQuery.trim().toLowerCase()));

  return (
    <main className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 gap-5 px-4 py-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6">
      {/* Form Section */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-start gap-3">
          <Gauge className="mt-1 h-6 w-6 text-emerald-500" />
          <div>
            <h1 className="text-2xl font-bold text-slate-950 dark:text-white">Page Auditor</h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Synthetic lab diagnostics for any publicly accessible webpage. No VestMind authentication or cookies are used.
            </p>
          </div>
        </div>
        <form onSubmit={submit} className="grid gap-3 lg:grid-cols-[minmax(240px,1.7fr)_150px_190px_auto] lg:items-end">
          <label className="grid gap-2 text-sm font-semibold">
            Website URL
            <input
              required
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <label className="grid gap-2 text-sm font-semibold">
              Device profile
              <select
                value={profile}
                onChange={(e) => setProfile(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="desktop">Desktop</option>
                <option value="mobile">Mobile</option>
              </select>
          </label>
          <label className="grid gap-2 text-sm font-semibold">
              Audit engine
              <select
                value={engine}
                onChange={(e) => setEngine(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="combined">Playwright + Lighthouse</option>
                <option value="playwright">Playwright diagnostics</option>
                <option value="lighthouse">Lighthouse</option>
              </select>
          </label>
          <details className="lg:col-span-4">
            <summary className="cursor-pointer text-sm font-semibold text-slate-700 dark:text-slate-200">
              Advanced settings
            </summary>
            <div className="mt-3 grid gap-4 rounded-lg bg-slate-50 p-4 dark:bg-slate-950 sm:grid-cols-2">
              <label className="grid gap-2 text-sm">
                Runs
                <select
                  value={runs}
                  onChange={(e) => setRuns(Number(e.target.value))}
                  className="rounded border px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="1">Quick (1)</option>
                  <option value="3">Comprehensive (3)</option>
                  <option value="5">Thorough (5)</option>
                </select>
              </label>
              <label className="flex items-center gap-2 self-end text-sm">
                <input
                  type="checkbox"
                  checked={throttled}
                  onChange={(e) => setThrottled(e.target.checked)}
                />
                Use throttled diagnostic profile
              </label>
            </div>
          </details>
          {error && (
            <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
              {error}
            </p>
          )}
          <button
            disabled={busy || Boolean(audit && ['queued', 'running'].includes(audit.status))}
            className="rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 disabled:opacity-50 lg:justify-self-end"
          >
            {busy ? 'Starting…' : 'Run audit'}
          </button>
        </form>
      </section>

      <button type="button" onClick={() => setRecentOpen(true)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold shadow-sm lg:hidden dark:border-slate-700 dark:bg-slate-900">
        Open audit history ({history.length})
      </button>

      {/* Progress Section */}
      {audit && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-bold">Audit progress</h2>
              <p className="mt-1 font-mono text-xs text-slate-500">{audit.config.url}</p>
            </div>
            {['queued', 'running'].includes(audit.status) && (
              <button onClick={() => void cancel()} className="inline-flex items-center gap-2 rounded border px-3 py-2 text-sm">
                <XCircle className="h-4 w-4" />Cancel
              </button>
            )}
          </div>
          <div className="mt-5 h-3 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
            <div className="h-full bg-emerald-500 transition-all" style={{ width: `${audit.progress.percent}%` }} />
          </div>
          <p className="mt-3 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
            {['queued', 'running'].includes(audit.status) && <LoaderCircle className="h-4 w-4 animate-spin" />}
            {audit.progress.message}
          </p>
          {audit.status === 'failed' && (
            <p role="alert" className="mt-3 text-sm text-rose-700 dark:text-rose-300">
              {audit.error?.message || 'Audit failed'}
            </p>
          )}
          {audit.status === 'completed' && (
            <p className="mt-3 text-sm text-emerald-700 dark:text-emerald-300">Audit completed successfully.</p>
          )}
          {audit.status !== 'completed' && (
            <p className="mt-3 text-xs text-slate-500">Diagnostic details and telemetry will appear here when the report artifact is available.</p>
          )}
        </section>
      )}

      {/* Metrics at a glance: Compact Web Vitals Strip */}
      {audit?.status === 'completed' && vitalTiles.length > 0 && (
        <section aria-label="Metrics at a glance" className="mt-6 space-y-3 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-1 border-b border-slate-200 pb-3 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-slate-950 dark:text-white">Metrics at a glance</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Core Web Vitals and key page delivery milestones captured for {audit.config.profile} profile.
              </p>
            </div>
            <div className="text-xs font-medium text-slate-500">
              {vitalTiles.filter((t) => t.state === 'good').length} of {vitalTiles.filter((t) => t.state !== 'unmeasured').length} measured vitals within target
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {vitalTiles.map((tile) => {
              const tone =
                tile.state === 'good'
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : tile.state === 'needs-work'
                    ? 'text-amber-700 dark:text-amber-300'
                    : tile.state === 'poor'
                      ? 'text-rose-700 dark:text-rose-300'
                      : 'text-slate-500 dark:text-slate-400';
              const stateWord =
                tile.state === 'good'
                  ? 'Good'
                  : tile.state === 'needs-work'
                    ? 'Needs work'
                    : tile.state === 'poor'
                      ? 'Poor'
                      : 'Unmeasured';

              return (
                <div key={tile.label} className="flex min-h-[140px] flex-col rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold tracking-wide text-slate-900 dark:text-white">{tile.label}</span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        tile.state === 'good'
                          ? 'bg-emerald-100 dark:bg-emerald-950/70'
                          : tile.state === 'needs-work'
                            ? 'bg-amber-100 dark:bg-amber-950/70'
                            : tile.state === 'poor'
                              ? 'bg-rose-100 dark:bg-rose-950/70'
                              : 'bg-slate-200 dark:bg-slate-800'
                      } ${tone}`}
                    >
                      {tile.state === 'good' && <Check className="h-3 w-3" aria-hidden="true" />}
                      {tile.state === 'needs-work' && <AlertTriangle className="h-3 w-3" aria-hidden="true" />}
                      {stateWord}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-tight">{tile.name}</p>
                  <div className="mt-2 text-2xl font-bold tracking-tight text-slate-950 dark:text-white tabular-nums">
                    {tile.value}
                  </div>
                  <div className="mt-auto pt-2 text-[10px] text-slate-400 border-t border-slate-200/60 dark:border-slate-800/60">
                    {tile.budgetDesc}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 1. Ranked Top 5 Fixes Engine (FIRST ITEM OF THE REPORT ACTIONS) */}
      {audit?.status === 'completed' && (
        <section aria-label="Top fixes" className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 dark:border-slate-800 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-bold tracking-tight text-slate-950 dark:text-white">Ranked Top Fixes</h2>
                <span className="rounded-full border border-slate-300 px-2 py-0.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300">
                  {topFixesResult.top5.length} {topFixesResult.top5.length === 1 ? 'issue' : 'issues'}
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Prioritized recommendations (P1–P5) with estimated or measured millisecond savings and actionable solution steps.
              </p>
            </div>
          </div>

          {topFixesResult.top5.length === 0 ? (
            <div className="rounded-xl border border-slate-300 bg-white p-5 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
              No prioritized fixes found. Measured web vitals and resource metrics are within targets.
            </div>
          ) : (
            <div className="space-y-3">
              {topFixesResult.top5.map((fix, index) => {
                const isExpanded = expandedIds.has(fix.id);
                const isDone = fix.status === 'marked-done' || fix.status === 'verified';
                const panelId = `fix-panel-${fix.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
                const impactText =
                  fix.saving.high <= 0
                    ? 'Impact unavailable'
                    : fix.saving.method === 'measured'
                      ? `Measured ${fix.saving.ms} ms`
                      : fix.saving.method === 'upper-bound'
                        ? `Up to ${fix.saving.high} ms | upper bound`
                        : `Estimated ${fix.saving.low}-${fix.saving.high} ms`;

                return (
                  <article
                    key={fix.id}
                    className={`overflow-hidden rounded-xl border bg-white transition-colors dark:bg-slate-900 ${
                      index === 0 && !isDone
                        ? 'border-l-4 border-l-emerald-500 border-y-slate-300 border-r-slate-300 dark:border-y-slate-700 dark:border-r-slate-700'
                        : 'border-slate-300 dark:border-slate-700'
                    } ${isDone ? 'opacity-75' : ''}`}
                  >
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-controls={panelId}
                      aria-label={`${isExpanded ? 'Collapse' : 'Expand'} priority ${fix.rank}: ${fix.title}`}
                      onClick={() => toggleExpand(fix.id)}
                      className="group flex w-full cursor-pointer items-start gap-3 p-4 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:hover:bg-slate-800/60 sm:items-center"
                    >
                      <span
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold sm:mt-0 ${
                          index === 0
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {isDone ? <Check className="h-4 w-4" aria-hidden="true" /> : `P${fix.rank}`}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold leading-5 text-slate-950 dark:text-slate-100">
                            {fix.title}
                          </span>
                          <span className="rounded-md border border-slate-300 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300">
                            {fix.metricLabel}
                          </span>
                          {isDone && (
                            <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                              Done
                            </span>
                          )}
                        </span>
                        <span className="mt-1 block line-clamp-2 text-xs leading-5 text-slate-600 dark:text-slate-400">
                          {fix.why}
                        </span>
                        <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                          <span className="font-medium text-slate-700 dark:text-slate-300">{impactText}</span>
                          {fix.saving.high > 0 && (
                            <span className="text-slate-500 dark:text-slate-500">
                              {METHOD_LABELS[fix.saving.method]} impact
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="mt-1 shrink-0 text-slate-500 group-hover:text-slate-800 dark:group-hover:text-slate-200 sm:mt-0">
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        )}
                      </span>
                    </button>

                    <div id={panelId} hidden={!isExpanded}>
                      {isExpanded && (
                        <div className="space-y-4 border-t border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                          <div className="grid gap-4 lg:grid-cols-2">
                            <section className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                Solution
                              </h3>
                              <p className="text-sm leading-6 text-slate-800 dark:text-slate-200">{fix.how.summary}</p>
                              {fix.how.steps && fix.how.steps.length > 0 && (
                                <ol className="list-decimal space-y-1 pl-5 text-xs leading-5 text-slate-600 dark:text-slate-400">
                                  {fix.how.steps.map((step, i) => (
                                    <li key={i}>{step}</li>
                                  ))}
                                </ol>
                              )}
                            </section>

                            <section className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                              <div className="flex items-center justify-between gap-2">
                                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                  Evidence <span className="normal-case tracking-normal">| {fix.where.length} item{fix.where.length === 1 ? '' : 's'}</span>
                                </h3>
                                <button
                                  type="button"
                                  onClick={() => copyText(fix.where.map((w) => w.label).join('\n'), `where-${fix.id}`)}
                                  className="inline-flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-400 dark:hover:bg-slate-800"
                                >
                                  {copiedId === `where-${fix.id}` ? (
                                    <Check className="h-3 w-3" aria-hidden="true" />
                                  ) : (
                                    <Copy className="h-3 w-3" aria-hidden="true" />
                                  )}
                                  {copiedId === `where-${fix.id}` ? 'Copied' : 'Copy evidence'}
                                </button>
                              </div>
                              <div className="max-h-40 space-y-1.5 overflow-auto rounded-md bg-slate-50 p-2.5 text-xs dark:bg-slate-950">
                                {fix.where.map((item, idx) => (
                                  <div key={idx} className="break-words leading-5 text-slate-700 dark:text-slate-300">
                                    <span>{item.label}</span>
                                    {(item.url || item.selector || item.endpoint || item.fn || item.line !== undefined || item.timings) && (
                                      <dl className="mt-1 grid gap-x-2 gap-y-0.5 pl-2 font-mono text-[10px] text-slate-500 sm:grid-cols-[auto_1fr]">
                                        {item.url && <><dt>URL</dt><dd className="break-all">{item.url}</dd></>}
                                        {item.selector && <><dt>Selector</dt><dd className="break-all">{item.selector}</dd></>}
                                        {item.endpoint && <><dt>Endpoint</dt><dd className="break-all">{item.endpoint}</dd></>}
                                        {item.fn && <><dt>Function</dt><dd className="break-all">{item.fn}</dd></>}
                                        {item.line !== undefined && <><dt>Location</dt><dd>{item.line}{item.column !== undefined ? `:${item.column}` : ''}</dd></>}
                                        {item.timings && (
                                          <>
                                            <dt>Timings</dt>
                                            <dd>{Object.entries(item.timings).map(([key, value]) => `${key}: ${value}`).join(' | ')}</dd>
                                          </>
                                        )}
                                      </dl>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </section>
                          </div>

                          <section className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                Code
                              </h3>
                              <span className="text-[11px] text-slate-500">
                                {fix.how.snippet ? fix.how.snippet.lang : 'No code sample provided'}
                              </span>
                            </div>
                            {fix.how.snippet ? (
                              <pre className="max-h-64 overflow-auto rounded-md bg-slate-950 p-3 font-mono text-xs leading-5 text-slate-100">
                                <code>{fix.how.snippet.code}</code>
                              </pre>
                            ) : (
                              <p className="text-xs leading-5 text-slate-600 dark:text-slate-400">
                                This recommendation needs page-specific evidence before a code change can be suggested.
                              </p>
                            )}
                          </section>

                          <div className="flex flex-col gap-3 border-t border-slate-200 pt-3 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
                            <button
                              type="button"
                              onClick={() => copyText(formatAiPrompt(fix, false), `ai-${fix.id}`)}
                              className="inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                            >
                              {copiedId === `ai-${fix.id}` ? (
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              {copiedId === `ai-${fix.id}` ? 'Copied prompt' : 'Copy AI prompt'}
                            </button>
                            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                              <button
                                type="button"
                                onClick={() =>
                                  setMarkedDoneIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(fix.id)) next.delete(fix.id);
                                    else next.add(fix.id);
                                    return next;
                                  })
                                }
                                className="inline-flex cursor-pointer items-center gap-1.5 rounded text-slate-700 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-300 dark:hover:text-white"
                              >
                                <CheckCircle2 className={`h-3.5 w-3.5 ${isDone ? 'text-emerald-500' : ''}`} aria-hidden="true" />
                                {isDone ? 'Undo fixed' : "I've fixed this"}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 2. Console Errors & Test Failures */}
      {audit?.status === 'completed' && (
        <section aria-label="Console Errors & Test Failures" className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4">
            <h2 className="text-xl font-bold tracking-tight text-slate-950 dark:text-white">Console Errors & Test Failures</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Runtime JavaScript console errors, uncaught exceptions, and network failure diagnostics captured during page audit.
            </p>
          </div>
          <ErrorsList
            errors={errorsList}
            productName={audit.config.url}
            onOpenTraceModal={() => {}}
            onTriggerRun={() => {}}
          />
        </section>
      )}

      {/* 3. Lighthouse Audit Scores (if applicable) */}
      {audit?.status === 'completed' && (lighthouseScores.length > 0 || lighthouseHtmlPath) && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold">Lighthouse audit scores</h2>
              <p className="mt-1 text-xs text-slate-500">Standard Lighthouse category performance and quality scores (0–100 scale).</p>
            </div>
            {lighthouseHtmlPath && (
              <a
                href={lighthouseHtmlPath}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                Open full HTML report ↗
              </a>
            )}
          </div>
          {lighthouseScores.length > 0 && (
            <div className="mt-4 grid gap-3 sm:grid-cols-4">
              {lighthouseScores.map((cat) => {
                const scoreVal = cat.score != null ? Math.round(cat.score * 100) : null;
                const colorCls =
                  scoreVal == null
                    ? 'text-slate-400 border-slate-200 dark:border-slate-700'
                    : scoreVal >= 90
                      ? 'text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20'
                      : scoreVal >= 50
                        ? 'text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20'
                        : 'text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/20';
                return (
                  <div key={cat.id} className={`rounded-xl border p-4 ${colorCls}`}>
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-400">{cat.title}</p>
                    <p className="mt-2 text-3xl font-extrabold">{scoreVal != null ? scoreVal : '—'}</p>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 4. Navigation Diagnostics & Resource Footprint */}
      {audit?.status === 'completed' && monitorData && (
        <section aria-label="Navigation Diagnostics" className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <PerformanceWaterfall
            performance={monitorData.performance}
            pageReport={monitorData.browserReport}
            historicalRuns={[]}
            browserName={audit.config.profile === 'mobile' ? 'mobile-chromium' : 'chromium'}
          />
        </section>
      )}

      {/* Recent Audits */}
      <section className={`${recentOpen ? 'fixed inset-y-0 right-0 z-40 block w-[min(90vw,360px)] overflow-y-auto shadow-2xl' : 'hidden'} rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:sticky lg:top-5 lg:col-start-2 lg:row-start-1 lg:row-span-[20] lg:block lg:max-h-[calc(100vh-2.5rem)] lg:overflow-y-auto lg:shadow-sm`} aria-label="Recent audits">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-bold">Recent audits</h2>
            <span className="text-xs text-slate-500">{history.length} saved</span>
          </div>
          <button type="button" onClick={() => setRecentOpen(false)} className="rounded px-2 py-1 text-sm text-slate-500 hover:bg-slate-100 lg:hidden" aria-label="Close recent audits">Close</button>
        </div>
        <label className="mt-4 block"><span className="sr-only">Filter saved URLs</span><input value={recentQuery} onChange={(event) => setRecentQuery(event.target.value)} placeholder="Filter URLs" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" /></label>
        {history.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No Page Auditor runs yet.</p>
        ) : filteredHistory.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No matching audits.</p>
        ) : (
          <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
            {filteredHistory.slice(0, 20).map((item) => (
              <button
                type="button"
                key={item.auditId}
                onClick={() => { loadAudit(item); setRecentOpen(false); }}
                className={`block w-full rounded-lg px-2 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 ${audit?.auditId === item.auditId ? 'bg-emerald-50 ring-1 ring-emerald-200 dark:bg-emerald-950/30 dark:ring-emerald-800' : ''}`}
              >
                <span title={item.config.url} className="block line-clamp-2 break-words font-mono text-xs leading-5 text-slate-700 dark:text-slate-200">{item.config.url}</span>
                <span className="mt-1 block text-xs text-slate-500">
                  {item.status} · {item.config.profile} · {new Date(item.createdAt || Date.now()).toLocaleString()}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Diagnostic & Deep Telemetry Sections */}
      {audit?.status === 'completed' && diagnostics.length > 0 && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-bold">Resource diagnostics</h2>
              <p className="mt-1 text-xs text-slate-500">Measured response metadata only; unavailable fields are not inferred.</p>
            </div>
            <span className="text-xs text-slate-500">{diagnostics.length} resources</span>
          </div>
          <div className="mt-4 max-h-80 overflow-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b text-slate-500">
                  <th className="p-2">Resource</th>
                  <th className="p-2">Compression</th>
                  <th className="p-2">Cache</th>
                  <th className="p-2">Font</th>
                  <th className="p-2">Image bytes</th>
                </tr>
              </thead>
              <tbody>
                {diagnostics.map((item, index) => (
                  <tr key={`${item.url}-${index}`} className="border-b">
                    <td className="max-w-[20rem] truncate p-2 font-mono">{item.url}</td>
                    <td className="p-2">{item.compression?.status === 'measured' ? (item.compression.compressed ? item.compression.encoding : 'none') : '—'}</td>
                    <td className="p-2">{item.cache?.status === 'measured' ? `${item.cache.cacheControl || 'header present'}${item.cache.etag ? ' · ETag' : ''}` : '—'}</td>
                    <td className="p-2">{item.font?.status === 'measured' ? `${item.font.durationMs == null ? '—' : `${Math.round(item.font.durationMs)} ms`}` : '—'}</td>
                    <td className="p-2">{item.image?.status === 'measured' ? `${item.image.bytes ?? '—'} B` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {audit?.status === 'completed' && criticalChains.length > 0 && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h2 className="font-bold">Critical-chain candidates</h2>
            <p className="mt-1 text-xs text-slate-500">Captured initiator relationships and render-blocking heuristics; candidates are not causal savings estimates.</p>
          </div>
          <div className="mt-4 max-h-64 overflow-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b text-slate-500">
                  <th className="p-2">Resource</th>
                  <th className="p-2">Initiator</th>
                  <th className="p-2">Duration</th>
                  <th className="p-2">Heuristic</th>
                </tr>
              </thead>
              <tbody>
                {criticalChains.map((item, index) => (
                  <tr key={`${item.url}-${index}`} className="border-b">
                    <td className="max-w-[20rem] truncate p-2 font-mono">{item.url}</td>
                    <td className="max-w-[20rem] truncate p-2 font-mono">{item.initiatorUrl || '—'}</td>
                    <td className="p-2">{item.durationMs == null ? '—' : `${Math.round(item.durationMs)} ms`}</td>
                    <td className="p-2">{item.renderBlockingCandidate ? 'render-blocking candidate' : 'chain candidate'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {audit?.status === 'completed' && Object.keys(opportunities).length > 0 && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-bold">Measured resource opportunities</h2>
          <p className="mt-1 text-xs text-slate-500">Evidence-backed candidates only; counts do not represent guaranteed savings. Click a card to inspect candidates.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-5">
            {(['compression', 'caching', 'fonts', 'images', 'postLoadApi'] as const).map((kind) => (
              <button
                type="button"
                key={kind}
                onClick={() => setActiveOpportunity(activeOpportunity === kind ? null : kind)}
                className={`rounded-xl border p-3 text-left transition-colors dark:border-slate-700 ${
                  activeOpportunity === kind
                    ? 'border-sky-500 bg-sky-50/50 dark:border-sky-500 dark:bg-sky-950/20'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <p className="text-xs text-slate-500">{kind === 'postLoadApi' ? 'Post-load API' : kind[0].toUpperCase() + kind.slice(1)}</p>
                <p className="mt-1 text-xl font-bold">{opportunities[kind]?.length || 0}</p>
              </button>
            ))}
          </div>
          {activeOpportunity && Array.isArray(opportunities[activeOpportunity]) && (opportunities[activeOpportunity] as any[]).length > 0 && (
            <div className="mt-4 max-h-64 overflow-auto rounded-xl border p-3 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400 capitalize">
                {activeOpportunity === 'postLoadApi' ? 'Post-load API candidates' : `${activeOpportunity} candidates`}
              </h3>
              <table className="mt-2 w-full text-left text-xs">
                <thead>
                  <tr className="border-b text-slate-500">
                    <th className="p-2">Resource</th>
                    <th className="p-2">Evidence / Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {(opportunities[activeOpportunity] as any[]).map((item, idx) => (
                    <tr key={idx} className="border-b last:border-0">
                      <td className="max-w-[20rem] truncate p-2 font-mono">{item.url || '—'}</td>
                      <td className="p-2 text-slate-600 dark:text-slate-400">
                        {item.evidence || item.reason || (item.bytes ? `${item.bytes} bytes` : item.durationMs ? `${Math.round(item.durationMs)} ms` : 'Opportunity criteria matched')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {audit?.status === 'completed' && cpuTrace && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-bold">CPU activity trace</h2>
              <p className="mt-1 text-xs text-slate-500">{cpuTrace.source}; trace events are not source-level attribution.</p>
            </div>
            <span className="text-xs text-slate-500">{cpuTrace.status}</span>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl border p-3 dark:border-slate-700">
              <p className="text-xs text-slate-500">Trace events</p>
              <p className="mt-1 text-xl font-bold">{cpuTrace.eventCount}</p>
            </div>
            <div className="rounded-xl border p-3 dark:border-slate-700">
              <p className="text-xs text-slate-500">Measured event time</p>
              <p className="mt-1 text-xl font-bold">{Math.round(cpuTrace.totalDurationMs)} ms</p>
            </div>
            <div className="rounded-xl border p-3 dark:border-slate-700">
              <p className="text-xs text-slate-500">Long-task candidates</p>
              <p className="mt-1 text-xl font-bold">{cpuTrace.longTaskCandidates.length}</p>
            </div>
            <div className="rounded-xl border p-3 dark:border-slate-700">
              <p className="text-xs text-slate-500">Attributed activities</p>
              <p className="mt-1 text-xl font-bold">
                {cpuTrace.attributedActivityCount ?? (cpuTrace.activities || []).filter((item) => Boolean(item.functionName || item.scriptUrl || item.frameId)).length} / {(cpuTrace.activities || []).length}
              </p>
            </div>
          </div>
          {(cpuTrace.activities || []).length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-slate-500">
                Category
                <select
                  aria-label="Activity category"
                  value={cpuCategory}
                  onChange={(e) => setCpuCategory(e.target.value)}
                  className="rounded-lg border px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="all">All categories</option>
                  {Object.keys(cpuTrace.categories || {}).map((cat) => (
                    <option key={cat} value={cat}>
                      {cat} ({cpuTrace.categories[cat]})
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-1.5 text-xs text-slate-500">
                Sort by
                <select
                  aria-label="Activity sort"
                  value={cpuSort}
                  onChange={(e) => setCpuSort(e.target.value as any)}
                  className="rounded-lg border px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="inclusive">Inclusive duration</option>
                  <option value="self">Self duration</option>
                  <option value="start">Start time</option>
                </select>
              </label>
              <label className="flex items-center gap-1.5 text-xs text-slate-500">
                <input
                  type="checkbox"
                  aria-label="Attributed activities only"
                  checked={cpuAttributedOnly}
                  onChange={(e) => setCpuAttributedOnly(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700"
                />
                Attributed only
              </label>
            </div>
          )}
          {(cpuTrace.activities || []).length > 0 && (
            <div className="mt-4 max-h-56 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b text-slate-500">
                    <th className="p-2">Activity</th>
                    <th className="p-2">Start</th>
                    <th className="p-2">Inclusive</th>
                    <th className="p-2">Self</th>
                    <th className="p-2">Category</th>
                    <th className="p-2">Function</th>
                    <th className="p-2">Script URL</th>
                    <th className="p-2">Frame</th>
                  </tr>
                </thead>
                <tbody>
                  {(cpuTrace.activities || [])
                    .filter((item) => (cpuCategory === 'all' || item.category === cpuCategory) && (!cpuAttributedOnly || Boolean(item.functionName || item.scriptUrl || item.frameId)))
                    .sort((a, b) => (cpuSort === 'self' ? b.selfMs - a.selfMs : cpuSort === 'start' ? (a.timestampMs ?? 0) - (b.timestampMs ?? 0) : b.inclusiveMs - a.inclusiveMs))
                    .slice(0, 20)
                    .map((item, index) => (
                      <tr key={`${item.name}-${index}`} className="border-b">
                        <td className="p-2">{item.name}</td>
                        <td className="p-2 font-mono text-slate-400">{typeof item.timestampMs === 'number' ? `${Math.round(item.timestampMs)} ms` : '—'}</td>
                        <td className="p-2">{Math.round(item.inclusiveMs)} ms</td>
                        <td className="p-2">{Math.round(item.selfMs)} ms</td>
                        <td className="p-2">{item.category}</td>
                        <td className="max-w-[12rem] truncate p-2">{item.functionName || '—'}</td>
                        <td className="max-w-[16rem] truncate p-2 font-mono">{item.scriptUrl || '—'}</td>
                        <td className="p-2">{item.frameId || '—'}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
          {cpuTrace.longTaskCandidates.length > 0 && (
            <div className="mt-4 max-h-48 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b text-slate-500">
                    <th className="p-2">Long-task candidate</th>
                    <th className="p-2">Duration</th>
                    <th className="p-2">Category</th>
                  </tr>
                </thead>
                <tbody>
                  {cpuTrace.longTaskCandidates.map((item, index) => (
                    <tr key={`${item.name}-${index}`} className="border-b">
                      <td className="p-2">{item.name}</td>
                      <td className="p-2">{Math.round(item.durationMs)} ms</td>
                      <td className="p-2">{item.category}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {audit?.status === 'completed' && codeCoverage && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-bold">Code coverage</h2>
          <p className="mt-1 text-xs text-slate-500">Unused during this audit is not proof that code is safe to delete.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border p-3 dark:border-slate-700">
              <p className="text-xs text-slate-500">JavaScript</p>
              <p className="mt-1 text-sm">{codeCoverage.javascript.status} · {codeCoverage.javascript.usedBytes}/{codeCoverage.javascript.totalBytes} bytes used</p>
              <p className="mt-1 text-xs text-slate-500">{codeCoverage.javascript.unusedCandidates.length} unused candidates</p>
            </div>
            <div className="rounded-xl border p-3 dark:border-slate-700">
              <p className="text-xs text-slate-500">CSS</p>
              <p className="mt-1 text-sm">{codeCoverage.css.status} · {codeCoverage.css.usedBytes}/{codeCoverage.css.totalBytes} bytes used</p>
              <p className="mt-1 text-xs text-slate-500">{codeCoverage.css.unusedCandidates.length} unused candidates</p>
            </div>
          </div>
        </section>
      )}

      {audit?.status === 'completed' && guidance.length > 0 && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-bold">Actionable performance guidance</h2>
              <p className="mt-1 text-xs text-slate-500">Evidence-backed suggestions based on captured lab telemetry. Guidance is not a guaranteed causal speedup.</p>
            </div>
            <span className="text-xs text-slate-500">{guidance.length} suggestions</span>
          </div>
          <div className="mt-4 grid gap-4">
            {guidance.map((item) => (
              <div key={item.ruleId} className="rounded-xl border p-4 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{item.title}</h3>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-700 dark:bg-slate-800 dark:text-slate-300">{item.category}</span>
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{item.description}</p>
                <div className="mt-2.5 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700 dark:bg-slate-950/60 dark:text-slate-300">
                  <p className="font-semibold text-slate-900 dark:text-slate-200">Observed evidence:</p>
                  <p className="mt-0.5 font-mono text-[11px]">{item.evidence}</p>
                </div>
                <div className="mt-2 rounded-lg bg-emerald-50/50 p-2.5 text-xs text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
                  <p className="font-semibold">Recommended action:</p>
                  <p className="mt-0.5">{item.recommendation}</p>
                </div>
                {item.candidateUrls.length > 0 && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs font-semibold text-slate-500 hover:text-slate-700 dark:hover:text-slate-300">Matching resource candidates ({item.candidateUrls.length})</summary>
                    <ul className="mt-1.5 max-h-32 space-y-1 overflow-auto font-mono text-[11px] text-slate-600 dark:text-slate-400">
                      {item.candidateUrls.map((candidate, idx) => (
                        <li key={idx} className="truncate">• {candidate}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {audit?.status === 'completed' && history.filter((h) => h.auditId !== audit.auditId && h.status === 'completed').length > 0 && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold">Comparative baseline diffing & regression detection</h2>
              <p className="mt-1 text-xs text-slate-500">Compare this run against a previous completed baseline audit to detect metric deltas and resource regressions.</p>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-500">Baseline run:</label>
              <select
                aria-label="Select baseline audit"
                value={baselineAuditId}
                onChange={(e) => {
                  const id = e.target.value;
                  setBaselineAuditId(id);
                  void compareWithBaseline(id);
                }}
                className="rounded border px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">Select an audit</option>
                {history
                  .filter((h) => h.auditId !== audit.auditId && h.status === 'completed')
                  .map((h) => (
                    <option key={h.auditId} value={h.auditId}>
                      {h.config.url} ({new Date(h.createdAt || Date.now()).toLocaleTimeString()})
                    </option>
                  ))}
              </select>
            </div>
          </div>
          {comparison && (
            <div className="mt-4 space-y-4">
              <div className="flex items-center gap-3">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">Overall diff status:</span>
                <span
                  className={`rounded px-2.5 py-0.5 text-xs font-bold uppercase ${
                    comparison.overallStatus === 'improved'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      : comparison.overallStatus === 'regressed'
                        ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                        : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {comparison.overallStatus}
                </span>
                <span className="text-xs text-slate-500">
                  Delta requests: {comparison.deltaRequests >= 0 ? `+${comparison.deltaRequests}` : comparison.deltaRequests} · Delta bytes:{' '}
                  {comparison.deltaBytes >= 0 ? `+${comparison.deltaBytes}` : comparison.deltaBytes} B
                </span>
              </div>
              <div className="max-h-64 overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b text-slate-500">
                      <th className="p-2">Metric</th>
                      <th className="p-2">Baseline</th>
                      <th className="p-2">Current</th>
                      <th className="p-2">Delta</th>
                      <th className="p-2">% Change</th>
                      <th className="p-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparison.metrics.map((m) => (
                      <tr key={m.name} className="border-b last:border-0">
                        <td className="p-2 font-mono font-medium">{m.name}</td>
                        <td className="p-2 font-mono">{m.baseline == null ? '—' : `${Number(m.baseline).toFixed(1)}`}</td>
                        <td className="p-2 font-mono">{m.current == null ? '—' : `${Number(m.current).toFixed(1)}`}</td>
                        <td className="p-2 font-mono">{m.delta == null ? '—' : `${m.delta > 0 ? `+${m.delta.toFixed(1)}` : m.delta.toFixed(1)}`}</td>
                        <td className="p-2 font-mono">{m.percentChange == null ? '—' : `${m.percentChange > 0 ? `+${m.percentChange.toFixed(1)}%` : `${m.percentChange.toFixed(1)}%`}`}</td>
                        <td className="p-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              m.direction === 'improved'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : m.direction === 'regressed'
                                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {m.direction}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {audit?.status === 'completed' && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-bold">Stakeholder summary export</h2>
              <p className="mt-1 text-xs text-slate-500">Concise Markdown summary of vitals, network telemetry, opportunities, and execution timing.</p>
            </div>
            <button
              type="button"
              onClick={() => {
                const summaryText = [
                  `# Page Auditor Report: ${audit.config.url}`,
                  `Captured: ${audit.createdAt || new Date().toISOString()}`,
                  `Engine: ${audit.config.engine} | Profile: ${audit.config.profile} | Throttled: ${audit.config.throttled}`,
                  '',
                  '## Network Summary',
                  `- Total Requests: ${network.length}`,
                  `- Failed Requests: ${network.filter((n) => n.failed).length}`,
                  `- Transferred: ${(network.reduce((sum, n) => sum + (n.sizes?.encodedBytes || 0), 0) / 1024).toFixed(1)} KB`,
                  '',
                  '## Identified Opportunities',
                  `- Compression candidates: ${opportunities.compression?.length || 0}`,
                  `- Caching candidates: ${opportunities.caching?.length || 0}`,
                  `- Font candidates: ${opportunities.fonts?.length || 0}`,
                  `- Image candidates: ${opportunities.images?.length || 0}`,
                  `- Post-load API candidates: ${opportunities.postLoadApi?.length || 0}`,
                  ...(guidance.length > 0 ? ['', '## Guidance Suggestions', ...guidance.map((g) => `- **${g.title}**: ${g.recommendation}`)] : []),
                  ...(cpuTrace
                    ? [
                        '',
                        '## CPU Execution Breakdown',
                        `- Measured Trace Time: ${Math.round(cpuTrace.totalDurationMs)} ms`,
                        `- Long Tasks (>=50ms): ${cpuTrace.longTaskCandidates.length}`,
                        `- Attributed Activities: ${cpuTrace.attributedActivityCount ?? 0} / ${cpuTrace.activities?.length || 0}`
                      ]
                    : [])
                ].join('\n');
                void navigator.clipboard.writeText(summaryText);
                setCopiedSummary(true);
                setTimeout(() => setCopiedSummary(false), 2000);
              }}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200"
            >
              {copiedSummary ? 'Copied summary to clipboard!' : 'Copy Markdown summary'}
            </button>
          </div>
        </section>
      )}

      {audit?.status === 'completed' && duplicateFindings.length > 0 && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h2 className="font-bold">Duplicate and third-party requests</h2>
            <p className="mt-1 text-xs text-slate-500">Observed URL repetition and first-/third-party classification; this is not a removal or savings estimate.</p>
          </div>
          <div className="mt-4 max-h-64 overflow-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b text-slate-500">
                  <th className="p-2">URL</th>
                  <th className="p-2">Party</th>
                  <th className="p-2">Captured count</th>
                </tr>
              </thead>
              <tbody>
                {duplicateFindings.map((item, index) => (
                  <tr key={`${item.url}-${index}`} className="border-b">
                    <td className="max-w-[24rem] truncate p-2 font-mono">{item.url}</td>
                    <td className="p-2">{item.firstParty ? 'first-party' : 'third-party'}</td>
                    <td className="p-2">{item.duplicateCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
