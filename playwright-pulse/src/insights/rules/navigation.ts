import type { MonitorBrowserPageReport, MonitorMetric } from '../../types/monitor';
import { THRESHOLDS } from '../thresholds';
import type { Insight } from '../types';

function measuredVal(m?: MonitorMetric | null): number | null {
  if (!m || m.status !== 'measured' || typeof m.median !== 'number' || !Number.isFinite(m.median)) {
    return null;
  }
  return m.median;
}

export function navigationRules(report: MonitorBrowserPageReport): Insight[] {
  const insights: Insight[] = [];
  const nav = report.navigation;
  if (!nav) return insights;

  const totalMs = measuredVal(nav.total);
  const confidence = report.runCount < THRESHOLDS.LOW_CONFIDENCE_N ? 'low' : 'high';

  const phases: Array<{
    key: string;
    label: string;
    ms: number | null;
    pct: number | null;
  }> = [
    { key: 'prefetchQueue', label: 'Pre-fetch / Queue', ms: measuredVal(nav.prefetchQueue), pct: measuredVal(nav.prefetchQueuePct) },
    { key: 'redirect', label: 'Redirect', ms: measuredVal(nav.redirect), pct: measuredVal(nav.redirectPct) },
    { key: 'dns', label: 'DNS Lookup', ms: measuredVal(nav.dns), pct: measuredVal(nav.dnsPct) },
    { key: 'tcpConnect', label: 'TCP Connect', ms: measuredVal(nav.tcpConnect), pct: measuredVal(nav.tcpConnectPct) },
    { key: 'tls', label: 'TLS Handshake', ms: measuredVal(nav.tls), pct: measuredVal(nav.tlsPct) },
    { key: 'serverWait', label: 'Server Wait', ms: measuredVal(nav.serverWait), pct: measuredVal(nav.serverWaitPct) },
    { key: 'contentDownload', label: 'Content Download', ms: measuredVal(nav.contentDownload), pct: measuredVal(nav.contentDownloadPct) },
    { key: 'domProcessing', label: 'DOM Processing', ms: measuredVal(nav.domProcessing), pct: measuredVal(nav.domProcessingPct) },
    { key: 'loadEvent', label: 'Load Event', ms: measuredVal(nav.loadEvent), pct: measuredVal(nav.loadEventPct) },
  ];

  // Phase >= 40% of total navigation time
  for (const phase of phases) {
    if (phase.ms === null) continue;
    const pct = totalMs && totalMs > 0 ? (phase.ms / totalMs) * 100 : phase.pct;
    if (pct !== null && pct >= THRESHOLDS.NAV_PHASE_BOTTLENECK_PCT) {
      const isDom = phase.key === 'domProcessing';
      insights.push({
        id: `nav-bottleneck-${phase.key}`,
        section: 'navigation',
        severity: 'warning',
        title: `${phase.label} is the navigation bottleneck (${pct.toFixed(1)}%)`,
        evidence: `${phase.label} took ${Math.round(phase.ms)}ms (${pct.toFixed(1)}% of ${totalMs ? Math.round(totalMs) : '?'}ms total navigation).`,
        why: isDom
          ? 'Main-thread work, not the network, is the primary bottleneck during page load.'
          : `${phase.label} accounts for ${pct.toFixed(1)}% of total load time, delaying all subsequent rendering.`,
        fix: isDom
          ? [
              'Defer or async-load non-critical JavaScript.',
              'Code-split large bundles so only above-the-fold code executes during load.',
              'Reduce DOM size and remove synchronous work during initial render.',
            ]
          : [
              `Optimize ${phase.label.toLowerCase()} latency to reduce overall navigation duration.`,
            ],
        impactMs: Math.round(phase.ms * 0.5),
        confidence,
      });
    }
  }

  // Content download unusually slow for small document (> 100ms and < 50KB)
  const downloadMs = measuredVal(nav.contentDownload);
  const docBytes = report.documentRequest?.transferSize ?? report.documentRequest?.bodySize ?? null;
  if (
    downloadMs !== null &&
    downloadMs > THRESHOLDS.NAV_SLOW_DOWNLOAD_MS &&
    docBytes !== null &&
    docBytes < THRESHOLDS.NAV_SMALL_DOC_BYTES
  ) {
    insights.push({
      id: 'nav-slow-small-download',
      section: 'navigation',
      severity: 'info',
      title: `Slow document download (${Math.round(downloadMs)}ms for ${(docBytes / 1024).toFixed(1)}KB)`,
      evidence: `Content download took ${Math.round(downloadMs)}ms for a ${(docBytes / 1024).toFixed(1)}KB document.`,
      why: 'Downloading a small HTML document should be nearly instantaneous; slow transfer suggests missing compression or network throttling/buffering.',
      fix: [
        'Verify Brotli or gzip compression is enabled for HTML responses.',
        'Check CDN edge caching and response streaming.',
      ],
      impactMs: Math.round(downloadMs * 0.6),
      confidence,
    });
  }

  // TCP + TLS > 300ms
  const tcpMs = measuredVal(nav.tcpConnect) ?? 0;
  const tlsMs = measuredVal(nav.tls) ?? 0;
  const connMs = tcpMs + tlsMs;
  if (connMs > THRESHOLDS.NAV_SLOW_CONNECTION_MS) {
    insights.push({
      id: 'nav-slow-connection',
      section: 'navigation',
      severity: 'warning',
      title: `Slow connection setup (${Math.round(connMs)}ms TCP + TLS)`,
      evidence: `TCP (${Math.round(tcpMs)}ms) + TLS (${Math.round(tlsMs)}ms) = ${Math.round(connMs)}ms (threshold ${THRESHOLDS.NAV_SLOW_CONNECTION_MS}ms).`,
      why: 'High TCP and TLS handshake times add round-trips before the browser can even request the document.',
      fix: [
        'Enable HTTP/2 or HTTP/3 and TLS 1.3.',
        'Serve the site through a CDN edge closer to users.',
        'Add <link rel="preconnect"> for critical third-party origins.',
      ],
      impactMs: Math.round(connMs * 0.5),
      confidence,
    });
  }

  return insights;
}
