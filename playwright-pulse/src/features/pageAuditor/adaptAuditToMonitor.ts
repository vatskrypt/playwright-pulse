import { MonitorBrowserPageReport, MonitorMetric } from '../../types/monitor';
import { ProductPerformance } from '../../types/playwright';
import { Insight } from '../../insights/types';
import { getInsights } from '../../insights';

function metric(val: number | null, unit: string, reason?: string): MonitorMetric {
  return {
    status: val != null && !Number.isNaN(val) ? 'measured' : 'unavailable',
    median: val != null && !Number.isNaN(val) ? val : null,
    unit,
    min: val,
    max: val,
    n: 1,
    reason,
  };
}

export function buildMonitorReportFromPageAudit(rawArtifact: any, auditConfig: any): {
  browserReport: MonitorBrowserPageReport;
  performance: ProductPerformance;
  insights: Insight[];
} {
  const network: any[] = Array.isArray(rawArtifact?.network) ? rawArtifact.network : [];
  const metrics = rawArtifact?.metrics || {};
  const doc = network.find((n: any) => n.type === 'document') || network[0] || {};
  const docTiming = doc.timing || {};

  const totalNav =
    metrics.loadEvent?.value ||
    metrics.domContentLoaded?.value ||
    metrics.domInteractive?.value ||
    (network.length > 0 ? Math.max(...network.map((n: any) => (n.timing?.durationMs || 0))) : 0);

  const dns = docTiming.dnsEnd > docTiming.dnsStart ? docTiming.dnsEnd - docTiming.dnsStart : 0;
  const tcp = docTiming.connectEnd > docTiming.connectStart ? docTiming.connectEnd - docTiming.connectStart : 0;
  const tls = docTiming.connectEnd > docTiming.tlsStart && docTiming.tlsStart > 0 ? docTiming.connectEnd - docTiming.tlsStart : 0;
  const serverWait = docTiming.responseStart > docTiming.requestStart ? docTiming.responseStart - docTiming.requestStart : (metrics.ttfb?.value || 0);
  const dl = docTiming.responseEnd > docTiming.responseStart ? docTiming.responseEnd - docTiming.responseStart : 0;
  const domProc = Math.max(0, (metrics.domContentLoaded?.value || 0) - (docTiming.responseEnd > 0 ? docTiming.responseEnd : (metrics.domInteractive?.value || 0)));
  const loadEvt = Math.max(0, (metrics.loadEvent?.value || 0) - (metrics.domContentLoaded?.value || 0));

  const totalNavSafe = totalNav > 0 ? totalNav : 1;

  const navigation = {
    total: metric(totalNav, 'ms'),
    prefetchQueue: metric(0, 'ms'),
    prefetchQueuePct: metric(0, '%'),
    redirect: metric(0, 'ms'),
    redirectPct: metric(0, '%'),
    dns: metric(dns, 'ms'),
    dnsPct: metric((dns / totalNavSafe) * 100, '%'),
    tcpConnect: metric(tcp, 'ms'),
    tcpConnectPct: metric((tcp / totalNavSafe) * 100, '%'),
    tls: metric(tls, 'ms'),
    tlsPct: metric((tls / totalNavSafe) * 100, '%'),
    serverWait: metric(serverWait, 'ms'),
    serverWaitPct: metric((serverWait / totalNavSafe) * 100, '%'),
    contentDownload: metric(dl, 'ms'),
    contentDownloadPct: metric((dl / totalNavSafe) * 100, '%'),
    domProcessing: metric(domProc, 'ms'),
    domProcessingPct: metric((domProc / totalNavSafe) * 100, '%'),
    loadEvent: metric(loadEvt, 'ms'),
    loadEventPct: metric((loadEvt / totalNavSafe) * 100, '%'),
    ttfb: metric(metrics.ttfb?.value ?? null, 'ms'),
    domInteractive: metric(metrics.domInteractive?.value ?? null, 'ms'),
    firstPaint: metric(metrics.fcp?.value ?? null, 'ms'),
    layoutAndPaint: metric(0, 'ms'),
    cdpLayoutDuration: metric(0, 'ms'),
  };

  const totalBytes = network.reduce((s, r) => s + (r.sizes?.encodedBytes || 0), 0);
  const jsBytes = network.filter((r) => r.type === 'script').reduce((s, r) => s + (r.sizes?.encodedBytes || 0), 0);
  const imgBytes = network.filter((r) => r.type === 'image').reduce((s, r) => s + (r.sizes?.encodedBytes || 0), 0);
  const cssFontBytes = network.filter((r) => r.type === 'stylesheet' || r.type === 'font').reduce((s, r) => s + (r.sizes?.encodedBytes || 0), 0);
  const totalBytesSafe = totalBytes > 0 ? totalBytes : 1;

  const firstStart = network[0]?.timing?.startTime ?? 0;

  const footprint = {
    status: 'measured' as const,
    weight: metric(totalBytes, 'bytes'),
    requests: metric(network.length, 'requests'),
    jsBytes: metric(jsBytes, 'bytes'),
    jsPctOfTransfer: metric((jsBytes / totalBytesSafe) * 100, '%'),
    imagesBytes: metric(imgBytes, 'bytes'),
    imagesPctOfTransfer: metric((imgBytes / totalBytesSafe) * 100, '%'),
    cssFontBytes: metric(cssFontBytes, 'bytes'),
    cssFontPctOfTransfer: metric((cssFontBytes / totalBytesSafe) * 100, '%'),
    statusDistribution: {
      status: 'measured' as const,
      '2xx': network.filter((r) => (r.status || 0) >= 200 && (r.status || 0) < 300).length,
      '3xx': network.filter((r) => (r.status || 0) >= 300 && (r.status || 0) < 400).length,
      '4xx': network.filter((r) => (r.status || 0) >= 400 && (r.status || 0) < 500).length,
      '5xx': network.filter((r) => (r.status || 0) >= 500 && (r.status || 0) < 600).length,
    },
    slowRequests: network
      .filter((r) => (r.timing?.durationMs || 0) >= 1000)
      .map((r) => ({
        url: r.url,
        ms: r.timing?.durationMs || 0,
        status: r.status,
        resourceType: r.type,
      })),
    resourceWaterfall: network.map((r) => ({
      url: r.url,
      resourceType: r.type || 'other',
      status: r.status,
      startOffsetMs: Math.max(0, (r.timing?.startTime ?? firstStart) - firstStart),
      durationMs: Math.max(0, r.timing?.durationMs || 0),
      transferSizeBytes: r.sizes?.encodedBytes ?? null,
      renderBlockingCandidate: rawArtifact?.networkAnalysis?.criticalChains?.some(
        (c: any) => c.url === r.url && c.renderBlockingCandidate
      ) ?? false,
    })),
  };

  const vitals = {
    lcp: metric(metrics.lcp?.value ?? null, 'ms'),
    inp: metric(metrics.inp?.value ?? null, 'ms'),
    cls: metric(metrics.cls?.value ?? null, 'score'),
    fcp: metric(metrics.fcp?.value ?? null, 'ms'),
    ttfb: metric(metrics.ttfb?.value ?? null, 'ms'),
  };

  const runtimeErrors: Array<{ type: string; message: string; count: number }> = [];
  if (Array.isArray(rawArtifact?.pageErrors)) {
    for (const pe of rawArtifact.pageErrors) {
      runtimeErrors.push({
        type: 'pageerror',
        message: pe.message || String(pe),
        count: 1
      });
    }
  }
  if (Array.isArray(rawArtifact?.consoleErrors)) {
    for (const ce of rawArtifact.consoleErrors) {
      runtimeErrors.push({
        type: 'console',
        message: ce.text || String(ce),
        count: 1
      });
    }
  }
  for (const failed of network.filter((r) => r.failed)) {
    runtimeErrors.push({
      type: 'requestfailed',
      message: `Failed request to ${failed.url} (status: ${failed.status || 'aborted/blocked'})`,
      count: 1
    });
  }

  const browserReport: MonitorBrowserPageReport = {
    schemaVersion: 2,
    generatedAt: rawArtifact?.capturedAt || new Date().toISOString(),
    pageId: 'page-auditor-run',
    pageName: rawArtifact?.title || auditConfig?.url || 'Page Auditor Run',
    browser: (auditConfig?.profile === 'mobile' ? 'webkit' : 'chromium') as any,
    browserVersion: 'Playwright synthetic',
    device: auditConfig?.profile === 'mobile' ? 'Mobile (390x844)' : 'Desktop (1280x720)',
    runCount: 1,
    throttling: {
      profile: auditConfig?.throttled ? 'throttled' : 'unthrottled',
      applied: Boolean(auditConfig?.throttled),
    },
    vitals,
    navigation,
    footprint,
    runtime: {
      status: 'measured',
      errors: runtimeErrors,
      api: {
        status: 'measured',
        n: network.filter((r) => r.type === 'fetch' || r.type === 'xhr').length,
        avgMs: null,
        p95Ms: null,
        p99Ms: null,
        errorRate: null,
        p95LowConfidence: true,
        p99LowConfidence: true,
      },
    },
    accessibility: {
      status: 'not_measured',
      bySeverity: { critical: null, serious: null, moderate: null, minor: null },
      violations: [],
    },
    elements: {
      status: 'not_measured',
      missing: [],
    },
  };

  const performance: ProductPerformance = {
    lcp: {
      value: metrics.lcp?.value ?? NaN,
      unit: 'ms',
      status: (metrics.lcp?.value ?? 0) <= 2500 ? 'good' : (metrics.lcp?.value ?? 0) <= 4000 ? 'needs-improvement' : 'poor',
      thresholdGood: 2500,
      thresholdPoor: 4000,
      description: 'Largest Contentful Paint',
      trend: 0,
    },
    inp: {
      value: metrics.inp?.value ?? NaN,
      unit: 'ms',
      status: (metrics.inp?.value ?? 0) <= 200 ? 'good' : (metrics.inp?.value ?? 0) <= 500 ? 'needs-improvement' : 'poor',
      thresholdGood: 200,
      thresholdPoor: 500,
      description: 'Interaction to Next Paint',
      trend: 0,
    },
    cls: {
      value: metrics.cls?.value ?? NaN,
      unit: '',
      status: (metrics.cls?.value ?? 0) <= 0.1 ? 'good' : (metrics.cls?.value ?? 0) <= 0.25 ? 'needs-improvement' : 'poor',
      thresholdGood: 0.1,
      thresholdPoor: 0.25,
      description: 'Cumulative Layout Shift',
      trend: 0,
    },
    ttfb: {
      value: metrics.ttfb?.value ?? NaN,
      unit: 'ms',
      status: (metrics.ttfb?.value ?? 0) <= 800 ? 'good' : (metrics.ttfb?.value ?? 0) <= 1800 ? 'needs-improvement' : 'poor',
      thresholdGood: 800,
      thresholdPoor: 1800,
      description: 'Time to First Byte',
      trend: 0,
    },
    fcp: {
      value: metrics.fcp?.value ?? NaN,
      unit: 'ms',
      status: (metrics.fcp?.value ?? 0) <= 1800 ? 'good' : (metrics.fcp?.value ?? 0) <= 3000 ? 'needs-improvement' : 'poor',
      thresholdGood: 1800,
      thresholdPoor: 3000,
      description: 'First Contentful Paint',
      trend: 0,
    },
    pageLoadTime: totalNav,
    domInteractive: metrics.domInteractive?.value || 0,
    pageSizeKb: Number((totalBytes / 1024).toFixed(1)),
    requestsCount: network.length,
    jsBundleKb: Number((jsBytes / 1024).toFixed(1)),
    cssBundleKb: Number((cssFontBytes / 1024).toFixed(1)),
    imageKb: Number((imgBytes / 1024).toFixed(1)),
    networkBreakdown: {
      status2xx: footprint.statusDistribution['2xx'],
      status3xx: footprint.statusDistribution['3xx'],
      status4xx: footprint.statusDistribution['4xx'],
      status5xx: footprint.statusDistribution['5xx'],
      slowRequestsCount: footprint.slowRequests.length,
    },
    timingWaterfall: {
      dns,
      tls,
      ttfb: serverWait,
      download: dl,
      domProcessing: domProc,
      render: loadEvt,
    },
    monitorReport: browserReport,
  };

  const insights = getInsights(browserReport);

  return { browserReport, performance, insights };
}
