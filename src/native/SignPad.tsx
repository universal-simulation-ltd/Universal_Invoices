// SignPad.tsx: a signature drawn with a finger (or an Apple Pencil).
// Hands back a PNG cropped to the ink, on a clear background, or null while
// nothing is drawn.

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

export interface SignPadHandle {
  clear: () => void;
}

const INK = '#14213a';

export const SignPad = forwardRef<SignPadHandle, { label: string; onChange: (png: string | null) => void }>(function SignPad({ label, onChange }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const box = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

  const fit = () => {
    const c = canvas.current;
    if (!c) return;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    const r = c.getBoundingClientRect();
    c.width = Math.round(r.width * ratio);
    c.height = Math.round(r.height * ratio);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    box.current = null;
  };
  useEffect(fit, []);

  const clear = () => {
    fit();
    onChange(null);
  };
  useImperativeHandle(ref, () => ({ clear }));

  /** The ink only, with a little room round it, so it scales to fill its box on the page. */
  const cropped = (): string | null => {
    const c = canvas.current;
    const b = box.current;
    if (!c || !b) return null;
    const ratio = c.width / c.getBoundingClientRect().width;
    const pad = 6;
    const x = Math.max(0, Math.floor((b.x0 - pad) * ratio));
    const y = Math.max(0, Math.floor((b.y0 - pad) * ratio));
    const w = Math.min(c.width - x, Math.ceil((b.x1 - b.x0 + pad * 2) * ratio));
    const h = Math.min(c.height - y, Math.ceil((b.y1 - b.y0 + pad * 2) * ratio));
    if (w < 2 || h < 2) return null;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    out.getContext('2d')?.drawImage(c, x, y, w, h, 0, 0, w, h);
    return out.toDataURL('image/png');
  };

  const at = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const grow = (p: { x: number; y: number }) => {
    const b = box.current;
    box.current = b ? { x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y), x1: Math.max(b.x1, p.x), y1: Math.max(b.y1, p.y) } : { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
  };

  return (
    <canvas
      ref={canvas}
      className="ub-pad"
      role="img"
      aria-label={label}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const p = at(e);
        last.current = p;
        grow(p);
        // A tap leaves a dot.
        const ctx = e.currentTarget.getContext('2d');
        ctx?.beginPath();
        ctx?.arc(p.x, p.y, 1.2, 0, Math.PI * 2);
        ctx?.stroke();
      }}
      onPointerMove={(e) => {
        const from = last.current;
        if (!from) return;
        const p = at(e);
        const ctx = e.currentTarget.getContext('2d');
        if (!ctx) return;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        last.current = p;
        grow(p);
      }}
      onPointerUp={() => {
        last.current = null;
        onChange(cropped());
      }}
      onPointerCancel={() => {
        last.current = null;
        onChange(cropped());
      }}
    />
  );
});
