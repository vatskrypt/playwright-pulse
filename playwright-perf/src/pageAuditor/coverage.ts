import type { Page } from '@playwright/test';

export type CoverageSummary = { status: 'measured' | 'unavailable'; source: string; totalBytes: number; usedBytes: number; unusedCandidates: Array<{ url: string; totalBytes: number; usedBytes: number; unusedBytes: number }>; reason?: string };

export async function startPageCoverage(page: Page): Promise<{ stop: () => Promise<{ javascript: CoverageSummary; css: CoverageSummary }> }> {
  const unavailable = (reason: string): CoverageSummary => ({ status: 'unavailable', source: 'Playwright coverage API', totalBytes: 0, usedBytes: 0, unusedCandidates: [], reason });
  const summarize = (entries: any[]): CoverageSummary => {
    const rows = entries.map((entry: any) => {
      const totalBytes = typeof entry.text === 'string' ? entry.text.length : (entry.functions || []).reduce((sum: number, fn: any) => sum + (fn.ranges || []).reduce((inner: number, range: any) => inner + Math.max(0, (range.endOffset ?? 0) - (range.startOffset ?? 0)), 0), 0);
      const usedBytes = Array.isArray(entry.ranges) ? entry.ranges.reduce((sum: number, range: any) => sum + Math.max(0, (range.end ?? 0) - (range.start ?? 0)), 0) : (entry.functions || []).reduce((sum: number, fn: any) => sum + (fn.ranges || []).filter((range: any) => range.count > 0).reduce((inner: number, range: any) => inner + Math.max(0, (range.endOffset ?? 0) - (range.startOffset ?? 0)), 0), 0);
      return { url: entry.url, totalBytes, usedBytes, unusedBytes: Math.max(0, totalBytes - usedBytes) };
    });
    return { status: 'measured', source: 'Playwright coverage API', totalBytes: rows.reduce((sum, row) => sum + row.totalBytes, 0), usedBytes: rows.reduce((sum, row) => sum + row.usedBytes, 0), unusedCandidates: rows.filter((row) => row.unusedBytes > 0).sort((a, b) => b.unusedBytes - a.unusedBytes).slice(0, 20) };
  };
  try {
    await page.coverage.startJSCoverage({ resetOnNavigation: false, reportAnonymousScripts: true });
    await page.coverage.startCSSCoverage({ resetOnNavigation: false });
    return { stop: async () => { try { const [javascript, css] = await Promise.all([page.coverage.stopJSCoverage(), page.coverage.stopCSSCoverage()]); return { javascript: summarize(javascript), css: summarize(css) }; } catch (error) { const reason = error instanceof Error ? error.message : String(error); return { javascript: unavailable(reason), css: unavailable(reason) }; } } };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { stop: async () => ({ javascript: unavailable(reason), css: unavailable(reason) }) };
  }
}
