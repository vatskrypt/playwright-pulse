import { useMemo } from 'react';
import type { ProductItem } from '../types/playwright';
import type { MonitorBrowser, MonitorPageReport } from '../types/monitor';
import { rankPagesForOverview } from '../utils/overviewRanking';
import { ModeBrowserSwitch } from './ModeBrowserSwitch';

export function BrowserProfileBar({ products, reports, activeMode, onModeChange, selectedBrowser, browserOptions, onBrowserChange }: {
  products: ProductItem[];
  reports?: Record<string, MonitorPageReport>;
  activeMode: 'public' | 'auth';
  onModeChange: (mode: 'public' | 'auth') => void;
  selectedBrowser: MonitorBrowser | 'all';
  browserOptions: Array<MonitorBrowser | 'all'>;
  onBrowserChange: (browser: MonitorBrowser | 'all') => void;
}) {
  const browserCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const browser of browserOptions) {
      const ranked = rankPagesForOverview(products, reports, browser === 'all' ? 'chromium' : browser);
      counts[browser] = ranked.filter((page) => page.status === 'needs_work' || page.status === 'minor_issues').reduce((sum, page) => sum + page.fixCount, 0);
    }
    return counts;
  }, [products, reports, browserOptions]);

  return <section aria-label="Browser profile selection" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
    <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Browser Profile</span>
    <ModeBrowserSwitch activeMode={activeMode} onModeChange={onModeChange} selectedBrowser={selectedBrowser} browserOptions={browserOptions} onBrowserChange={(browser) => onBrowserChange(browser as MonitorBrowser | 'all')} browserCounts={browserCounts} />
  </section>;
}
