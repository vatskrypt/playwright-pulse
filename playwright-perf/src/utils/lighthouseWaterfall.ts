/**
 * @file src/utils/lighthouseWaterfall.ts
 *
 * Formats and prints an ASCII network request waterfall directly
 * from Lighthouse audit data (audits['network-requests']).
 */

export interface LighthouseNetworkItem {
  url: string;
  startTime: number;
  endTime: number;
  responseReceivedTime?: number;
  transferSize?: number;
  resourceSize?: number;
  statusCode?: number;
  mimeType?: string;
  resourceType?: string;
}

export interface WaterfallOptions {
  /** Maximum bar width in terminal characters (default: 36) */
  barWidth?: number;
  /** Maximum number of requests to display (default: 30) */
  maxItems?: number;
  /** Label column width (default: 26) */
  labelWidth?: number;
}

/**
 * Formats a collection of Lighthouse network requests into an ASCII waterfall string.
 */
export function formatLighthouseWaterfall(
  items: LighthouseNetworkItem[],
  options: WaterfallOptions = {}
): string {
  if (!items || items.length === 0) {
    return 'No network request records found in Lighthouse audit.';
  }

  const { barWidth = 36, maxItems = 30, labelWidth = 26 } = options;

  // Filter valid timings
  const valid = items.filter(
    (i) => typeof i.startTime === 'number' && typeof i.endTime === 'number' && i.endTime >= i.startTime
  );

  if (valid.length === 0) {
    return 'No valid request timing records found.';
  }

  const minStart = Math.min(...valid.map((i) => i.startTime));
  const maxEnd = Math.max(...valid.map((i) => i.endTime));
  const totalDuration = Math.max(maxEnd - minStart, 1);

  const lines: string[] = [];
  lines.push(`\n=== Lighthouse Network Waterfall (${valid.length} requests, total span: ${Math.round(totalDuration)}ms) ===`);
  lines.push('─'.repeat(labelWidth + barWidth + 30));

  const displayList = valid.slice(0, maxItems);

  for (const req of displayList) {
    const startOffset = Math.max(0, req.startTime - minStart);
    const duration = Math.max(1, req.endTime - req.startTime);

    const startCol = Math.min(barWidth - 1, Math.floor((startOffset / totalDuration) * barWidth));
    const rawLen = Math.floor((duration / totalDuration) * barWidth);
    const barLen = Math.max(1, Math.min(barWidth - startCol, rawLen || 1));

    const indent = ' '.repeat(startCol);
    const bar = '■'.repeat(barLen);
    const graph = (indent + bar).padEnd(barWidth, ' ');

    let urlName = req.url;
    try {
      const parsed = new URL(req.url);
      const pathname = parsed.pathname.split('/').filter(Boolean).pop() || parsed.pathname;
      urlName = pathname || parsed.hostname;
    } catch {
      urlName = req.url.split('/').pop()?.split('?')[0] || req.url;
    }

    const shortUrl = urlName.length > labelWidth ? urlName.slice(0, labelWidth - 1) + '…' : urlName.padEnd(labelWidth);
    const sizeKb = req.transferSize ? `${(req.transferSize / 1024).toFixed(1)}KB` : '0KB';
    const status = req.statusCode ? String(req.statusCode) : '---';

    lines.push(`${shortUrl} │ ${graph} │ +${Math.round(startOffset).toString().padStart(4)}ms (${Math.round(duration).toString().padStart(4)}ms, ${sizeKb.padStart(7)}, ${status})`);
  }

  if (valid.length > maxItems) {
    lines.push(`... and ${valid.length - maxItems} more network requests.`);
  }

  lines.push('─'.repeat(labelWidth + barWidth + 30));
  return lines.join('\n');
}

/**
 * Prints the ASCII waterfall directly to console from an LHR object or network items array.
 */
export function printLighthouseWaterfall(
  lhrOrItems: any,
  options?: WaterfallOptions
): void {
  const items: LighthouseNetworkItem[] = Array.isArray(lhrOrItems)
    ? lhrOrItems
    : lhrOrItems?.audits?.['network-requests']?.details?.items ??
      lhrOrItems?.audit?.networkRequests ??
      lhrOrItems?.networkRequests ??
      [];

  console.log(formatLighthouseWaterfall(items, options));
}
