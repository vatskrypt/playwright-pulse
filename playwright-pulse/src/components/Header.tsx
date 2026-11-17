import React, { useEffect, useRef, useState } from 'react';
import {
  Activity, BarChart3, Code2, Command, Compass, Download,
  Lock, Moon, MoreVertical, Play, RefreshCw, SlidersHorizontal, Square, Sun, X,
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
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click or Esc
  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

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

      {/* Right actions: Run All + Consolidated Dropdown Menu */}
      <div className="ml-auto flex h-10 shrink-0 items-center gap-2">
        {isTestRunning && onAbortTest ? (
          <button type="button" onClick={onAbortTest} className="flex h-10 items-center gap-3 rounded-lg bg-rose-600 px-4 text-xs font-bold text-white hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400">
            <Square className="h-4 w-4 fill-current" />
            <span>Abort</span>
          </button>
        ) : (
          <button type="button" onClick={onRunAllTests} title="Run all tests · Shortcut: Shift+R" className="flex h-10 items-center gap-3 whitespace-nowrap rounded-lg bg-emerald-600 px-4 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 dark:bg-emerald-500 dark:text-slate-950">
            <Play className="h-4 w-4 fill-current" />
            <span>Run All</span>
            <Kbd inverse>⇧R</Kbd>
          </button>
        )}

        {/* Consolidated dropdown menu */}
        <div ref={menuRef} className="relative">
          <button
            type="button"
            aria-label="Open controls and options menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((prev) => !prev)}
            className="flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <SlidersHorizontal className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span className="hidden sm:inline">Options</span>
            <MoreVertical className="h-4 w-4 text-slate-500" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-12 z-50 w-64 rounded-xl border border-slate-300 bg-white p-2 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
              <div className="mb-1 flex items-center justify-between border-b border-slate-100 px-2.5 py-1.5 dark:border-slate-800">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Controls & Tools</span>
                <button
                  aria-label="Close menu"
                  onClick={() => setMenuOpen(false)}
                  className="rounded p-1 text-slate-400 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-emerald-500 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-0.5 pt-1">
                {/* 1. Suite Controls */}
                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); onOpenSuiteControls(); }}
                  className="flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2.5">
                    <SlidersHorizontal className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Control Center</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">Suite</span>
                </button>

                {/* 2. Commands Palette */}
                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); onOpenCommandPalette(); }}
                  className="flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2.5">
                    <Command className="h-4 w-4 text-slate-500" />
                    <span>Commands Palette</span>
                  </span>
                  <kbd className="rounded border border-slate-300 px-1 font-mono text-[10px] dark:border-slate-700">⌘K</kbd>
                </button>

                {/* 3. Download / Export report */}
                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); onOpenExportModal(); }}
                  className="flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2.5">
                    <Download className="h-4 w-4 text-sky-500" />
                    <span>Export Telemetry (JSON)</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">Data</span>
                </button>

                {/* 4. Refresh button */}
                {onRefreshDashboardData && (
                  <button
                    type="button"
                    disabled={isTestRunning}
                    onClick={() => { setMenuOpen(false); onRefreshDashboardData(); }}
                    className="flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <span className="flex items-center gap-2.5">
                      <RefreshCw className={`h-4 w-4 text-emerald-500 ${isTestRunning ? 'animate-spin' : ''}`} />
                      <span>Refresh Dashboard</span>
                    </span>
                  </button>
                )}

                {/* 5. Theme Toggle */}
                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); onToggleDarkMode(); }}
                  className="flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2.5">
                    {darkMode ? <Sun className="h-4 w-4 text-amber-500" /> : <Moon className="h-4 w-4 text-indigo-500" />}
                    <span>{darkMode ? 'Light Theme' : 'Dark Theme'}</span>
                  </span>
                </button>

                {/* Mobile navigation fallback items if screen is small */}
                <div className="my-1 border-t border-slate-100 dark:border-slate-800 md:hidden" />
                <div className="space-y-0.5 md:hidden">
                  <button type="button" onClick={() => { setMenuOpen(false); setActiveView('dashboard'); }} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"><Activity className="h-4 w-4" /><span>Monitors</span></button>
                  <button type="button" onClick={() => { setMenuOpen(false); setActiveView('comparison'); }} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"><BarChart3 className="h-4 w-4" /><span>Overview</span></button>
                  <button type="button" onClick={() => { setMenuOpen(false); setActiveView('discovery'); }} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"><Compass className="h-4 w-4" /><span>DOM Discovery</span></button>
                  <button type="button" onClick={() => { setMenuOpen(false); onOpenSpecsModal(); }} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"><Code2 className="h-4 w-4" /><span>Specs</span></button>
                </div>

                {/* 6. Sign Out / Lock Dashboard */}
                {onLockDashboard && (
                  <>
                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                    <button
                      type="button"
                      onClick={() => { setMenuOpen(false); onLockDashboard(); }}
                      className="flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-xs font-semibold text-rose-600 hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:text-rose-400 dark:hover:bg-rose-950/40"
                    >
                      <span className="flex items-center gap-2.5">
                        <Lock className="h-4 w-4" />
                        <span>Sign Out</span>
                      </span>
                      {userEmail && <span className="max-w-[100px] truncate font-mono text-[10px] text-slate-400">{userEmail}</span>}
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
    {isStaticHost && <span className="sr-only">Static host: local runner unavailable</span>}
  </header>;
};
