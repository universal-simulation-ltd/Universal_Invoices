import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { phoneListCopy, useTabOrderList } from '@unisim/sdk';
import { addressFormat, formatAddress, type AddressParts } from '../lib/address';
import { ALL_BANK_LABELS, bankLabels, cleanRows } from '../lib/business';
import { lookUpCompany, planFill, type FillPlan, type RegisterCompany } from '../lib/companiesHouse';
import { legalIdFields, type LegalIds } from '../lib/legal';
import { orderRows, rowKeys } from '../lib/rowKeys';
import type { BankRow } from '../lib/types';
import { btnGhost, btnIcon, inputCls, labelCls, liveInputCls } from './ui';
import { locale, msg, tr } from '../i18n/tr';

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
            {tr(f.label)}
            {f.optional && <span className="text-slate-400 dark:text-slate-500">{' '}{tr('(optional)')}</span>}
          </span>
          {readOnly ? (<input className={liveInputCls} value={parts[f.key] ?? ''} readOnly />) : (<input className={inputCls} value={parts[f.key] ?? ''} placeholder={f.placeholder && tr(f.placeholder)} onChange={(e) => onChange({ ...parts, [f.key]: e.target.value })} />)}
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
export function LegalIdFields({ country, ids, onChange, readOnly, children }: { country: string | undefined; ids: LegalIds; onChange: (ids: LegalIds) => void; readOnly?: ReadonlySet<string>; children?: ReactNode }) {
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
            <span className={labelCls}>{tr(f.label)}</span>
            <input
              className={readOnly?.has(f.key) ? liveInputCls : inputCls}
              value={ids[f.key] ?? ''}
              placeholder={f.placeholder && tr(f.placeholder)}
              readOnly={readOnly?.has(f.key)}
              onChange={(e) => onChange({ ...ids, [f.key]: e.target.value })}
            />
            {f.hint && <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{tr(f.hint)}</span>}
          </label>
        ))}
      </div>
      {children}
      {extra.length > 0 && !more && (<button type="button" className="text-sm font-medium text-orange-700 hover:underline dark:text-orange-400" onClick={() => setMore(true)}>{tr('More: {a}', { a: extra.map((f) => tr(f.label).replace(/ \(.*\)$/, '')).join(', ') })}
        </button>)}
    </div>
  );
}

const PROBLEM = {
  invalid: msg('That is not a UK company number. It looks like 12345678 or SC123456.'),
  not_found: msg('Companies House has no company with that number.'),
  unavailable: msg('Companies House can’t be reached right now. Try again later, or type the details in.'),
};

/**
 * Look up, for a UK company: its number's name and registered office from
 * Companies House. Empty boxes are filled at once; a filled one that says
 * something else is shown beside the register's, to take or leave.
 */
export function CompanyLookup({ number, name, parts, onApply }: { number: string; name: string; parts: AddressParts; onApply: (patch: { number?: string; name?: string; parts?: AddressParts }) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [found, setFound] = useState<{ company: RegisterCompany; plan: FillPlan } | null>(null);
  // The answer is weighed against the form as it is when it arrives.
  const form = useRef({ number, name, parts, onApply });
  useEffect(() => {
    form.current = { number, name, parts, onApply };
  });
  // An answer about another number is no answer about this one.
  const shown = found?.company.number === number ? found : null;

  async function look() {
    setBusy(true);
    setProblem(null);
    setFound(null);
    const res = await lookUpCompany(number);
    setBusy(false);
    if (form.current.number !== number) return;
    if (!res.ok) return setProblem(tr(PROBLEM[res.reason]));
    const plan = planFill(form.current, res.company);
    form.current.onApply({ number: res.company.number, ...plan.fill });
    setFound({ company: res.company, plan });
  }

  const take = (what: 'name' | 'parts') => {
    if (!shown) return;
    const { differs } = shown.plan;
    onApply(what === 'name' ? { name: differs.name } : { parts: differs.parts });
    setFound({ ...shown, plan: { ...shown.plan, differs: { ...differs, [what]: undefined } } });
  };

  const filled = shown ? [shown.plan.fill.name && tr('company name'), shown.plan.fill.parts && tr('address')].filter(Boolean) : [];
  const differs = shown
    ? ([
        ['name', tr('Company name'), shown.plan.differs.name],
        ['parts', tr('Address'), shown.plan.differs.parts && formatAddress(shown.plan.differs.parts, 'GB').join(', ')],
      ] as const).filter(([, , v]) => v)
    : [];
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={`${btnGhost} u-btn--sm shrink-0`} disabled={busy || !number.trim()} onClick={() => void look()}>
          {busy ? tr('Looking up…') : tr('Look up')}
        </button>
        <span className="min-w-0 flex-1 text-xs text-slate-500 dark:text-slate-400">{tr('Fills the empty boxes from Companies House.')}</span>
      </div>
      <div aria-live="polite">
        {problem && !busy && <p className="mt-2 text-sm text-red-700 dark:text-red-400">{problem}</p>}
        {shown && (<div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
            <p className="font-semibold text-slate-900 dark:text-slate-100">{shown.company.name}</p>
            {shown.company.status && shown.company.status !== 'active' && <p className="mt-1 text-amber-800 dark:text-amber-300">{tr('Companies House lists this company as “{status}”.', { status: shown.company.status })}</p>}
            {filled.length > 0 && <p className="mt-1">{tr('Filled in: {filled}. Check it, then save.', { filled: filled.join(', ') })}</p>}
            {filled.length === 0 && differs.length === 0 && <p className="mt-1">{tr('Your details match the register.')}</p>}
            {differs.length > 0 && (<>
                <p className="mt-1">{tr('The register has something different:')}</p>
                <ul className="mt-1 space-y-2">
                  {differs.map(([what, label, value]) => (
                    <li key={what} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="min-w-0 flex-1 basis-48">
                        <span className="font-semibold">{label}</span> {value}
                      </span>
                      <button type="button" className={`${btnGhost} u-btn--sm shrink-0`} aria-label={tr('Use this: {label}', { label })} onClick={() => take(what)}>{tr('Use this')}</button>
                    </li>
                  ))}
                </ul>
              </>)}
          </div>)}
      </div>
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
  if (readOnly) {
    // From the hub: its rows as they are, tinted — no empty row to type in.
    const filled = cleanRows(rows);
    if (!filled.length) return <input className={liveInputCls} value="" placeholder={tr('None given')} readOnly aria-label={tr('Bank details')} />;
    return (
      <div className="space-y-1.5">
        {filled.map((r, i) => !r.value ? (
          // A blank line.
          <div key={i} className="h-4" aria-hidden />
        ) : (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-1.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <input className={liveInputCls} value={r.label} readOnly aria-label={tr('Bank detail {n}: name', { n: i + 1 })} />
            <input className={liveInputCls} value={r.value} readOnly aria-label={tr('Bank detail {n}', { n: i + 1 }) + (r.label ? ` (${r.label})` : '')} />
          </div>
        ))}
      </div>
    );
  }
  return <BankRowsEditor rows={rows} onChange={onChange} country={country} />;
}

/**
 * The rows to type in. Each moves by its grip: drag it, use the arrow keys, or
 * press it for up and down buttons (James, 2026-12-21). They print in this order.
 */
function BankRowsEditor({ rows, onChange, country }: { rows: BankRow[]; onChange: (rows: BankRow[]) => void; country: string | undefined }) {
  const listId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const [heldKeys, setHeldKeys] = useState<string[]>([]);
  // The row whose up and down buttons show: its grip was pressed, not dragged.
  const [moving, setMoving] = useState<string | null>(null);
  const orderAtPress = useRef('');
  const filled = rows.some((r) => r.label.trim() || r.value.trim());
  const base = filled ? rows : bankLabels(country).map((label) => ({ label, value: '' }));
  const last = base[base.length - 1];
  const shown = !last || last.label.trim() || last.value.trim() ? [...base, { label: '', value: '' }] : base;
  const set = (i: number, patch: Partial<BankRow>) => onChange(shown.map((r, n) => (n === i ? { ...r, ...patch } : r)).filter((r, n, all) => n < all.length - 1 || r.label.trim() || r.value.trim()));
  const keys = rowKeys(heldKeys, shown.length);
  const movable = keys.slice(0, -1);
  const reorder = (order: string[]) => {
    setHeldKeys([...order, keys[keys.length - 1]]);
    onChange(orderRows(shown, keys, order));
  };
  // Return in a Detail starts a new line under it, as in a text box. A row
  // left empty between two others prints as a blank line.
  const newLine = (e: KeyboardEvent<HTMLInputElement>, i: number) => {
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    // The last filled row already has the empty one below it.
    // flushSync: the new row must be there to take the focus before the next Return.
    if (i !== shown.length - 2) {
      const added = rowKeys(keys, keys.length + 1)[keys.length];
      flushSync(() => {
        setHeldKeys([...keys.slice(0, i + 1), added, ...keys.slice(i + 1)]);
        onChange([...shown.slice(0, i + 1), { label: '', value: '' }, ...shown.slice(i + 1)]);
      });
    }
    boxRef.current?.querySelector<HTMLInputElement>(`[data-detail="${i + 1}"]`)?.focus();
  };
  const drag = useTabOrderList(movable, reorder);
  // The browser drops the focus of an element that moves in the page.
  const step = (key: string, by: -1 | 1, pressed: HTMLElement) => {
    const to = movable.indexOf(key) + by;
    if (to < 0 || to >= movable.length) return;
    flushSync(() => drag.move(key, to));
    pressed.focus({ preventScroll: true });
  };
  const words = phoneListCopy(locale());
  const grid = 'grid grid-cols-[1.25rem_minmax(0,1fr)_minmax(0,1fr)_2rem] items-center gap-1.5 sm:grid-cols-[1.75rem_minmax(0,2fr)_minmax(0,3fr)_2rem]';
  return (
    <div ref={boxRef} className="space-y-1.5">
      <div className={`${grid} text-xs text-slate-500 dark:text-slate-400`} aria-hidden>
        <span />
        <span>{tr('Name')}</span>
        <span>{tr('Detail')}</span>
      </div>
      <ol ref={drag.listRef} className="m-0 list-none space-y-1.5 p-0">
        {shown.map((r, i) => {
          const key = keys[i];
          const isLast = i === shown.length - 1;
          const name = r.label || r.value || tr('this line');
          return (
            <li key={key} className={drag.held === key ? 'rounded-lg bg-orange-50 ring-2 ring-orange-500 dark:bg-orange-950/40' : undefined}>
              <div className={grid}>
                {isLast ? (<span />) : (<button
                    type="button"
                    {...drag.gripProps(key)}
                    onPointerDownCapture={() => {
                      orderAtPress.current = movable.join();
                    }}
                    onClick={() => {
                      if (orderAtPress.current === '' || orderAtPress.current === movable.join()) setMoving(moving === key ? null : key);
                    }}
                    onKeyDown={(e) => {
                      orderAtPress.current = '';
                      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                      e.preventDefault();
                      step(key, e.key === 'ArrowUp' ? -1 : 1, e.currentTarget);
                    }}
                    aria-label={tr('Move {name}', { name })}
                    aria-expanded={moving === key}
                    className="-ml-1 flex h-9 w-6 cursor-grab touch-none select-none items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 active:cursor-grabbing dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  >
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden>
                      {[4, 8, 12].map((y) => [5.5, 10.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.25" />))}
                    </svg>
                  </button>)}
                <input className={inputCls} list={listId} value={r.label} placeholder={tr('Name')} aria-label={tr('Bank detail {n}: name', { n: i + 1 })} onChange={(e) => set(i, { label: e.target.value })} />
                <input className={inputCls} value={r.value} placeholder={tr('Detail')} aria-label={tr('Bank detail {n}', { n: i + 1 }) + (r.label ? ` (${r.label})` : '')} data-detail={i} onKeyDown={(e) => newLine(e, i)} onChange={(e) => set(i, { value: e.target.value })} />
                {isLast ? (<span />) : (<button
                    type="button"
                    className={btnIcon}
                    aria-label={tr('Remove {a}', { a: r.label || tr('this line') })}
                    onClick={() => {
                      setHeldKeys(keys.filter((_, n) => n !== i));
                      onChange(shown.filter((_, n) => n !== i && n < shown.length - 1));
                    }}
                  >
                    ×
                  </button>)}
              </div>
              {moving === key && !isLast && (<div className="flex gap-1 py-1.5 pl-[1.625rem] sm:pl-[2.125rem]">
                  <button type="button" className={`${btnGhost} u-btn--sm`} disabled={i === 0} aria-label={words.moveEarlier.replace('{name}', name)} onClick={(e) => step(key, -1, e.currentTarget)}>
                    <span aria-hidden>↑</span>
                  </button>
                  <button type="button" className={`${btnGhost} u-btn--sm`} disabled={i === movable.length - 1} aria-label={words.moveLater.replace('{name}', name)} onClick={(e) => step(key, 1, e.currentTarget)}>
                    <span aria-hidden>↓</span>
                  </button>
                </div>)}
            </li>
          );
        })}
      </ol>
      <datalist id={listId}>
        {[...new Set([...bankLabels(country), ...ALL_BANK_LABELS])].map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
    </div>
  );
}
