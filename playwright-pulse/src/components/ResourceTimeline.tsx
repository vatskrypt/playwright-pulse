import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { filterMeaningfulFixFirst } from '../insights';
import { AlertTriangle, ChevronDown, Copy, Download, FileCode2, FileQuestion, Image as ImageIcon, Layers, Maximize2, Minimize2, RotateCcw, Search, Type, X, Zap, ZoomIn, ZoomOut } from 'lucide-react';
import { useModalFocusTrap } from '../utils/useModalFocusTrap';

interface ResourceEntry {
  url: string; resourceType: string; status: number | null; startOffsetMs: number; durationMs: number;
  transferSizeBytes: number | null; renderBlockingCandidate: boolean;
  decodedSizeBytes?: number | null; protocol?: string | null; priority?: string | null; initiator?: string | null;
  timing?: { queuedMs?: number | null; dnsMs?: number | null; tcpMs?: number | null; tlsMs?: number | null; waitMs?: number | null; downloadMs?: number | null } | null;
}
interface Props {
  resources: ResourceEntry[];
  loadMs: number | null;
  ttfbMs: number | null;
  fcpMs: number | null;
  lcpMs: number | null;
  domInteractiveMs: number | null;
  domContentLoadedMs?: number | null;
  firstPaintMs?: number | null;
  browserName: string;
  runTimestamp?: string | null;
}
type Kind = 'all' | 'script' | 'stylesheet' | 'font' | 'image' | 'other';

const color = (type: string) => ({ script: 'bg-amber-500', stylesheet: 'bg-sky-500', font: 'bg-purple-500', image: 'bg-emerald-500', document: 'bg-indigo-500' } as Record<string,string>)[type.toLowerCase()] || 'bg-slate-400';
const kind = (type: string): Kind => ['script','stylesheet','font','image'].includes(type.toLowerCase()) ? type.toLowerCase() as Kind : 'other';
const icon = (type: string) => type === 'script' ? <FileCode2 className="h-3.5 w-3.5" /> : type === 'stylesheet' ? <Layers className="h-3.5 w-3.5" /> : type === 'font' ? <Type className="h-3.5 w-3.5" /> : type === 'image' ? <ImageIcon className="h-3.5 w-3.5" /> : <FileQuestion className="h-3.5 w-3.5" />;
const host = (url: string) => { try { return new URL(url).hostname; } catch { return ''; } };
const name = (url: string) => url.split('/').pop()?.split('?')[0] || host(url) || url;
const fix = (type: string) => type === 'stylesheet' ? 'Inline critical CSS, split non-critical CSS with a media attribute, or preload it.' : type === 'font' ? 'Preload with crossorigin and use font-display: swap.' : 'Use defer or async when script ordering allows it.';

export const ResourceTimeline: React.FC<Props> = ({
  resources,
  loadMs,
  ttfbMs,
  fcpMs,
  lcpMs,
  domInteractiveMs,
  domContentLoadedMs,
  firstPaintMs,
  browserName,
  runTimestamp,
}) => {
  const [range, setRange] = useState<'initial'|'full'>('initial'); const [filter, setFilter] = useState<Kind>('all');
  const [query, setQuery] = useState(''); const [sort, setSort] = useState<'start'|'duration'|'size'>('start'); const [blocking, setBlocking] = useState(false); const [thirdParty, setThirdParty] = useState(false); const [slowest, setSlowest] = useState(false); const [critical, setCritical] = useState(false);
  const [afterOpen, setAfterOpen] = useState(false);
  const [detail, setDetail] = useState<ResourceEntry|null>(null);
  const [help, setHelp] = useState<string|null>(null);
  const [expanded, setExpanded] = useState(false);
  const [showFullRange, setShowFullRange] = useState(false);
  const [viewStart, setViewStart] = useState(0);
  const [viewEnd, setViewEnd] = useState<number | null>(null);
  const panRef = useRef<{ x: number; start: number; end: number } | null>(null);
  const closeExpanded = () => setExpanded(false);
  const expandedDialogRef = useModalFocusTrap({ isOpen: expanded, onClose: closeExpanded });
  const triggerRef = useRef<HTMLElement | null>(null);
  const modalHeadingId = useId();
  const modalPanelRef = useRef<HTMLElement | null>(null);

  // Trap focus inside modal & return focus to trigger on close
  useEffect(() => {
    if (!detail) return;
    const previousFocus = triggerRef.current || (document.activeElement as HTMLElement);

    // Auto-focus modal panel or first focusable element
    const timer = setTimeout(() => {
      const focusable = modalPanelRef.current?.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (focusable && focusable.length > 0) {
        focusable[0].focus();
      } else {
        modalPanelRef.current?.focus();
      }
    }, 10);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setDetail(null);
        return;
      }
      if (event.key === 'Tab' && modalPanelRef.current) {
        const focusable = Array.from(
          modalPanelRef.current.querySelectorAll<HTMLElement>(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
          )
        ).filter(el => !el.hasAttribute('disabled') && el.offsetParent !== null);

        if (focusable.length === 0) {
          event.preventDefault();
          return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (event.shiftKey) {
          if (document.activeElement === first || !modalPanelRef.current.contains(document.activeElement)) {
            event.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last || !modalPanelRef.current.contains(document.activeElement)) {
            event.preventDefault();
            first.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus?.();
    };
  }, [detail]);
  const fullEnd = Math.max(1, ...resources.map(r => r.startOffsetMs + r.durationMs));
  // Initial load boundary is strictly defined by the page load event (loadMs),
  // falling back to fullEnd if loadMs is not measured.
  const loadBoundary = loadMs !== null && loadMs > 0 ? loadMs : fullEnd;
  // axisEnd applies 10% visual padding beyond the load boundary so the load marker and
  // resources finishing near load don't clip at the right edge.
  const initialAxisMax = Math.min(fullEnd, Math.max(250, loadBoundary * 1.1));
  const selectedAxisMax = range === 'full' ? fullEnd : initialAxisMax;
  const axisResources = range === 'full' ? resources : resources.filter(resource => resource.startOffsetMs < loadBoundary);
  const fitCandidates = axisResources
    .map(resource => resource.startOffsetMs + resource.durationMs)
    .sort((a, b) => a - b);
  const percentile95End = fitCandidates.length > 0
    ? fitCandidates[Math.floor((fitCandidates.length - 1) * 0.95)]
    : selectedAxisMax;
  const fittedAxisMax = Math.min(selectedAxisMax, Math.max(250, percentile95End * 1.05));
  const axisEnd = showFullRange ? selectedAxisMax : fittedAxisMax;
  const laterRequestCount = axisResources
    .filter(resource => resource.startOffsetMs + resource.durationMs > axisEnd).length;
  const effectiveViewEnd = expanded ? Math.min(axisEnd, viewEnd ?? axisEnd) : axisEnd;
  const effectiveViewStart = expanded ? Math.min(viewStart, Math.max(0, effectiveViewEnd - 25)) : 0;
  const visibleDuration = Math.max(1, effectiveViewEnd - effectiveViewStart);
  const zoomLevel = axisEnd / visibleDuration;
  const project = (value: number) => ((value - effectiveViewStart) / visibleDuration) * 100;
  const resetZoom = () => { setViewStart(0); setViewEnd(axisEnd); };
  const setZoom = (nextZoom: number, anchor = (effectiveViewStart + effectiveViewEnd) / 2) => {
    const clampedZoom = Math.max(1, Math.min(20, nextZoom));
    const nextDuration = axisEnd / clampedZoom;
    const ratio = (anchor - effectiveViewStart) / visibleDuration;
    let start = anchor - nextDuration * ratio;
    start = Math.max(0, Math.min(axisEnd - nextDuration, start));
    setViewStart(start);
    setViewEnd(start + nextDuration);
  };
  const panBy = (deltaMs: number) => {
    const start = Math.max(0, Math.min(axisEnd - visibleDuration, effectiveViewStart + deltaMs));
    setViewStart(start);
    setViewEnd(start + visibleDuration);
  };
  useEffect(() => {
    if (!expanded) return;
    setViewStart(0);
    setViewEnd(axisEnd);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, [expanded, axisEnd]);
  const baseHost = resources.find(r => r.resourceType === 'document') ? host(resources.find(r => r.resourceType === 'document')!.url) : host(resources[0]?.url || ''); const is3p = (r:ResourceEntry) => Boolean(baseHost && host(r.url) && host(r.url) !== baseHost);
  // 1. Critical path candidates:
  // Render-blocking stylesheets and synchronous head scripts finish before FCP (or FCP + grace period).
  // If FCP is unavailable, fall back to domInteractive or loadMs.
  const renderBarrier = fcpMs ?? domInteractiveMs ?? loadMs ?? 0;
  
  // Real critical path chain: resources marked render-blocking (or CSS/sync fonts in initial load)
  // that complete before the render barrier.
  const criticalResources = resources.filter(
    (r) => r.renderBlockingCandidate && r.startOffsetMs < renderBarrier
  );

  // Critical path duration: latest end time among critical blocking resources
  const criticalPathDuration = criticalResources.length > 0
    ? Math.max(...criticalResources.map((r) => r.startOffsetMs + r.durationMs))
    : (fcpMs ?? 0);

  const criticalSet = new Set(criticalResources.map((r) => r.url));

  // Initial vs after-load classification:
  // Requests starting before the genuine load event (loadBoundary) belong to "Initial load",
  // while requests starting at or after the load event are "After load" (post-load app/API calls).
  const initial = resources.filter(r => r.startOffsetMs < loadBoundary);
  const after = resources.filter(r => r.startOffsetMs >= loadBoundary);

  // 2. "Fix first" ranking based on true critical-path rendering delay:
  // In browser rendering, synchronous/blocking resources form a chain. The critical path ends at the
  // latest completion time among all blocking resources. If a blocking resource finishes earliest or
  // concurrent with others, optimizing it only saves time up to the second-latest blocking completion.
  // The actual estimated rendering delay caused by a blocking resource on the critical path is:
  // delayImpact = criticalPathDuration - (latest completion among all OTHER blocking resources).
  // If a resource is not on the critical path boundary (delays < 0), its direct render delay is 0.
  const otherBlockerFinishes = (targetUrl: string) => {
    const others = criticalResources.filter((r) => r.url !== targetUrl);
    return others.length > 0 ? Math.max(...others.map((r) => r.startOffsetMs + r.durationMs)) : (ttfbMs || 0);
  };

  const topBlockers = filterMeaningfulFixFirst(
    [...criticalResources]
      .map((r) => {
        const finishMs = r.startOffsetMs + r.durationMs;
        const otherMax = otherBlockerFinishes(r.url);
        // estimated delay impact: how much the critical path would advance if this resource was unblocked/eliminated
        const estimatedDelayImpactMs = Math.max(0, Math.min(r.durationMs, finishMs - otherMax));
        return {
          resource: r,
          impactMs: estimatedDelayImpactMs,
          finishMs,
        };
      })
      .sort((a, b) => (b.impactMs !== a.impactMs ? b.impactMs - a.impactMs : b.finishMs - a.finishMs))
  ).slice(0, 3);

  const visible = useMemo(() => {
    let rows = (range === 'full' ? resources : initial)
      .filter(r => filter === 'all' || kind(r.resourceType) === filter)
      .filter(r => !blocking || r.renderBlockingCandidate)
      .filter(r => !thirdParty || is3p(r))
      .filter(r => !critical || criticalSet.has(r.url))
      .filter(r => !query || r.url.toLowerCase().includes(query.toLowerCase()));
    rows.sort((a,b)=>sort==='duration'?b.durationMs-a.durationMs:sort==='size'?(b.transferSizeBytes||0)-(a.transferSizeBytes||0):a.startOffsetMs-b.startOffsetMs);
    return slowest ? [...rows].sort((a,b)=>b.durationMs-a.durationMs).slice(0,10) : rows;
  }, [range, resources, initial, filter, blocking, thirdParty, critical, query, sort, slowest, criticalSet]);
  // Repeated resources support:
  // Calculate repeat counts per URL across visible items
  const repeatCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of visible) {
      counts.set(r.url, (counts.get(r.url) || 0) + 1);
    }
    return counts;
  }, [visible]);

  // If a URL is collapsed, only show the first occurrence.
  // If expandedUrl matches, all occurrences of that URL are shown.
  // By default, show distinct resources with expandable ×N button, or all if none repeated.
  const [expandedUrls, setExpandedUrls] = useState<Set<string>>(new Set());
  const toggleUrlExpand = (url: string) => {
    setExpandedUrls((prev) => {
      const next = new Set(prev);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });
  };

  const displayed = useMemo(() => {
    const seen = new Set<string>();
    const result: { resource: ResourceEntry; instanceIndex: number; totalCount: number }[] = [];
    for (const r of visible) {
      const count = repeatCounts.get(r.url) || 1;
      const isExpanded = expandedUrls.has(r.url);
      if (!seen.has(r.url)) {
        seen.add(r.url);
        result.push({ resource: r, instanceIndex: 1, totalCount: count });
      } else if (isExpanded) {
        // Find how many instances of this url have been added
        const currentCount = result.filter(item => item.resource.url === r.url).length;
        result.push({ resource: r, instanceIndex: currentCount + 1, totalCount: count });
      }
    }
    return result;
  }, [visible, repeatCounts, expandedUrls]);
  const markers = [
    { label: 'First byte', technical: 'TTFB', value: ttfbMs, c: 'border-sky-300 text-sky-200', core: false },
    { label: 'First paint', technical: 'FP', value: firstPaintMs ?? null, c: 'border-teal-300 text-teal-200', core: false },
    { label: 'First content', technical: 'FCP', value: fcpMs, c: 'border-emerald-300 text-emerald-200', core: true },
    { label: 'Interactive', technical: 'DOM Interactive', value: domInteractiveMs, c: 'border-amber-300 text-amber-200', core: false },
    ...(domContentLoadedMs !== undefined && domContentLoadedMs !== null
      ? [{ label: 'DOM ready', technical: 'DOMContentLoaded', value: domContentLoadedMs, c: 'border-orange-300 text-orange-200', core: false }]
      : []),
    { label: 'Largest content', technical: 'LCP', value: lcpMs, c: 'border-purple-300 text-purple-200', core: true },
    { label: 'Fully loaded', technical: 'load', value: loadMs, c: 'border-rose-300 text-rose-200', core: false },
  ].filter((m): m is { label: string; technical: string; value: number; c: string; core: boolean } => m.value !== null && m.value >= effectiveViewStart && m.value <= effectiveViewEnd);
  const markerLaneEnds: number[] = [];
  const markerLayout = [...markers].sort((a, b) => a.value - b.value).map(marker => {
    const position = project(marker.value);
    let lane = markerLaneEnds.findIndex(lastPosition => position - lastPosition >= 13);
    if (lane === -1) lane = markerLaneEnds.length;
    markerLaneEnds[lane] = position;
    return { ...marker, position, lane };
  });
  const targetTickCount = expanded ? 12 : 8;
  const rawStep = visibleDuration / targetTickCount;
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, rawStep)));
  const normalized = rawStep / magnitude;
  const tickStep = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude;
  const firstTick = Math.ceil(effectiveViewStart / tickStep) * tickStep;
  const ticks = Array.from({ length: Math.max(0, Math.floor((effectiveViewEnd - firstTick) / tickStep) + 1) }, (_, i) => firstTick + i * tickStep);
  const bytes = resources.reduce((s,r)=>s+(r.transferSizeBytes||0),0); const lcpCandidate = resources.filter(r=>['image','document'].includes(r.resourceType)&&lcpMs!==null).sort((a,b)=>Math.abs(a.startOffsetMs+a.durationMs-(lcpMs||0))-Math.abs(b.startOffsetMs+b.durationMs-(lcpMs||0)))[0];
  const heaviestResource = [...resources].sort((a, b) => (b.transferSizeBytes ?? -1) - (a.transferSizeBytes ?? -1))[0] ?? null;
  const slowestResource = [...resources].sort((a, b) => b.durationMs - a.durationMs)[0] ?? null;
  const burst = useMemo(() => {
    const groups = new Map<string, ResourceEntry[]>();
    resources.forEach(resource => {
      const key = `${kind(resource.resourceType)}:${Math.round(resource.startOffsetMs / 50)}:${Math.round(resource.durationMs / 50)}`;
      groups.set(key, [...(groups.get(key) ?? []), resource]);
    });
    return [...groups.values()].filter(group => group.length >= 4).sort((a, b) => b.length - a.length)[0] ?? null;
  }, [resources]);
  const verdict = burst
    ? `${burst.length} ${kind(burst[0].resourceType)} requests start around ${Math.round(burst.reduce((sum, resource) => sum + resource.startOffsetMs, 0) / burst.length)}ms and take about ${Math.round(burst.reduce((sum, resource) => sum + resource.durationMs, 0) / burst.length)}ms each. They may be queueing behind the same browser or connection limit.`
    : slowestResource
      ? `${name(slowestResource.url)} is the longest individual request at ${Math.round(slowestResource.durationMs)}ms; start there when investigating the request timeline.`
      : 'No resource timing data was captured for this run.';
  const exportHar = () => {
    // Convert relative startOffsetMs to an honest ISO timestamp based on the run's start time (or now)
    const baseEpochMs = runTimestamp ? new Date(runTimestamp).getTime() : Date.now();
    const validBaseEpochMs = Number.isFinite(baseEpochMs) ? baseEpochMs : Date.now();

    const mimeTypeFor = (type: string) => {
      switch (type.toLowerCase()) {
        case 'script': return 'application/javascript';
        case 'stylesheet': return 'text/css';
        case 'image': return 'image/png';
        case 'font': return 'font/woff2';
        case 'document': return 'text/html';
        default: return 'application/octet-stream';
      }
    };

    const pageUrl = resources.find((r) => r.resourceType === 'document')?.url || resources[0]?.url || 'https://vestmind.in/';

    const har = {
      log: {
        version: '1.2',
        creator: { name: 'Playwright Pulse', version: '2.0.0' },
        browser: { name: browserName, version: '1.0' },
        pages: [
          {
            startedDateTime: new Date(validBaseEpochMs).toISOString(),
            id: 'page_1',
            title: pageUrl,
            pageTimings: {
              onContentLoad: domInteractiveMs ?? -1,
              onLoad: loadMs ?? -1,
            },
          },
        ],
        entries: resources.map((r, idx) => {
          const startTimeMs = validBaseEpochMs + r.startOffsetMs;
          const mime = mimeTypeFor(r.resourceType);
          const bodySize = r.transferSizeBytes ?? -1;

          return {
            pageref: 'page_1',
            startedDateTime: new Date(startTimeMs).toISOString(),
            time: Math.max(0, r.durationMs),
            request: {
              method: 'GET',
              url: r.url,
              httpVersion: 'HTTP/2.0',
              cookies: [],
              headers: [],
              queryString: [],
              headersSize: -1,
              bodySize: 0,
            },
            response: {
              status: r.status !== null ? r.status : 0,
              statusText: r.status !== null ? (r.status === 200 ? 'OK' : '') : '',
              httpVersion: 'HTTP/2.0',
              cookies: [],
              headers: [
                { name: 'content-type', value: mime },
              ],
              content: {
                size: bodySize >= 0 ? bodySize : 0,
                mimeType: mime,
              },
              redirectURL: '',
              headersSize: -1,
              bodySize: bodySize,
            },
            cache: {},
            timings: {
              blocked: -1,
              dns: -1,
              connect: -1,
              send: -1,
              wait: -1,
              receive: -1,
              ssl: -1,
            },
            serverIPAddress: '',
            connection: `${idx}`,
          };
        }),
      },
    };

    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(har, null, 2)], { type: 'application/json' }));
    a.download = `playwright-pulse-${browserName}-${Date.now()}.har`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return <>
    {expanded && <button type="button" aria-label="Close expanded timeline" className="fixed inset-0 z-[89] cursor-default bg-slate-950/80 backdrop-blur-sm" onClick={closeExpanded} />}
    <section ref={expandedDialogRef} role={expanded ? 'dialog' : undefined} aria-modal={expanded ? 'true' : undefined} aria-label={expanded ? 'Expanded per-resource request timeline' : 'Per-resource request waterfall'} tabIndex={expanded ? -1 : undefined} onKeyDown={(event) => { if (!expanded) return; if (event.key === '+' || event.key === '=') { event.preventDefault(); setZoom(zoomLevel * 1.5); } if (event.key === '-') { event.preventDefault(); setZoom(zoomLevel / 1.5); } if (event.key === '0') { event.preventDefault(); resetZoom(); } if (event.key === 'ArrowLeft') { event.preventDefault(); panBy(-visibleDuration * 0.1); } if (event.key === 'ArrowRight') { event.preventDefault(); panBy(visibleDuration * 0.1); } }} className={`${expanded ? 'fixed inset-3 z-[90] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-950 p-4 shadow-2xl outline-none runner-scrollbar md:inset-6' : ''} resource-timeline space-y-3`}>
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h4 className="text-sm font-semibold text-slate-100">Per-resource request timeline</h4><p className="text-xs text-slate-300">{resources.length} requests · {(bytes / 1024).toFixed(1)} KB · {browserName}</p></div><div className="flex items-center gap-2"><div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-1 text-xs"><button onClick={()=>setRange('initial')} className={`h-9 rounded-md px-3 ${range==='initial'?'bg-emerald-500 font-bold text-slate-950':'text-slate-300'}`}>Initial load</button><button onClick={()=>setRange('full')} className={`h-9 rounded-md px-3 ${range==='full'?'bg-emerald-500 font-bold text-slate-950':'text-slate-300'}`}>Full run</button></div><button type="button" onClick={() => setExpanded(v => !v)} aria-label={expanded ? 'Exit expanded timeline' : 'Expand timeline'} className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 text-xs font-semibold text-slate-100 hover:border-emerald-500 hover:text-emerald-200">{expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}{expanded ? 'Close' : 'Expand'}</button></div></div>
    <div className="rounded-xl border border-emerald-900/80 bg-emerald-950/20 p-3"><p className="text-sm font-semibold text-emerald-100">{verdict}</p><div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-6">
      <button type="button" onClick={() => { setShowFullRange(true); setQuery(''); }} className="rounded-lg border border-slate-700 bg-slate-900 p-3 text-left hover:border-emerald-500"><span className="block text-xs text-slate-400">Page fully loaded</span><strong className="mt-1 block font-mono text-lg text-slate-100">{loadMs === null ? 'Unavailable' : `${Math.round(loadMs)}ms`}</strong></button>
      <button type="button" onClick={() => { setQuery(''); setShowFullRange(false); }} className="rounded-lg border border-slate-700 bg-slate-900 p-3 text-left hover:border-emerald-500"><span className="block text-xs text-slate-400">First content visible</span><strong className="mt-1 block font-mono text-lg text-slate-100">{fcpMs === null ? 'Unavailable' : `${Math.round(fcpMs)}ms`}</strong></button>
      <button type="button" onClick={() => lcpCandidate && setQuery(name(lcpCandidate.url))} className="rounded-lg border border-purple-700/70 bg-purple-950/30 p-3 text-left hover:border-purple-400"><span className="block text-xs text-purple-200">Largest content (LCP)</span><strong className="mt-1 block font-mono text-lg text-slate-100">{lcpMs === null ? 'Unavailable' : `${Math.round(lcpMs)}ms`}</strong><span className="block truncate text-xs text-slate-300">{lcpCandidate ? `Closest resource: ${name(lcpCandidate.url)}` : 'Element not captured'}</span></button>
      <button type="button" onClick={() => setBlocking(true)} className="rounded-lg border border-rose-800 bg-rose-950/20 p-3 text-left hover:border-rose-400"><span className="block text-xs text-rose-200">Held up rendering</span><strong className="mt-1 block font-mono text-lg text-slate-100">{criticalResources.length} files · {Math.round(criticalPathDuration)}ms</strong></button>
      <button type="button" onClick={() => heaviestResource && setQuery(name(heaviestResource.url))} className="rounded-lg border border-slate-700 bg-slate-900 p-3 text-left hover:border-emerald-500"><span className="block text-xs text-slate-400">Heaviest resource</span><strong className="mt-1 block truncate text-sm text-slate-100">{heaviestResource ? name(heaviestResource.url) : 'Unavailable'}</strong><span className="block text-xs text-slate-300">{heaviestResource?.transferSizeBytes == null ? 'Size unavailable' : `${(heaviestResource.transferSizeBytes / 1024).toFixed(1)} KB`} · {(bytes / 1024).toFixed(1)} KB total</span></button>
      <button type="button" onClick={() => slowestResource && setQuery(name(slowestResource.url))} className="rounded-lg border border-slate-700 bg-slate-900 p-3 text-left hover:border-emerald-500"><span className="block text-xs text-slate-400">Slowest resource</span><strong className="mt-1 block truncate text-sm text-slate-100">{slowestResource ? name(slowestResource.url) : 'Unavailable'}</strong><span className="block font-mono text-xs text-slate-300">{slowestResource ? `${Math.round(slowestResource.durationMs)}ms` : ''}</span></button>
    </div></div>
    <div className={`${expanded ? 'hidden' : 'grid'} gap-2 md:grid-cols-3`}>
      {topBlockers.map((item, i) => {
        const r = item.resource;
        return (
          <div key={r.url} className="rounded-xl border border-amber-800 bg-amber-950/20 p-3">
            <span className="rounded-full border border-amber-700 px-2 py-0.5 text-xs font-bold text-amber-200">
              Fix first #{i + 1}
            </span>
            <span className="ml-2 font-mono text-xs text-amber-200">
              ≈{Math.round(item.impactMs)}ms impact ({Math.round(r.durationMs)}ms duration)
            </span>
            <div title={r.url} className="mt-2 truncate text-xs font-semibold text-slate-100">
              {name(r.url)}
            </div>
            <p className="mt-1 text-xs text-slate-300">{fix(r.resourceType)}</p>
          </div>
        );
      })}
    </div>
    <div className={`${expanded ? 'hidden' : 'flex'} flex-wrap gap-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3 text-xs text-slate-200`}>
      <span>{resources.length} requests</span>
      <span>· {(bytes / 1024).toFixed(1)} KB</span>
      <span>· {criticalResources.length} render-blocking</span>
      <span>· critical path {Math.round(criticalPathDuration)}ms</span>
      <span>· {resources.filter(is3p).length} third-party</span>
    </div>
    <div className="sticky top-0 z-20 space-y-2 rounded-xl border border-slate-800 bg-slate-900/95 p-3 shadow-lg backdrop-blur"><div className="flex flex-wrap gap-2">{(['all','script','stylesheet','font','image','other'] as Kind[]).map(t=><button key={t} onClick={()=>setFilter(t)} className={`inline-flex h-9 items-center gap-1 rounded-full border px-3 text-xs font-semibold ${filter===t?'border-emerald-500 bg-emerald-950 text-emerald-200':'border-slate-700 bg-slate-800 text-slate-300'}`}>{t!=='all'&&icon(t)}{t} <span className="font-mono">{resources.filter(r=>t==='all'||kind(r.resourceType)===t).length}</span></button>)}<button onClick={()=>setBlocking(v=>!v)} className={`h-9 rounded-full border px-3 text-xs ${blocking?'border-amber-500 bg-amber-950 text-amber-200':'border-slate-700 bg-slate-800 text-slate-300'}`}>Blocking only</button><button onClick={()=>setThirdParty(v=>!v)} className={`h-9 rounded-full border px-3 text-xs ${thirdParty?'border-purple-500 bg-purple-950 text-purple-200':'border-slate-700 bg-slate-800 text-slate-300'}`}>Third-party</button><button onClick={()=>setSlowest(v=>!v)} className={`h-9 rounded-full border px-3 text-xs ${slowest?'border-rose-500 bg-rose-950 text-rose-200':'border-slate-700 bg-slate-800 text-slate-300'}`}>Slowest 10</button><button onClick={()=>setCritical(v=>!v)} className={`h-9 rounded-full border px-3 text-xs ${critical?'border-sky-500 bg-sky-950 text-sky-200':'border-slate-700 bg-slate-800 text-slate-300'}`}><Zap className="mr-1 inline h-3.5 w-3.5"/>Critical path</button></div><div className="flex flex-wrap gap-2"><label className="flex h-9 min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3"><Search className="h-4 w-4 text-slate-400"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search resource or domain" className="min-w-0 flex-1 bg-transparent text-xs text-slate-100 outline-none"/></label><select aria-label="Sort resources" value={sort} onChange={e=>setSort(e.target.value as typeof sort)} className="h-9 rounded-lg border border-slate-700 bg-slate-950 px-3 text-xs text-slate-200"><option value="start">Sort: Start</option><option value="duration">Sort: Duration</option><option value="size">Sort: Size</option></select><span title="Per-resource history was not captured for the previous run" className="inline-flex h-9 items-center rounded-lg border border-slate-700 bg-slate-800 px-3 text-xs text-slate-400">Compare previous · unavailable</span><span className={`inline-flex h-9 items-center rounded-lg border px-3 text-xs ${browserName.includes('unthrottled')?'border-emerald-700 bg-emerald-950 text-emerald-200':'border-slate-700 bg-slate-800 text-slate-300'}`}>{browserName.includes('unthrottled')?'chromium-unthrottled active':'Use global browser selector for unthrottled'}</span><button onClick={exportHar} className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 text-xs text-slate-200"><Download className="h-4 w-4"/>Export HAR</button></div></div>
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-200"><span className="font-semibold text-slate-100">Timeline range</span>{expanded && <><button type="button" aria-label="Zoom in" onClick={() => setZoom(zoomLevel * 1.5)} className="rounded-lg border border-slate-700 p-2 hover:border-emerald-500"><ZoomIn className="h-4 w-4" /></button><button type="button" aria-label="Zoom out" onClick={() => setZoom(zoomLevel / 1.5)} className="rounded-lg border border-slate-700 p-2 hover:border-emerald-500"><ZoomOut className="h-4 w-4" /></button><button type="button" onClick={resetZoom} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-2 hover:border-emerald-500"><RotateCcw className="h-4 w-4" />Reset</button><input aria-label="Visible timeline start" type="range" min="0" max={Math.max(1, axisEnd - 25)} step="1" value={effectiveViewStart} onChange={e => setViewStart(Math.min(Number(e.target.value), effectiveViewEnd - 25))} className="min-w-28 flex-1 accent-emerald-500"/><input aria-label="Visible timeline end" type="range" min="25" max={axisEnd} step="1" value={effectiveViewEnd} onChange={e => setViewEnd(Math.max(Number(e.target.value), effectiveViewStart + 25))} className="min-w-28 flex-1 accent-emerald-500"/></>}<span className="font-mono">{Math.round(effectiveViewStart)}–{Math.round(effectiveViewEnd)}ms{expanded ? ` · ${zoomLevel.toFixed(1)}×` : ''}</span><button type="button" aria-pressed={showFullRange} onClick={() => setShowFullRange(value => !value)} className={`rounded-full border px-3 py-1.5 ${showFullRange ? 'border-emerald-500 bg-emerald-950 text-emerald-200' : 'border-slate-700 bg-slate-800 text-slate-200'}`}>{showFullRange ? 'Fit main activity' : 'Show full range'}</button>{laterRequestCount > 0 && !showFullRange && <button type="button" onClick={() => setShowFullRange(true)} className="rounded-full border border-amber-600 bg-amber-950/50 px-3 py-1.5 text-amber-200">Axis break · {laterRequestCount} {laterRequestCount === 1 ? 'request finishes' : 'requests finish'} later</button>}{expanded && <span className="text-slate-400">Ctrl/⌘ + wheel · drag axis · ← → · + / − / 0</span>}</div>
    <div aria-label="Waterfall legend" className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-slate-300">{(['stylesheet','script','font','image','document'] as const).map(type => <span key={type} className="inline-flex items-center gap-1.5">{icon(type)}<i className={`h-2.5 w-5 rounded-sm ${color(type)}`} />{type === 'stylesheet' ? 'CSS' : type === 'script' ? 'JS' : type[0].toUpperCase() + type.slice(1)}</span>)}<span title="This file must finish before the browser can show the page." className="inline-flex items-center gap-1.5 text-rose-300"><AlertTriangle className="h-3.5 w-3.5"/><i className="h-2.5 w-5 rounded-sm border border-rose-400 bg-[repeating-linear-gradient(135deg,transparent,transparent_3px,rgba(251,113,133,.7)_3px,rgba(251,113,133,.7)_5px)]"/>Render blocking</span><span className="text-slate-400">Lighter phase shading appears when detailed network timings are captured.</span></div>
    <div role="grid" aria-label="Resource request waterfall grid" onWheel={expanded ? (event) => { if (!event.ctrlKey && !event.metaKey) return; event.preventDefault(); const bounds = event.currentTarget.getBoundingClientRect(); const anchor = effectiveViewStart + ((event.clientX - bounds.left) / Math.max(1, bounds.width)) * visibleDuration; setZoom(zoomLevel * (event.deltaY < 0 ? 1.25 : 0.8), anchor); } : undefined} className={`${expanded ? 'max-h-[calc(100vh-310px)]' : 'max-h-[70vh]'} overflow-auto rounded-xl border border-slate-800 runner-scrollbar`}>
      <div role="row" className="sticky top-0 z-10 grid min-w-[850px] grid-cols-[28px_220px_72px_1fr] gap-2 border-b border-slate-700 bg-slate-900 px-2 py-2 text-xs text-slate-300">
        <span role="columnheader">Type</span>
        <span role="columnheader">Name</span>
        <span role="columnheader" className="text-right">Size</span>
        <div role="columnheader" aria-label="Timing waterfall timeline" className={`relative h-16 ${expanded ? 'cursor-grab select-none' : ''} font-mono text-xs`} onPointerDown={expanded ? (event) => { event.currentTarget.setPointerCapture(event.pointerId); panRef.current = { x: event.clientX, start: effectiveViewStart, end: effectiveViewEnd }; } : undefined} onPointerMove={expanded ? (event) => { if (!panRef.current) return; const duration = panRef.current.end - panRef.current.start; const delta = ((panRef.current.x - event.clientX) / Math.max(1, event.currentTarget.clientWidth)) * duration; const start = Math.max(0, Math.min(axisEnd - duration, panRef.current.start + delta)); setViewStart(start); setViewEnd(start + duration); } : undefined} onPointerUp={expanded ? () => { panRef.current = null; } : undefined}>
          {ticks.map(t=><span key={t} className="absolute bottom-0 -translate-x-1/2" style={{left:`${project(t)}%`}}>{Math.round(t)}ms</span>)}
          {markerLayout.map(m=><span key={m.technical} title={`${m.label} (${m.technical}): ${Math.round(m.value)}ms`} className={`absolute ${m.core ? 'border-l-2 border-solid font-bold' : 'border-l border-dashed'} ${m.c}`} style={{left:`${m.position}%`, top: `${m.lane * 14}px`}}><span className={`inline-block whitespace-nowrap rounded px-1 ${m.position > 88 ? '-translate-x-full' : m.position < 12 ? '' : '-translate-x-1/2'} ${m.core ? 'bg-slate-800' : 'bg-slate-900/90'}`}>{m.label}</span></span>)}
        </div>
      </div>
      <div className="min-w-[850px] divide-y divide-slate-800">
        {displayed.map((item, i) => {
          const r = item.resource;
          const left = Math.max(0, Math.min(100, project(r.startOffsetMs)));
          const right = Math.max(0, Math.min(100, project(r.startOffsetMs + r.durationMs)));
          const width = Math.max(0.8, right - left);
          const lcp = lcpCandidate?.url === r.url;
          const repeat = item.totalCount;
          const isExpanded = expandedUrls.has(r.url);
          const phaseValues = r.timing ? [r.timing.queuedMs, r.timing.dnsMs, r.timing.tcpMs, r.timing.tlsMs, r.timing.waitMs, r.timing.downloadMs].map(value => Math.max(0, value ?? 0)) : [];
          const phaseTotal = phaseValues.reduce((sum, value) => sum + value, 0);

          const openDetail = (e: React.MouseEvent<HTMLDivElement> | React.KeyboardEvent<HTMLDivElement>) => {
            triggerRef.current = e.currentTarget;
            setDetail(r);
          };

          return (
            <div
              key={`${r.url}-${r.startOffsetMs}-${item.instanceIndex}-${i}`}
              role="row"
              aria-label={`${name(r.url)}, ${r.resourceType}, ${r.transferSizeBytes == null ? 'size unavailable' : `${(r.transferSizeBytes / 1024).toFixed(1)} KB`}, started at ${Math.round(r.startOffsetMs)} ms, took ${Math.round(r.durationMs)} ms${r.renderBlockingCandidate ? ', render-blocking' : ''}`}
              data-waterfall-row
              tabIndex={0}
              onClick={openDetail}
              onKeyDown={(e) => {
                // If Enter was pressed on a nested button, don't trigger row detail
                if (e.target !== e.currentTarget && (e.target as HTMLElement).tagName === 'BUTTON') {
                  return;
                }
                if (e.key === 'Enter') openDetail(e);
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-waterfall-row]'));
                  rows[(rows.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]?.focus();
                }
              }}
              className={`grid min-h-8 cursor-pointer grid-cols-[28px_220px_72px_1fr] items-center gap-2 px-2 text-xs hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400 ${
                lcp ? 'border-l-2 border-purple-400 bg-purple-950/20' : ''
              } ${item.instanceIndex > 1 ? 'bg-slate-900/40 pl-4' : ''}`}
            >
              <span role="gridcell">{icon(r.resourceType)}</span>
              <div role="gridcell" className="relative flex min-w-0 items-center gap-1">
                <span title={`${r.url}\n${host(r.url)}`} className="truncate text-slate-200">
                  {name(r.url)}
                  {item.instanceIndex > 1 ? ` (#${item.instanceIndex})` : ''}
                </span>
                {repeat > 1 && item.instanceIndex === 1 && (
                  <button
                    type="button"
                    title={isExpanded ? 'Collapse repeated calls' : `Show all ${repeat} repeated calls`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleUrlExpand(r.url);
                    }}
                    className={`rounded-full border px-1.5 py-0.2 text-[10px] font-semibold transition-colors ${
                      isExpanded
                        ? 'border-emerald-600 bg-emerald-950/70 text-emerald-200 hover:bg-emerald-900'
                        : 'border-slate-600 bg-slate-800 text-slate-300 hover:border-slate-500 hover:text-white'
                    }`}
                  >
                    ×{repeat} {isExpanded ? '▲' : '▼'}
                  </button>
                )}
                {lcp && <span className="rounded-full border border-purple-700 px-1 text-xs text-purple-200">LCP</span>}
                {is3p(r) && <span className="rounded-full border border-slate-600 px-1 text-xs">3P</span>}
                {r.renderBlockingCandidate && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setHelp(help === r.url ? null : r.url);
                    }}
                    title="This file must finish before the browser can show the page."
                    className="inline-flex items-center gap-1 rounded-full border border-rose-500 bg-rose-950/70 px-1.5 text-xs text-rose-200"
                  >
                    <AlertTriangle className="h-3 w-3"/>Blocking
                  </button>
                )}
                {help === r.url && (
                  <div className="absolute left-0 top-full z-30 mt-1 w-72 rounded-xl border border-slate-700 bg-slate-900 p-3 shadow-xl">
                    <strong>Suggested fix</strong>
                    <p className="mt-1 text-slate-300">{fix(r.resourceType)}</p>
                  </div>
                )}
              </div>
              <span role="gridcell" className="text-right font-mono text-slate-300">
                {r.transferSizeBytes === null ? '—' : r.transferSizeBytes >= 1024 ? `${(r.transferSizeBytes / 1024).toFixed(1)} KB` : `${r.transferSizeBytes} B`}
              </span>
              <div
                role="gridcell"
                title={`${r.url}\nType ${r.resourceType} · Status ${r.status ?? 'unavailable'} · Protocol ${r.protocol ?? 'not captured'} · Priority ${r.priority ?? 'not captured'}\nInitiator ${r.initiator ?? 'not captured'}\nStart ${r.startOffsetMs}ms · End ${r.startOffsetMs + r.durationMs}ms · Duration ${r.durationMs}ms\nTransfer ${r.transferSizeBytes ?? 'unavailable'} bytes · Decoded ${r.decodedSizeBytes ?? 'not captured'}\n${phaseTotal > 0 ? `Queued ${phaseValues[0]}ms · Connect ${phaseValues[1] + phaseValues[2] + phaseValues[3]}ms · Waiting ${phaseValues[4]}ms · Download ${phaseValues[5]}ms` : 'Phase breakdown not captured'}${r.renderBlockingCandidate ? '\nFlagged because it may block rendering.' : ''}${lcp ? '\nClosest captured resource to LCP.' : ''}`}
                className="relative h-5 rounded bg-slate-950"
              >
                {ticks.map((t) => (
                  <i key={t} className="absolute inset-y-0 border-l border-slate-700/40" style={{ left: `${project(t)}%` }} />
                ))}
                {markerLayout.map((m) => (
                  <i key={m.technical} className={`absolute inset-y-0 ${m.core ? 'border-l-2 border-solid opacity-90' : 'border-l border-dashed opacity-75'} ${m.c.split(' ')[0]}`} style={{ left: `${m.position}%` }} />
                ))}
                {r.startOffsetMs >= effectiveViewEnd ? (
                  <button type="button" onClick={(event) => { event.stopPropagation(); setShowFullRange(true); }} className="absolute right-2 top-0 font-mono text-xs font-semibold text-amber-300 hover:text-amber-200">Later · starts {Math.round(r.startOffsetMs)}ms →</button>
                ) : <>
                  <span className={`absolute top-1 flex h-3 overflow-hidden rounded ${phaseTotal > 0 ? '' : color(r.resourceType)}`} style={{ left: `${left}%`, width: `${width}%`, backgroundImage: r.renderBlockingCandidate ? 'repeating-linear-gradient(135deg, transparent, transparent 4px, rgba(255,255,255,.45) 4px, rgba(255,255,255,.45) 6px)' : undefined }}>
                    {phaseTotal > 0 && <><i className="bg-slate-500" style={{width:`${phaseValues[0] / phaseTotal * 100}%`}}/><i className="bg-cyan-600" style={{width:`${(phaseValues[1] + phaseValues[2] + phaseValues[3]) / phaseTotal * 100}%`}}/><i className="bg-sky-300" style={{width:`${phaseValues[4] / phaseTotal * 100}%`}}/><i className="bg-sky-600" style={{width:`${phaseValues[5] / phaseTotal * 100}%`}}/></>}
                  </span>
                  <span className="absolute top-0 whitespace-nowrap font-mono text-xs text-slate-200" style={{ left: `min(calc(${left + width}% + 4px), calc(100% - 58px))` }}>
                    starts {Math.round(r.startOffsetMs)}ms · {Math.round(r.durationMs)}ms
                  </span>
                </>}
              </div>
            </div>
          );
        })}
      </div></div>
    <div className="flex justify-between text-xs text-slate-300"><span>{displayed.length} of {resources.length} shown</span><span className="font-mono">{Math.round(effectiveViewStart)}–{Math.round(effectiveViewEnd)}ms</span></div>{range==='initial'&&after.length>0&&<div className="rounded-xl border border-slate-800"><button onClick={()=>setAfterOpen(v=>!v)} className="flex w-full items-center justify-between p-3 text-sm font-semibold text-slate-200">After load (app/API calls) · {after.length}<ChevronDown className={`h-4 w-4 ${afterOpen?'rotate-180':''}`}/></button>{afterOpen&&<div className="max-h-48 overflow-y-auto border-t border-slate-800 p-2 runner-scrollbar">{after.map((r, afterIdx)=><button key={`${r.url}-${r.startOffsetMs}-${afterIdx}`} onClick={()=>{setRange('full');setQuery(name(r.url))}} className="flex w-full justify-between gap-3 rounded px-2 py-1.5 text-xs hover:bg-slate-800"><span className="truncate">{name(r.url)}</span><span className="shrink-0 font-mono text-slate-400">{Math.round(r.startOffsetMs)}ms · {Math.round(r.durationMs)}ms</span></button>)}</div>}</div>}
    {detail && (
      <div
        className="fixed inset-0 z-[90] flex justify-end bg-slate-950/60 backdrop-blur-xs"
        onMouseDown={(e) => e.target === e.currentTarget && setDetail(null)}
      >
        <aside
          ref={modalPanelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={modalHeadingId}
          tabIndex={-1}
          className="h-full w-full max-w-md overflow-y-auto border-l border-slate-700 bg-slate-900 p-6 text-slate-100 runner-scrollbar outline-none shadow-2xl"
        >
          <div className="flex justify-between items-start gap-3">
            <div>
              <h4 id={modalHeadingId} className="font-bold text-slate-100">
                Resource details
              </h4>
              <p className="mt-1 break-all font-mono text-xs text-emerald-300">
                {detail.url}
              </p>
            </div>
            <button
              aria-label="Close resource details"
              onClick={() => setDetail(null)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <dl className="mt-6 grid grid-cols-[120px_1fr] gap-3 text-xs">
            <dt className="text-slate-400">Type</dt>
            <dd>{detail.resourceType}</dd>
            <dt className="text-slate-400">Domain</dt>
            <dd>{host(detail.url)}</dd>
            <dt className="text-slate-400">Status</dt>
            <dd>{detail.status ?? 'Unavailable'}</dd>
            <dt className="text-slate-400">Transfer size</dt>
            <dd>
              {detail.transferSizeBytes === null
                ? 'Unavailable'
                : `${detail.transferSizeBytes} bytes`}
            </dd>
            <dt className="text-slate-400">Start / end</dt>
            <dd>
              {detail.startOffsetMs}ms / {(detail.startOffsetMs + detail.durationMs).toFixed(2)}ms
            </dd>
            <dt className="text-slate-400">Duration</dt>
            <dd>{detail.durationMs}ms</dd>
            <dt className="text-slate-400">Protocol / priority</dt><dd>{detail.protocol ?? 'Not captured'} / {detail.priority ?? 'Not captured'}</dd>
            <dt className="text-slate-400">Initiator</dt><dd>{detail.initiator ?? 'Not captured'}</dd>
            <dt className="text-slate-400">Decoded size</dt><dd>{detail.decodedSizeBytes == null ? 'Not captured' : `${detail.decodedSizeBytes} bytes`}</dd>
            <dt className="text-slate-400">Request phases</dt><dd>{detail.timing ? JSON.stringify(detail.timing) : 'Not captured in this run'}</dd>
          </dl>
          <button
            onClick={() => navigator.clipboard.writeText(JSON.stringify(detail, null, 2))}
            className="mt-6 inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-500 px-4 font-bold text-slate-950 hover:bg-emerald-400 transition-colors"
          >
            <Copy className="h-4 w-4" />
            Copy as JSON
          </button>
        </aside>
      </div>
    )}
  </section></>;
};
