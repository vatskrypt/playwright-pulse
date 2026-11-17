import React, { useEffect, useRef, useState } from 'react';
import { HelpCircle, Copy, Check, Play, FileCode2, Clock, X } from 'lucide-react';

export interface CommandHelpPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  triggerRef: React.RefObject<HTMLElement | null>;
  title: string;
  categoryTag: string;
  icon: React.ComponentType<{ className?: string }>;
  accentColor: string;
  description: string;
  checks: string[];
  command: string;
  typicalDuration: string;
  outputFiles: string[];
  onRun?: () => void;
  isRunDisabled?: boolean;
  disabledReason?: string;
}

export const CommandHelpPopover: React.FC<CommandHelpPopoverProps> = ({
  isOpen,
  onClose,
  triggerRef,
  title,
  categoryTag,
  icon: Icon,
  accentColor,
  description,
  checks,
  command,
  typicalDuration,
  outputFiles,
  onRun,
  isRunDisabled = false,
  disabledReason,
}) => {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placement: 'right' | 'top' | 'bottom' }>({
    top: 0,
    left: 0,
    placement: 'right',
  });

  // Calculate position with auto-flip and stay inside viewport
  useEffect(() => {
    if (!isOpen || !triggerRef.current) return;

    const updatePosition = () => {
      const triggerEl = triggerRef.current;
      if (!triggerEl) return;
      const rect = triggerEl.getBoundingClientRect();
      const popoverWidth = Math.min(320, window.innerWidth - 32);
      const popoverHeight = 360; // Estimated max height for safety

      let left = rect.right + 12;
      let top = rect.top - 20;
      let placement: 'right' | 'top' | 'bottom' = 'right';

      // Auto-flip if overflowing viewport right
      if (left + popoverWidth > window.innerWidth - 16) {
        // Position below or above trigger
        left = Math.max(16, Math.min(window.innerWidth - popoverWidth - 16, rect.left - 240));
        if (rect.bottom + popoverHeight > window.innerHeight - 16) {
          top = Math.max(16, rect.top - popoverHeight - 8);
          placement = 'top';
        } else {
          top = rect.bottom + 8;
          placement = 'bottom';
        }
      } else {
        // Fits on the right: ensure top and bottom don't clip window
        if (top + popoverHeight > window.innerHeight - 16) {
          top = Math.max(16, window.innerHeight - popoverHeight - 16);
        }
        if (top < 16) top = 16;
      }

      setCoords({ top, left, placement });
    };

    updatePosition();
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [isOpen, triggerRef]);

  // Handle Outside Click and Esc
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [isOpen, onClose, triggerRef]);

  const handleCopy = async () => {
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(command);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy command:', err);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby="help-popover-title"
      aria-describedby="help-popover-desc"
      style={{
        position: 'fixed',
        top: `${coords.top}px`,
        left: `${coords.left}px`,
        width: '320px',
        maxWidth: 'calc(100vw - 32px)',
      }}
      className="z-50 rounded-xl bg-slate-900/98 backdrop-blur-md border border-slate-700/90 shadow-2xl text-slate-200 text-xs flex flex-col overflow-hidden animate-in fade-in-50 zoom-in-95 duration-150"
    >
      {/* Anchor Arrow for Right Placement */}
      {coords.placement === 'right' && (
        <div
          aria-hidden="true"
          className="absolute -left-1.5 top-6 w-3 h-3 rotate-45 bg-slate-900 border-l border-b border-slate-700/90"
        />
      )}

      {/* Header */}
      <div className="flex items-start justify-between gap-2 p-3.5 border-b border-slate-800 bg-slate-950/60">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className={`p-1.5 rounded-lg border border-slate-700 bg-slate-800 text-slate-100 shrink-0 mt-0.5`}
            style={{ borderLeftColor: accentColor, borderLeftWidth: '3px' }}
          >
            <Icon className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <h4 id="help-popover-title" className="text-sm font-bold text-white truncate">
              {title}
            </h4>
            <div className="flex items-center gap-1.5 font-mono text-[10px] text-slate-400">
              <span className="px-1.5 py-0.2 rounded bg-slate-800 border border-slate-700 text-slate-300">
                {categoryTag}
              </span>
              <span>·</span>
              <span className="flex items-center gap-1">
                <Clock className="w-3 h-3 text-slate-400" />
                <span>{typicalDuration}</span>
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close help popover"
          className="p-1 rounded-md text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="p-3.5 space-y-3 overflow-y-auto max-h-[60vh]">
        {/* Description */}
        <p id="help-popover-desc" className="text-xs text-slate-300 leading-relaxed font-sans">
          {description}
        </p>

        {/* What it checks */}
        {checks.length > 0 && (
          <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono">
              What it checks:
            </span>
            <ul className="space-y-1 text-xs text-slate-300 list-disc list-inside">
              {checks.map((chk, idx) => (
                <li key={idx} className="leading-snug">
                  <span>{chk}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Command Box */}
        <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
            <span className="font-semibold text-slate-300">Command:</span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors"
              title="Copy exact command line"
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" />
                  <span className="text-emerald-400 font-semibold">Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
          <div className="p-2 rounded-lg bg-slate-950 border border-slate-800 font-mono text-[11px] text-sky-300 break-all select-all">
            {command}
          </div>
        </div>

        {/* Output artifacts */}
        {outputFiles.length > 0 && (
          <div className="space-y-1 text-[11px] font-mono text-slate-400">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Outputs / Reports:
            </span>
            <div className="flex flex-wrap gap-1">
              {outputFiles.map((file, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-300"
                >
                  <FileCode2 className="w-3 h-3 text-indigo-400" />
                  <span>{file}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Footer Run Action */}
      {onRun && (
        <div className="p-2.5 bg-slate-950/80 border-t border-slate-800 flex items-center justify-between gap-2">
          <span className="text-[10px] font-mono text-slate-400">
            {isRunDisabled ? disabledReason || 'Run disabled while busy' : 'Ready to execute'}
          </span>
          <button
            type="button"
            disabled={isRunDisabled}
            onClick={() => {
              onClose();
              onRun();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs transition-colors shadow-xs"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Run Now</span>
          </button>
        </div>
      )}
    </div>
  );
};
