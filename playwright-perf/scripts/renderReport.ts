/**
 * @file scripts/renderReport.ts
 * Renders reports/summary.md (plain Markdown) and reports/summary.html (plain HTML template,
 * no charting library) from the aggregated data produced by scripts/aggregate.ts.
 *
 * Implements Phase 7 reporting rules from AGENTS.md:
 * - Capabilities matrix & browser versions.
 * - Per-page Cross-Browser comparison table (firefox / webkit / chromium-unthrottled vs chromium)
 *   using ONLY genuinely measured values for deltas.
 * - Per-page, per-browser detailed tables: median, min/max, n, P95/P99 with n and low-confidence flags,
 *   and comparison against that browser's previous batch (delta + direction, no pass/fail verdicts).
 * - Strict Fallback display: ONLY for status === "unavailable", displays "<val> †chromium (<reason>)"
 *   and keeps it out of browser stats, previous-batch deltas, and cross-browser deltas.
 *   If chromium results are missing, displays a clear warning instead of a silent blank.
 * - "not_measured" values remain blank ("—") with their stated reason.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  runAggregation,
  BROWSER_PROJECTS,
  type BrowserProject,
  type FullAggregatedReport,
  type PageAggregation,
  type BrowserPageAggregation,
  type AggregatedMetric,
  type CrossBrowserCell,
} from './aggregate.ts';

function formatNum(val: number | null | undefined, unit: string = ''): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  const formatted = Number.isInteger(val) ? String(val) : String(Number(val.toFixed(4)));
  return unit ? `${formatted} ${unit}` : formatted;
}

function formatMetricMedianCell(m: AggregatedMetric): string {
  if (m.status === 'measured' && m.median !== null) {
    const base = formatNum(m.median, m.unit);
    const ratingBadge = m.rating ? ` [${m.rating}]` : '';
    return `${base}${ratingBadge} (n=${m.n})`;
  }
  if (m.status === 'unavailable') {
    if (m.fallback) {
      return `${m.fallback.marker} (unavailable: ${m.fallback.reason})`;
    }
    return `unavailable (${m.reason || 'unsupported by engine'})`;
  }
  return `— (not_measured: ${m.reason || 'not triggered'})`;
}

function formatMinMaxCell(m: AggregatedMetric): string {
  // Never mix fallback values into a browser's own min/max stats
  if (m.status !== 'measured' || m.min === null || m.max === null) {
    return '—';
  }
  return `${formatNum(m.min)} – ${formatNum(m.max, m.unit)} (n=${m.n})`;
}

function formatPercentileCell(m: AggregatedMetric, which: 'p95' | 'p99'): string {
  if (m.status !== 'measured') return '—';
  const p = m[which];
  if (p.value === null || p.n === 0) return '—';
  const flag = p.confidence === 'low' ? ` ⚠️low-conf` : '';
  return `${formatNum(p.value, m.unit)} (n=${p.n}${flag})`;
}

function formatBatchDeltaCell(m: AggregatedMetric): string {
  if (m.status === 'unavailable') {
    return '— (fallback excluded)';
  }
  if (m.status !== 'measured') {
    return '—';
  }
  const pb = m.previousBatch;
  if (pb.previousMedian === null || pb.delta === null) {
    return '— (no prior batch)';
  }
  if (pb.delta === 0) {
    return `0 ${m.unit} (0.00% =) [prev: ${formatNum(pb.previousMedian, m.unit)}, n=${pb.previousN}]`;
  }
  const sign = pb.delta > 0 ? '+' : '';
  const arrow = pb.delta > 0 ? '▲' : '▼';
  const pctStr = pb.deltaPercent !== null ? ` (${sign}${pb.deltaPercent}%)` : '';
  return `${sign}${formatNum(pb.delta, m.unit)}${pctStr} ${arrow} [prev: ${formatNum(pb.previousMedian, m.unit)}, n=${pb.previousN}]`;
}

function formatCrossBrowserCell(cell: CrossBrowserCell): string {
  if (cell.status === 'missing_browser_runs') {
    return `— (${cell.reason || 'no runs recorded'})`;
  }
  if (cell.status === 'unavailable') {
    if (cell.fallback) {
      return `${cell.fallback.marker} (unavailable: ${cell.fallback.reason}) [no delta]`;
    }
    return `unavailable (${cell.reason || 'unsupported'}) [no delta]`;
  }
  if (cell.status === 'not_measured') {
    return `— (not_measured: ${cell.reason || 'not triggered'})`;
  }
  // status === 'measured'
  const valStr = `${formatNum(cell.median, cell.unit)} (n=${cell.n})`;
  if (cell.deltaVsChromium === null) {
    return `${valStr} [no chromium ref for delta]`;
  }
  if (cell.deltaVsChromium === 0) {
    return `${valStr} (0 ${cell.unit}, =)`;
  }
  const sign = cell.deltaVsChromium > 0 ? '+' : '';
  const arrow = cell.deltaVsChromium > 0 ? '▲' : '▼';
  const pct = cell.deltaPercentVsChromium !== null ? `, ${sign}${cell.deltaPercentVsChromium}%` : '';
  return `${valStr} (${sign}${formatNum(cell.deltaVsChromium, cell.unit)}${pct} ${arrow})`;
}

/**
 * Generates plain Markdown summary report (reports/summary.md).
 */
export function renderMarkdownReport(report: FullAggregatedReport): string {
  const lines: string[] = [];

  lines.push(`# Playwright Web Performance & Accessibility Suite — Summary Report`);
  lines.push(`Generated at: \`${report.generatedAt}\``);
  lines.push('');

  // Legend & Honesty Contract
  lines.push(`## 1. Legend & Measurement Contract`);
  lines.push(`- **\`†chromium\` (Fallback Marker)**: Shown **only** when a metric has status \`unavailable\` (the browser engine lacks the underlying API or CDP). Displays the **chromium (throttled reference)** median for the same page so readers have a reference point. **Fallback values are strictly excluded** from that browser's own min/max/median stats, excluded from previous-batch deltas, and excluded from cross-browser deltas.`);
  lines.push(`- **\`not_measured\`**: The browser engine supports the metric, but nothing triggered it during the run (e.g., \`INP\` on a page with no scripted interactions configured in \`config/pages.json\`). Never filled by fallback; remains blank (\`—\`) with the stated reason.`);
  lines.push(`- **Sample Counts (\`n\`) & Percentile Confidence**: Every statistic prints \`n\`. \`P95\` is flagged \`⚠️low-conf\` when \`n < 20\`; \`P99\` is flagged \`⚠️low-conf\` when \`n < 100\`.`);
  lines.push(`- **Batch Comparison**: Compares each browser's current batch median against its own previous batch median (\`▲\` higher, \`▼\` lower, \`=\` unchanged). No pass/fail verdicts are emitted unless a budget is defined.`);
  lines.push('');

  // Capabilities Section
  lines.push(`## 2. Runtime Browser Capabilities Matrix`);
  const capBrowsers = Object.keys(report.capabilities);
  if (capBrowsers.length === 0) {
    lines.push(`> No capability probe files found in \`results/capabilities/\`. Run \`npx playwright test tests/capabilities.spec.ts\`.`);
  } else {
    lines.push(`| Capability / Feature | ${capBrowsers.map((b) => `**${b}** (${report.capabilities[b].browserVersion})`).join(' | ')} |`);
    lines.push(`|---|${capBrowsers.map(() => '---').join('|')}|`);
    lines.push(
      `| **CDP Session (\`newCDPSession\`)** | ${capBrowsers
        .map((b) => (report.capabilities[b].cdp.supported ? '✅ Supported' : `❌ Unsupported (${report.capabilities[b].cdp.reason || 'no CDP'})`))
        .join(' | ')} |`
    );
    lines.push(
      `| **\`request.sizes()\`** | ${capBrowsers
        .map((b) => (report.capabilities[b].requestSizes.supported ? '✅ Usable' : `❌ Unavailable`))
        .join(' | ')} |`
    );
    lines.push(
      `| **\`request.timing()\`** | ${capBrowsers
        .map((b) => (report.capabilities[b].requestTiming.supported ? '✅ Usable' : `❌ Unavailable`))
        .join(' | ')} |`
    );
    lines.push(
      `| **Navigation Timing Entries** | ${capBrowsers
        .map((b) => (report.capabilities[b].performanceEntries.navigation ? '✅ Yes' : '❌ No'))
        .join(' | ')} |`
    );
    lines.push(
      `| **Paint Entries (\`paint\`)** | ${capBrowsers
        .map((b) => (report.capabilities[b].performanceEntries.paint ? '✅ Yes' : '❌ No'))
        .join(' | ')} |`
    );
    lines.push(
      `| **Resource Timing Entries** | ${capBrowsers
        .map((b) => (report.capabilities[b].performanceEntries.resource ? '✅ Yes' : '❌ No'))
        .join(' | ')} |`
    );

    for (const entryType of report.supportedEntryTypesMatrix.allObservedTypes) {
      lines.push(
        `| \`supportedEntryTypes: ${entryType}\` | ${capBrowsers
          .map((b) =>
            (report.supportedEntryTypesMatrix.byBrowser[b] || []).includes(entryType)
              ? '✅ Supported'
              : '❌ Missing'
          )
          .join(' | ')} |`
      );
    }
  }
  lines.push('');

  // Per-Page Reports
  lines.push(`## 3. Page Reports`);
  lines.push('');

  for (const page of report.pages) {
    lines.push(`---`);
    lines.push(`### Page: ${page.pageName} (\`${page.pageId}\`)`);
    lines.push(`- **URL**: \`${page.url}\``);
    lines.push(`- **Requires Auth**: \`${page.requiresAuth}\``);
    lines.push('');

    const recordedBrowsers = Object.keys(page.browsers) as (keyof typeof page.browsers)[];
    if (recordedBrowsers.length === 0 && Object.keys(page.accessibility).length === 0) {
      lines.push(
        `> _No benchmark or accessibility runs recorded yet for \`${page.pageId}\`${page.requiresAuth ? ' (requires authentication state in .auth/vest.json)' : ''}._`
      );
      lines.push('');
      continue;
    }

    if (!page.chromiumReferenceAvailable && recordedBrowsers.length > 0) {
      lines.push(
        `> ⚠️ **Missing Chromium Reference Baseline**: ${page.chromiumMissingMessage}`
      );
      lines.push('');
    }

    // 3.1 Cross-Browser Table
    if (recordedBrowsers.length > 0) {
      lines.push(`#### 3.1 Cross-Browser Comparison vs Chromium Reference (\`${page.pageId}\`)`);
      lines.push(
        `_Note: Cross-browser deltas are computed **strictly from genuinely measured values**. Metrics with status \`unavailable\` display \`†chromium\` fallback for reference only and never compute a fake delta._`
      );
      lines.push('');
      lines.push(
        `| Metric | chromium (throttled ref) | chromium-unthrottled (vs ref) | firefox (vs ref) | webkit (vs ref) |`
      );
      lines.push(`|---|---|---|---|---|`);

      for (const row of page.crossBrowserTable) {
        let refCell = '—';
        if (!row.chromiumRef.present) {
          refCell = `⚠️ missing chromium runs (${row.chromiumRef.reason})`;
        } else if (row.chromiumRef.status === 'measured' && row.chromiumRef.median !== null) {
          refCell = `${formatNum(row.chromiumRef.median, row.unit)} (n=${row.chromiumRef.n})`;
        } else if (row.chromiumRef.status === 'unavailable') {
          refCell = `unavailable (${row.chromiumRef.reason || 'unsupported'})`;
        } else {
          refCell = `— (not_measured: ${row.chromiumRef.reason || 'not triggered'})`;
        }

        const cuCell = formatCrossBrowserCell(row.comparisons['chromium-unthrottled']);
        const ffCell = formatCrossBrowserCell(row.comparisons.firefox);
        const wkCell = formatCrossBrowserCell(row.comparisons.webkit);

        lines.push(`| **${row.label}** | ${refCell} | ${cuCell} | ${ffCell} | ${wkCell} |`);
      }
      lines.push('');
    }

    // 3.2 Per-Browser Detailed Tables
    for (const project of BROWSER_PROJECTS) {
      const bAgg = page.browsers[project];
      if (!bAgg) continue;

      lines.push(
        `#### 3.2 Detailed Browser Report: \`${project}\` (v${bAgg.browserVersion}) — \`${page.pageId}\``
      );
      lines.push(
        `- **Current Batch Runs**: \`n = ${bAgg.currentBatchRunCount}\` (\`${bAgg.currentBatchTimestamps.first}\` → \`${bAgg.currentBatchTimestamps.last}\`)`
      );
      lines.push(`- **Previous Batch Runs**: \`n = ${bAgg.previousBatchRunCount}\``);
      lines.push(
        `- **Throttling**: \`applied = ${bAgg.throttling.applied}\`${bAgg.throttling.reason ? ` (${bAgg.throttling.reason})` : ''}`
      );
      lines.push('');

      lines.push(
        `| Metric | Median (n) | Min – Max | P95 (n) | P99 (n) | vs Previous Batch (Delta & Direction) |`
      );
      lines.push(`|---|---|---|---|---|---|`);

      for (const m of Object.values(bAgg.metrics)) {
        lines.push(
          `| **${m.label}** | ${formatMetricMedianCell(m)} | ${formatMinMaxCell(m)} | ${formatPercentileCell(m, 'p95')} | ${formatPercentileCell(m, 'p99')} | ${formatBatchDeltaCell(m)} |`
        );
      }
      lines.push('');

      // API Call Latencies & Runtime Health Summary
      const api = bAgg.apiLatencySummary;
      const p95Flag = api.p95Ms.confidence === 'low' ? ' ⚠️low-conf (n<20)' : '';
      const p99Flag = api.p99Ms.confidence === 'low' ? ' ⚠️low-conf (n<100)' : '';
      lines.push(`**Runtime & Pooled API Call Health (\`${project}\`)**:`);
      lines.push(
        `- **Pooled XHR/Fetch Calls Across Batch**: Total calls = \`${api.totalCallsAcrossBatch}\`, Failed calls = \`${api.failedCallsAcrossBatch}\`, Error rate = \`${api.errorRatePercent}%\`, Timed latency samples (\`n\`) = \`${api.sampleCount}\``
      );
      if (api.sampleCount > 0) {
        lines.push(
          `- **Pooled API Latency Distribution (n=${api.sampleCount})**: Median = \`${formatNum(api.medianMs, 'ms')}\`, Min–Max = \`${formatNum(api.minMs)} – ${formatNum(api.maxMs, 'ms')}\`, P95 = \`${formatNum(api.p95Ms.value, 'ms')} (n=${api.p95Ms.n}${p95Flag})\`, P99 = \`${formatNum(api.p99Ms.value, 'ms')} (n=${api.p99Ms.n}${p99Flag})\``
        );
      } else {
        lines.push(`- **Pooled API Latency Distribution**: \`— (n=0 timed API samples)\``);
      }
      lines.push(
        `- **Runtime Errors Across Batch**: Page errors = \`${bAgg.runtimeIssuesSummary.totalPageErrors}\`, Console errors = \`${bAgg.runtimeIssuesSummary.totalConsoleErrors}\`, Failed network requests = \`${bAgg.runtimeIssuesSummary.totalFailedRequests}\``
      );
      if (bAgg.slowRequestsSummary.count > 0) {
        lines.push(
          `- **Slow Requests (> ${bAgg.slowRequestsSummary.thresholdMs} ms)**: ${bAgg.slowRequestsSummary.urls.map((u) => `\`${u.url}\` (${u.maxDurationMs} ms, ${u.resourceType})`).join(', ')}`
        );
      } else {
        lines.push(`- **Slow Requests (> ${bAgg.slowRequestsSummary.thresholdMs} ms)**: None (\`0\`)`);
      }
      lines.push('');
    }

    // 3.2b Warm-Cache Runs (Clearly Labeled & Excluded from Cold Comparisons)
    const warmBrowsers = Object.keys(page.warmCacheBrowsers || {}) as BrowserProject[];
    if (warmBrowsers.length > 0) {
      lines.push(
        `#### 3.2b Labeled Warm-Cache Runs (\`WARM_CACHE=1\` — Strictly Excluded from Cold-Cache Comparisons)`
      );
      lines.push(
        `_Note: These runs were executed with a pre-warmed browser context cache (\`warmCache: true\`, \`cacheMode: "warm"\`). Per \`AGENTS.md\` Section 4, warm-cache runs are never mixed into cold-cache statistics, cold batch deltas, or the cross-browser comparison table._`
      );
      lines.push('');
      for (const project of BROWSER_PROJECTS) {
        const wAgg = page.warmCacheBrowsers?.[project];
        if (!wAgg) continue;

        lines.push(
          `**Warm-Cache Browser Report: \`${project}\` (v${wAgg.browserVersion}) — \`cacheMode: "warm"\`, \`n = ${wAgg.currentBatchRunCount}\`**`
        );
        lines.push('');
        lines.push(`| Metric | Warm-Cache Median (n) | Warm-Cache Min – Max | Warm-Cache P95 (n) |`);
        lines.push(`|---|---|---|---|`);
        for (const m of Object.values(wAgg.metrics)) {
          lines.push(
            `| **${m.label}** | ${formatMetricMedianCell(m)} | ${formatMinMaxCell(m)} | ${formatPercentileCell(m, 'p95')} |`
          );
        }
        lines.push('');
      }
    }

    // 3.3 Accessibility Summary for this Page
    const a11yBrowsers = Object.keys(page.accessibility) as ('chromium' | 'firefox' | 'webkit')[];
    if (a11yBrowsers.length > 0) {
      lines.push(`#### 3.3 Accessibility Audit (\`@axe-core/playwright\`) — \`${page.pageId}\``);
      lines.push(`| Browser | Critical | Serious | Moderate | Minor | Total Rules | Total Nodes |`);
      lines.push(`|---|---|---|---|---|---|---|`);
      for (const b of a11yBrowsers) {
        const a = page.accessibility[b]!.accessibility;
        lines.push(
          `| **${b}** | ${a.countsByImpact.Critical.value ?? 0} | ${a.countsByImpact.Serious.value ?? 0} | ${a.countsByImpact.Moderate.value ?? 0} | ${a.countsByImpact.Minor.value ?? 0} | ${a.totalViolationRules.value ?? 0} | ${a.totalAffectedNodes.value ?? 0} |`
        );
      }
      lines.push('');

      const firstA11y = page.accessibility[a11yBrowsers[0]]!.accessibility;
      if (firstA11y.crossBrowserDiscrepancies.hasDiscrepancies) {
        lines.push(`**⚠️ Cross-Browser Accessibility Discrepancies**:`);
        for (const d of firstA11y.crossBrowserDiscrepancies.rules) {
          lines.push(
            `- Rule \`${d.ruleId}\` (${d.impact}): present in \`${d.presentInBrowsers.join(', ')}\`, missing in \`${d.missingInBrowsers.join(', ')}\` — ${d.description}`
          );
        }
        lines.push('');
      } else {
        lines.push(
          `- **Cross-Browser Rule Consistency**: All evaluated browsers (\`${firstA11y.crossBrowserDiscrepancies.evaluatedBrowsers.join(', ')}\`) reported identical WCAG violation rules.`
        );
        lines.push('');
      }

      // List violation rule details from first browser (plus any browser-specific rules)
      const shownRules = new Map<string, { browser: string; v: any }>();
      for (const b of a11yBrowsers) {
        const groups = page.accessibility[b]!.accessibility.groupedByImpact;
        for (const v of [...groups.Critical, ...groups.Serious, ...groups.Moderate, ...groups.Minor]) {
          if (!shownRules.has(v.id)) {
            shownRules.set(v.id, { browser: b, v });
          }
        }
      }

      if (shownRules.size > 0) {
        lines.push(`| Impact | Rule ID | WCAG Tags | Nodes | Description | Sample Selectors |`);
        lines.push(`|---|---|---|---|---|---|`);
        for (const { v } of shownRules.values()) {
          const sampleSels = v.affectedSelectors.slice(0, 3).map((s: string) => `\`${s}\``).join(', ');
          const more = v.affectedSelectors.length > 3 ? ` (+${v.affectedSelectors.length - 3} more)` : '';
          lines.push(
            `| **${v.impact.toUpperCase()}** | \`${v.id}\` | ${v.wcagTags.join(', ')} | ${v.nodeCount} | ${v.description} | ${sampleSels}${more} |`
          );
        }
        lines.push('');
      }
    }
  }

  // Known Limitations
  lines.push(`---`);
  lines.push(`## 4. Known Limitations`);
  lines.push(`- Lab data is not real-user data. Compare results only from the same machine.`);
  lines.push(`- INP reflects only scripted interactions, and Playwright's synthetic input is instant.`);
  lines.push(`- CDP throttling is request-level and does not throttle DNS/TCP/TLS.`);
  lines.push(`- Cold cache is browser-context-level only; OS DNS and CDN caches persist across runs.`);
  lines.push(`- Percentiles require sufficient sample sizes; always check \`n\` and \`⚠️low-conf\` flags.`);
  lines.push(`- \`@axe-core/playwright\` covers automated WCAG checks only.`);
  lines.push('');

  return lines.join('\n');
}

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a self-contained HTML summary report (reports/summary.html) with plain HTML/CSS.
 */
export function renderHtmlReport(report: FullAggregatedReport): string {
  const capBrowsers = Object.keys(report.capabilities);

  const pageSectionsHtml = report.pages
    .map((page) => {
      const recordedBrowsers = Object.keys(page.browsers) as (keyof typeof page.browsers)[];
      const a11yBrowsers = Object.keys(page.accessibility) as ('chromium' | 'firefox' | 'webkit')[];

      if (recordedBrowsers.length === 0 && a11yBrowsers.length === 0) {
        return `
        <section class="card">
          <h2>${escapeHtml(page.pageName)} (<code>${escapeHtml(page.pageId)}</code>)</h2>
          <p class="meta">URL: <a href="${escapeHtml(page.url)}">${escapeHtml(page.url)}</a> | Requires Auth: <code>${page.requiresAuth}</code></p>
          <div class="notice">No benchmark or accessibility runs recorded yet for <code>${escapeHtml(page.pageId)}</code>.</div>
        </section>`;
      }

      const missingRefBanner =
        !page.chromiumReferenceAvailable && recordedBrowsers.length > 0
          ? `<div class="warning-banner"><strong>⚠️ Missing Chromium Reference Baseline:</strong> ${escapeHtml(page.chromiumMissingMessage || '')}</div>`
          : '';

      const crossBrowserRowsHtml = page.crossBrowserTable
        .map((row) => {
          let refCell = '—';
          if (!row.chromiumRef.present) {
            refCell = `<span class="badge-warn">⚠️ missing chromium runs (${escapeHtml(row.chromiumRef.reason || '')})</span>`;
          } else if (row.chromiumRef.status === 'measured' && row.chromiumRef.median !== null) {
            refCell = `<strong>${escapeHtml(formatNum(row.chromiumRef.median, row.unit))}</strong> <span class="muted">(n=${row.chromiumRef.n})</span>`;
          } else if (row.chromiumRef.status === 'unavailable') {
            refCell = `<span class="badge-unavail">unavailable (${escapeHtml(row.chromiumRef.reason || '')})</span>`;
          } else {
            refCell = `<span class="muted">— (not_measured: ${escapeHtml(row.chromiumRef.reason || '')})</span>`;
          }

          const renderComp = (c: CrossBrowserCell) => {
            if (c.status === 'unavailable' && c.fallback) {
              return `<span class="badge-fallback">${escapeHtml(c.fallback.marker)}</span> <div class="small-reason">unavailable: ${escapeHtml(c.fallback.reason)} (excluded from delta)</div>`;
            }
            return escapeHtml(formatCrossBrowserCell(c));
          };

          return `<tr>
            <td><strong>${escapeHtml(row.label)}</strong></td>
            <td>${refCell}</td>
            <td>${renderComp(row.comparisons['chromium-unthrottled'])}</td>
            <td>${renderComp(row.comparisons.firefox)}</td>
            <td>${renderComp(row.comparisons.webkit)}</td>
          </tr>`;
        })
        .join('\n');

      const browserTablesHtml = BROWSER_PROJECTS.map((project) => {
        const bAgg = page.browsers[project];
        if (!bAgg) return '';

        const metricRows = Object.values(bAgg.metrics)
          .map((m) => {
            let medHtml = escapeHtml(formatMetricMedianCell(m));
            if (m.status === 'unavailable' && m.fallback) {
              medHtml = `<span class="badge-fallback">${escapeHtml(m.fallback.marker)}</span><div class="small-reason">unavailable: ${escapeHtml(m.fallback.reason)}</div>`;
            } else if (m.status === 'not_measured') {
              medHtml = `<span class="muted">${escapeHtml(formatMetricMedianCell(m))}</span>`;
            }

            return `<tr>
              <td><strong>${escapeHtml(m.label)}</strong></td>
              <td>${medHtml}</td>
              <td>${escapeHtml(formatMinMaxCell(m))}</td>
              <td>${escapeHtml(formatPercentileCell(m, 'p95'))}</td>
              <td>${escapeHtml(formatPercentileCell(m, 'p99'))}</td>
              <td>${escapeHtml(formatBatchDeltaCell(m))}</td>
            </tr>`;
          })
          .join('\n');

        const api = bAgg.apiLatencySummary;
        const p95Flag = api.p95Ms.confidence === 'low' ? ' ⚠️low-conf (n<20)' : '';
        const p99Flag = api.p99Ms.confidence === 'low' ? ' ⚠️low-conf (n<100)' : '';

        return `
        <div class="browser-block">
          <h3>Browser: <code>${escapeHtml(project)}</code> (v${escapeHtml(bAgg.browserVersion)})</h3>
          <p class="meta">
            Current Batch: <code>n=${bAgg.currentBatchRunCount}</code> |
            Previous Batch: <code>n=${bAgg.previousBatchRunCount}</code> |
            Throttling: <code>applied=${bAgg.throttling.applied}</code> ${bAgg.throttling.reason ? `(${escapeHtml(bAgg.throttling.reason)})` : ''}
          </p>
          <table>
            <thead>
              <tr>
                <th>Metric</th>
                <th>Median (n)</th>
                <th>Min – Max</th>
                <th>P95 (n)</th>
                <th>P99 (n)</th>
                <th>vs Previous Batch</th>
              </tr>
            </thead>
            <tbody>
              ${metricRows}
            </tbody>
          </table>
          <div class="api-box">
            <strong>Pooled API &amp; Runtime Health (<code>${escapeHtml(project)}</code>):</strong>
            Total API Calls: <code>${api.totalCallsAcrossBatch}</code> |
            Failed Calls: <code>${api.failedCallsAcrossBatch}</code> |
            Error Rate: <code>${api.errorRatePercent}%</code> |
            Latency Samples: <code>n=${api.sampleCount}</code>
            ${
              api.sampleCount > 0
                ? `| Median: <code>${escapeHtml(formatNum(api.medianMs, 'ms'))}</code> | P95: <code>${escapeHtml(formatNum(api.p95Ms.value, 'ms'))} (n=${api.p95Ms.n}${escapeHtml(p95Flag)})</code> | P99: <code>${escapeHtml(formatNum(api.p99Ms.value, 'ms'))} (n=${api.p99Ms.n}${escapeHtml(p99Flag)})</code>`
                : ''
            }
            | Page Errors: <code>${bAgg.runtimeIssuesSummary.totalPageErrors}</code>
            | Console Errors: <code>${bAgg.runtimeIssuesSummary.totalConsoleErrors}</code>
            | Failed Requests: <code>${bAgg.runtimeIssuesSummary.totalFailedRequests}</code>
          </div>
        </div>`;
      }).join('\n');

      const warmBrowsers = Object.keys(page.warmCacheBrowsers || {}) as BrowserProject[];
      const warmBrowserTablesHtml = warmBrowsers.length > 0
        ? `
        <div style="margin-top: 24px; padding: 16px; background: #fffbeb; border: 1px solid #fef3c7; border-radius: 6px;">
          <h3 style="color: #92400e; margin-top: 0;">Labeled Warm-Cache Runs (<code>WARM_CACHE=1</code> — Strictly Excluded from Cold Comparisons)</h3>
          <p style="color: #78350f; font-size: 0.9em;"><em>These runs were executed with a pre-warmed browser context cache (<code>warmCache: true</code>, <code>cacheMode: "warm"</code>). Per <code>AGENTS.md</code> Section 4, warm-cache runs are never mixed into cold-cache statistics, cold batch deltas, or the cross-browser comparison table.</em></p>
          ${BROWSER_PROJECTS.map((project) => {
            const wAgg = page.warmCacheBrowsers?.[project];
            if (!wAgg) return '';
            const wRows = Object.values(wAgg.metrics).map((m) => {
              return `<tr>
                <td><strong>${escapeHtml(m.label)}</strong></td>
                <td>${escapeHtml(formatMetricMedianCell(m))}</td>
                <td>${escapeHtml(formatMinMaxCell(m))}</td>
                <td>${escapeHtml(formatPercentileCell(m, 'p95'))}</td>
              </tr>`;
            }).join('\n');
            return `
            <h4>Warm-Cache Browser: <code>${escapeHtml(project)}</code> (v${escapeHtml(wAgg.browserVersion)}) — <code>cacheMode: "warm"</code>, <code>n = ${wAgg.currentBatchRunCount}</code></h4>
            <table>
              <thead>
                <tr>
                  <th>Metric</th>
                  <th>Warm-Cache Median (n)</th>
                  <th>Warm-Cache Min – Max</th>
                  <th>Warm-Cache P95 (n)</th>
                </tr>
              </thead>
              <tbody>
                ${wRows}
              </tbody>
            </table>`;
          }).join('\n')}
        </div>`
        : '';

      return `
      <section class="card">
        <h2>Page: ${escapeHtml(page.pageName)} (<code>${escapeHtml(page.pageId)}</code>)</h2>
        <p class="meta">URL: <a href="${escapeHtml(page.url)}">${escapeHtml(page.url)}</a> | Requires Auth: <code>${page.requiresAuth}</code></p>
        ${missingRefBanner}
        <h3>Cross-Browser Comparison vs Chromium Reference</h3>
        <table>
          <thead>
            <tr>
              <th>Metric</th>
              <th>chromium (throttled ref)</th>
              <th>chromium-unthrottled (vs ref)</th>
              <th>firefox (vs ref)</th>
              <th>webkit (vs ref)</th>
            </tr>
          </thead>
          <tbody>
            ${crossBrowserRowsHtml}
          </tbody>
        </table>
        ${browserTablesHtml}
        ${warmBrowserTablesHtml}
      </section>`;
    })
    .join('\n');

  const capTableHtml =
    capBrowsers.length > 0
      ? `<table>
          <thead>
            <tr>
              <th>Capability / Entry Type</th>
              ${capBrowsers.map((b) => `<th>${escapeHtml(b)} (v${escapeHtml(report.capabilities[b].browserVersion)})</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>CDP Session</strong></td>
              ${capBrowsers.map((b) => `<td>${report.capabilities[b].cdp.supported ? '✅ Supported' : `❌ Unsupported (${escapeHtml(report.capabilities[b].cdp.reason || '')})`}</td>`).join('')}
            </tr>
            <tr>
              <td><strong>request.sizes()</strong></td>
              ${capBrowsers.map((b) => `<td>${report.capabilities[b].requestSizes.supported ? '✅ Usable' : '❌ Unavailable'}</td>`).join('')}
            </tr>
            <tr>
              <td><strong>request.timing()</strong></td>
              ${capBrowsers.map((b) => `<td>${report.capabilities[b].requestTiming.supported ? '✅ Usable' : '❌ Unavailable'}</td>`).join('')}
            </tr>
            ${report.supportedEntryTypesMatrix.allObservedTypes
              .map(
                (t) => `<tr>
                  <td><code>supportedEntryTypes: ${escapeHtml(t)}</code></td>
                  ${capBrowsers
                    .map(
                      (b) =>
                        `<td>${(report.supportedEntryTypesMatrix.byBrowser[b] || []).includes(t) ? '✅ Supported' : '❌ Missing'}</td>`
                    )
                    .join('')}
                </tr>`
              )
              .join('\n')}
          </tbody>
        </table>`
      : `<p>No capability files found.</p>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Playwright Web Performance &amp; Accessibility Report</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, sans-serif;
      background: #f8fafc;
      color: #0f172a;
      margin: 0;
      padding: 24px;
      line-height: 1.5;
    }
    h1, h2, h3 { margin-top: 0; color: #0f172a; }
    .container { max-width: 1440px; margin: 0 auto; }
    .card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 20px;
      margin-bottom: 24px;
      box-shadow: 0 1px 2px rgba(0,0,0,0.03);
    }
    .meta { color: #475569; font-size: 0.9rem; margin-bottom: 12px; }
    .legend-list { margin: 0; padding-left: 20px; font-size: 0.92rem; color: #334155; }
    .legend-list li { margin-bottom: 6px; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 18px;
      font-size: 0.85rem;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 8px 10px;
      text-align: left;
      vertical-align: top;
    }
    th { background: #f1f5f9; font-weight: 600; }
    tr:nth-child(even) td { background: #f8fafc; }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      background: #f1f5f9;
      padding: 2px 5px;
      border-radius: 4px;
      font-size: 0.82rem;
    }
    .badge-fallback {
      display: inline-block;
      background: #fef3c7;
      color: #92400e;
      border: 1px solid #f59e0b;
      padding: 2px 6px;
      border-radius: 4px;
      font-weight: 600;
      font-size: 0.8rem;
    }
    .badge-warn {
      display: inline-block;
      background: #fee2e2;
      color: #991b1b;
      border: 1px solid #f87171;
      padding: 2px 6px;
      border-radius: 4px;
      font-weight: 600;
      font-size: 0.8rem;
    }
    .warning-banner {
      background: #fef2f2;
      border-left: 4px solid #ef4444;
      color: #7f1d1d;
      padding: 12px 16px;
      margin-bottom: 16px;
      border-radius: 4px;
      font-size: 0.9rem;
    }
    .notice {
      background: #f1f5f9;
      padding: 12px;
      border-radius: 4px;
      color: #475569;
    }
    .small-reason {
      font-size: 0.76rem;
      color: #64748b;
      margin-top: 2px;
    }
    .muted { color: #64748b; }
    .browser-block {
      margin-top: 20px;
      padding-top: 16px;
      border-top: 1px dashed #cbd5e1;
    }
    .api-box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      padding: 10px 14px;
      border-radius: 6px;
      font-size: 0.85rem;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="card">
      <h1>Playwright Web Performance &amp; Accessibility Report</h1>
      <p class="meta">Generated at: <code>${escapeHtml(report.generatedAt)}</code></p>
      <h3>Legend &amp; Honesty Rules</h3>
      <ul class="legend-list">
        <li><strong><code>†chromium</code> (Fallback Marker):</strong> Shown <em>only</em> when a metric's status is <code>unavailable</code> in that browser engine. Uses the <code>chromium</code> (throttled reference) median for the same page. Kept strictly out of that browser's own stats, previous-batch comparisons, and cross-browser deltas.</li>
        <li><strong><code>not_measured</code>:</strong> Engine supports the metric, but no trigger occurred (e.g., <code>INP</code> with no configured interactions). Never filled by fallback; remains blank (<code>—</code>) with its reason.</li>
        <li><strong>Percentiles &amp; Sample Size (<code>n</code>):</strong> Every metric displays <code>n</code>. P95 is flagged <code>⚠️low-conf</code> under 20 samples; P99 is flagged under 100 samples.</li>
      </ul>
    </div>

    <div class="card">
      <h2>Runtime Browser Capabilities Matrix</h2>
      ${capTableHtml}
    </div>

    ${pageSectionsHtml}
  </div>
</body>
</html>`;
}

/**
 * Main entrypoint for rendering reports/summary.md and reports/summary.html.
 */
export function generateReports(): { mdPath: string; htmlPath: string } {
  const aggregated = runAggregation();

  const reportsDir = path.resolve(process.cwd(), 'reports');
  if (!fs.existsSync(reportsDir)) {
    fs.mkdirSync(reportsDir, { recursive: true });
  }

  const mdContent = renderMarkdownReport(aggregated);
  const mdPath = path.join(reportsDir, 'summary.md');
  fs.writeFileSync(mdPath, mdContent, 'utf-8');
  console.log(`[Report] Wrote Markdown summary to ${mdPath}`);

  const htmlContent = renderHtmlReport(aggregated);
  const htmlPath = path.join(reportsDir, 'summary.html');
  fs.writeFileSync(htmlPath, htmlContent, 'utf-8');
  console.log(`[Report] Wrote HTML summary to ${htmlPath}`);

  return { mdPath, htmlPath };
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  generateReports();
}
