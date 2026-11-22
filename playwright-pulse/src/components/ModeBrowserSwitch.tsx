import { Globe2, Lock } from 'lucide-react';

type Mode = 'public' | 'auth';

export function ModeBrowserSwitch({
  activeMode, onModeChange, selectedBrowser, browserOptions, onBrowserChange, browserCounts,
}: {
  activeMode: Mode;
  onModeChange: (mode: Mode) => void;
  selectedBrowser: string;
  browserOptions: string[];
  onBrowserChange: (browser: string) => void;
  browserCounts?: Record<string, number>;
}) {
  return (
    <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl border border-slate-300 bg-slate-100 p-1 dark:border-[#29364d] dark:bg-[#101827]">
      <div role="radiogroup" aria-label="Site mode" className="flex shrink-0 items-center gap-1">
        {(['public', 'auth'] as const).map((mode) => {
          const active = activeMode === mode;
          const Icon = mode === 'public' ? Globe2 : Lock;
          return <button key={mode} type="button" role="radio" aria-checked={active} onClick={() => onModeChange(mode)} className={`inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${active ? 'border-slate-300 bg-white text-teal-700 shadow-sm dark:border-[#34455f] dark:bg-[#192438] dark:text-[#45e1cf]' : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-[#9aaaca] dark:hover:text-white'}`}>
            <Icon className="h-4 w-4" aria-hidden="true" />{mode === 'public' ? 'Public' : 'Authenticated'}
          </button>;
        })}
      </div>
      <span aria-hidden="true" className="mx-1 h-6 shrink-0 border-l border-slate-300 dark:border-[#34455f]" />
      <div role="radiogroup" aria-label="Browser profile" className="flex shrink-0 items-center gap-1">
        {browserOptions.map((browser) => {
          const active = selectedBrowser === browser;
          const label = browser === 'all' ? 'All' : browser === 'chromium' ? 'Throttled' : browser === 'chromium-unthrottled' ? 'Chrome' : browser === 'webkit' ? 'WebKit' : browser[0].toUpperCase() + browser.slice(1);
          const count = browserCounts?.[browser];
          return <button key={browser} type="button" role="radio" aria-checked={active} onClick={() => onBrowserChange(browser)} className={`inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${active ? 'border-slate-300 bg-white text-teal-700 shadow-sm dark:border-[#34455f] dark:bg-[#192438] dark:text-[#45e1cf]' : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-[#9aaaca] dark:hover:text-white'}`}>
            {label}{count !== undefined && <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${active ? 'bg-teal-100 text-teal-800 dark:bg-[#006e66] dark:text-[#72f5df]' : 'bg-slate-200 text-slate-600 dark:bg-[#1d293e] dark:text-[#9aaaca]'}`}>{count}</span>}
          </button>;
        })}
      </div>
    </div>
  );
}
