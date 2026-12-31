import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { alpha3, countryName, countryOptions, flagOf, searchCountries } from '../lib/countries';
import { inputCls, liveInputCls } from './ui';
import { locale, tr } from '../i18n/tr';

/**
 * A country, picked from a searchable list: flag, name and the three-letter
 * code (James, 2026-11-30: "country dropdown with flags, the country code e.g.
 * GBR and with a search"). Type a name, "GBR" or "GB"; ↑ ↓ and Enter pick.
 */
export default function CountrySelect({
  value,
  onChange,
  ariaLabel,
  placeholder = tr('Choose a country'),
  disabled = false,
  live = false,
}: {
  value: string | undefined;
  onChange: (code: string) => void;
  ariaLabel: string;
  placeholder?: string;
  disabled?: boolean;
  /** Filled in by the hub: read-only and tinted. */
  live?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const lang = locale();
  const options = useMemo(() => countryOptions(lang), [lang]);
  const shown = useMemo(() => searchCountries(options, query), [options, query]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);
  // The highlighted row stays in view while the arrows move it.
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const pick = (code: string) => {
    onChange(code);
    setOpen(false);
    setQuery('');
  };
  const start = () => {
    if (disabled || live) return;
    setQuery('');
    const i = value ? options.findIndex((o) => o.code === value) : 0;
    setActive(Math.max(0, i));
    setOpen(true);
  };

  return (
    <div ref={wrap} className="relative min-w-0">
      {open ? (<input
          autoFocus
          className={inputCls}
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-label={ariaLabel}
          aria-activedescendant={shown[active] ? `${listId}-${shown[active].code}` : undefined}
          placeholder={tr('Search: name, GBR or GB')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(shown.length - 1, a + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (shown[active]) pick(shown[active].code);
            } else if (e.key === 'Escape' || e.key === 'Tab') {
              setOpen(false);
            }
          }}
        />) : (<button
          type="button"
          disabled={disabled}
          aria-readonly={live || undefined}
          className={live ? `${liveInputCls} flex items-center gap-2 text-left` : `${inputCls} flex items-center gap-2 text-left disabled:cursor-default disabled:opacity-70`}
          aria-label={value ? `${ariaLabel}: ${countryName(value, lang)}` : ariaLabel}
          aria-haspopup="listbox"
          onClick={start}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || (e.key.length === 1 && /\S/.test(e.key))) {
              start();
              if (e.key.length === 1) setQuery(e.key);
            }
          }}
        >
          {value ? (<>
              <span aria-hidden className="text-base leading-none">{flagOf(value)}</span>
              <span className="min-w-0 flex-1 truncate">{countryName(value, lang)}</span>
              <span className="shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400">{alpha3(value)}</span>
            </>) : (<span className="min-w-0 flex-1 truncate text-slate-400">{placeholder}</span>)}
          {!live && (<svg aria-hidden viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-slate-400" fill="currentColor">
              <path d="M5.5 7.5 10 12l4.5-4.5 1.4 1.4L10 14.8 4.1 8.9z" />
            </svg>)}
        </button>)}
      {open && (<ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          {shown.map((o, i) => (
            <li
              key={o.code}
              id={`${listId}-${o.code}`}
              data-index={i}
              role="option"
              aria-selected={o.code === value}
              className={`flex cursor-pointer items-center gap-2 px-3 py-2 text-sm ${i === active ? 'bg-orange-50 dark:bg-orange-950/40' : ''} ${
                o.code === value ? 'font-semibold text-slate-900 dark:text-slate-100' : 'text-slate-700 dark:text-slate-300'
              }`}
              onPointerEnter={() => setActive(i)}
              // pointerdown, not click: the input's blur must not close the list first.
              onPointerDown={(e) => {
                e.preventDefault();
                pick(o.code);
              }}
            >
              <span aria-hidden className="text-base leading-none">{o.flag}</span>
              <span className="min-w-0 flex-1 truncate">{o.name}</span>
              <span className="shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400">{o.alpha3}</span>
            </li>
          ))}
          {shown.length === 0 && <li className="px-3 py-2 text-sm text-slate-500 dark:text-slate-400">{tr('No country matches “{query}”.', { query })}</li>}
        </ul>)}
    </div>
  );
}
