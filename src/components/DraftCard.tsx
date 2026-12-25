import { useMemo, useState } from 'react';
import { computeTotals, formatMoney } from '@unisim/doc';
import { documentFromDraft, draftClient, draftCompany, draftProduct, mentionsBank, newClient, readDraft, type Draft } from '../lib/draft';
import { todayIso } from '../lib/numbering';
import { soldBy } from '../lib/soldBy';
import { ownCompanies, useAppStore } from '../stores/appStore';
import { useActiveCompany } from './activeCompany';
import { btnGhost, btnPrimary, card, Field, selectCls } from './ui';
import { msg, rich, showDate, tr, trn } from '../i18n/tr';
import { kindName } from '../i18n/names';

const NEW = 'new';
const NONE = 'none';

const PROBLEM = {
  broken: msg('This draft link is broken, or was cut short on its way here. Ask for a new one.'),
  kind: msg('This draft does not say what kind of document it is. Ask for a new one.'),
  empty: msg('This draft has nothing in it. Ask for a new one.'),
};

/**
 * A draft from a link (lib/draft.ts), offered as a card in the page. Never a
 * `window.confirm`: that freezes an AI agent driving the browser. Everything it
 * names is shown as matched, or left to pick; Add makes the document as "New
 * document" would.
 */
export default function DraftCard({ hash, onDone }: { hash: string; onDone: () => void }) {
  const draft = useMemo(() => readDraft(hash), [hash]);
  if (typeof draft === 'string') {
    return (
      <section className={`${card} mb-4 space-y-3`} aria-label={tr('A draft from a link')}>
        <p className="text-sm text-slate-700 dark:text-slate-300">{tr(PROBLEM[draft])}</p>
        <button type="button" className={btnGhost} onClick={onDone}>{tr('Close')}</button>
      </section>
    );
  }
  return <Offer key={hash} draft={draft} onDone={onDone} />;
}

function Offer({ draft, onDone }: { draft: Draft; onDone: () => void }) {
  const { companies, clients, products, documents, addDraft, open, setTab } = useAppStore();
  const { active } = useActiveCompany();
  const mine = ownCompanies(companies);
  const saved = clients.filter((c) => !c.example);

  // What was picked by hand, over what matched.
  const [companyPick, setCompanyPick] = useState<string>();
  const [clientPick, setClientPick] = useState<string>();
  const [itemPicks, setItemPicks] = useState<Record<number, string>>({});
  const [adding, setAdding] = useState(false);

  const company = companyPick ? mine.find((c) => c.id === companyPick) : draftCompany(draft, mine, active);
  const matched = useMemo(() => draftClient(draft, clients), [draft, clients]);
  const brought = useMemo(() => (draft.client ? newClient(draft.client) : undefined), [draft]);
  const clientChoice = clientPick ?? matched?.id ?? (brought ? NEW : NONE);
  const client = clientChoice === NEW ? brought : saved.find((c) => c.id === clientChoice);
  const items = draft.lines.map((l, i) => (itemPicks[i] !== undefined ? products.find((p) => p.id === itemPicks[i]) : draftProduct(l, products, company, companies)));
  const offered = products.filter((p) => !p.example && soldBy(p, company?.id, companies)).sort((a, b) => a.code.localeCompare(b.code));

  const already = documents.find((d) => d.draftId === draft.id);
  const doc = company && documentFromDraft(draft, company, client, items, todayIso()).doc;
  const kind = kindName(draft.kind);
  const catalogueCurrency = company && doc && doc.currency !== company.defaults.currency && draft.lines.some((l, i) => items[i] && l.unitPrice === undefined) ? company.defaults.currency : undefined;

  if (already) {
    return (
      <section className={`${card} mb-4 space-y-3`} aria-label={tr('A draft from a link')}>
        <p className="text-sm text-slate-700 dark:text-slate-300">{rich('This draft has already been added, as {strong}.', { strong: <strong>{already.number}</strong> })}</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={btnPrimary}
            onClick={() => {
              onDone();
              open(already.id);
            }}
          >{tr('Open it')}</button>
          <button type="button" className={btnGhost} onClick={onDone}>{tr('Close')}</button>
        </div>
      </section>
    );
  }

  const warn = 'text-sm text-amber-800 dark:text-amber-300';
  return (
    <section className={`${card} mb-4 space-y-4`} aria-label={tr('A draft from a link')}>
      <div>
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{client?.name ? tr('A draft from a link: {kind} for {client}', { kind, client: client.name }) : tr('A draft from a link: {kind}', { kind })}
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          {[
            trn(draft.lines.length, '{n} line', '{n} lines'),
            doc && draft.kind !== 'delivery-note' && formatMoney(computeTotals(doc).gross, doc.currency, doc.numberStyle, true),
            tr('dated {date}', { date: showDate(draft.date ?? todayIso()) }),
          ]
            .filter(Boolean)
            .join(', ')}
          . {tr('Nothing is saved until you add it.')}</p>
      </div>

      {mine.length === 0 ? (<div className="space-y-3">
          <p className={warn}>{tr('Add your company first: its name, address and bank details go on every document. This draft waits here.')}</p>
          <button type="button" className={btnPrimary} onClick={() => setTab('companies')}>{tr('Your companies')}</button>
        </div>) : (<div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr('From')}>
            <select className={selectCls} value={company?.id ?? ''} onChange={(e) => setCompanyPick(e.target.value)}>
              {!company && <option value="">{tr('Not found: {company}. Pick one', { company: draft.company })}</option>}
              {mine.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={tr('Client')}>
            <select className={selectCls} value={clientChoice} onChange={(e) => setClientPick(e.target.value)}>
              {brought ? <option value={NEW}>{tr('New client: {name}', { name: brought.name })}</option> : <option value={NONE}>{tr('No client yet')}</option>}
              {saved.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {client && client.address.length > 0 && <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{client.address.filter(Boolean).join(', ')}</span>}
          </Field>
        </div>)}

      {draft.lines.length > 0 && (<ul className="divide-y divide-slate-200 border-y border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-800">
          {draft.lines.map((l, i) => {
            const line = doc?.lines[i];
            return (
              <li key={i} className="space-y-2 py-2">
                <div className="flex items-start gap-3">
                  <span className="min-w-0 flex-1 text-slate-800 dark:text-slate-200">
                    <span className="line-clamp-2 [overflow-wrap:anywhere]">
                      {line && line.quantity !== 1 && <span className="tabular">{line.quantity} × </span>}
                      {line?.description || l.description || l.code || tr('No description')}
                    </span>
                  </span>
                  {doc && line && draft.kind !== 'delivery-note' && <span className="tabular shrink-0 text-slate-600 dark:text-slate-400">{formatMoney(line.unitPrice, doc.currency, doc.numberStyle, true)}</span>}
                </div>
                {l.code && !draftProduct(l, products, company, companies) && (<label className="block">
                    <span className={`mb-1 block ${warn}`}>
                      {tr('{code} is not a code in your catalogue. Pick the item, or leave it as written.', { code: l.code })}</span>
                    <select className={selectCls} value={itemPicks[i] ?? ''} onChange={(e) => setItemPicks({ ...itemPicks, [i]: e.target.value })}>
                      <option value="">{tr('Leave as written')}</option>
                      {offered.map((p) => (
                        <option key={p.id} value={p.id}>
                          {[p.code, p.description.split('\n')[0].slice(0, 80)].filter(Boolean).join(': ')}
                        </option>
                      ))}
                    </select>
                  </label>)}
                {l.unitPrice === undefined && !items[i] && draft.kind !== 'delivery-note' && <p className={warn}>{tr('No price given: it goes in at 0.')}</p>}
              </li>
            );
          })}
        </ul>)}

      {(draft.notes || draft.paymentTerms) && (<dl className="space-y-2 text-sm">
          {draft.paymentTerms && (<div>
              <dt className="font-medium text-slate-900 dark:text-slate-100">{tr('Payment terms')}</dt>
              <dd className="whitespace-pre-line text-slate-600 [overflow-wrap:anywhere] dark:text-slate-400">{draft.paymentTerms}</dd>
            </div>)}
          {draft.notes && (<div>
              <dt className="font-medium text-slate-900 dark:text-slate-100">{tr('Notes')}</dt>
              <dd className="whitespace-pre-line text-slate-600 [overflow-wrap:anywhere] dark:text-slate-400">{draft.notes}</dd>
            </div>)}
        </dl>)}

      {mentionsBank(draft) && <p className={`${warn} font-medium`}>{tr('The text in this draft seems to give bank details. Check they are yours before you send it.')}</p>}
      {catalogueCurrency && <p className={warn}>{tr('Your catalogue prices are in {catalogueCurrency}. Check them: this draft is in {currency}.', { catalogueCurrency, currency: doc?.currency })}</p>}
      {draft.long && <p className={warn}>{tr('This is a very long link. Check nothing is missing from the end.')}</p>}
      {draft.ignored.length > 0 && <p className="text-sm text-slate-600 [overflow-wrap:anywhere] dark:text-slate-400">{tr('Left out: {a}', { a: draft.ignored.slice(0, 12).join(', ') })}</p>}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={btnPrimary}
          disabled={!company || adding}
          onClick={() => {
            if (!company) return;
            setAdding(true);
            void addDraft(draft, company.id, client, items).finally(onDone);
          }}
        >{tr('Add it')}</button>
        <button type="button" className={btnGhost} onClick={onDone}>{tr('Not now')}</button>
      </div>
    </section>
  );
}
