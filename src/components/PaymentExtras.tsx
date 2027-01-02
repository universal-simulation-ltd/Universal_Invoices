import { computeTotals, formatMoney } from '@unisim/doc';
import { uid } from '../lib/convert';
import { FR_INVOICE_RULES_URL, hasLateWording, isFrenchCompany, withLateWording } from '../lib/legal';
import { todayIso } from '../lib/numbering';
import { paidSoFar } from '../lib/owed';
import { REPEATS, stepDate } from '../lib/recurring';
import type { InvoiceDoc, Payment, RepeatEvery } from '../lib/types';
import { BinIcon, Field, MoneyInput, btnGhost, btnIcon, inputCls, labelCls, selectCls } from './ui';
import { rich, tr } from '../i18n/tr';

/**
 * Money received so far on an invoice or proforma, when it is not all of it:
 * a row each (the day, the amount, a word on how), and what is left. The
 * payment that settles it marks the document paid in full, on that day.
 */
export function PaymentsField({ doc, onChange }: { doc: InvoiceDoc; onChange: (patch: Partial<InvoiceDoc>) => void }) {
  const gross = computeTotals(doc).gross;
  const payments = doc.payments ?? [];
  const left = Math.max(0, gross - paidSoFar({ ...doc, paid: undefined, status: doc.status === 'paid' ? 'sent' : doc.status }));
  const money = (v: number) => formatMoney(v, doc.currency, doc.numberStyle, true);
  const put = (next: Payment[]) => {
    const got = next.reduce((sum, p) => sum + Math.max(0, p.amount), 0);
    // Settled by the last one: paid in full, dated the newest payment.
    if (gross > 0 && got >= gross && !doc.paid) {
      const date = next.map((p) => p.date ?? '').sort().pop() || todayIso();
      onChange({ payments: next, paid: { date }, status: 'paid' });
    } else if (doc.paid && got < gross) {
      // No longer all of it: the paid mark comes off with the payment.
      onChange({ payments: next.length ? next : undefined, paid: undefined, status: doc.status === 'paid' ? 'sent' : doc.status });
    } else onChange({ payments: next.length ? next : undefined });
  };
  const set = (id: string, patch: Partial<Payment>) => put(payments.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  return (
    <div className="sm:col-span-2">
      <div className={labelCls}>{tr('Payments received')}</div>
      {payments.length > 0 && (
        <ul className="mb-2 space-y-2">
          {payments.map((p) => (
            <li key={p.id} className="grid grid-cols-[auto_minmax(0,7rem)_minmax(0,1fr)_auto] items-center gap-2">
              <input type="date" className={`${inputCls} w-auto`} aria-label={tr('Paid on')} value={p.date ?? ''} onChange={(e) => set(p.id, { date: e.target.value || undefined })} />
              <MoneyInput value={p.amount || undefined} onChange={(v) => set(p.id, { amount: v ?? 0 })} style={doc.numberStyle} currency={doc.currency} ariaLabel={tr('Amount')} />
              <input className={inputCls} aria-label={tr('How it was paid')} placeholder={tr('How it was paid')} value={p.note ?? ''} onChange={(e) => set(p.id, { note: e.target.value || undefined })} />
              <button type="button" className={btnIcon} aria-label={tr('Remove this payment')} title={tr('Remove this payment')} onClick={() => put(payments.filter((x) => x.id !== p.id))}>
                <BinIcon />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {!doc.paid && (
          <button type="button" className={btnGhost} onClick={() => put([...payments, { id: uid(), date: todayIso(), amount: 0 }])}>
            {tr('+ Add a payment')}
          </button>
        )}
        {payments.length > 0 && !doc.paid && <span className="text-sm text-slate-700 dark:text-slate-300">{tr('Balance due: {money}', { money: money(left) })}</span>}
      </div>
    </div>
  );
}

/**
 * An invoice made again on a rhythm. Nothing is made or sent by itself: the
 * Documents list says when a copy is due.
 */
export function RepeatField({ doc, onChange }: { doc: InvoiceDoc; onChange: (patch: Partial<InvoiceDoc>) => void }) {
  const r = doc.recurring;
  const anchor = Number(doc.date.slice(8, 10)) || undefined;
  return (
    <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
      <Field label={tr('Make this invoice again')} hint={r ? tr('Nothing is made by itself. When one is due, the Documents list says so and one press makes it.') : undefined}>
        <select
          className={selectCls}
          value={r?.every ?? ''}
          onChange={(e) => {
            const every = e.target.value as RepeatEvery | '';
            if (!every) return onChange({ recurring: undefined });
            // From today on: an old invoice does not ask for a year of copies.
            let next = stepDate(doc.date, every, anchor);
            while (next <= todayIso()) next = stepDate(next, every, anchor);
            onChange({ recurring: { every, next } });
          }}
        >
          <option value="">{tr('No')}</option>
          {REPEATS.map((x) => (
            <option key={x.value} value={x.value}>{tr(x.label)}</option>
          ))}
        </select>
      </Field>
      {r && (
        <Field label={tr('Next one on')}>
          <input type="date" className={inputCls} value={r.next} onChange={(e) => e.target.value && onChange({ recurring: { ...r, next: e.target.value } })} />
        </Field>
      )}
    </div>
  );
}

/**
 * For an invoice from a French company: the late-payment wording French law
 * asks for, added to the payment terms on a press, never by itself. The 40 €
 * recovery charge can only be asked of a business, so it asks which.
 */
export function LateWording({ doc, onTerms }: { doc: InvoiceDoc; onTerms: (terms: string) => void }) {
  if (doc.kind !== 'invoice' || !isFrenchCompany(doc.issuer.registeredCountry) || hasLateWording(doc.paymentTerms)) return null;
  return (
    <div className="rounded-xl border border-slate-200 p-3 text-sm text-slate-700 sm:col-span-2 dark:border-slate-700 dark:text-slate-300">
      <p>
        {rich('A French invoice must state the late-payment penalty rate and the early-payment discount, and, to a business, the fixed 40 € recovery charge. {link}', {
          link: (
            <a className="underline" href={FR_INVOICE_RULES_URL} target="_blank" rel="noreferrer">{tr('The official rule')}</a>
          ),
        })}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={btnGhost} onClick={() => onTerms(withLateWording(doc.paymentTerms, true))}>{tr('Add it, for a business')}</button>
        <button type="button" className={btnGhost} onClick={() => onTerms(withLateWording(doc.paymentTerms, false))}>{tr('Add it, for a private client')}</button>
      </div>
    </div>
  );
}
