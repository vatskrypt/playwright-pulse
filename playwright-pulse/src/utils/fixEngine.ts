import { MonitorBrowser, MonitorBrowserPageReport } from '../types/monitor';
import { Insight } from '../insights/types';
import { formatMsValue, formatWeightValue, PROFILE_LABELS } from './overviewRanking';

export type FixWhereItem = {
  kind: string;
  label: string;
  url?: string;
  selector?: string;
  line?: number;
  column?: number;
  fn?: string;
  endpoint?: string;
  timings?: Record<string, number>;
};

export type FixAiPromptPayload = {
  pageUrl: string;
  profile: string;
  metric: string;
  value: number;
  budget: number;
  culprits: string[];
  attribution?: string;
  instructions: string;
};

export type RelatedFinding = {
  id: string;
  title: string;
  metricLabel: string;
  evidence: string[];
};

export type Fix = {
  id: string;
  rank: number;
  title: string;
  metric: 'INP' | 'LCP' | 'FCP' | 'TTFB' | 'CLS' | 'TBT';
  metricLabel: string;
  category:
    | 'interaction'
    | 'render-blocking'
    | 'server'
    | 'network'
    | 'payload'
    | 'layout-shift'
    | 'dom'
    | 'fonts';
  primaryCulprit: string;
  where: FixWhereItem[];
  why: string;
  how: {
    summary: string;
    snippet?: { lang: string; code: string };
    steps?: string[];
  };
  saving: {
    ms: number;
    low: number;
    high: number;
    method: 'measured' | 'upper-bound' | 'estimate';
  };
  effort: 'low' | 'medium' | 'high';
  group?: string;
  dedupKey?: string;
  relatedFindings?: RelatedFinding[];
  aiPromptPayload: FixAiPromptPayload;
  evidenceRef?: string;
  status: 'open' | 'marked-done' | 'verified';
  verifiedSavingMs?: number;
  incomplete?: boolean;
  symptomOnly?: boolean;
};

export type FixSavingMethod = Fix['saving']['method'];

export const BANNED_STRINGS = [
  'increases main-thread or network wait time',
  'reduce blocking work and defer non-critical resources',
  'inspect this item in the evidence table below',
  'optimize your css',
  'todo',
  'placeholder',
];

export function validateFixCompleteness(fix: Fix): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!fix.where || fix.where.length === 0) {
    reasons.push('where is empty');
  } else {
    for (const item of fix.where) {
      if (!item.label || !item.label.trim()) {
        reasons.push('where item has empty label');
      } else if (item.label.includes('...') || item.label.includes('…')) {
        reasons.push(`where item contains ellipsis: ${item.label}`);
      }
    }
  }

  if (!fix.why || !fix.why.trim()) {
    reasons.push('why is empty');
  } else if (BANNED_STRINGS.some((p) => fix.why.toLowerCase().includes(p))) {
    reasons.push('why contains banned placeholder text');
  }

  if (!fix.how?.summary || !fix.how.summary.trim()) {
    reasons.push('how.summary is empty');
  } else if (BANNED_STRINGS.some((p) => fix.how.summary.toLowerCase().includes(p))) {
    reasons.push('how.summary contains banned placeholder text');
  }

  if (!fix.aiPromptPayload?.instructions || !fix.aiPromptPayload.pageUrl) {
    reasons.push('aiPromptPayload is incomplete');
  }

  return { valid: reasons.length === 0, reasons };
}

function redactUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    u.search = '';
    return u.toString();
  } catch {
    return rawUrl.split('?')[0];
  }
}

export function formatAiPrompt(fix: Fix, isAuthenticatedPage: boolean): string {
  const p = fix.aiPromptPayload;
  const pageUrl = isAuthenticatedPage ? redactUrl(p.pageUrl) : p.pageUrl;
  const culprits = p.culprits.map((c) => (isAuthenticatedPage ? redactUrl(c) : c));

  const lines = [
    `Page URL: ${pageUrl}`,
    `Profile: ${p.profile}`,
    `Target metric: ${p.metric} (${p.value} ms, budget ${p.budget} ms)`,
    `Issue: ${fix.title} (${fix.metricLabel})`,
    '',
    'Culprits:',
    ...culprits.map((c) => `- ${c}`),
  ];

  if (p.attribution) {
    lines.push('', `Attribution: ${p.attribution}`);
  }

  lines.push('', `Why: ${fix.why}`, '', `Fix instructions: ${p.instructions}`);

  if (fix.how.snippet) {
    lines.push('', `Reference snippet (${fix.how.snippet.lang}):`, fix.how.snippet.code);
  }

  if (isAuthenticatedPage) {
    lines.push('', 'Contains no auth data.');
  }

  lines.push('', 'Suggest a minimal patch and explain how to verify it.');

  const joined = lines.join('\n');
  return joined.length > 6000 ? joined.slice(0, 5980) + '\n[truncated to 6 KB]' : joined;
}

const METRIC_TIER_ORDER: Record<Fix['metric'], (br: MonitorBrowserPageReport | undefined) => number> = {
  INP: (br) => {
    const v = br?.vitals.inp?.status === 'measured' ? br.vitals.inp.median : null;
    if (v === null) return 2;
    return v > 500 ? 0 : v > 200 ? 1 : 2;
  },
  LCP: (br) => {
    const v = br?.vitals.lcp?.status === 'measured' ? br.vitals.lcp.median : null;
    if (v === null) return 2;
    return v > 4000 ? 0 : v > 2500 ? 1 : 2;
  },
  CLS: (br) => {
    const v = br?.vitals.cls?.status === 'measured' ? br.vitals.cls.median : null;
    if (v === null) return 2;
    return v > 0.25 ? 0 : v > 0.1 ? 1 : 2;
  },
  TTFB: (br) => {
    const v = br?.vitals.ttfb?.status === 'measured' ? br.vitals.ttfb.median : null;
    if (v === null) return 2;
    return v > 1800 ? 0 : v > 800 ? 1 : 2;
  },
  FCP: (br) => {
    const v = br?.vitals.fcp?.status === 'measured' ? br.vitals.fcp.median : null;
    if (v === null) return 2;
    return v > 3000 ? 0 : v > 1800 ? 1 : 2;
  },
  TBT: () => 1,
};

const EFFORT_ORDER: Record<Fix['effort'], number> = {
  low: 0,
  medium: 1,
  high: 2,
};

function capSaving(ms: number, metricCapMs: number | null): number {
  if (metricCapMs === null || metricCapMs <= 0) return Math.max(0, Math.round(ms));
  return Math.max(0, Math.min(Math.round(ms), Math.round(metricCapMs)));
}

function inferMetricFromInsight(ins: Insight): Fix['metric'] {
  const hay = `${ins.id} ${ins.title} ${ins.section}`.toLowerCase();
  if (hay.includes('inp') || ins.section === 'loaf') return 'INP';
  if (hay.includes('cls') || hay.includes('layout shift')) return 'CLS';
  if (hay.includes('ttfb') || hay.includes('server wait') || ins.section === 'navigation') return 'TTFB';
  if (hay.includes('fcp') || hay.includes('first paint')) return 'FCP';
  return 'LCP';
}

export function buildFixesForPage(
  pageUrl: string,
  browserName: MonitorBrowser,
  browserReport: MonitorBrowserPageReport | undefined,
  insights: Insight[],
  markedDoneIds: Set<string>
): {
  hasRun: boolean;
  top5: Fix[];
  more: Fix[];
  totalEstimatedSavingMs: number | null;
} {
  if (!browserReport || browserReport.runCount === 0) {
    return {
      hasRun: false,
      top5: [],
      more: [],
      totalEstimatedSavingMs: null,
    };
  }

  const profileLabel = PROFILE_LABELS[browserName] ?? browserName;
  const rawFixes: Fix[] = [];

  const inp = browserReport.vitals.inp?.status === 'measured' ? browserReport.vitals.inp.median : null;
  const lcp = browserReport.vitals.lcp?.status === 'measured' ? browserReport.vitals.lcp.median : null;
  const fcp = browserReport.vitals.fcp?.status === 'measured' ? browserReport.vitals.fcp.median : null;
  const ttfb = browserReport.vitals.ttfb?.status === 'measured' ? browserReport.vitals.ttfb.median : null;
  const cls = browserReport.vitals.cls?.status === 'measured' ? browserReport.vitals.cls.median : null;
  const navTotal = browserReport.navigation.total?.status === 'measured' ? browserReport.navigation.total.median : null;

  const loafEntries = browserReport.footprint.mainThreadDiagnostics?.loafFrames ?? [];
  const worstLoaf = loafEntries[0];
  const worstScript = worstLoaf?.scripts?.[0];

  // 1a. inp-over-budget
  if (inp !== null && inp > 200) {
    const interactionName = 'User interaction';
    const interactionTarget = 'interactive control';
    const interactionType = 'click';
    const scriptUrl =
      worstScript?.sourceUrl ||
      'Culprit file: not identified because the browser reported no script source';
    const scriptFn = worstScript?.sourceFunctionName || 'anonymous callback';
    const blockingMs = Math.round(worstLoaf?.blockingDuration ?? Math.max(0, inp - 50));
    const budgetMs = 200;
    const est = capSaving(inp - budgetMs, inp);

    const where: FixWhereItem[] =
      worstLoaf && (worstLoaf.scripts?.length ?? 0) > 0
        ? worstLoaf.scripts!.map((s) => ({
            kind: 'script',
            label: `${s.sourceUrl || 'Culprit file: not identified because the browser reported no script source'} · fn: ${s.sourceFunctionName || 'anonymous'} · invoker: ${s.invoker || 'unknown'} · ${Math.round(s.duration)} ms`,
            url: s.sourceUrl || undefined,
            fn: s.sourceFunctionName || undefined,
            timings: { durationMs: Math.round(s.duration) },
          }))
        : [
            {
              kind: 'script',
              label: `Culprit file: not identified because the browser reported no script source (INP ${Math.round(inp)} ms on ${profileLabel})`,
              timings: { inpMs: Math.round(inp) },
            },
          ];

    rawFixes.push({
      id: 'inp-over-budget',
      rank: 0,
      title: `Tapping a button freezes the page for ${Math.round(inp)} ms`,
      metric: 'INP',
      metricLabel: `INP ${Math.round(inp)} ms${worstLoaf ? ` · LoAF ${Math.round(worstLoaf.duration)} ms` : ''}`,
      category: 'interaction',
      primaryCulprit: worstScript?.sourceUrl || 'Unattributed main-thread handler',
      where,
      why: `The browser cannot draw the next frame while ${scriptFn} in ${scriptUrl} runs for ${blockingMs} ms.`,
      how: {
        summary: `Break ${scriptFn} into smaller chunks so the browser can paint between them.`,
        steps: [
          `Split work in ${scriptFn} into smaller chunks.`,
          `Yield to the browser between chunks in ${scriptUrl}.`,
          'Load only the active locale or visible data first.',
        ],
        snippet: {
          lang: 'js',
          code: `// Example, adapt to your code\nfor (const chunk of chunks) {\n  handleChunk(chunk);\n  await scheduler.yield?.();\n}`,
        },
      },
      saving: {
        ms: est,
        low: Math.round(est * 0.7),
        high: capSaving(est * 1.1, inp),
        method: worstLoaf ? 'upper-bound' : 'estimate',
      },
      effort: 'medium',
      group: 'inp-main-thread',
      dedupKey: `INP:main-thread:${worstScript?.sourceUrl || 'unattributed'}`,
      aiPromptPayload: {
        pageUrl,
        profile: profileLabel,
        metric: 'INP',
        value: Math.round(inp),
        budget: budgetMs,
        culprits: where.map((w) => w.label),
        attribution: worstLoaf
          ? `blockingDuration=${blockingMs}ms, duration=${Math.round(worstLoaf.duration)}ms`
          : 'No LoAF script attribution recorded',
        instructions: `Split work in ${scriptFn} (${scriptUrl}) using scheduler.yield() and defer non-visual updates.`,
      },
      evidenceRef: 'loaf',
      status: markedDoneIds.has('inp-over-budget') ? 'marked-done' : 'open',
    });
  }

  // 1b. forced-layout-loaf
  const forcedLayoutMs = Math.round(worstScript?.forcedStyleAndLayoutDuration ?? 0);
  if (inp !== null && worstLoaf && forcedLayoutMs > 20) {
    const scriptUrl =
      worstScript?.sourceUrl ||
      'Culprit file: not identified because the browser reported no script source';
    const scriptFn = worstScript?.sourceFunctionName || 'anonymous callback';
    const est = capSaving(forcedLayoutMs, inp);
    const where: FixWhereItem[] = [
      {
        kind: 'script',
        label: `${scriptUrl} · fn: ${scriptFn} · forced layout ${forcedLayoutMs} ms`,
        url: worstScript?.sourceUrl || undefined,
        fn: scriptFn,
        timings: { forcedLayoutMs },
      },
    ];

    rawFixes.push({
      id: 'forced-layout-loaf',
      rank: 0,
      title: 'Tapping a button forces the page to re-measure its layout',
      metric: 'INP',
      metricLabel: `Forced layout ${forcedLayoutMs} ms`,
      category: 'interaction',
      primaryCulprit: worstScript?.sourceUrl || scriptFn,
      where,
      why: `The browser had to recalculate element sizes for ${forcedLayoutMs} ms inside ${scriptFn} before it could paint.`,
      how: {
        summary: `Read element sizes before changing styles in ${scriptFn}.`,
        steps: [
          `Group all size reads before style writes in ${scriptFn}.`,
          `Apply style writes inside requestAnimationFrame in ${scriptUrl}.`,
          'Re-run and confirm layout time drops below 20 ms.',
        ],
        snippet: {
          lang: 'js',
          code: `// Example, adapt to your code\nconst heights = rows.map(r => r.offsetHeight);\nrequestAnimationFrame(() => {\n  rows.forEach((r, i) => { r.style.height = \`\${heights[i] + 8}px\`; });\n});`,
        },
      },
      saving: {
        ms: est,
        low: Math.round(est * 0.6),
        high: est,
        method: 'upper-bound',
      },
      effort: 'low',
      group: 'inp-main-thread',
      dedupKey: `INP:main-thread:${worstScript?.sourceUrl || 'unattributed'}`,
      aiPromptPayload: {
        pageUrl,
        profile: profileLabel,
        metric: 'INP',
        value: Math.round(inp),
        budget: 200,
        culprits: where.map((w) => w.label),
        attribution: `forcedStyleAndLayoutDuration=${forcedLayoutMs}ms`,
        instructions: `Batch DOM reads before writes in ${scriptFn} (${scriptUrl}).`,
      },
      evidenceRef: 'loaf',
      status: markedDoneIds.has('forced-layout-loaf') ? 'marked-done' : 'open',
    });
  }

  // 1c. unattributed-loaf
  const unattributedFrames = loafEntries.filter(
    (f) => f.duration > 50 && (!f.scripts || f.scripts.every((s) => !s.sourceUrl))
  );
  if (inp !== null && unattributedFrames.length > 0) {
    const count = unattributedFrames.length;
    const totalMs = Math.round(unattributedFrames.reduce((s, f) => s + f.duration, 0));
    const diagnostics = browserReport.footprint.mainThreadDiagnostics;
    const layoutMs = diagnostics?.styleLayoutMs;
    const scriptMs = diagnostics?.scriptEvaluationMs;
    const workSummary = layoutMs != null && scriptMs != null
      ? ` The captured run reported ${Math.round(layoutMs)} ms of style/layout work and ${Math.round(scriptMs)} ms of script evaluation overall; these totals do not identify the work inside these particular frames.`
      : '';
    const where: FixWhereItem[] = unattributedFrames.map((f, idx) => ({
      kind: 'frame',
      label: `Frame #${idx + 1}: starts ${Math.round(f.startTime)} ms after navigation; lasts ${Math.round(f.duration)} ms (${Math.round(f.blockingDuration)} ms blocking). Chrome did not attribute a source file.`,
      timings: { startMs: Math.round(f.startTime), durationMs: Math.round(f.duration), blockingMs: Math.round(f.blockingDuration) },
    }));

    rawFixes.push({
      id: 'unattributed-loaf',
      rank: 0,
      title: `${count} long ${count === 1 ? 'frame lacks' : 'frames lack'} source attribution`,
      metric: 'INP',
      metricLabel: `${count} unattributed frames · ${totalMs} ms`,
      category: 'interaction',
      primaryCulprit: `${count} unattributed long frames`,
      where,
      why: `${count} captured frames exceeded 50 ms (${totalMs} ms combined). Chrome supplied no script source for these frames; they could involve layout, paint, browser work, or an unattributed callback.${workSummary} Frame durations are not equivalent to INP or savings and may overlap other measurements.`,
      how: {
        summary: 'Record a Chrome performance trace for the same page and profile, then inspect these frame start times to identify the actual work.',
        steps: [
          'Match each frame start time to the Performance trace main-thread track and inspect scripting, style, layout, paint, and garbage collection.',
          'Compare frames with named script attribution and inspect their call stacks if the work repeats.',
          'Change the measured cause, then rerun the same profile to verify the frame and input delay improved.',
        ],
      },
      saving: {
        ms: 0,
        low: 0,
        high: 0,
        method: 'estimate',
      },
      symptomOnly: true,
      effort: 'medium',
      group: 'inp-main-thread',
      dedupKey: `INP:main-thread:unattributed`,
      aiPromptPayload: {
        pageUrl,
        profile: profileLabel,
        metric: 'INP',
        value: Math.round(inp),
        budget: 200,
        culprits: where.map((w) => w.label),
        instructions: 'Trace the long frames at their recorded start times and distinguish rendering from script work before suggesting a fix.',
      },
      evidenceRef: 'loaf',
      status: markedDoneIds.has('unattributed-loaf') ? 'marked-done' : 'open',
    });
  }

  // 2. render-blocking-css (all URLs listed, never truncated)
  const blockingCss = (browserReport.footprint.resourceWaterfall ?? []).filter(
    (r) => r.resourceType === 'stylesheet' && r.renderBlockingCandidate
  );
  if (blockingCss.length > 0 && (fcp !== null || lcp !== null)) {
    const cap = fcp ?? lcp;
    const count = blockingCss.length;
    const blockedUntilMs = Math.round(Math.max(...blockingCss.map((r) => r.durationMs)));
    const where: FixWhereItem[] = blockingCss.map((r) => ({
      kind: 'stylesheet',
      label: `${r.url} (${Math.round(r.durationMs)} ms, HTTP ${r.status})`,
      url: r.url,
      timings: { durationMs: Math.round(r.durationMs) },
    }));
    const nonCriticalUrls = blockingCss.slice(1).map((r) => r.url).join(', ') || blockingCss[0].url;
    const est = capSaving(blockedUntilMs, cap);

    rawFixes.push({
      id: 'render-blocking-css',
      rank: 0,
      title: `${count} ${count === 1 ? 'stylesheet blocks' : 'stylesheets block'} the first paint`,
      metric: fcp !== null ? 'FCP' : 'LCP',
      metricLabel: `${fcp !== null ? 'FCP' : 'LCP'} ${formatMsValue(cap)}`,
      category: 'render-blocking',
      primaryCulprit: blockingCss[0].url,
      where,
      why: `The browser waited ${blockedUntilMs} ms to draw anything while ${count} stylesheets downloaded and parsed.`,
      how: {
        summary: `Merge critical stylesheets and defer ${blockingCss[0].url}.`,
        steps: [
          'Merge first-paint stylesheets into one minified file.',
          `Load ${blockingCss[0].url} without blocking first paint.`,
          'Re-run and confirm the blocking count drops.',
        ],
        snippet: {
          lang: 'html',
          code: `<!-- Example, adapt to your code -->\n<link rel="preload" href="${blockingCss[0].url}" as="style" onload="this.onload=null;this.rel='stylesheet'">\n<noscript><link rel="stylesheet" href="${blockingCss[0].url}"></noscript>`,
        },
      },
      saving: {
        ms: est,
        low: Math.round(est * 0.65),
        high: est,
        method: 'upper-bound',
      },
      effort: 'low',
      group: 'blocking-css',
      dedupKey: `CSS:blocking:${pageUrl}`,
      aiPromptPayload: {
        pageUrl,
        profile: profileLabel,
        metric: fcp !== null ? 'FCP' : 'LCP',
        value: Math.round(cap ?? 0),
        budget: fcp !== null ? 1800 : 2500,
        culprits: where.map((w) => w.label),
        instructions: `Bundle critical CSS and defer non-critical stylesheets (${nonCriticalUrls}).`,
      },
      evidenceRef: 'waterfall',
      status: markedDoneIds.has('render-blocking-css') ? 'marked-done' : 'open',
    });
  }

  // 3. slow-server-response
  const nav = browserReport.navigation;
  const serverWaitMs = nav.serverWait?.status === 'measured' ? nav.serverWait.median : null;
  if (ttfb !== null && (ttfb > 800 || (serverWaitMs !== null && serverWaitMs > 300))) {
    const waitMs = Math.round(serverWaitMs ?? ttfb);
    const endpoint = pageUrl;
    const est = capSaving(waitMs * 0.7, ttfb);
    const where: FixWhereItem[] = [
      {
        kind: 'server',
        label: `GET ${endpoint} · wait ${waitMs} ms · TTFB ${Math.round(ttfb)} ms`,
        endpoint,
        timings: { waitMs, ttfbMs: Math.round(ttfb) },
      },
    ];

    rawFixes.push({
      id: 'slow-server-response',
      rank: 0,
      title: `The server takes ${waitMs} ms to start responding on ${endpoint}`,
      metric: 'TTFB',
      metricLabel: `TTFB ${Math.round(ttfb)} ms`,
      category: 'server',
      primaryCulprit: `GET ${endpoint}`,
      where,
      why: `The browser sat idle for ${waitMs} ms waiting for ${endpoint} to send the first byte.`,
      how: {
        summary: `Cache ${endpoint} at the edge and add timing headers.`,
        steps: [
          `Add a Server-Timing header on ${endpoint}.`,
          `Cache ${endpoint} at the edge with stale-while-revalidate.`,
          'Investigate the slowest backend step.',
        ],
        snippet: {
          lang: 'http',
          code: `# Example, adapt to your code\nCache-Control: public, max-age=60, stale-while-revalidate=300\nServer-Timing: db;dur=123, render;dur=45`,
        },
      },
      saving: {
        ms: est,
        low: Math.round(est * 0.5),
        high: capSaving(waitMs, ttfb),
        method: 'estimate',
      },
      effort: 'medium',
      group: 'ttfb-server',
      dedupKey: `TTFB:server:${endpoint}`,
      aiPromptPayload: {
        pageUrl,
        profile: profileLabel,
        metric: 'TTFB',
        value: Math.round(ttfb),
        budget: 800,
        culprits: where.map((w) => w.label),
        instructions: `Add Server-Timing and edge caching headers on ${endpoint}.`,
      },
      evidenceRef: 'serverWait',
      status: markedDoneIds.has('slow-server-response') ? 'marked-done' : 'open',
    });
  }

  // 4. slow-connection-setup
  const tcpMs = nav.tcpConnect?.status === 'measured' ? nav.tcpConnect.median ?? 0 : 0;
  const tlsMs = nav.tls?.status === 'measured' ? nav.tls.median ?? 0 : 0;
  const dnsMs = nav.dns?.status === 'measured' ? nav.dns.median ?? 0 : 0;
  const connTotal = Math.round(tcpMs + tlsMs + dnsMs);
  if (connTotal > 150 && ttfb !== null) {
    let host = pageUrl;
    try {
      host = new URL(pageUrl).host;
    } catch {
      // keep raw
    }
    const est = capSaving(connTotal * 0.6, ttfb);
    const where: FixWhereItem[] = [
      {
        kind: 'request',
        label: `host ${host} · DNS ${Math.round(dnsMs)} ms · TCP ${Math.round(tcpMs)} ms · TLS ${Math.round(tlsMs)} ms`,
        url: pageUrl,
        timings: { dnsMs: Math.round(dnsMs), tcpMs: Math.round(tcpMs), tlsMs: Math.round(tlsMs) },
      },
    ];

    rawFixes.push({
      id: 'slow-connection-setup',
      rank: 0,
      title: `Connection setup to ${host} takes ${connTotal} ms`,
      metric: 'TTFB',
      metricLabel: `TTFB ${Math.round(ttfb)} ms`,
      category: 'network',
      primaryCulprit: host,
      where,
      why: `Before any HTML could be sent from ${host}, the browser spent ${connTotal} ms on DNS (${Math.round(dnsMs)} ms), TCP (${Math.round(tcpMs)} ms), and TLS (${Math.round(tlsMs)} ms) handshakes.`,
      how: {
        summary: `Serve ${host} from a closer CDN edge with HTTP/3 and TLS 1.3 enabled and add preconnect hints.`,
        steps: [
          `Enable HTTP/3 and TLS 1.3 on the edge serving ${host}.`,
          `Add <link rel="preconnect" href="https://${host}" crossorigin> for critical origins.`,
          'Re-run to verify DNS + TCP + TLS drops below 150 ms.',
        ],
        snippet: {
          lang: 'html',
          code: `<!-- Example, adapt to your code -->\n<link rel="preconnect" href="https://${host}" crossorigin>`,
        },
      },
      saving: {
        ms: est,
        low: Math.round(est * 0.5),
        high: capSaving(connTotal, ttfb),
        method: 'upper-bound',
      },
      effort: 'medium',
      group: 'ttfb-network',
      dedupKey: `TTFB:network:${host}`,
      aiPromptPayload: {
        pageUrl,
        profile: profileLabel,
        metric: 'TTFB',
        value: Math.round(ttfb),
        budget: 800,
        culprits: where.map((w) => w.label),
        instructions: `Reduce connection setup time (${connTotal} ms) on ${host} with HTTP/3, TLS 1.3, and CDN edge routing.`,
      },
      evidenceRef: 'serverWait',
      status: markedDoneIds.has('slow-connection-setup') ? 'marked-done' : 'open',
    });
  }

  // 5. lcp-slow
  if (lcp !== null && lcp > 2500) {
    const est = capSaving(lcp - 2500, lcp);
    const where: FixWhereItem[] = [
      {
        kind: 'element',
        label: `LCP ${formatMsValue(lcp)} on ${pageUrl} · LCP element selector: not identified in this run`,
        url: pageUrl,
        timings: { lcpMs: Math.round(lcp) },
      },
    ];

    rawFixes.push({
      id: 'lcp-slow',
      rank: 0,
      title: `Main content takes ${formatMsValue(lcp)} to appear (target 2.50 s)`,
      metric: 'LCP',
      metricLabel: `LCP ${formatMsValue(lcp)}`,
      category: 'payload',
      primaryCulprit: pageUrl,
      where,
      why: `The largest visible element on ${pageUrl} did not finish painting until ${formatMsValue(lcp)}, leaving visitors waiting past the 2.50 s target.`,
      how: {
        summary: `Identify the actual LCP element and its critical resource on ${pageUrl} before choosing an optimization. The element and asset were not identified in this run, so a preload target cannot be recommended yet.`,
        steps: [
          'Inspect the LCP element and its request in the waterfall to identify the exact critical resource.',
          'Once identified, check whether the resource is discoverable early and whether render-blocking work delays its paint.',
          'Ensure the LCP element is present in server-rendered HTML rather than injected by client JavaScript.',
          'Re-run and verify LCP drops below 2.50 s.',
        ],
      },
      saving: {
        ms: est,
        low: Math.round(est * 0.6),
        high: est,
        method: 'estimate',
      },
      effort: 'medium',
      group: 'lcp-main',
      dedupKey: `LCP:render:${pageUrl}`,
      aiPromptPayload: {
        pageUrl,
        profile: profileLabel,
        metric: 'LCP',
        value: Math.round(lcp),
        budget: 2500,
        culprits: where.map((w) => w.label),
        instructions: `Improve LCP (${formatMsValue(lcp)}) on ${pageUrl}. First identify the actual LCP element and critical resource in the waterfall; do not recommend a preload until the exact asset is confirmed. Then assess resource discovery and render-blocking work.`,
      },
      evidenceRef: 'waterfall',
      status: markedDoneIds.has('lcp-slow') ? 'marked-done' : 'open',
    });
  }

  // 6. cls-layout-shift
  if (cls !== null && cls > 0.1) {
    const where: FixWhereItem[] = [
      {
        kind: 'element',
        label: `CLS ${cls.toFixed(3)} on ${pageUrl} · Shifted element selector: not identified in this run`,
        url: pageUrl,
        timings: { cls },
      },
    ];

    rawFixes.push({
      id: 'cls-layout-shift',
      rank: 0,
      title: `Page layout shifts by ${cls.toFixed(3)} during load (target 0.100)`,
      metric: 'CLS',
      metricLabel: `CLS ${cls.toFixed(3)}`,
      category: 'layout-shift',
      primaryCulprit: pageUrl,
      where,
      why: `Elements on ${pageUrl} moved after first paint (CLS ${cls.toFixed(3)}). A common cause is images without width/height attributes or late-injected banners pushing content down.`,
      how: {
        summary: `Add explicit width and height attributes to images on ${pageUrl} and reserve space for async slots.`,
        steps: [
          'Set width and height attributes on every <img> and <video> element.',
          'Reserve fixed min-height on containers populated by async API calls.',
          'Re-run and verify CLS drops below 0.100.',
        ],
        snippet: {
          lang: 'html',
          code: `<!-- Example, adapt to your code -->\n<img src="/chart.png" width="800" height="450" alt="Chart" />`,
        },
      },
      saving: { ms: 0, low: 0, high: 0, method: 'estimate' },
      effort: 'low',
      group: 'cls-layout',
      dedupKey: `CLS:shift:${pageUrl}`,
      aiPromptPayload: {
        pageUrl,
        profile: profileLabel,
        metric: 'CLS',
        value: Number(cls.toFixed(3)),
        budget: 0.1,
        culprits: where.map((w) => w.label),
        instructions: `Eliminate layout shift (CLS ${cls.toFixed(3)}) on ${pageUrl} by reserving dimensions.`,
      },
      evidenceRef: 'waterfall',
      status: markedDoneIds.has('cls-layout-shift') ? 'marked-done' : 'open',
    });
  }

  // 7. heavy-payload
  const weightBytes = browserReport.footprint.weight?.status === 'measured' ? browserReport.footprint.weight.median : null;
  if (weightBytes !== null && weightBytes > 1024 * 1024 && (lcp !== null || navTotal !== null)) {
    const est = capSaving(250, lcp ?? navTotal);
    const weightStr = formatWeightValue(weightBytes);
    const where: FixWhereItem[] = [
      {
        kind: 'request',
        label: `Total transfer ${weightStr} on ${pageUrl} (target 1000 KB)`,
        url: pageUrl,
        timings: { weightBytes: Math.round(weightBytes) },
      },
    ];

    rawFixes.push({
      id: 'heavy-payload',
      rank: 0,
      title: `Page downloads ${weightStr} on first load (target 1000 KB)`,
      metric: 'LCP',
      metricLabel: `Weight ${weightStr}`,
      category: 'payload',
      primaryCulprit: weightStr,
      where,
      why: `Transferring ${weightStr} on ${pageUrl} forces the browser to download and parse large bundles before the page settles.`,
      how: {
        summary: `Compress text assets with Brotli, code-split non-critical routes on ${pageUrl}, and convert large images to WebP/AVIF.`,
        steps: [
          'Enable Brotli (br) compression on static JS, CSS, and JSON responses.',
          'Lazy-load below-the-fold charts and modals with dynamic import().',
          'Re-run and verify total transfer drops below 1000 KB.',
        ],
      },
      saving: {
        ms: est,
        low: Math.min(120, est),
        high: capSaving(400, lcp ?? navTotal),
        method: 'estimate',
      },
      effort: 'medium',
      group: 'payload-weight',
      dedupKey: `LCP:payload:${pageUrl}`,
      aiPromptPayload: {
        pageUrl,
        profile: profileLabel,
        metric: 'LCP',
        value: Math.round(lcp ?? navTotal ?? 0),
        budget: 2500,
        culprits: where.map((w) => w.label),
        instructions: `Reduce ${weightStr} transfer size on ${pageUrl} via Brotli and code splitting.`,
      },
      evidenceRef: 'waterfall',
      status: markedDoneIds.has('heavy-payload') ? 'marked-done' : 'open',
    });
  }

  // 8. Remaining insights (strictly filtered, never generic fallback)
  const measuredMap: Record<Fix['metric'], number | null> = {
    INP: inp,
    LCP: lcp,
    CLS: cls,
    TTFB: ttfb,
    FCP: fcp,
    TBT: navTotal,
  };

  for (const ins of insights) {
    const metric = inferMetricFromInsight(ins);
    if (measuredMap[metric] === null) continue;
    const cleanTitle = ins.title.replace(/\s*\(sum of durations[^)]*\)/gi, '').trim();
    const cleanEvidence = (ins.evidence || `${cleanTitle} on ${pageUrl}`)
      .replace(/\.\.\.|…/g, '')
      .replace(/\s*\(sum of durations[^)]*\)/gi, '')
      .trim();
    const whyText = ins.why.trim();
    const howText = ins.fix.join(' ').trim();
    const hasBespokeCopy = whyText.length > 0 && howText.length > 0;

    // Determine dedupKey so INP/LoAF insights collapse into the same INP group
    const dedupKey =
      metric === 'INP'
        ? `INP:main-thread:${worstScript?.sourceUrl || 'unattributed'}`
        : `insight:${metric}:${ins.id}`;

    const isSymptomOnly =
      cleanTitle.toLowerCase().includes('bottleneck') ||
      cleanTitle.toLowerCase().includes('over budget');

    const est = capSaving(
      ins.severity === 'critical' ? 180 : ins.severity === 'warning' ? 90 : 30,
      measuredMap[metric]
    );

    const fix: Fix = {
      id: `insight-${ins.id}`,
      rank: 0,
      title: cleanTitle,
      metric,
      metricLabel: `${metric} ${metric === 'CLS' ? measuredMap[metric]!.toFixed(3) : `${Math.round(measuredMap[metric]!)} ms`}`,
      category:
        ins.section === 'loaf'
          ? 'interaction'
          : ins.section === 'navigation'
            ? 'server'
            : ins.section === 'waterfall'
              ? 'network'
              : 'payload',
      primaryCulprit: cleanEvidence,
      where: [{ kind: 'request', label: cleanEvidence, url: pageUrl }],
      why: whyText,
      how: {
        summary: howText,
      },
      incomplete: !hasBespokeCopy,
      symptomOnly: isSymptomOnly,
      saving: {
        ms: est,
        low: Math.round(est * 0.6),
        high: capSaving(Math.round(est * 1.25), measuredMap[metric]),
        method: 'estimate',
      },
      effort: ins.severity === 'critical' ? 'medium' : 'low',
      group: metric === 'INP' ? 'inp-main-thread' : undefined,
      dedupKey,
      aiPromptPayload: {
        pageUrl,
        profile: profileLabel,
        metric,
        value: Math.round(measuredMap[metric] ?? 0),
        budget: metric === 'INP' ? 200 : metric === 'TTFB' ? 800 : 2500,
        culprits: [cleanEvidence],
        instructions: howText || `Fix ${cleanEvidence} on ${pageUrl}.`,
      },
      evidenceRef: ins.section === 'loaf' ? 'loaf' : 'waterfall',
      status: markedDoneIds.has(`insight-${ins.id}`) ? 'marked-done' : 'open',
    };

    const check = validateFixCompleteness(fix);
    if (!check.valid) fix.incomplete = true;
    rawFixes.push(fix);
  }

  // Validate all fixes
  for (const f of rawFixes) {
    if (!f.incomplete) {
      const check = validateFixCompleteness(f);
      if (!check.valid) f.incomplete = true;
    }
  }

  const completeFixes = rawFixes.filter((f) => !f.incomplete && !f.symptomOnly);
  const demotedFixes = rawFixes.filter((f) => f.incomplete || f.symptomOnly);

  // Sort complete fixes by metric tier -> saving desc -> effort asc
  completeFixes.sort((a, b) => {
    const tierA = METRIC_TIER_ORDER[a.metric](browserReport);
    const tierB = METRIC_TIER_ORDER[b.metric](browserReport);
    if (tierA !== tierB) return tierA - tierB;
    if (b.saving.ms !== a.saving.ms) return b.saving.ms - a.saving.ms;
    return EFFORT_ORDER[a.effort] - EFFORT_ORDER[b.effort];
  });

  // Deduplicate by dedupKey: highest-impact rule is primary, others attach as relatedFindings
  const deduped: Fix[] = [];
  const byKey = new Map<string, Fix>();
  for (const f of completeFixes) {
    const key = f.dedupKey ?? f.id;
    const existing = byKey.get(key);
    if (!existing) {
      const copy: Fix = { ...f, relatedFindings: [] };
      byKey.set(key, copy);
      deduped.push(copy);
    } else {
      existing.relatedFindings = existing.relatedFindings ?? [];
      existing.relatedFindings.push({
        id: f.id,
        title: f.title,
        metricLabel: f.metricLabel,
        evidence: f.where.map((w) => w.label),
      });
    }
  }

  const top5 = deduped.slice(0, 5).map((f, idx) => ({ ...f, rank: idx + 1 }));
  const more = [...deduped.slice(5), ...demotedFixes].map((f, idx) => ({
    ...f,
    rank: top5.length + idx + 1,
  }));

  const pageCap = navTotal ?? lcp;
  let totalEstimatedSavingMs: number | null = null;
  if (pageCap !== null && top5.length > 0) {
    const groupMax = new Map<string, number>();
    for (const fix of top5) {
      const key = fix.group ?? fix.id;
      const prev = groupMax.get(key) ?? 0;
      if (fix.saving.ms > prev) groupMax.set(key, fix.saving.ms);
    }
    const rawTotal = Array.from(groupMax.values()).reduce((a, b) => a + b, 0);
    totalEstimatedSavingMs = Math.min(rawTotal, Math.round(pageCap));
  }

  return { hasRun: true, top5, more, totalEstimatedSavingMs };
}
