import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { addressFormat, type AddressParts } from '../lib/address';
import { ALL_BANK_LABELS, bankLabels, cleanRows } from '../lib/business';
import { legalIdFields, type LegalIds } from '../lib/legal';
import type { BankRow } from '../lib/types';
import { btnIcon, inputCls, labelCls, liveInputCls } from './ui';

/** A labelled box that is not a <label> — for controls a label would misfire on (the country picker). */
export function FieldBox({ label, hint, children, className = '' }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <span className={labelCls}>{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{hint}</span>}
    </div>
  );
}

/** The address's lines, laid out for its country: GB number and street, town, county, postcode; FR rue, code postal + ville… */
export function AddressFields({ country, parts, onChange, readOnly = false }: { country: string | undefined; parts: AddressParts; onChange: (p: AddressParts) => void; readOnly?: boolean }) {
  // Read-only (from the hub): the lines it has, tinted; an empty optional line is left out.
  const fields = addressFormat(country).fields.filter((f) => !readOnly || !f.optional || parts[f.key]?.trim());
  return (
    <div className="grid grid-cols-2 gap-2">
      {fields.map((f) => (
        <label key={f.key} className={`block min-w-0 ${f.half ? 'col-span-1' : 'col-span-2'}`}>
          <span className="mb-0.5 block text-xs text-slate-500 dark:text-slate-400">
            {f.label}
            {f.optional && <span className="text-slate-400 dark:text-slate-500"> (optional)</span>}
          </span>
          {readOnly ? (
            <input className={liveInputCls} value={parts[f.key] ?? ''} readOnly />
          ) : (
            <input className={inputCls} value={parts[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => onChange({ ...parts, [f.key]: e.target.value })} />
          )}
        </label>
      ))}
    </div>
  );
}

/**
 * The registration numbers, named for the registered country (CRN in the UK,
 * SIRET in France…). The ones fewer companies need — EORI and the country's
 * extras — wait behind More, which stays open once any of them is filled in.
 */
export function LegalIdFields({ country, ids, onChange, readOnly }: { country: string | undefined; ids: LegalIds; onChange: (ids: LegalIds) => void; readOnly?: ReadonlySet<string> }) {
  const fields = legalIdFields(country);
  // All read-only (from the hub): only what it has — no More to open onto empty boxes.
  const allFixed = !!readOnly && fields.every((f) => readOnly.has(f.key));
  const extra = allFixed ? [] : fields.filter((f) => f.more);
  const [more, setMore] = useState(() => extra.some((f) => ids[f.key]?.trim()));
  const shown = fields.filter((f) => !f.more || (more && !allFixed) || ids[f.key]?.trim());
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {shown.map((f) => (
          <label key={f.key} className="block min-w-0">
            <span className={labelCls}>{f.label}</span>
            <input
              className={readOnly?.has(f.key) ? liveInputCls : inputCls}
              value={ids[f.key] ?? ''}
              placeholder={f.placeholder}
              readOnly={readOnly?.has(f.key)}
              onChange={(e) => onChange({ ...ids, [f.key]: e.target.value })}
            />
            {f.hint && <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{f.hint}</span>}
          </label>
        ))}
      </div>
      {extra.length > 0 && !more && (
        <button type="button" className="text-sm font-medium text-orange-700 hover:underline dark:text-orange-400" onClick={() => setMore(true)}>
          More: {extra.map((f) => f.label.replace(/ \(.*\)$/, '')).join(', ')}
        </button>
      )}
    </div>
  );
}

/**
 * Bank details as Name | Detail rows (James, 2026-11-30: "fields with name |
 * detail e.g. BIC | Number, Sort Code | Number … add an additional line when
 * they fill one out"). With none yet it starts from the country's usual names;
 * there is always one empty row at the end, and a row with no detail is not printed.
 */
export function BankRowsInput({ rows, onChange, country, readOnly = false }: { rows: BankRow[]; onChange: (rows: BankRow[]) => void; country: string | undefined; readOnly?: boolean }) {
  const listId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  if (readOnly) {
    // From the hub: its rows as they are, tinted — no empty row to type in.
    const filled = cleanRows(rows);
    if (!filled.length) return <input className={liveInputCls} value="" placeholder="None given" readOnly aria-label="Bank details" />;
    return (
      <div className="space-y-1.5">
        {filled.map((r, i) => !r.value ? (
          // A blank line.
          <div key={i} className="h-4" aria-hidden />
        ) : (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-1.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <input className={liveInputCls} value={r.label} readOnly aria-label={`Bank detail ${i + 1}: name`} />
            <input className={liveInputCls} value={r.value} readOnly aria-label={`Bank detail ${i + 1}${r.label ? ` (${r.label})` : ''}`} />
          </div>
        ))}
      </div>
    );
  }
  const filled = rows.some((r) => r.label.trim() || r.value.trim());
  const base = filled ? rows : bankLabels(country).map((label) => ({ label, value: '' }));
  const last = base[base.length - 1];
  const shown = !last || last.label.trim() || last.value.trim() ? [...base, { label: '', value: '' }] : base;
  const set = (i: number, patch: Partial<BankRow>) => onChange(shown.map((r, n) => (n === i ? { ...r, ...patch } : r)).filter((r, n, all) => n < all.length - 1 || r.label.trim() || r.value.trim()));
  // Return in a Detail starts a new line under it, as in a text box. A row
  // left empty between two others prints as a blank line.
  const newLine = (e: KeyboardEvent<HTMLInputElement>, i: number) => {
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    // The last filled row already has the empty one below it.
    // flushSync: the new row must be there to take the focus before the next Return.
    if (i !== shown.length - 2) flushSync(() => onChange([...shown.slice(0, i + 1), { label: '', value: '' }, ...shown.slice(i + 1)]));
    boxRef.current?.querySelector<HTMLInputElement>(`[data-detail="${i + 1}"]`)?.focus();
  };
  return (
    <div ref={boxRef} className="space-y-1.5">
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2rem] sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_2rem] gap-1.5 text-xs text-slate-500 dark:text-slate-400" aria-hidden>
        <span>Name</span>
        <span>Detail</span>
      </div>
      {shown.map((r, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2rem] sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_2rem] items-center gap-1.5">
          <input className={inputCls} list={listId} value={r.label} placeholder="Name" aria-label={`Bank detail ${i + 1}: name`} onChange={(e) => set(i, { label: e.target.value })} />
          <input className={inputCls} value={r.value} placeholder="Detail" aria-label={`Bank detail ${i + 1}${r.label ? ` (${r.label})` : ''}`} data-detail={i} onKeyDown={(e) => newLine(e, i)} onChange={(e) => set(i, { value: e.target.value })} />
          {i < shown.length - 1 ? (
            <button type="button" className={btnIcon} aria-label={`Remove ${r.label || 'this line'}`} onClick={() => onChange(shown.filter((_, n) => n !== i && n < shown.length - 1))}>
              ×
            </button>
          ) : (
            <span />
          )}
        </div>
      ))}
      <datalist id={listId}>
        {[...new Set([...bankLabels(country), ...ALL_BANK_LABELS])].map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
    </div>
  );
}
