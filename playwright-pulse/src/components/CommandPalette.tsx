import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';

export type CommandGroup = 'Pages' | 'Browsers' | 'Actions' | 'Views';
export interface PaletteCommand {
  id: string;
  label: string;
  group: CommandGroup;
  hint?: string;
  keywords?: string;
  run: () => void;
}

const fuzzyScore = (query: string, text: string) => {
  if (!query) return 1;
  const q = query.toLowerCase();
  const value = text.toLowerCase();
  const direct = value.indexOf(q);
  if (direct >= 0) return 1000 - direct;
  let qi = 0;
  let score = 0;
  for (let i = 0; i < value.length && qi < q.length; i++) {
    if (value[i] === q[qi]) { qi++; score += 10 - Math.min(i, 9); }
  }
  return qi === q.length ? score : -1;
};

export const CommandPalette: React.FC<{
  open: boolean;
  commands: PaletteCommand[];
  onClose: () => void;
}> = ({ open, commands, onClose }) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const filtered = useMemo(() => commands
    .map((command) => ({ command, score: fuzzyScore(query, `${command.label} ${command.group} ${command.keywords || ''}`) }))
    .filter((item) => item.score >= 0)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.command), [commands, query]);

  useEffect(() => {
    if (!open) return;
    restoreFocusRef.current = document.activeElement as HTMLElement;
    setQuery('');
    setActiveIndex(0);
    requestAnimationFrame(() => inputRef.current?.focus());
    return () => restoreFocusRef.current?.focus();
  }, [open]);

  useEffect(() => setActiveIndex(0), [query]);
  if (!open) return null;

  const execute = (command: PaletteCommand | undefined) => {
    if (!command) return;
    onClose();
    command.run();
  };
  const groups: CommandGroup[] = ['Pages', 'Browsers', 'Actions', 'Views'];

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center bg-slate-950/65 px-4 pt-[12vh] backdrop-blur-sm" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-700 bg-white shadow-2xl dark:bg-slate-900"
        onKeyDown={(event) => {
          if (event.key === 'Escape') { event.preventDefault(); onClose(); }
          if (event.key === 'ArrowDown') { event.preventDefault(); setActiveIndex((index) => Math.min(filtered.length - 1, index + 1)); }
          if (event.key === 'ArrowUp') { event.preventDefault(); setActiveIndex((index) => Math.max(0, index - 1)); }
          if (event.key === 'Enter') { event.preventDefault(); execute(filtered[activeIndex]); }
          if (event.key === 'Tab') {
            const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('input,button,[tabindex]:not([tabindex="-1"])') || []);
            if (!focusable.length) return;
            const first = focusable[0]; const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
          }
        }}
      >
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 dark:border-slate-800">
          <Search className="h-5 w-5 text-slate-400" />
          <input
            ref={inputRef}
            role="combobox"
            aria-controls="command-palette-list"
            aria-expanded="true"
            aria-activedescendant={filtered[activeIndex] ? `command-${filtered[activeIndex].id}` : undefined}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search pages, browsers, actions, and views…"
            className="h-14 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100"
          />
          <button onClick={onClose} aria-label="Close command palette" className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-emerald-500 dark:hover:bg-slate-800"><X className="h-4 w-4" /></button>
        </div>
        <div id="command-palette-list" role="listbox" className="max-h-[55vh] overflow-y-auto p-2">
          {filtered.length === 0 && <div className="p-6 text-center text-sm text-slate-500">No matching commands</div>}
          {groups.map((group) => {
            const groupCommands = filtered.filter((command) => command.group === group);
            if (!groupCommands.length) return null;
            return <div key={group} className="mb-2">
              <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">{group}</div>
              {groupCommands.map((command) => {
                const index = filtered.indexOf(command);
                return <button
                  id={`command-${command.id}`}
                  key={command.id}
                  role="option"
                  aria-selected={index === activeIndex}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => execute(command)}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${index === activeIndex ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200' : 'text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800'}`}
                ><span>{command.label}</span><kbd className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:border-slate-700 dark:bg-slate-800">{command.hint || '↵'}</kbd></button>;
              })}
            </div>;
          })}
        </div>
        <div className="flex gap-3 border-t border-slate-200 px-4 py-2 text-[10px] text-slate-400 dark:border-slate-800"><span>↑↓ navigate</span><span>Enter run</span><span>Esc close</span></div>
      </div>
    </div>
  );
};
