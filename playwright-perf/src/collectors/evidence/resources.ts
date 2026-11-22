/**
 * @file src/collectors/evidence/resources.ts
 * Resource, render-blocking, compression, cache-control, host connection, and document timing evidence.
 */
import type { Page, Response } from '@playwright/test';
import type {
  ErrorSection,
  HostConnectionEvidence,
  ResourcesEvidence,
  ServerTimingEntry,
} from './types.ts';
import { truncateUrl } from './types.ts';

export interface ResponseHeaderRecord {
  status: number;
  contentEncoding: string | null;
  cacheControl: string | null;
  contentType: string | null;
  serverTiming: ServerTimingEntry[];
  cdnHeader: string | null;
}

export function parseServerTiming(header: string | null | undefined): ServerTimingEntry[] {
  if (!header) return [];
  return header
    .split(',')
    .map((part) => {
      const segments = part.split(';').map((s) => s.trim());
      const name = segments[0] || '';
      if (!name) return null;
      let dur: number | null = null;
      let desc: string | null = null;
      for (const seg of segments.slice(1)) {
        if (seg.startsWith('dur=')) {
          const n = Number(seg.slice(4));
          if (!Number.isNaN(n)) dur = n;
        } else if (seg.startsWith('desc=')) {
          desc = seg.slice(5).replace(/^"|"$/g, '');
        }
      }
      return { name, dur, desc };
    })
    .filter((x): x is ServerTimingEntry => x !== null)
    .slice(0, 10);
}

export function attachResponseHeaderTracker(page: Page): Map<string, ResponseHeaderRecord> {
  const map = new Map<string, ResponseHeaderRecord>();
  page.on('response', (res: Response) => {
    try {
      const headers = res.headers();
      const cdn = headers['x-cache'] || headers['via'] || headers['cf-cache-status'] || null;
      map.set(res.url(), {
        status: res.status(),
        contentEncoding: headers['content-encoding'] ?? null,
        cacheControl: headers['cache-control'] ?? null,
        contentType: headers['content-type'] ?? null,
        serverTiming: parseServerTiming(headers['server-timing']),
        cdnHeader: cdn,
      });
    } catch {
      // Ignore closed page errors
    }
  });
  return map;
}

export async function collectResourcesEvidence(
  page: Page,
  responseHeaders: Map<string, ResponseHeaderRecord>
): Promise<{ evidence: ResourcesEvidence | ErrorSection; blockingUrls: Set<string> }> {
  const blockingUrls = new Set<string>();
  try {
    const raw = await page.evaluate(() => {
      const preconnects = new Set<string>();
      window.document.querySelectorAll('link[rel="preconnect"]').forEach((el: Element) => {
        const href = el.getAttribute('href');
        if (href) {
          try {
            preconnects.add(new URL(href, window.location.href).origin);
          } catch {
            // ignore
          }
        }
      });

      const nav = performance.getEntriesByType('navigation')[0] as
        | PerformanceNavigationTiming
        | undefined;
      const doc = nav
        ? {
            url: nav.name,
            waitMs: Math.max(0, nav.responseStart - nav.requestStart),
            downloadMs: Math.max(0, nav.responseEnd - nav.responseStart),
            transferSize:
              typeof nav.transferSize === 'number' && nav.transferSize > 0
                ? nav.transferSize
                : null,
          }
        : null;

      const resources = (
        performance.getEntriesByType('resource') as Array<
          PerformanceResourceTiming & { renderBlockingStatus?: string }
        >
      ).map((r) => ({
        name: r.name,
        initiatorType: r.initiatorType,
        renderBlockingStatus:
          typeof r.renderBlockingStatus === 'string' ? r.renderBlockingStatus : null,
        transferSize:
          typeof r.transferSize === 'number' && r.transferSize > 0 ? r.transferSize : null,
        encodedBodySize:
          typeof r.encodedBodySize === 'number' && r.encodedBodySize > 0
            ? r.encodedBodySize
            : null,
        decodedBodySize:
          typeof r.decodedBodySize === 'number' && r.decodedBodySize > 0
            ? r.decodedBodySize
            : null,
        nextHopProtocol: r.nextHopProtocol || null,
        startTime: r.startTime,
        duration: r.duration,
        responseStart: r.responseStart,
        responseEnd: r.responseEnd,
        dnsMs: Math.max(0, r.domainLookupEnd - r.domainLookupStart),
        tcpMs: Math.max(
          0,
          (r.secureConnectionStart > 0 ? r.secureConnectionStart : r.connectEnd) - r.connectStart
        ),
        tlsMs:
          r.secureConnectionStart > 0
            ? Math.max(0, r.connectEnd - r.secureConnectionStart)
            : 0,
      }));

      return { doc, resources, preconnects: Array.from(preconnects) };
    });

    const preconnectSet = new Set(raw.preconnects);

    const renderBlocking = raw.resources
      .filter((r) => r.renderBlockingStatus === 'blocking')
      .sort((a, b) => a.responseEnd - b.responseEnd)
      .slice(0, 10)
      .map((r) => {
        blockingUrls.add(r.name);
        return {
          url: truncateUrl(r.name),
          initiatorType: r.initiatorType,
          transferSize: r.transferSize,
          durationMs: Math.round(r.duration),
          responseEnd: Math.round(r.responseEnd),
        };
      });

    const blockedUntil =
      renderBlocking.length > 0
        ? renderBlocking[renderBlocking.length - 1].responseEnd
        : null;

    const uncompressed = raw.resources
      .filter((r) => {
        const hdr = responseHeaders.get(r.name);
        const ct = hdr?.contentType?.toLowerCase() ?? '';
        const isText =
          ct.includes('text/') ||
          ct.includes('javascript') ||
          ct.includes('json') ||
          ct.includes('svg') ||
          ct.includes('xml');
        return isText && (r.decodedBodySize ?? 0) > 1024 && !hdr?.contentEncoding;
      })
      .slice(0, 10)
      .map((r) => ({
        url: truncateUrl(r.name),
        contentType: responseHeaders.get(r.name)?.contentType ?? null,
        decodedBodySize: r.decodedBodySize,
      }));

    const weakCache = raw.resources
      .filter((r) => {
        if (!['script', 'css', 'img', 'font'].includes(r.initiatorType)) return false;
        const cc = responseHeaders.get(r.name)?.cacheControl ?? null;
        if (!cc) return true;
        const m = cc.match(/max-age=(\d+)/i);
        if (!m) return true;
        return Number(m[1]) < 3600;
      })
      .slice(0, 10)
      .map((r) => ({
        url: truncateUrl(r.name),
        cacheControl: responseHeaders.get(r.name)?.cacheControl ?? null,
      }));

    const hostMap = new Map<string, HostConnectionEvidence>();
    for (const r of raw.resources) {
      let origin = '';
      try {
        origin = new URL(r.name).origin;
      } catch {
        continue;
      }
      const existing = hostMap.get(origin);
      if (!existing) {
        hostMap.set(origin, {
          origin,
          dnsMs: Math.round(r.dnsMs),
          tcpMs: Math.round(r.tcpMs),
          tlsMs: Math.round(r.tlsMs),
          protocol: r.nextHopProtocol,
          requestCount: 1,
          hasPreconnect: preconnectSet.has(origin),
        });
      } else {
        existing.requestCount += 1;
        existing.dnsMs = Math.max(existing.dnsMs, Math.round(r.dnsMs));
        existing.tcpMs = Math.max(existing.tcpMs, Math.round(r.tcpMs));
        existing.tlsMs = Math.max(existing.tlsMs, Math.round(r.tlsMs));
      }
    }
    const hosts = Array.from(hostMap.values())
      .sort((a, b) => b.requestCount - a.requestCount)
      .slice(0, 10);

    const heaviest = raw.resources
      .filter((r) => (r.transferSize ?? 0) > 0)
      .sort((a, b) => (b.transferSize ?? 0) - (a.transferSize ?? 0))
      .slice(0, 10)
      .map((r) => ({
        url: truncateUrl(r.name),
        initiatorType: r.initiatorType,
        transferSize: r.transferSize ?? 0,
      }));

    const docHdr = raw.doc ? responseHeaders.get(raw.doc.url) : undefined;
    const document = raw.doc
      ? {
          url: truncateUrl(raw.doc.url),
          waitMs: Math.round(raw.doc.waitMs),
          downloadMs: Math.round(raw.doc.downloadMs),
          transferSize: raw.doc.transferSize,
          serverTiming: docHdr?.serverTiming ?? [],
        }
      : null;

    return {
      evidence: {
        renderBlocking,
        blockedUntil,
        uncompressed,
        weakCache,
        hosts,
        document,
        heaviest,
      },
      blockingUrls,
    };
  } catch (err) {
    return {
      evidence: { error: err instanceof Error ? err.message : String(err) },
      blockingUrls,
    };
  }
}
