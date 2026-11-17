import React, { useEffect, useId, useState } from 'react';

export const Tooltip: React.FC<{ content: string; children: React.ReactElement }> = ({ content, children }) => {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [timer, setTimer] = useState<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer) clearTimeout(timer); }, [timer]);
  const childProps = children.props as React.HTMLAttributes<HTMLElement>;
  const child = React.cloneElement(children as React.ReactElement<React.HTMLAttributes<HTMLElement>>, {
    'aria-describedby': id,
    onFocus: (event: React.FocusEvent<HTMLElement>) => { childProps.onFocus?.(event); setOpen(true); },
    onBlur: (event: React.FocusEvent<HTMLElement>) => { childProps.onBlur?.(event); setOpen(false); },
    onMouseEnter: (event: React.MouseEvent<HTMLElement>) => { childProps.onMouseEnter?.(event); setTimer(setTimeout(() => setOpen(true), 300)); },
    onMouseLeave: (event: React.MouseEvent<HTMLElement>) => { childProps.onMouseLeave?.(event); if (timer) clearTimeout(timer); setTimer(null); setOpen(false); },
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => { childProps.onKeyDown?.(event); if (event.key === 'Escape') setOpen(false); },
  });
  return <span className="group/tooltip relative inline-flex" onMouseLeave={() => setOpen(false)}>
    {child}
    <span id={id} role="tooltip" className={`pointer-events-none absolute bottom-[calc(100%+10px)] left-1/2 z-[70] w-max max-w-[260px] -translate-x-1/2 rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-xs font-medium leading-4 text-slate-100 shadow-xl transition-opacity ${open ? 'opacity-100' : 'opacity-0'} motion-reduce:transition-none`}>
      {content}<span className="absolute left-1/2 top-full -ml-1.5 border-[6px] border-transparent border-t-slate-600" />
    </span>
  </span>;
};
