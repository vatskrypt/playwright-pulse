import React from 'react';
import {
  Play,
  Sun,
  Moon,
  Download,
  Code2,
  SlidersHorizontal,
  RefreshCw,
  Square,
  Compass,
  Lock,
} from 'lucide-react';

interface HeaderProps {
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onLockDashboard?: () => void;
  userEmail?: string;
  activeMode: 'public' | 'auth';
  onToggleActiveMode: (mode: 'public' | 'auth') => void;
  onRunAllTests: () => void;
  onAbortTest?: () => void;
  onOpenSuiteControls: () => void;
  onRefreshDashboardData?: () => void;
  onOpenSpecsModal: () => void;
  onOpenExportModal: () => void;
  activeView: 'dashboard' | 'comparison' | 'discovery';
  setActiveView: (view: 'dashboard' | 'comparison' | 'discovery') => void;
  isDemo?: boolean;
  isSample?: boolean;
  isStaticHost?: boolean;
  isTestRunning?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  darkMode,
  onToggleDarkMode,
  onLockDashboard,
  userEmail,
  activeMode,
  onToggleActiveMode,
  onRunAllTests,
  onAbortTest,
  onOpenSuiteControls,
  onRefreshDashboardData,
  onOpenSpecsModal,
  onOpenExportModal,
  activeView,
  setActiveView,
  isDemo = false,
  isSample = false,
  isStaticHost = false,
  isTestRunning = false,
}) => {
  return (
    <header className="sticky top-0 z-30 w-full bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 transition-colors overflow-x-clip">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-1.5 sm:gap-3 px-2.5 sm:px-5 py-2.5">
        {/* Zone 1: Brand Wordmark & Mode Badges */}
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-emerald-600 dark:bg-emerald-500 flex items-center justify-center text-white font-bold text-xs shadow-sm shrink-0">
            PW
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <span
              title="Playwright Pulse — E2E Observability"
              className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap"
            >
              Playwright Pulse
            </span>
            <span className="hidden 2xl:inline text-xs text-slate-500 dark:text-slate-400 font-mono whitespace-nowrap">
              v1.48 E2E
            </span>
            {isDemo && (
              <span
                data-testid="demo-data-badge"
                className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-300 dark:border-amber-700 whitespace-nowrap"
              >
                DEMO
              </span>
            )}
            {!isDemo && isSample && (
              <span
                data-testid="sample-data-badge"
                className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold uppercase tracking-wider bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300 border border-sky-300 dark:border-sky-700 whitespace-nowrap"
              >
                sample
              </span>
            )}
            {!isDemo && isStaticHost && (
              <span
                title="Deployed static host — telemetry reads from static/CI data; local Playwright runner unavailable"
                className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold uppercase tracking-wider bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 whitespace-nowrap"
              >
                CI / Static
              </span>
            )}
          </div>
        </div>

        {/* Zone 2: Primary Navigation & Tools (Desktop/Laptop) */}
        <nav className="hidden lg:flex items-center gap-1 xl:gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 min-w-0">
          <button
            type="button"
            onClick={() => setActiveView('dashboard')}
            className={`px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'dashboard'
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-semibold'
                : 'hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Monitors
          </button>
          <button
            type="button"
            onClick={() => setActiveView('comparison')}
            className={`px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'comparison'
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-semibold'
                : 'hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Overview
          </button>
          <button
            type="button"
            onClick={() => setActiveView('discovery')}
            className={`px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
              activeView === 'discovery'
                ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 font-semibold'
                : 'hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Compass className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
            <span>DOM Discovery</span>
          </button>
          <button
            type="button"
            onClick={onOpenSpecsModal}
            title="View Playwright Specs"
            className="px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
          >
            <Code2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>Specs</span>
          </button>
          <button
            type="button"
            onClick={onOpenExportModal}
            title="Export Summary Report"
            className="px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>Export</span>
          </button>
        </nav>

        {/* Zone 2.5: Site-wide Public vs Authenticated Mode Switch */}
        <div className="flex items-center">
          <div
            role="radiogroup"
            aria-label="Site-wide Mode Switch"
            className="inline-flex rounded-lg p-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 shadow-xs"
          >
            <button
              type="button"
              role="radio"
              aria-checked={activeMode === 'public'}
              onClick={() => onToggleActiveMode('public')}
              title="Switch to Public Mode (Anonymous visits, login button assertions, no auth storageState)"
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-all ${
                activeMode === 'public'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 font-semibold shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
              <span>Public</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={activeMode === 'auth'}
              onClick={() => onToggleActiveMode('auth')}
              title="Switch to Authenticated Mode (Uses .auth/vest.json session, profile/sign-out checks)"
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-all ${
                activeMode === 'auth'
                  ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 font-semibold shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"></span>
              <span>Authenticated</span>
            </button>
          </div>
        </div>

        {/* Zone 3: Icon Utilities + Runner Controls */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <div className="flex items-center border-r border-slate-200 dark:border-slate-800 pr-1 sm:pr-1.5">
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              title={darkMode ? 'Light mode' : 'Dark mode'}
              className="p-1.5 sm:p-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {onLockDashboard && (
              <button
                type="button"
                onClick={onLockDashboard}
                title={
                  userEmail
                    ? `Signed in as ${userEmail} — Click to Sign Out`
                    : 'Lock Dashboard (Sign Out)'
                }
                aria-label="Lock Dashboard"
                className="p-1.5 sm:p-2 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Lock className="w-4 h-4" />
              </button>
            )}

            {onRefreshDashboardData && (
              <button
                type="button"
                disabled={isTestRunning}
                onClick={onRefreshDashboardData}
                title="Refresh Dashboard Data"
                aria-label="Refresh Dashboard Data"
                className="hidden sm:inline-flex p-1.5 sm:p-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 disabled:opacity-50 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <RefreshCw className={`w-4 h-4 ${isTestRunning ? 'animate-spin text-emerald-500' : ''}`} />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenSuiteControls}
            title="Open Suite Runner & Control Center (All 8 Stages, CLI Flags, DOM Discovery, Auth)"
            className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="hidden sm:inline">Controls</span>
          </button>

          {isTestRunning && onAbortTest ? (
            <button
              type="button"
              onClick={onAbortTest}
              title="Abort currently running Playwright test (Ctrl+C)"
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg shadow-xs bg-rose-600 hover:bg-rose-700 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Abort</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isTestRunning}
              onClick={onRunAllTests}
              title="npm run all && npm run emit-dashboard"
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg shadow-xs transition-colors whitespace-nowrap shrink-0 ${
                isTestRunning
                  ? 'bg-amber-600 text-white animate-pulse'
                  : 'bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-600 text-white'
              }`}
            >
              <Play
                className={`w-3.5 h-3.5 fill-current ${
                  isTestRunning ? 'animate-spin' : ''
                }`}
              />
              <span>{isTestRunning ? 'Running…' : 'Run All'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Compact Secondary Navigation Bar for Tablet & Mobile (< lg) */}
      <nav className="lg:hidden flex items-center gap-1 overflow-x-auto px-3 pb-2 pt-0.5 border-t border-slate-100 dark:border-slate-800/80 text-xs font-medium text-slate-600 dark:text-slate-300">
        <button
          type="button"
          onClick={() => setActiveView('dashboard')}
          className={`px-2.5 py-1 rounded-md whitespace-nowrap shrink-0 ${
            activeView === 'dashboard'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-semibold'
              : 'hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          Monitors
        </button>
        <button
          type="button"
          onClick={() => setActiveView('comparison')}
          className={`px-2.5 py-1 rounded-md whitespace-nowrap shrink-0 ${
            activeView === 'comparison'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-semibold'
              : 'hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          Overview
        </button>
        <button
          type="button"
          onClick={() => setActiveView('discovery')}
          className={`px-2.5 py-1 rounded-md whitespace-nowrap shrink-0 flex items-center gap-1 ${
            activeView === 'discovery'
              ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 font-semibold'
              : 'hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Compass className="w-3 h-3 text-teal-600 dark:text-teal-400" />
          <span>DOM Discovery</span>
        </button>
        <button
          type="button"
          onClick={onOpenSpecsModal}
          className="px-2.5 py-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 flex items-center gap-1"
        >
          <Code2 className="w-3 h-3 text-slate-400" />
          <span>Specs</span>
        </button>
        <button
          type="button"
          onClick={onOpenExportModal}
          className="px-2.5 py-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 flex items-center gap-1"
        >
          <Download className="w-3 h-3 text-slate-400" />
          <span>Export</span>
        </button>
      </nav>
    </header>
  );
};
