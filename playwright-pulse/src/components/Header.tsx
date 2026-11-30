import React, { useEffect, useRef, useState } from 'react';
import {
  Activity, BarChart3, Code2, Command, Compass, Download, Gauge,
  Layers, Lock, Moon, MoreVertical, Play, RefreshCw, SlidersHorizontal, Sun, X, Route,
} from 'lucide-react';

interface HeaderProps {
  darkMode: boolean; onToggleDarkMode: () => void; onLockDashboard?: () => void; userEmail?: string;
  onRunActivities: () => void;
  onRefreshDashboardData?: () => void; onOpenSpecsModal: () => void; onOpenExportModal: () => void;
  onOpenCommandPalette: () => void; activeView: 'dashboard' | 'comparison' | 'discovery' | 'baselines' | 'profile-comparison' | 'lighthouse' | 'flows' | 'page-auditor';
  setActiveView: (view: 'dashboard' | 'comparison' | 'discovery' | 'baselines' | 'profile-comparison' | 'lighthouse' | 'flows' | 'page-auditor') => void;
  isDemo?: boolean; isSample?: boolean; isStaticHost?: boolean; isTestRunning?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  darkMode, onToggleDarkMode, onLockDashboard, userEmail,
  onRunActivities, onRefreshDashboardData, onOpenSpecsModal,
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
    { id: 'comparison' as const, label: 'Overview', icon: BarChart3 },
    { id: 'dashboard' as const, label: 'Monitors', icon: Activity },
    { id: 'discovery' as const, label: 'DOM Discovery', icon: Compass },
    { id: 'baselines' as const, label: 'Baselines', icon: Layers },
    { id: 'flows' as const, label: 'Flows', icon: Route },
    { id: 'page-auditor' as const, label: 'Page Auditor', icon: Gauge },
  ].filter((item) => !isStaticHost || (item.id !== 'discovery' && item.id !== 'baselines'));
  const iconButton = 'flex h-10 w-10 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-200 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white';

  return <header className="sticky top-0 z-30 w-full border-b border-slate-200 bg-white transition-colors dark:border-slate-800 dark:bg-slate-900">
    <div className="flex h-16 w-full items-center gap-2 px-3 sm:px-4 lg:px-6">
      {/* Brand cluster */}
      <div className="flex h-10 shrink-0 items-center gap-2 pr-3">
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
      <nav aria-label="Primary" className="hidden h-10 min-w-0 flex-1 items-center justify-center gap-1 md:flex">
        {navItems.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveView(id)}
            title={label}
            aria-current={activeView === id ? 'page' : undefined}
            className={`relative flex h-10 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-[15px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2DD4BF] ${
              activeView === id
                ? 'bg-emerald-50 text-emerald-950 font-bold border border-emerald-300 shadow-xs dark:bg-[#202F46] dark:text-[#F1F5F9] dark:border-[#2DD4BF]/60 dark:shadow-[0_0_12px_rgba(45,212,191,0.15)]'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-[#B4C3D6] dark:hover:bg-[#202F46]/60 dark:hover:text-[#F1F5F9]'
            }`}
          >
            <Icon className={`h-4 w-4 shrink-0 ${activeView === id ? 'text-[#2DD4BF]' : ''}`} />
            <span className="hidden min-[1350px]:inline">{label}</span>
            <span className="hidden min-[1100px]:inline min-[1350px]:hidden">{id === 'discovery' ? 'DOM' : label}</span>
            {activeView === id && (
              <span className="absolute bottom-0 inset-x-2 h-0.5 rounded-full bg-[#2DD4BF]" aria-hidden="true" />
            )}
          </button>
        ))}
      </nav>

      {/* Right actions: Run Activities + Options Menu */}
      <div className="ml-auto flex h-10 shrink-0 items-center gap-2">
        {isTestRunning ? (
          <button type="button" onClick={onRunActivities} title="View running activity" className="flex h-10 items-center gap-2.5 rounded-lg border border-[#2DD4BF]/50 bg-[#173b3b] px-3.5 text-xs font-bold text-[#66f0df] transition-colors hover:bg-[#1c4948] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2DD4BF]">
            <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Activity running</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onRunActivities}
            title="Open runner & activities configured for this page · Shortcut: Shift+R"
            className="flex h-10 items-center gap-2.5 whitespace-nowrap rounded-lg bg-[#2DD4BF] px-3.5 text-[13px] font-bold text-[#0B1220] shadow-sm hover:bg-[#20BEAA] active:bg-[#149E8C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2DD4BF] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B1220] cursor-pointer transition-colors"
          >
            <Play className="h-4 w-4 fill-current" />
            <span>Run Activities</span>
          </button>
        )}

        {/* Consolidated dropdown menu */}
        <div ref={menuRef} className="relative">
          <button
            type="button"
            aria-label="Open controls and options menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((prev) => !prev)}
            className="flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3 text-[13px] font-semibold text-slate-800 transition-colors hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <SlidersHorizontal className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span className="hidden sm:inline">Options</span>
            <MoreVertical className="h-4 w-4 text-slate-500" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-12 z-50 w-64 rounded-xl border border-slate-300 bg-white p-2 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
              <div className="mb-1 flex items-center justify-between border-b border-slate-100 px-2.5 py-1.5 dark:border-slate-800">
                <span className="text-[13px] font-bold text-slate-700 dark:text-slate-200">Options & Tools</span>
                <button
                  aria-label="Close menu"
                  onClick={() => setMenuOpen(false)}
                  className="rounded p-1 text-slate-400 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-emerald-500 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-0.5 pt-1">
                {/* 1. Commands Palette */}
                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); onOpenCommandPalette(); }}
                  className="flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-[13px] font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2.5">
                    <Command className="h-4 w-4 text-slate-500" />
                    <span>Commands Palette</span>
                  </span>
                  <kbd className="rounded border border-slate-300 px-1 font-mono text-[10px] dark:border-slate-700">⌘K</kbd>
                </button>

                {/* 2. Download / Export report */}
                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); onOpenExportModal(); }}
                  className="flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-[13px] font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2.5">
                    <Download className="h-4 w-4 text-sky-500" />
                    <span>Export Telemetry (JSON)</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">Data</span>
                </button>

                {/* 3. Lighthouse Results */}
                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); setActiveView('lighthouse'); }}
                  className={`flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                    activeView === 'lighthouse'
                      ? 'bg-teal-50 text-teal-900 font-bold dark:bg-teal-950/60 dark:text-teal-200'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Gauge className={`h-4 w-4 ${activeView === 'lighthouse' ? 'text-[#2DD4BF]' : 'text-teal-600 dark:text-teal-400'}`} />
                    <span>Lighthouse results</span>
                  </span>
                  <span className="font-mono text-[10px] text-teal-600 dark:text-teal-400 font-semibold">Audit</span>
                </button>

                {/* 4. Refresh button */}
                {onRefreshDashboardData && (
                  <button
                    type="button"
                    disabled={isTestRunning}
                    onClick={() => { setMenuOpen(false); onRefreshDashboardData(); }}
                    className="flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-[13px] font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800"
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
                  className="flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-[13px] font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-200 dark:hover:bg-slate-800"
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
                  <button type="button" onClick={() => { setMenuOpen(false); setActiveView('lighthouse'); }} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"><Gauge className="h-4 w-4 text-teal-500" /><span>Lighthouse results</span></button>
                  {!isStaticHost && <button type="button" onClick={() => { setMenuOpen(false); setActiveView('discovery'); }} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"><Compass className="h-4 w-4" /><span>DOM Discovery</span></button>}
                  {!isStaticHost && <button type="button" onClick={() => { setMenuOpen(false); setActiveView('baselines'); }} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"><Layers className="h-4 w-4 text-teal-500" /><span>Baselines</span></button>}
                  <button type="button" onClick={() => { setMenuOpen(false); setActiveView('flows'); }} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"><Route className="h-4 w-4" /><span>Flows</span></button>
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
