import { useEffect, useRef, useState, type ReactNode } from 'react';
import { btnGhost } from './ui';

/**
 * "⋯": the occasional and destructive actions, out of the way of the everyday
 * ones. With `trigger`, a named menu instead (the document's Export).
 */
export default function MoreMenu({ label, children, trigger, triggerClass }: { label: string; children: (close: () => void) => ReactNode; trigger?: ReactNode; triggerClass?: string }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div ref={wrap} className="relative">
      <button
        type="button"
        className={trigger ? (triggerClass ?? btnGhost) : `${btnGhost} px-3`}
        aria-label={trigger ? undefined : label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {trigger ?? '⋯'}
      </button>
      {open && (
        <div role="menu" aria-label={label} className="absolute right-0 top-full z-20 mt-2 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export const menuItem = 'block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800';
