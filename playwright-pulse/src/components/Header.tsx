import React, { useState } from 'react';
import {
  Activity, BarChart3, Code2, Command, Compass, Download, Ellipsis,
  Lock, Moon, Play, RefreshCw, SlidersHorizontal, Square, Sun, X,
} from 'lucide-react';

interface HeaderProps {
  darkMode: boolean; onToggleDarkMode: () => void; onLockDashboard?: () => void; userEmail?: string;
  activeMode: 'public' | 'auth'; onToggleActiveMode: (mode: 'public' | 'auth') => void;
  onRunAllTests: () => void; onAbortTest?: () => void; onOpenSuiteControls: () => void;
  onRefreshDashboardData?: () => void; onOpenSpecsModal: () => void; onOpenExportModal: () => void;
  onOpenCommandPalette: () => void; activeView: 'dashboard' | 'comparison' | 'discovery';
  setActiveView: (view: 'dashboard' | 'comparison' | 'discovery') => void;
  isDemo?: boolean; isSample?: boolean; isStaticHost?: boolean; isTestRunning?: boolean;
}

const Kbd = ({ children, inverse = false }: { children: React.ReactNode; inverse?: boolean }) => (
  <kbd className={`hidden min-[1100px]:inline-flex h-5 items-center rounded border px-1.5 font-mono text-[11px] font-semibold leading-none ${inverse ? 'border-white/40 bg-black/15 text-white' : 'border-slate-400/70 bg-slate-200 text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'}`}>{children}</kbd>
);

export const Header: React.FC<HeaderProps> = ({
  darkMode, onToggleDarkMode, onLockDashboard, userEmail, activeMode, onToggleActiveMode,
  onRunAllTests, onAbortTest, onOpenSuiteControls, onRefreshDashboardData, onOpenSpecsModal,
  onOpenExportModal, onOpenCommandPalette, activeView, setActiveView, isDemo = false,
  isSample = false, isStaticHost = false, isTestRunning = false,
}) => {
  const [overflowOpen, setOverflowOpen] = useState(false);
  const navItems = [
    { id: 'dashboard' as const, label: 'Monitors', icon: Activity },
    { id: 'comparison' as const, label: 'Overview', icon: BarChart3 },
    { id: 'discovery' as const, label: 'DOM Discovery', icon: Compass },
  ];
  const iconButton = 'flex h-10 w-10 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-200 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white';

  return <header className="sticky top-0 z-30 w-full border-b border-slate-200 bg-white transition-colors dark:border-slate-800 dark:bg-slate-900">
    <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-2 px-3 min-[1100px]:gap-3 min-[1100px]:px-5">
      {/* Brand cluster */}
      <div className="flex h-10 shrink-0 items-center gap-2 border-r border-slate-200 pr-3 dark:border-slate-700">
        <img
          src="/pulse-favicon.png"
          alt=""
          aria-hidden="true"
          className="h-9 w-9 shrink-0 rounded-lg object-cover shadow-sm"
        />
        <span className="hidden whitespace-nowrap text-base font-bold tracking-tight text-slate-950 dark:text-white sm:inline">Playwright Pulse</span>
        <span className="hidden items-center whitespace-nowrap rounded-full border border-slate-300 bg-slate-100 px-2 py-1 font-mono text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 min-[1280px]:inline-flex">v1.48 · E2E</span>
        {isDemo && <span className="rounded border border-amber-400 bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-200">DEMO</span>}
        {!isDemo && isSample && <span className="rounded border border-sky-400 bg-sky-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-900 dark:bg-sky-950 dark:text-sky-200">SAMPLE</span>}
      </div>

      {/* Navigation cluster */}
      <nav aria-label="Primary" className="hidden h-10 shrink-0 items-center gap-1 border-r border-slate-200 pr-3 dark:border-slate-700 md:flex">
        {navItems.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => setActiveView(id)} title={label} aria-current={activeView === id ? 'page' : undefined} className={`flex h-10 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${activeView === id ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'}`}><Icon className="h-4 w-4 shrink-0" /><span className="hidden min-[1350px]:inline">{label}</span><span className="hidden min-[1100px]:inline min-[1350px]:hidden">{id === 'discovery' ? 'DOM' : label}</span></button>)}
      </nav>

      {/* Mode cluster */}
      <div className="flex h-10 shrink-0 items-center gap-2 border-r border-slate-200 pr-3 dark:border-slate-700">
        <div role="radiogroup" aria-label="Site mode" className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-800">
          {(['public', 'auth'] as const).map((mode) => {
            const active = activeMode === mode;
            const label = mode === 'public' ? 'Public' : 'Authenticated';
            return <button key={mode} type="button" role="radio" aria-checked={active} onClick={() => onToggleActiveMode(mode)} title={`${label} mode · Shortcut: A`} className={`flex h-8 items-center gap-2 whitespace-nowrap rounded-md px-2.5 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${active ? mode === 'public' ? 'bg-white text-emerald-800 shadow-sm dark:bg-slate-950 dark:text-emerald-300' : 'bg-white text-amber-800 shadow-sm dark:bg-slate-950 dark:text-amber-300' : 'text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white'}`}>{active && <span className={`h-2 w-2 rounded-full ${mode === 'public' ? 'bg-emerald-500' : 'bg-amber-500'}`} />}<span className="hidden min-[1350px]:inline">{label}</span><span className="hidden min-[1100px]:inline min-[1350px]:hidden">{mode === 'auth' ? 'Auth' : 'Public'}</span><span className="min-[1100px]:hidden">{mode === 'public' ? 'P' : 'A'}</span></button>;
          })}
        </div>
        <Kbd>A</Kbd>
      </div>

      <div className="ml-auto flex h-10 shrink-0 items-center gap-2 border-r border-slate-200 pr-3 dark:border-slate-700">
        <button type="button" onClick={onOpenCommandPalette} title="Open command palette · Cmd/Ctrl+K" className="flex h-10 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"><Command className="h-4 w-4" /><span className="hidden min-[1350px]:inline">Commands</span><Kbd>⌘K</Kbd></button>
      </div>

      {/* Desktop icon utility cluster */}
      <div className="hidden h-10 shrink-0 items-center overflow-hidden rounded-lg border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800 min-[1100px]:flex">
        <button type="button" onClick={onToggleDarkMode} aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'} title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'} className={iconButton}>{darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button>
        <button type="button" onClick={onOpenExportModal} aria-label="Export report and telemetry data" title="Export report and telemetry data" className={iconButton}><Download className="h-4 w-4" /></button>
        {onLockDashboard && <button type="button" onClick={onLockDashboard} aria-label="Sign out and lock dashboard" title={userEmail ? `Signed in as ${userEmail} · Sign out` : 'Sign out and lock dashboard'} className={iconButton}><Lock className="h-4 w-4" /></button>}
        {onRefreshDashboardData && <button type="button" disabled={isTestRunning} onClick={onRefreshDashboardData} aria-label="Refresh dashboard data" title="Refresh dashboard data" className={`${iconButton} disabled:opacity-50`}><RefreshCw className={`h-4 w-4 ${isTestRunning ? 'animate-spin' : ''}`} /></button>}
      </div>

      {/* Primary action cluster */}
      <div className="flex h-10 shrink-0 items-center gap-2">
        <button type="button" onClick={onOpenSuiteControls} title="Open Suite Runner and Controls" className="hidden h-10 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-300 bg-slate-100 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 min-[1100px]:flex"><SlidersHorizontal className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /><span className="hidden min-[1350px]:inline">Controls</span></button>
        {isTestRunning && onAbortTest ? <button type="button" onClick={onAbortTest} className="flex h-10 items-center gap-3 rounded-lg bg-rose-600 px-4 text-xs font-bold text-white hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"><Square className="h-4 w-4 fill-current" /><span>Abort</span></button> : <button type="button" onClick={onRunAllTests} title="Run all tests · Shortcut: Shift+R" className="flex h-10 items-center gap-3 whitespace-nowrap rounded-lg bg-emerald-600 px-4 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 dark:bg-emerald-500 dark:text-slate-950"><Play className="h-4 w-4 fill-current" /><span>Run All</span><Kbd inverse>⇧R</Kbd></button>}
        <div className="relative min-[1100px]:hidden">
          <button type="button" aria-label="Open more controls" aria-expanded={overflowOpen} onClick={() => setOverflowOpen((value) => !value)} className={`${iconButton} border border-slate-300 bg-slate-100 dark:border-slate-700 dark:bg-slate-800`}><Ellipsis className="h-5 w-5" /></button>
          {overflowOpen && <div className="absolute right-0 top-12 z-50 w-56 rounded-xl border border-slate-300 bg-white p-2 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="mb-1 flex items-center justify-between px-2 py-1"><span className="text-xs font-bold text-slate-700 dark:text-slate-200">More controls</span><button aria-label="Close menu" onClick={() => setOverflowOpen(false)} className="rounded p-1 text-slate-500 focus-visible:ring-2 focus-visible:ring-emerald-500"><X className="h-4 w-4" /></button></div>
            {[
              { label: 'Monitors', icon: Activity, run: () => setActiveView('dashboard') },
              { label: 'Overview', icon: BarChart3, run: () => setActiveView('comparison') },
              { label: 'DOM Discovery', icon: Compass, run: () => setActiveView('discovery') },
              { label: darkMode ? 'Light theme' : 'Dark theme', icon: darkMode ? Sun : Moon, run: onToggleDarkMode },
              ...(onRefreshDashboardData ? [{ label: 'Refresh data', icon: RefreshCw, run: onRefreshDashboardData }] : []),
              { label: 'Suite Controls', icon: SlidersHorizontal, run: onOpenSuiteControls },
              { label: 'Specs', icon: Code2, run: onOpenSpecsModal },
              { label: 'Export', icon: Download, run: onOpenExportModal },
              ...(onLockDashboard ? [{ label: 'Sign out', icon: Lock, run: onLockDashboard }] : []),
            ].map(({ label, icon: Icon, run }) => <button key={label} type="button" onClick={() => { setOverflowOpen(false); run?.(); }} className="flex h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-200 dark:hover:bg-slate-800"><Icon className="h-4 w-4" /><span>{label}</span></button>)}
          </div>}
        </div>
      </div>
    </div>
    {isStaticHost && <span className="sr-only">Static host: local runner unavailable</span>}
  </header>;
};
