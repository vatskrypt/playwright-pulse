import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

const shortcuts = [['⌘/Ctrl K', 'Command palette'], ['1–6', 'Select page'], ['[ / ]', 'Previous / next page'], ['B', 'Cycle browser'], ['A', 'Toggle Public / Authenticated'], ['R', 'Run page tests'], ['Shift R', 'Run all'], ['?', 'Keyboard shortcuts']];
export const ShortcutsCheatSheet: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) return;
    restoreRef.current = document.activeElement as HTMLElement;
    requestAnimationFrame(() => closeRef.current?.focus());
    const handler = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => { window.removeEventListener('keydown', handler); restoreRef.current?.focus(); };
  }, [open, onClose]);
  if (!open) return null;
  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <div role="dialog" aria-modal="true" aria-labelledby="shortcuts-title" className="w-full max-w-md rounded-xl border border-slate-700 bg-white p-5 shadow-2xl dark:bg-slate-900">
      <div className="mb-4 flex items-center justify-between"><h2 id="shortcuts-title" className="font-bold text-slate-900 dark:text-slate-100">Keyboard shortcuts</h2><button ref={closeRef} onClick={onClose} aria-label="Close shortcuts" className="rounded p-1.5 text-slate-400 focus-visible:ring-2 focus-visible:ring-emerald-500"><X className="h-4 w-4" /></button></div>
      <dl className="divide-y divide-slate-200 dark:divide-slate-800">{shortcuts.map(([key, label]) => <div key={key} className="flex items-center justify-between py-2.5"><dt className="text-sm text-slate-600 dark:text-slate-300">{label}</dt><dd><kbd className="rounded border border-slate-300 bg-slate-100 px-2 py-1 font-mono text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">{key}</kbd></dd></div>)}</dl>
    </div>
  </div>;
};
