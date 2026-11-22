import fs from 'node:fs/promises';
import path from 'node:path';
import { getInsightsForPage } from '../src/insights';
import { buildAiPayload } from '../src/ai/buildPayload';
import { explainPage } from '../src/ai/explain';
import { readAiEnvConfig } from '../src/ai/providers';
import type { Mode, MonitorBrowser, MonitorHistoryReport, MonitorIndex, MonitorPageReport } from '../src/types/monitor';

async function main() {
  const cfg = readAiEnvConfig();
  if (!cfg.enabled) {
    console.log('[generate-ai-insights] GEMINI_API_KEY or GEMINI_MODEL not set; skipping.');
    return;
  }

  const dataDir = path.resolve(process.cwd(), 'public', 'data');
  const indexRaw = await fs.readFile(path.join(dataDir, 'index.json'), 'utf8');
  const index = JSON.parse(indexRaw) as MonitorIndex;

  const out: Record<string, unknown> = {};

  for (const page of index.pages) {
    const pageRaw = await fs.readFile(path.join(dataDir, 'pages', `${page.id}.json`), 'utf8');
    const pageReport = JSON.parse(pageRaw) as MonitorPageReport;

    let historyReport: MonitorHistoryReport | null = null;
    try {
      const histRaw = await fs.readFile(path.join(dataDir, 'history', `${page.id}.json`), 'utf8');
      historyReport = JSON.parse(histRaw) as MonitorHistoryReport;
    } catch {
      // No history yet
    }

    const modes: Mode[] = page.supportedModes ?? (page.requiresAuth ? ['auth'] : ['public']);
    for (const mode of modes) {
      for (const browser of index.browsers as MonitorBrowser[]) {
        const { insights, browserReport, historyPoints, availableBrowsers } = getInsightsForPage({
          pageReport,
          historyReport,
          browser,
          mode,
          activeBrowserFilter: browser,
        });
        if (!browserReport) continue;

        const hasVital = Object.values(browserReport.vitals ?? {}).some((v) => v?.status === 'measured');
        const hasNav = browserReport.navigation?.total?.status === 'measured';
        if (!hasVital && !hasNav) continue;

        const payload = buildAiPayload({
          pageId: page.id,
          pageName: page.name,
          pageUrl: page.url,
          mode,
          browser,
          report: browserReport,
          history: historyPoints,
          insights,
          partialBrowserView: availableBrowsers.length > 1,
          projectContext: cfg.projectContext,
        });

        let result = await explainPage(payload);
        const retryAfterSeconds = result.ok ? undefined : result.retryAfterSeconds;
        if (!result.ok && result.reason === 'rate_limited' && retryAfterSeconds) {
          await new Promise((r) => setTimeout(r, (retryAfterSeconds + 1) * 1000));
          result = await explainPage(payload);
        }
        if (result.ok) {
          out[`${page.id}:${mode}:${browser}`] = result;
          if (!result.meta.cached) {
            await new Promise((r) => setTimeout(r, 8000));
          }
        } else {
          console.warn(
            `[generate-ai-insights] Skipped ${page.id}:${mode}:${browser}: ${result.reason} (${result.message ?? ''})`
          );
        }
      }
    }
  }

  await fs.writeFile(path.join(dataDir, 'ai-insights.json'), JSON.stringify(out, null, 2), 'utf8');
  console.log(`[generate-ai-insights] Wrote ${Object.keys(out).length} pre-generated AI insights.`);
}

main().catch((err) => {
  console.error('[generate-ai-insights] Non-fatal error:', err);
});
