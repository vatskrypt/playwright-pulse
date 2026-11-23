import React from 'react';

export interface ScoreBadgeProps {
  score: number | null | undefined;
  label?: string;
  size?: 'sm' | 'md' | 'lg';
}

/**
 * Standard Lighthouse score threshold:
 * 0.90 - 1.00 (90 - 100): Good (Emerald)
 * 0.50 - 0.89 (50 - 89): Needs Improvement (Amber)
 * 0.00 - 0.49 (0 - 49): Poor (Rose)
 */
export function getScoreTone(score: number | null | undefined): {
  pct: number | null;
  tone: 'good' | 'warning' | 'poor' | 'empty';
  textClass: string;
  bgClass: string;
  borderClass: string;
  label: string;
} {
  if (score === null || score === undefined || Number.isNaN(score)) {
    return {
      pct: null,
      tone: 'empty',
      textClass: 'text-slate-400 dark:text-slate-500',
      bgClass: 'bg-slate-100 dark:bg-slate-800/60',
      borderClass: 'border-slate-200 dark:border-slate-700',
      label: 'Not audited',
    };
  }

  // Handle both 0..1 scale (Lighthouse API) and 0..100 scale if pre-multiplied
  const pct = score <= 1 ? Math.round(score * 100) : Math.round(score);

  if (pct >= 90) {
    return {
      pct,
      tone: 'good',
      textClass: 'text-emerald-700 dark:text-emerald-400',
      bgClass: 'bg-emerald-50 dark:bg-emerald-950/50',
      borderClass: 'border-emerald-200 dark:border-emerald-800/80',
      label: 'Good',
    };
  }

  if (pct >= 50) {
    return {
      pct,
      tone: 'warning',
      textClass: 'text-amber-700 dark:text-amber-400',
      bgClass: 'bg-amber-50 dark:bg-amber-950/50',
      borderClass: 'border-amber-200 dark:border-amber-800/80',
      label: 'Needs Improvement',
    };
  }

  return {
    pct,
    tone: 'poor',
    textClass: 'text-rose-700 dark:text-rose-400',
    bgClass: 'bg-rose-50 dark:bg-rose-950/50',
    borderClass: 'border-rose-200 dark:border-rose-800/80',
    label: 'Poor',
  };
}

export const ScoreBadge: React.FC<ScoreBadgeProps> = ({ score, label, size = 'md' }) => {
  const { pct, textClass, bgClass, borderClass } = getScoreTone(score);

  const sizeClasses = {
    sm: 'h-6 min-w-6 text-[11px] px-1.5',
    md: 'h-8 min-w-8 text-xs px-2',
    lg: 'h-11 min-w-11 text-base px-2.5 font-bold',
  }[size];

  return (
    <div className="flex flex-col items-center gap-1">
      <span
        title={pct !== null ? `${label ? `${label}: ` : ''}${pct}/100` : 'Not audited'}
        className={`inline-flex items-center justify-center font-mono font-semibold tabular-nums rounded-lg border ${bgClass} ${borderClass} ${textClass} ${sizeClasses}`}
      >
        {pct !== null ? pct : '—'}
      </span>
      {label && (
        <span className="text-[10px] font-medium tracking-wide uppercase text-slate-500 dark:text-slate-400">
          {label}
        </span>
      )}
    </div>
  );
};
