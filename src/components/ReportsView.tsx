import { useMemo, useState } from 'react';
import { formatMoney } from '@unisim/doc';
import { saveBlob } from '@unisim/media/save';
import { DATE_PRESETS, presetRange, type DatePreset, type DateRange } from '../lib/dateRange';
import { todayIso } from '../lib/numbering';
import { reportsFor, statementsFor, type Report } from '../lib/reports';
import { statementFileName, statementPdf } from '../lib/statement';
import { ownCompanies, useAppStore } from '../stores/appStore';
import { useActiveCompany } from './activeCompany';
import { EmptyState, btnGhost, card, sectionTitle, selectBase } from './ui';
import { locale, tr, trn } from '../i18n/tr';

// What was invoiced, the tax on it and who still owes what, worked out from
// the documents (lib/reports.ts). A summary of what was made here, not
// accounts. One block per currency.

type Period = DatePreset | 'all';

const th = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400';
const td = 'px-3 py-2 text-sm text-slate-800 dark:text-slate-200';
const num = 'tabular text-right';

export default function ReportsView() {
  const { documents, companies, notify } = useAppStore();
  const { active, setActive } = useActiveCompany();
  const mine = ownCompanies(companies);
  const [period, setPeriod] = useState<Period>('this-year');
  const today = todayIso();
  const range: DateRange = period === 'all' ? {} : presetRange(period, today);
  const reports = useMemo(() => reportsFor(documents, active?.id, range, today), [documents, active?.id, period, today]); // eslint-disable-line react-hooks/exhaustive-deps -- `range` follows `period`
  const style = active?.defaults.numberStyle ?? 'en';
  const month = (key: string) => new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${key}-01T00:00:00Z`));

  const statement = async (client: string, currency: Report['currency']) => {
    const s = active && statementsFor(documents, active.id, client).find((x) => x.currency === currency);
    if (!s || !active) return;
    try {
      await saveBlob(await statementPdf(s, active, today), statementFileName(s, today));
    } catch {
      notify(tr('The statement could not be made.'));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select className={selectBase} aria-label={tr('Period')} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
          {DATE_PRESETS.map((p) => (
            <option key={p.value} value={p.value}>{tr(p.label)}</option>
          ))}
          <option value="all">{tr('All dates')}</option>
        </select>
        {mine.length > 1 && (
          <select className={selectBase} aria-label={tr('Company')} value={active?.id ?? ''} onChange={(e) => setActive(e.target.value)}>
            {mine.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        )}
      </div>

      {reports.length === 0 ? (
        <EmptyState title={tr('No invoices yet')}>{tr('Once you make an invoice, what you invoiced and what you are owed shows here.')}</EmptyState>
      ) : (
        reports.map((r) => {
          const money = (v: number) => formatMoney(v, r.currency, style, true);
          const aged: [string, number][] = [
            [tr('Not due yet'), r.aged.notDue],
            [tr('1 to 30 days late'), r.aged.to30],
            [tr('31 to 60 days late'), r.aged.to60],
            [tr('61 to 90 days late'), r.aged.to90],
            [tr('Over 90 days late'), r.aged.over90],
          ];
          return (
            <section key={r.currency} className={`${card} space-y-5`}>
              {reports.length > 1 && <h2 className="text-xs font-semibold uppercase tracking-wide text-orange-700 dark:text-orange-400">{r.currency}</h2>}
              <dl className="grid gap-3 sm:grid-cols-4">
                {(
                  [
                    [tr('Invoiced, before tax'), r.invoiced.net],
                    [tr('Tax'), r.invoiced.tax],
                    [tr('Marked as received'), r.received],
                    [tr('Owed to you today'), r.owedTotal],
                  ] as [string, number][]
                ).map(([label, value]) => (
                  <div key={label} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt>
                    <dd className="tabular mt-1 text-lg font-semibold text-slate-900 dark:text-slate-100">{money(value)}</dd>
                  </div>
                ))}
              </dl>

              {r.months.length > 0 && (
                <div>
                  <h3 className={sectionTitle}>{tr('Invoiced by month')}</h3>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[28rem] border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800">
                          <th className={th}>{tr('Month')}</th>
                          <th className={`${th} text-right`}>{tr('Before tax')}</th>
                          <th className={`${th} text-right`}>{tr('Tax')}</th>
                          <th className={`${th} text-right`}>{tr('Total')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {r.months.map((m) => (
                          <tr key={m.month} className="border-b border-slate-100 dark:border-slate-800/60">
                            <td className={td}>{month(m.month)}</td>
                            <td className={`${td} ${num}`}>{money(m.net)}</td>
                            <td className={`${td} ${num}`}>{money(m.tax)}</td>
                            <td className={`${td} ${num}`}>{money(m.gross)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {r.taxes.length > 0 && (
                <div>
                  <h3 className={sectionTitle}>{tr('Tax by rate')}</h3>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[20rem] border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800">
                          <th className={th}>{tr('Rate')}</th>
                          <th className={`${th} text-right`}>{tr('Before tax')}</th>
                          <th className={`${th} text-right`}>{tr('Tax')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {r.taxes.map((t) => (
                          <tr key={t.rate} className="border-b border-slate-100 dark:border-slate-800/60">
                            <td className={td}>{t.rate.toLocaleString(locale())}%</td>
                            <td className={`${td} ${num}`}>{money(t.base)}</td>
                            <td className={`${td} ${num}`}>{money(t.tax)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {r.owed.length > 0 && (
                <div>
                  <h3 className={sectionTitle}>{tr('Who owes you')}</h3>
                  <ul className="mt-2 flex flex-wrap gap-2 text-xs text-slate-600 dark:text-slate-400">
                    {aged.filter(([, v]) => v > 0).map(([label, v]) => (
                      <li key={label} className="rounded-full border border-slate-300 px-2 py-px dark:border-slate-700">
                        {label}: <span className="tabular font-semibold">{money(v)}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[30rem] border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800">
                          <th className={th}>{tr('Client')}</th>
                          <th className={`${th} text-right`}>{tr('Owed')}</th>
                          <th className={`${th} text-right`}>{tr('Of which late')}</th>
                          <th className={th} />
                        </tr>
                      </thead>
                      <tbody>
                        {r.owed.map((o) => (
                          <tr key={o.client} className="border-b border-slate-100 dark:border-slate-800/60">
                            <td className={td}>
                              {o.client || tr('Unnamed client')}
                              <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">{trn(o.invoices, '{n} invoice', '{n} invoices')}</span>
                            </td>
                            <td className={`${td} ${num}`}>{money(o.balance)}</td>
                            <td className={`${td} ${num} ${o.late > 0 ? 'text-red-700 dark:text-red-400' : ''}`}>{money(o.late)}</td>
                            <td className={`${td} text-right`}>
                              <button type="button" className={btnGhost} onClick={() => void statement(o.client, r.currency)}>{tr('Statement')}</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          );
        })
      )}
      <p className="text-xs text-slate-500 dark:text-slate-400">{tr('Worked out from the invoices and credit notes made here. Money received is what you marked on an invoice. This is not accounts.')}</p>
    </div>
  );
}
