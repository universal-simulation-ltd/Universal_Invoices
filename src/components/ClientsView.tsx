import { clientCountry } from '../lib/business';
import { uid } from '../lib/convert';
import { countryName } from '../lib/countries';
import type { Client } from '../lib/types';
import { useAppStore } from '../stores/appStore';
import { saveSpreadsheet } from './exportSheet';
import CountrySelect from './CountrySelect';
import RecordList from './RecordList';
import { Field, LinesInput, inputCls } from './ui';
import { locale, tr } from '../i18n/tr';

export default function ClientsView() {
  const { clients, saveClient, deleteMany, loadExample, duplicateRow } = useAppStore();
  const sorted = [...clients].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <RecordList<Client>
      rows={sorted}
      noun="client"
      make={() => ({ id: uid(), name: '', address: [], reference: '', email: '', updatedAt: Date.now() })}
      emptyText={tr('Save the people and companies you send documents to, so a new quote is one choice away.')}
      onSave={saveClient}
      onDelete={(ids) => deleteMany('clients', ids)}
      onExample={() => void loadExample('clients')}
      onExport={(ids) => saveSpreadsheet('clients', ids)}
      onDuplicate={(c) => duplicateRow('clients', c.id)}
      canSave={(c) => c.name.trim() !== ''}
      deleteWarning={(c) => tr('Delete {name}? Documents already made for them keep their copy of the address.', { name: c.name || 'this client' })}
      summary={(c) => (
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="min-w-0">
            <div className="font-medium text-slate-900 dark:text-slate-100">{c.name || tr('Unnamed client')}</div>
            <div className="truncate text-sm text-slate-500 dark:text-slate-400">{c.address.filter(Boolean).join(', ')}</div>
            {(c.contact?.name || c.email) && (<div className="truncate text-xs text-slate-500 dark:text-slate-400">
                {[c.contact?.name, c.contact?.role].filter(Boolean).join(', ')}
                {c.contact?.name && c.email ? ' · ' : ''}
                {c.email}
              </div>)}
          </div>
          {c.reference && <span className="text-xs text-slate-500 dark:text-slate-400">{tr('No. {reference}', { reference: c.reference })}</span>}
        </div>
      )}
      form={(c, set) => (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={tr('Customer name')} hint={tr('Required: the company or person the documents are addressed to.')}>
            <input className={inputCls} value={c.name} required aria-required onChange={(e) => set({ name: e.target.value })} autoFocus />
          </Field>
          <Field label={tr('Client no. (optional)')} hint={tr('Their number in your books, printed on documents.')}>
            <input className={inputCls} value={c.reference} onChange={(e) => set({ reference: e.target.value })} />
          </Field>
          <Field label={tr('Address (optional)')} className="sm:col-span-2">
            <LinesInput rows={4} value={c.address} onChange={(address) => set({ address })} placeholder={tr('Street\nPostcode City\nCountry')} />
          </Field>
          {/* The person it is for, printed "Attn: name, role" under the address. */}
          <Field label={tr('Contact name (optional)')}>
            <input className={inputCls} value={c.contact?.name ?? ''} onChange={(e) => set({ contact: { name: e.target.value, role: c.contact?.role ?? '' } })} />
          </Field>
          <Field label={tr('Role (optional)')}>
            <input className={inputCls} value={c.contact?.role ?? ''} placeholder={tr('Buyer, Managing Director…')} onChange={(e) => set({ contact: { name: c.contact?.name ?? '', role: e.target.value } })} />
          </Field>
          <Field label={tr('Email (optional)')}>
            <input type="email" className={inputCls} value={c.email} onChange={(e) => set({ email: e.target.value })} />
          </Field>
          <Field label={tr('VAT no. (optional)')} hint={tr('Printed under their address.')}>
            <input className={inputCls} value={c.vatNumber ?? ''} onChange={(e) => set({ vatNumber: e.target.value || undefined })} />
          </Field>
          <Field label={tr('Country')} hint={tr('Picks the tax on their documents: yours, export or reverse charge.')}>
            <CountrySelect
              value={c.country}
              onChange={(country) => set({ country })}
              ariaLabel={tr('Client’s country')}
              placeholder={(() => {
                const guess = clientCountry({ address: c.address });
                return guess ? tr('{country}, from the address', { country: countryName(guess, locale()) }) : undefined;
              })()}
            />
          </Field>
        </div>
      )}
    />
  );
}
