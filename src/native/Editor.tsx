// Editor.tsx: making and editing a quote, an invoice or a delivery note on
// the phone. Not the website's editor (a form beside a live PDF): one page of
// short cards, each opening a sheet from the bottom, with Send in thumb reach.
// Everything saves as you type (the store's updateDocument), so there is no
// Save here and Back is "done". The rules are in edit.ts.

import { useState } from 'react';
import { BottomSheet, GrowingTextarea, PhonePage, SwipeGroup, SwipeRow } from '@unisim/sdk';
import { computeTotals } from '@unisim/doc';
import { useLiveOrg } from '../components/OrgSync';
import { DecimalInput, MoneyInput } from '../components/ui';
import { blankLine, clientFromSnapshot, lineFromProduct, newLineRate } from '../lib/convert';
import { browserCountry } from '../lib/countries';
import { CURRENCY_CHOICES, KIND_NAMES, taxNameOf, type BusinessDocKind, type Company, type DocLine, type InvoiceDoc } from '../lib/types';
import { useAppStore } from '../stores/appStore';
import { tr } from '../i18n/tr';
import { blankBusiness, companyFromForm, companyWithForm, formOfCompany, lineAmount, missingToSend, moved, withClient, type BusinessForm } from './edit';
import { sendDocument } from './actions';
import { totalOf } from './jobs';

/** The three things a job is made of, in the order they happen. */
const NEW_KINDS: BusinessDocKind[] = ['quote', 'invoice', 'delivery-note'];

/** "+": what are you making? */
export function NewSheet({ onPick, onClose }: { onPick: (kind: BusinessDocKind) => void; onClose: () => void }) {
  return (
    <BottomSheet label={tr('New')} title={tr('New')} onClose={onClose} className="ub-sheet">
      <ul className="ub-picks">
        {NEW_KINDS.map((kind) => (
          <li key={kind}>
            <button type="button" className="ub-pick" onClick={() => onPick(kind)}>
              {tr(KIND_NAMES[kind])}
            </button>
          </li>
        ))}
      </ul>
    </BottomSheet>
  );
}

/** Asked once, before the first document: the few lines every document carries. */
/** Asked once before the first document; opened again from Tune with the `company` to change. */
export function BusinessPage({ company, onSaved, onBack, onUse }: { company?: Company; onSaved: (company: Company) => void; onBack: () => void; onUse?: () => void }) {
  const country = browserCountry();
  // The name, address, contact and bank of the account's company are the
  // Hub's (lib/fromOrg.ts): shown here, changed there. Currency and tax are this app's.
  const { liveFor } = useLiveOrg();
  const fromAccount = !!company && liveFor(company).size > 0;
  const save = () => {
    if (!company) return onSaved(companyFromForm(form, country));
    const next = companyWithForm(company, form);
    onSaved(fromAccount ? { ...next, name: company.name, address: company.address, addressParts: company.addressParts, bank: company.bank, contact: company.contact } : next);
  };
  const [form, setForm] = useState<BusinessForm>(() => (company ? formOfCompany(company) : blankBusiness(country)));
  const put = (patch: Partial<BusinessForm>) => setForm((f) => ({ ...f, ...patch }));
  const ready = form.name.trim().length > 0;
  return (
    <PhonePage
      title={tr('Your business')}
      onBack={onBack}
      backLabel={tr('Back')}
      className="ub-page"
      bodyClassName="ub-form"
      footerOverKeyboard
      footer={
        <button type="button" className="ub-btn ub-btn-wide" disabled={!ready} onClick={save}>
          {tr('Save')}
        </button>
      }
    >
      {!company && <p className="ub-lede">{tr('These go on every document. You can add the rest later.')}</p>}
      {onUse && (
        <button type="button" className="ub-add" onClick={onUse}>
          {tr('Use for new documents')}
        </button>
      )}
      {fromAccount && <p className="ub-from-account">{tr('From your account. Change the name, address and bank details on the Hub and they update here.')}</p>}
      <label className="ub-field">
        <span>{tr('Company name')}</span>
        <input className="ub-input" value={form.name} readOnly={fromAccount} autoComplete="organization" onChange={(e) => put({ name: e.target.value })} />
      </label>
      <label className="ub-field">
        <span>{tr('Address')}</span>
        <GrowingTextarea className="ub-input" rows={3} value={form.address} readOnly={fromAccount} autoComplete="street-address" onChange={(e) => put({ address: e.target.value })} />
      </label>
      <label className="ub-field">
        <span>{tr('Email')}</span>
        <input className="ub-input" type="email" inputMode="email" autoComplete="email" value={form.email} readOnly={fromAccount} onChange={(e) => put({ email: e.target.value })} />
      </label>
      <label className="ub-field">
        <span>{tr('Phone')}</span>
        <input className="ub-input" type="tel" inputMode="tel" autoComplete="tel" value={form.phone} readOnly={fromAccount} onChange={(e) => put({ phone: e.target.value })} />
      </label>
      <label className="ub-field">
        <span>{tr('Bank details')}</span>
        <GrowingTextarea className="ub-input" rows={2} value={form.bank} readOnly={fromAccount} onChange={(e) => put({ bank: e.target.value })} />
      </label>
      <div className="ub-field">
        <span>{tr('Currency')}</span>
        <div className="ub-choices" role="radiogroup" aria-label={tr('Currency')}>
          {CURRENCY_CHOICES.map((c) => (
            <button key={c.code} type="button" role="radio" aria-checked={form.currency === c.code} className="ub-choice" onClick={() => put({ currency: c.code })}>
              {c.code}
            </button>
          ))}
        </div>
      </div>
      <label className="ub-check">
        <input type="checkbox" checked={form.chargesTax} onChange={(e) => put({ chargesTax: e.target.checked })} />
        <span>{tr('I add tax to my prices')}</span>
      </label>
      {form.chargesTax && (
        <label className="ub-field ub-field-short">
          <span>{tr('Tax rate %')}</span>
          <DecimalInput className="ub-input" value={form.taxRate} onChange={(v) => put({ taxRate: v ?? 0 })} ariaLabel={tr('Tax rate %')} />
        </label>
      )}
    </PhonePage>
  );
}

type Sheet = { kind: 'client' } | { kind: 'line'; id: string; fresh?: boolean } | { kind: 'catalogue' } | null;

export function DocEditor({ doc, backLabel, onBack, onPreview }: { doc: InvoiceDoc; backLabel: string; onBack: () => void; onPreview: () => void }) {
  const { updateDocument, companies, products: catalogue } = useAppStore();
  // The built-in examples are the website's to show; here only what is yours.
  const products = catalogue.filter((p) => !p.example);
  const company = companies.find((c) => c.id === doc.companyId);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [nudge, setNudge] = useState(false);
  const set = (patch: Partial<InvoiceDoc>) => updateDocument({ ...doc, ...patch });
  const priced = doc.kind !== 'delivery-note';
  const missing = missingToSend(doc);
  const totals = computeTotals(doc);
  const taxed = doc.taxMode === 'standard' && totals.gross !== totals.net;

  const addLine = () => {
    const line = blankLine(newLineRate(doc, company, undefined, doc.client));
    set({ lines: [...doc.lines, line] });
    setSheet({ kind: 'line', id: line.id, fresh: true });
  };
  const removeLine = (id: string) => set({ lines: doc.lines.filter((l) => l.id !== id) });
  const open = sheet?.kind === 'line' ? doc.lines.findIndex((l) => l.id === sheet.id) : -1;

  const send = () => {
    if (missing.length) return setNudge(true);
    sendDocument(doc);
  };

  return (
    <PhonePage
      title={`${tr(KIND_NAMES[doc.kind])} ${doc.number}`}
      onBack={onBack}
      backLabel={backLabel}
      className="ub-page"
      bodyClassName="ub-form"
      actions={
        <button type="button" className="ub-link" onClick={onPreview}>
          {tr('Preview')}
        </button>
      }
      footer={
        <>
          {nudge && missing.length > 0 && <p className="ub-nudge">{missing[0] === 'client' ? tr('Add the client first.') : tr('Add a line first.')}</p>}
          <button type="button" className="ub-btn ub-btn-wide" onClick={send}>
            {doc.status === 'draft' ? tr('Send') : tr('Share')}
          </button>
        </>
      }
    >
      <h2 className="ub-h2">{tr('Client')}</h2>
      <button type="button" className="ub-row" onClick={() => setSheet({ kind: 'client' })}>
        {doc.client.name.trim() ? (
          <span className="ub-row-main">
            <b>{doc.client.name}</b>
            {doc.client.address.length > 0 && <span>{doc.client.address.join(', ')}</span>}
          </span>
        ) : (
          <span className="ub-row-add">{tr('Add the client')}</span>
        )}
      </button>

      <h2 className="ub-h2">{tr('Lines')}</h2>
      <SwipeGroup>
        <ul className="ub-lines">
          {doc.lines.map((line) => (
            <li key={line.id}>
              <SwipeRow id={line.id} className="ub-swipe" frontClassName="ub-swipe-front" right={{ text: tr('Remove'), label: tr('Remove line'), tone: 'danger', onAction: () => removeLine(line.id) }}>
                <button type="button" className="ub-row" onClick={() => setSheet({ kind: 'line', id: line.id })}>
                  <span className="ub-row-main">
                    <b>{line.description.trim() || line.code.trim() || tr('Description')}</b>
                    <span>
                      {line.quantity}
                      {line.unit ? ` ${line.unit}` : ''}
                      {priced ? ` × ${lineAmount(doc, { ...line, quantity: 1, discount: undefined })}` : ''}
                    </span>
                  </span>
                  {priced && <span className="ub-amount">{lineAmount(doc, line)}</span>}
                </button>
              </SwipeRow>
            </li>
          ))}
        </ul>
      </SwipeGroup>
      <div className="ub-adds">
        <button type="button" className="ub-add" onClick={addLine}>
          {tr('Add a line')}
        </button>
        {products.length > 0 && (
          <button type="button" className="ub-add" onClick={() => setSheet({ kind: 'catalogue' })}>
            {tr('From the catalogue')}
          </button>
        )}
      </div>
      {priced && doc.lines.length > 0 && (
        <dl className="ub-totals">
          {taxed && (
            <>
              <div>
                <dt>{tr('Total excl. tax')}</dt>
                <dd>{lineAmount({ ...doc, lines: [] }, { id: '', code: '', description: '', quantity: 1, unit: '', unitPrice: totals.net })}</dd>
              </div>
            </>
          )}
          <div className="is-total">
            <dt>{tr('Total')}</dt>
            <dd>{totalOf(doc)}</dd>
          </div>
        </dl>
      )}

      <h2 className="ub-h2">{tr('Details')}</h2>
      <label className="ub-field">
        <span>{tr('Subject')}</span>
        <input className="ub-input" value={doc.subject} onChange={(e) => set({ subject: e.target.value })} />
      </label>
      <div className="ub-pair">
        <label className="ub-field">
          <span>{tr('Date')}</span>
          <input className="ub-input" type="date" value={doc.date} onChange={(e) => e.target.value && set({ date: e.target.value })} />
        </label>
        {doc.kind === 'invoice' ? (
          <label className="ub-field">
            <span>{tr('Due date')}</span>
            <input className="ub-input" type="date" value={doc.dueDate ?? ''} onChange={(e) => set({ dueDate: e.target.value || undefined })} />
          </label>
        ) : doc.kind !== 'delivery-note' ? (
          <label className="ub-field">
            <span>{tr('Valid until')}</span>
            <input className="ub-input" type="date" value={doc.validUntil ?? ''} onChange={(e) => set({ validUntil: e.target.value || undefined })} />
          </label>
        ) : null}
      </div>
      <label className="ub-field">
        <span>{tr('Number')}</span>
        <input className="ub-input" value={doc.number} autoCapitalize="characters" onChange={(e) => set({ number: e.target.value })} />
      </label>
      <label className="ub-field">
        <span>{tr('Notes')}</span>
        <GrowingTextarea className="ub-input" rows={2} value={doc.notes} onChange={(e) => set({ notes: e.target.value })} />
      </label>
      {doc.kind === 'invoice' && (
        <label className="ub-field">
          <span>{tr('Payment terms')}</span>
          <GrowingTextarea className="ub-input" rows={2} value={doc.paymentTerms} onChange={(e) => set({ paymentTerms: e.target.value })} />
        </label>
      )}

      {sheet?.kind === 'client' && <ClientSheet doc={doc} company={company} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'line' && open >= 0 && (
        <LineSheet
          doc={doc}
          line={doc.lines[open]}
          fresh={sheet.fresh}
          first={open === 0}
          last={open === doc.lines.length - 1}
          onSet={(patch) => set({ lines: doc.lines.map((l, i) => (i === open ? { ...l, ...patch } : l)) })}
          onMove={(by) => set({ lines: moved(doc.lines, open, by) })}
          onRemove={() => {
            removeLine(doc.lines[open].id);
            setSheet(null);
          }}
          onClose={() => {
            // A line opened and left empty was never wanted.
            const l = doc.lines[open];
            if (sheet.fresh && !l.description.trim() && !l.code.trim() && !l.unitPrice) removeLine(l.id);
            setSheet(null);
          }}
        />
      )}
      {sheet?.kind === 'catalogue' && (
        <BottomSheet label={tr('Catalogue')} title={tr('Catalogue')} onClose={() => setSheet(null)} className="ub-sheet">
          <ul className="ub-picks">
            {products.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="ub-pick ub-pick-two"
                  onClick={() => {
                    const line = lineFromProduct(p);
                    set({ lines: [...doc.lines, { ...line, taxRate: newLineRate(doc, company, line.taxRate, doc.client) }] });
                    setSheet(null);
                  }}
                >
                  <span>{p.description || p.code}</span>
                  {priced && <span className="ub-amount">{lineAmount(doc, { ...lineFromProduct(p), quantity: 1 })}</span>}
                </button>
              </li>
            ))}
          </ul>
        </BottomSheet>
      )}
    </PhonePage>
  );
}

function LineSheet({
  doc,
  line,
  fresh,
  first,
  last,
  onSet,
  onMove,
  onRemove,
  onClose,
}: {
  doc: InvoiceDoc;
  line: DocLine;
  fresh?: boolean;
  first: boolean;
  last: boolean;
  onSet: (patch: Partial<DocLine>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const priced = doc.kind !== 'delivery-note';
  const taxed = doc.taxMode === 'standard';
  return (
    <BottomSheet label={tr('Line')} onClose={onClose} className="ub-sheet">
      <div className="ub-form ub-form-sheet">
        <label className="ub-field">
          <span>{tr('Description')}</span>
          <GrowingTextarea className="ub-input" rows={2} autoFocus={fresh} value={line.description} onChange={(e) => onSet({ description: e.target.value })} />
        </label>
        <div className="ub-pair">
          <label className="ub-field">
            <span>{tr('Quantity')}</span>
            <DecimalInput className="ub-input" value={line.quantity} onChange={(v) => onSet({ quantity: v ?? 0 })} ariaLabel={tr('Quantity')} />
          </label>
          {priced && (
            <label className="ub-field">
              <span>{tr('Unit price')}</span>
              <MoneyInput className="ub-input" value={line.unitPrice || undefined} onChange={(v) => onSet({ unitPrice: v ?? 0 })} style={doc.numberStyle} ariaLabel={tr('Unit price')} placeholder="0" />
            </label>
          )}
        </div>
        {priced && taxed && (
          <label className="ub-field ub-field-short">
            <span>{tr(taxNameOf(doc))} %</span>
            <DecimalInput className="ub-input" value={line.taxRate} onChange={(taxRate) => onSet({ taxRate })} ariaLabel={tr('{tax} rate', { tax: tr(taxNameOf(doc)) })} placeholder="0" />
          </label>
        )}
        <div className="ub-sheet-foot">
          {!(first && last) && (
            <>
              <button type="button" className="ub-quiet" disabled={first} onClick={() => onMove(-1)}>
                {tr('Move up')}
              </button>
              <button type="button" className="ub-quiet" disabled={last} onClick={() => onMove(1)}>
                {tr('Move down')}
              </button>
            </>
          )}
          <button type="button" className="ub-quiet is-danger" onClick={onRemove}>
            {tr('Remove line')}
          </button>
          {priced && <span className="ub-amount">{lineAmount(doc, line)}</span>}
        </div>
      </div>
    </BottomSheet>
  );
}

function ClientSheet({ doc, company, onClose }: { doc: InvoiceDoc; company: Company | undefined; onClose: () => void }) {
  const { clients, updateDocument, saveClient } = useAppStore();
  const [address, setAddress] = useState(doc.client.address.join('\n'));
  const client = doc.client;
  const setClient = (patch: Partial<InvoiceDoc['client']>) => updateDocument({ ...doc, client: { ...client, ...patch } });
  const email = client.contact?.email ?? '';
  const others = clients.filter((c) => c.id !== doc.clientId && c.name.trim() && !c.example);

  // Leaving with a client typed here for the first time: kept for next time.
  const close = () => {
    if (client.name.trim() && !doc.clientId) {
      const row = clientFromSnapshot(client);
      void saveClient(row);
      updateDocument({ ...doc, clientId: row.id });
    }
    onClose();
  };

  return (
    <BottomSheet label={tr('Client')} onClose={close} className="ub-sheet">
      <div className="ub-form ub-form-sheet">
        <label className="ub-field">
          <span>{tr('Name')}</span>
          <input className="ub-input" value={client.name} autoComplete="off" onChange={(e) => setClient({ name: e.target.value })} />
        </label>
        <label className="ub-field">
          <span>{tr('Address')}</span>
          <GrowingTextarea
            className="ub-input"
            rows={3}
            value={address}
            autoComplete="off"
            onChange={(e) => {
              setAddress(e.target.value);
              setClient({ address: e.target.value.split('\n').map((l) => l.trim()).filter(Boolean) });
            }}
          />
        </label>
        <label className="ub-field">
          <span>{tr('Email')}</span>
          <input
            className="ub-input"
            type="email"
            inputMode="email"
            autoComplete="off"
            value={email}
            onChange={(e) => setClient({ contact: { name: client.contact?.name ?? '', role: client.contact?.role ?? '', email: e.target.value } })}
          />
        </label>
        {others.length > 0 && (
          <>
            <h2 className="ub-h2">{tr('Saved clients')}</h2>
            <ul className="ub-picks">
              {others.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className="ub-pick ub-pick-two"
                    onClick={() => {
                      updateDocument(withClient(doc, company, c));
                      onClose();
                    }}
                  >
                    <span>{c.name}</span>
                    {c.address[0] && <small>{c.address[0]}</small>}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </BottomSheet>
  );
}
