import React from 'react';
import { Play, Layers, ExternalLink, GitBranch, ArrowRight } from 'lucide-react';

interface EmptyDashboardStateProps {
  pageCount: number;
  isStaticHost: boolean;
  onRunActivities: () => void;
  onOpenBaselines?: () => void;
}

export const EmptyDashboardState: React.FC<EmptyDashboardStateProps> = ({
  pageCount,
  isStaticHost,
  onRunActivities,
  onOpenBaselines,
}) => {
  return (
    <div className="w-full flex items-center justify-center py-10 sm:py-16 animate-in fade-in zoom-in-95 duration-200">
      <div className="relative w-full max-w-4xl">
        <div className="relative grid items-center gap-8 md:grid-cols-12 md:gap-12">
          {/* Left Column: Cute 3D Elephant without card background */}
          <div className="flex justify-center md:col-span-5">
            <div className="relative group">
              <img
                src="/cute-elephant.png"
                alt="No tests run yet"
                className="h-auto w-60 sm:w-72 max-w-full object-contain select-none transition-transform duration-300 group-hover:scale-105"
                loading="eager"
              />
            </div>
          </div>

          {/* Right Column: Heading & Context-aware guidance */}
          <div className="space-y-5 text-center md:col-span-7 md:text-left">
            <div>
              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                No tests run yet
              </h1>
              <p className="mt-3 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-lg">
                Run your first test to begin monitoring performance, accessibility, and element health.
              </p>
            </div>

            {/* Action Buttons based on Environment */}
            <div className="pt-2 flex flex-col sm:flex-row items-center justify-center md:justify-start gap-3">
              {!isStaticHost ? (
                // Local environment: Provide direct Run Activities trigger
                <button
                  type="button"
                  onClick={onRunActivities}
                  className="inline-flex h-12 items-center justify-center gap-2.5 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 px-7 font-bold text-sm shadow-lg shadow-teal-500/20 hover:shadow-teal-500/30 transition-all transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Run Activities</span>
                </button>
              ) : (
                // Deployed environment: Advise team / GitHub Actions trigger
                <div className="space-y-3 w-full">
                  <div className="inline-flex items-center gap-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 px-4 py-3 text-left">
                    <GitBranch className="h-5 w-5 text-indigo-500 shrink-0" />
                    <div>
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        Production / Deployed Dashboard
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        Please ask your team to trigger the <span className="font-semibold text-indigo-600 dark:text-indigo-400">GitHub Actions monitoring workflow</span> or publish the latest test batch artifacts.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {onOpenBaselines && (
                <button
                  type="button"
                  onClick={onOpenBaselines}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors shadow-xs"
                >
                  <Layers className="h-4 w-4 text-teal-500" />
                  <span>View Baselines</span>
                </button>
              )}
            </div>

            {/* Bottom Pages Status Badge */}
            <div className="pt-2 flex items-center justify-center md:justify-start gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
              <Layers className="h-4 w-4 text-teal-500/80" />
              <span>{pageCount} {pageCount === 1 ? 'page' : 'pages'} configured and ready for testing</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
