/**
 * @file src/collectors/evidence/cssCoverage.ts
 * CSS usage collector (Chromium only via page.coverage).
 */
import type { Page } from '@playwright/test';
import type { CssCoverageEvidence, ErrorSection, UnsupportedSection } from './types.ts';
import { truncateUrl } from './types.ts';

export async function startCssCoverage(page: Page, browserName: string): Promise<boolean> {
  if (browserName !== 'chromium') return false;
  try {
    await page.coverage.startCSSCoverage();
    return true;
  } catch {
    return false;
  }
}

export async function stopCssCoverage(
  page: Page,
  started: boolean,
  blockingUrls: Set<string>
): Promise<CssCoverageEvidence | UnsupportedSection | ErrorSection> {
  if (!started) return { unsupported: true };
  try {
    const entries = await page.coverage.stopCSSCoverage();
    const mapped = entries
      .map((entry) => {
        const totalBytes = entry.text ? entry.text.length : 0;
        let usedBytes = 0;
        for (const range of entry.ranges) {
          usedBytes += Math.max(0, range.end - range.start);
        }
        return {
          url: truncateUrl(entry.url),
          totalBytes,
          usedBytes: Math.min(usedBytes, totalBytes),
          isBlocking: blockingUrls.has(entry.url),
        };
      })
      .sort((a, b) => b.totalBytes - b.usedBytes - (a.totalBytes - a.usedBytes))
      .slice(0, 10);

    return { entries: mapped };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
