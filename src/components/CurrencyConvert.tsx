import { useId, useState } from 'react';
import { Radio } from '@unisim/sdk';
import { computeTotals, formatMoney } from '@unisim/doc';
import { convertPrices, type Converted } from '../lib/currencyConvert';
import { minorPerUnit, rescale } from '../lib/money';
import { CURRENCY_CHOICES, type InvoiceDoc } from '../lib/types';
import { DecimalInput, MoneyInput, btnGhost, btnPrimary, labelCls, selectCls } from './ui';
import { rich, tr } from '../i18n/tr';

const CURRENCIES = CURRENCY_CHOICES;

/**
 * "Convert the prices to another currency…" under the Currency field (James,
 * 2026-11-10: the same proforma at 80 000 EUR, wanted as one coming to
 * 95 000 USD). The Currency field changes only the symbol; this changes the
 * amounts too, by an exchange rate or to a total you name. The maths is
 * lib/currencyConvert.ts; this is the panel and its live before → after line.
 */
/** `copy`: a new document in the new currency, this one left as it is. `here`: this document changes. */
export type ConvertWhere = 'copy' | 'here';

/** One of the company's bank accounts, offered for the converted document. */
export interface BankChoice {
  id: string;
  label: string;
  lines: string[];
}

const SYMBOL: Partial<Record<InvoiceDoc['currency'], string>> = { EUR: '€', GBP: '£', USD: '$', INR: '₹', JPY: '¥' };
/** Rounding choices for the converted prices, in major units (0 = to the cent). */
const ROUNDING = [0, 1, 10, 100, 1000] as const;
const sameBank = (a: string[], b: string[]) => a.map((x) => x.trim()).filter(Boolean).join('\n') === b.map((x) => x.trim()).filter(Boolean).join('\n');

export default function CurrencyConvert({
  doc,
  banks = [],
  onConvert,
}: {
  doc: InvoiceDoc;
  /** The company's accounts: converting asks whether to change the bank details too (James, 2026-11-16). */
  banks?: BankChoice[];
  /** `bank`: the bank details to put on the converted document, when they change. */
  onConvert: (r: Converted, where: ConvertWhere, bank?: string[]) => void;
}) {
  const panel = useId();
  const [open, setOpen] = useState(false);
  const others = CURRENCIES.filter((c) => c.code !== doc.currency);
  const [to, setTo] = useState<InvoiceDoc['currency']>(others[0].code);
  const [by, setBy] = useState<'total' | 'rate'>('total');
  const [rate, setRate] = useState<number | undefined>();
  const [total, setTotal] = useState<number | undefined>();
  // A copy by default (James, 2026-11-10: "the option to make a duplicate of
  // the invoice in the new currency or edit directly"): the original is
  // usually what was already sent.
  const [where, setWhere] = useState<ConvertWhere>('copy');
  // Round each converted price (James, 2026-12-01: "convert to nearest 1XXX as
  // option"): 795 GBP at 120 makes INR 95,400, which reads better as 95,000.
  const [roundPick, setRound] = useState<(typeof ROUNDING)[number]>(0);
  // Up by default (James, 2026-12-01: "Round up, we need a conversion margin
  // for bank charges"): prices up, amount discounts down.
  const [up, setUp] = useState(true);

  const target = others.some((c) => c.code === to) ? to : others[0].code;
  // Yen are whole already: to 1 yen is no rounding at all.
  const whole = minorPerUnit(target) === 1;
  const round = whole && roundPick === 1 ? 0 : roundPick;
  const pickTarget = (next: InvoiceDoc['currency']) => {
    setTo(next);
    // The total as typed: 95,000 stays 95,000 in yen.
    setTotal((v) => (v === undefined ? undefined : rescale(v, target, next)));
  };
  // The other accounts; the one that names the new currency is picked first.
  const otherBanks = banks.filter((b) => !sameBank(b.lines, doc.issuer.bank));
  const named = otherBanks.find((b) => [b.label, ...b.lines].some((t) => t.toUpperCase().includes(target) || (!!SYMBOL[target] && t.includes(SYMBOL[target]!))));
  const [bankPick, setBankPick] = useState<string | null>(null);
  const bankId = bankPick ?? named?.id ?? 'keep';
  const bank = otherBanks.find((b) => b.id === bankId);
  const before = computeTotals(doc).gross;
  const money = (minor: number, currency: InvoiceDoc['currency']) => formatMoney(minor, currency, doc.numberStyle, true);
  const result =
    by === 'rate'
      ? rate
        ? convertPrices(doc, target, { rate }, round, up)
        : null
      : total
        ? convertPrices(doc, target, { total }, round, up)
        : null;
  const stepLabel = (n: number) => n.toLocaleString(doc.numberStyle === 'fr' ? 'fr-FR' : 'en-GB');

  if (!doc.lines.length || before <= 0) return null;

  return (
    <div className="sm:col-span-2">
      <button
        type="button"
        className={`${btnGhost} text-sm`}
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((o) => !o)}
      >{tr('Convert the prices to another currency…')}</button>
      {open && (<div id={panel} className="mt-2 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/50">
          <p className="text-sm text-slate-600 dark:text-slate-300">{tr('Every price and every discount given as an amount is multiplied by the same rate. Percentages and VAT rates stay as they are.')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block min-w-0">
              <span className={labelCls}>{tr('New currency')}</span>
              <select className={selectCls} value={target} onChange={(e) => pickTarget(e.target.value as InvoiceDoc['currency'])}>
                {others.map((c) => (
                  <option key={c.code} value={c.code}>
                    {tr(c.name)}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="min-w-0">
              <legend className={labelCls}>{tr('Convert by')}</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1 pt-2 text-sm text-slate-700 dark:text-slate-300">
                <label className="flex items-center gap-2">
                  <Radio name={`${panel}-by`} checked={by === 'total'} onChange={() => setBy('total')} />{tr('The new total')}</label>
                <label className="flex items-center gap-2">
                  <Radio name={`${panel}-by`} checked={by === 'rate'} onChange={() => setBy('rate')} />{tr('An exchange rate')}</label>
              </div>
            </fieldset>
          </div>
          {by === 'total' ? (<label className="block min-w-0">
              <span className={labelCls}>{tr('New total in {target}', { target })}</span>
              <MoneyInput value={total} onChange={setTotal} style={doc.numberStyle} currency={target} placeholder={tr('Now {money}', { money: money(before, doc.currency) })} ariaLabel={tr('New total in {target}', { target })} />
            </label>) : (<label className="block min-w-0">
              <span className={labelCls}>
                1 {doc.currency} = ? {target}
              </span>
              <DecimalInput value={rate} onChange={setRate} placeholder={tr('e.g. {example}', { example: '1.1875' })} ariaLabel={tr('How many {target} for 1 {currency}', { target, currency: doc.currency })} />
            </label>)}
          <label className="block min-w-0">
            <span className={labelCls}>{tr('Round each price')}</span>
            <select className={selectCls} value={round} onChange={(e) => setRound(Number(e.target.value) as (typeof ROUNDING)[number])}>
              {ROUNDING.filter((n) => !whole || n !== 1).map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? whole ? tr('No, to the yen') : tr('No, to the cent') : tr('To {step} {target}', { step: stepLabel(n), target })}
                </option>
              ))}
            </select>
          </label>
          {round > 0 && (<fieldset className="min-w-0">
              <legend className="sr-only">{tr('Which way to round')}</legend>
              <div className="space-y-1 text-sm text-slate-700 dark:text-slate-300">
                <label className="flex items-start gap-2">
                  <Radio className="mt-0.5" name={`${panel}-up`} checked={up} onChange={() => setUp(true)} />
                  <span>{rich('Up {span}', { span: <span className="text-slate-500 dark:text-slate-400">{tr('(a margin for exchange and bank charges; discounts round down)')}</span> })}
                  </span>
                </label>
                <label className="flex items-start gap-2">
                  <Radio className="mt-0.5" name={`${panel}-up`} checked={!up} onChange={() => setUp(false)} />
                  <span>{tr('To the nearest')}</span>
                </label>
              </div>
            </fieldset>)}
          <p className="tabular text-sm text-slate-700 dark:text-slate-200" aria-live="polite">
            {result ? (<>
                {money(before, doc.currency)} → <strong>{money(result.total, target)}</strong>
                <span className="text-slate-500 dark:text-slate-400">{' '}{tr('(rate {rate})', { rate: Number(result.rate.toFixed(6)) })}</span>
                {by === 'total' && total !== undefined && result.total !== total && (<span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">
                    {round ? up ? tr('Each price is rounded up to {step}, so the total lands near {money}, not on it.', { step: stepLabel(round), money: money(total, target) }) : tr('Each price is rounded to the nearest {step}, so the total lands near {money}, not on it.', { step: stepLabel(round), money: money(total, target) }) : whole ? tr('The nearest prices in whole yen can reach: with these quantities and VAT, the total moves a few yen at a time.') : tr('The nearest whole-cent prices can reach: with these quantities and VAT, the total moves a few cents at a time.')}
                  </span>)}
              </>) : (<span className="text-slate-500 dark:text-slate-400">{tr('Now {money}.', { money: money(before, doc.currency) })}</span>)}
          </p>
          <fieldset className="min-w-0">
            <legend className={labelCls}>{tr('Put the converted prices on')}</legend>
            <div className="space-y-1 pt-1 text-sm text-slate-700 dark:text-slate-300">
              <label className="flex items-start gap-2">
                <Radio className="mt-0.5" name={`${panel}-where`} checked={where === 'copy'} onChange={() => setWhere('copy')} />
                <span>{rich('A copy in {target}, with its own number {span}', { target, span: <span className="text-slate-500 dark:text-slate-400">{tr('(this one stays in {currency})', { currency: doc.currency })}</span> })}
                </span>
              </label>
              <label className="flex items-start gap-2">
                <Radio className="mt-0.5" name={`${panel}-where`} checked={where === 'here'} onChange={() => setWhere('here')} />
                <span>{tr('This document')}</span>
              </label>
            </div>
          </fieldset>
          {otherBanks.length > 0 && (<label className="block min-w-0">
              <span className={labelCls}>{tr('Change the bank details too?')}</span>
              <select className={selectCls} value={bank ? bank.id : 'keep'} onChange={(e) => setBankPick(e.target.value)}>
                <option value="keep">{doc.issuer.bank[0] ? tr('No, keep “{account}”', { account: doc.issuer.bank[0] }) : tr('No, keep them as they are')}</option>
                {otherBanks.map((b) => (
                  <option key={b.id} value={b.id}>{tr('Yes: {label}', { label: b.label })}
                  </option>
                ))}
              </select>
            </label>)}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={btnPrimary}
              disabled={!result}
              onClick={() => {
                if (!result) return;
                onConvert(result, where, bank?.lines);
                setOpen(false);
                setBankPick(null);
                setRate(undefined);
                setTotal(undefined);
                setRound(0);
              }}
            >
              {where === 'copy' ? tr('Make the {target} copy', { target }) : tr('Convert to {target}', { target })}
            </button>
            <button type="button" className={btnGhost} onClick={() => setOpen(false)}>{tr('Cancel')}</button>
          </div>
        </div>)}
    </div>
  );
}
