import { useState } from 'react';
import { GrowingTextarea } from '@unisim/sdk';
import { businessDraft, legalCountry, nextTaxNote, withBusinessLines } from '../lib/business';
import { browserCountry } from '../lib/countries';
import { uid } from '../lib/convert';
import { applyHub } from '../lib/fromOrg';
import { defaultTaxNote } from '../lib/legal';
import { catchUpCounters, defaultNumbering, formatNumber, todayIso, wordyPattern } from '../lib/numbering';
import { CURRENCY_CHOICES, KIND_NAMES, KIND_ORDER, taxNameOf, type BankAccount, type BusinessDocKind, type Company, type CurrencyCode } from '../lib/types';
import { ownCompanies, useAppStore } from '../stores/appStore';
import { useActiveCompany } from './activeCompany';
import { AddressFields, BankRowsInput, CompanyLookup, FieldBox, LegalIdFields } from './BusinessFields';
import CountrySelect from './CountrySelect';
import ImagePicker from './ImagePicker';
import FromBefore from './FromBefore';
import { HUB_DETAILS, OrgRestore, useLiveOrg } from './OrgSync';
import { CompanySharePanel } from './CompanyShare';
import { saveSpreadsheet } from './exportSheet';
import RecordList from './RecordList';
import { DecimalInput, Field, LinesInput, SyncedChip, btnGhost, btnPrimary, inputCls, labelCls, liveInputCls, sectionTitle, selectCls } from './ui';

/**
 * The company as its form edits it: the stored row with its business details
 * split out (lib/business.ts), plus what the form needs to remember and
 * never saves — the address as it was typed before it was split, and which
 * kinds' numbering you changed.
 */
type Draft = Company & { _addressWas?: string[]; _editedKinds?: BusinessDocKind[] };

const CURRENCY_FOR: Record<string, CurrencyCode> = { GB: 'GBP', US: 'USD', IN: 'INR' };

function blankCompany(): Draft {
  // Where this browser is, as a start: the country, its currency and its wording.
  const country = browserCountry();
  const fr = country === 'FR';
  return {
    id: uid(),
    name: '',
    address: [],
    country,
    registeredCountry: country,
    addressParts: {},
    contact: { name: '', phone: '', email: '' },
    bank: [],
    bankRows: [],
    footer: [],
    footerAuto: true,
    defaults: {
      language: fr ? 'fr' : 'en',
      numberStyle: fr ? 'fr' : 'en',
      currency: (country && CURRENCY_FOR[country]) || 'EUR',
      taxMode: 'export-exempt',
      taxNote: defaultTaxNote('export-exempt', country),
      taxRate: 20,
      paymentTerms: '',
      notes: '',
      validityDays: 180,
      dueDays: 30,
    },
    numbering: defaultNumbering(fr ? 'fr' : 'en'),
    updatedAt: Date.now(),
  };
}

/** Opening a company: its details split out of the printed lines, remembering the lines when the split changes them. */
function prepare(row: Draft): Draft {
  const { company, split } = businessDraft(row);
  return split ? { ...company, _addressWas: [...row.address] } : company;
}

/** The modal "Share this company" opens in (James, 2026-11-30: a Share button after Duplicate). */
function ShareDialog({ companyId, onClose }: { companyId: string; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-[1000] flex items-end justify-center bg-slate-900/50 backdrop-blur-sm sm:items-center sm:p-6"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div role="dialog" aria-modal aria-label="Share this company" className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl sm:rounded-2xl dark:bg-slate-900">
        <CompanySharePanel companyId={companyId} />
        <div className="mt-3 flex justify-end">
          <button type="button" className={btnPrimary} onClick={onClose} autoFocus>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

export default function CompaniesView() {
  const { companies, documents, saveCompany, deleteMany, loadExample, companyPrompt, duplicateRow } = useAppStore();
  const { org, liveFor } = useLiveOrg();
  const { active, setActive } = useActiveCompany();
  const mine = ownCompanies(companies);
  const [sharing, setSharing] = useState<string | null>(null);
  return (
    <div className="space-y-4">
    <OrgRestore />
    <FromBefore />
    {sharing && <ShareDialog companyId={sharing} onClose={() => setSharing(null)} />}
    <RecordList<Draft>
      rows={companies}
      noun="company"
      addBelow
      make={blankCompany}
      // A company that follows the hub (or a link) shows its details as they come: nothing to split.
      prepare={(row) => (liveFor(row).has('address') ? row : prepare(row))}
      // Share, after Duplicate: the company's link, in a box over the form.
      editorActions={(c) =>
        c.example || c.sharedFrom ? null : (
          <button type="button" className={btnGhost} onClick={() => setSharing(c.id)}>
            Share
          </button>
        )
      }
      emptyText="The company your documents come from. Add more than one if you trade under more than one name."
      // The link fields are not in the form: whatever the stored row has now
      // (a link made while the form was open, a copy brought up to date) stays.
      onSave={(c) => {
        const stored = companies.find((x) => x.id === c.id);
        const { _addressWas, _editedKinds, ...rest } = c;
        void _addressWas;
        // A counter you did not touch is the stored one as it is NOW: a
        // document made while this form was open has moved it on.
        const numbering = Object.fromEntries(
          KIND_ORDER.map((k) => {
            const n = _editedKinds?.includes(k) || !stored ? rest.numbering[k] : stored.numbering[k];
            return [k, { ...n, pattern: wordyPattern(n.pattern) }];
          }),
        ) as Company['numbering'];
        const own: Company = { ...rest, numbering, shareLink: stored?.shareLink, sharedFrom: stored?.sharedFrom };
        // Following the hub (or a link): its business details are the stored
        // row's as they are NOW — a sync while this form was open stands, and
        // only this app's own settings come from the form.
        const live = liveFor(rest);
        // The short name is typed here (the hub has none), so the form's stands.
        const kept = stored && live.has('address') ? { ...applyHub(own, stored), shortName: own.shortName, logo: live.has('logo') ? stored.logo : own.logo } : own;
        if (!kept.shortName) delete kept.shortName;
        const draft: Company = withBusinessLines(kept, live);
        if (!draft.shareLink) delete draft.shareLink;
        if (!draft.sharedFrom) delete draft.sharedFrom;
        return saveCompany(draft);
      }}
      canSave={(c) => c.name.trim() !== ''}
      onDelete={(ids) => deleteMany('companies', ids)}
      onExample={() => void loadExample('companies')}
      onExport={(ids) => saveSpreadsheet('companies', ids)}
      onDuplicate={(c) => duplicateRow('companies', c.id)}
      live={(c) => liveFor(c).size > 0}
      // The active company is the one new documents come from (activeCompany.ts).
      aside={(c) =>
        c.example ? null : c.id === active?.id ? (
          <span
            className="rounded-full bg-orange-600 px-3 py-1 text-xs font-semibold text-white"
            title="New documents come from this company"
          >
            Active
          </span>
        ) : mine.length > 1 ? (
          <button
            type="button"
            className="rounded-full border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:border-orange-400 hover:text-orange-700 dark:border-slate-700 dark:text-slate-300 dark:hover:text-orange-400"
            onClick={() => setActive(c.id)}
          >
            Make active
          </button>
        ) : null
      }
      // "New …" with no company of your own lands here with the form open.
      startNew={companyPrompt !== null}
      deleteWarning={(c) => {
        const n = documents.filter((d) => d.companyId === c.id).length;
        const base = n
          ? `Delete ${c.name}? Its ${n} document${n === 1 ? '' : 's'} stay, with the company details they were made with, but you cannot make new ones from it.`
          : `Delete ${c.name || 'this company'}?`;
        // The live one: say it will not come back by itself.
        if (c.orgId && liveFor(c).size) return `${base} It stops following your Universal ID company; you can add it back from this tab.`;
        if (c.shareLink) return `${base} Its link stops working too. Whoever added it from the link keeps their copy.`;
        return base;
      }}
      summary={(c) => (
        <div className="flex items-center gap-4">
          {c.logo ? <img src={c.logo.dataUrl} alt="" className="h-12 w-20 shrink-0 object-contain" /> : null}
          <div className="min-w-0">
            <div className="font-medium text-slate-900 dark:text-slate-100">{c.name || 'Unnamed company'}</div>
            <div className="truncate text-sm text-slate-500 dark:text-slate-400">{c.address.filter(Boolean).join(', ')}</div>
          </div>
        </div>
      )}
      form={(c, set) => {
        const d = c.defaults;
        const setDefaults = (patch: Partial<Company['defaults']>) => set({ defaults: { ...d, ...patch } });
        // Fields the hub fills in follow it: read-only and tinted. The rest —
        // and all of it signed out — is yours to type.
        const lf = liveFor(c);
        const text = (live: boolean, value: string, onChange: (v: string) => void, autoFocus = false) =>
          live ? (
            <input className={liveInputCls} value={value} readOnly />
          ) : (
            <input className={inputCls} value={value} onChange={(e) => onChange(e.target.value)} autoFocus={autoFocus} />
          );
        const back = encodeURIComponent(window.location.href);
        const legal = legalCountry(c);
        // The printed lines as they will be saved — for the footer's preview.
        const printed = withBusinessLines(c, lf);
        const setRegistered = (registeredCountry: string) =>
          set({
            registeredCountry,
            // The address follows until it is given a country of its own.
            ...(!c.country || c.country === c.registeredCountry ? { country: registeredCountry } : {}),
            defaults: { ...d, taxNote: d.taxMode === 'standard' ? d.taxNote : nextTaxNote(d.taxNote, d.taxMode, registeredCountry, d.taxName) },
          });
        return (
          <div className="space-y-6">
            {c.sharedFrom && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2 text-sm text-slate-700 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-slate-300">
                {c.sharedFrom.ended ? (
                  <span className="min-w-0 flex-1">
                    Shared with you by link. Its owner has stopped sharing it, so it no longer changes by itself — it is yours to edit.
                  </span>
                ) : (
                  <>
                    <SyncedChip />
                    <span className="min-w-0 flex-1">
                      Shared with you by link: the tinted boxes follow its owner’s changes. The documents you make from it stay with you — its owner does not see them.
                    </span>
                  </>
                )}
              </div>
            )}
            {lf.size > 0 && org && c.orgId === org.id && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2 text-sm text-slate-700 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-slate-300">
                <SyncedChip />
                {/* Wide enough to wrap the link onto its own line on a phone rather than squeeze the text. */}
                <span className="min-w-[14rem] flex-1">
                  The business details — name, numbers, address, contact, bank and legal footer — come from <span className="font-semibold">{org.name}</span> on the Hub and update by themselves. Edit them on the Hub. Numbering and what new documents start with stay here.
                </span>
                <a className="font-semibold text-sky-800 hover:underline dark:text-sky-300" href={`${HUB_DETAILS}?return=${back}`}>
                  Edit in the Hub →
                </a>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid content-start gap-3">
                <Field label="Company name" hint="Required. Also the running header on every page.">
                  {text(lf.has('name'), c.name, (name) => set({ name }), true)}
                </Field>
                <Field label="Short name (optional)" hint="Printed after the company name, in brackets.">
                  {/* The hub has no short name: typed here even for a synced company, unless the hub's name and legal name differ. */}
                  {text(false, c.shortName ?? '', (shortName) => set({ shortName: shortName || undefined }))}
                </Field>
                {/* Where it is registered: names its numbers (CRN, SIRET…), its footer and its tax wording. */}
                <FieldBox label="Registered country" hint="Names the numbers below, and writes the legal footer and the no-VAT wording.">
                  <CountrySelect value={c.registeredCountry} onChange={setRegistered} ariaLabel="Registered country" live={lf.has('registeredCountry')} />
                </FieldBox>
              </div>
              <div>
                <span className={labelCls}>Logo</span>
                {lf.has('logo') ? (
                  <div className="flex h-24 items-center justify-center rounded-lg border border-sky-200 bg-sky-50/80 p-2 dark:border-sky-900/70 dark:bg-sky-950/30">
                    {c.logo ? <img src={c.logo.dataUrl} alt="Logo" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-slate-500">Loading the hub’s logo…</span>}
                  </div>
                ) : (
                  <ImagePicker value={c.logo} onChange={(logo) => set({ logo })} maxEdge={1200} label="logo" />
                )}
              </div>
              <div className="sm:col-span-2">
                {/* Keyed by country: the More list starts closed again for a new one. */}
                <LegalIdFields key={legal ?? 'none'} country={legal} ids={c.legalIds ?? {}} onChange={(legalIds) => set({ legalIds })} readOnly={lf}>
                  {legal === 'GB' && !lf.has('name') && !lf.has('registration') && !lf.has('address') && (
                    <CompanyLookup
                      number={c.legalIds?.registration ?? ''}
                      name={c.name}
                      parts={c.addressParts ?? {}}
                      onApply={({ number, name, parts }) =>
                        set({
                          ...(number ? { legalIds: { ...c.legalIds, registration: number } } : {}),
                          ...(name ? { name } : {}),
                          ...(parts ? { addressParts: parts, country: 'GB', _addressWas: undefined } : {}),
                        })
                      }
                    />
                  )}
                </LegalIdFields>
              </div>

              <h3 className={`${sectionTitle} pt-3 sm:col-span-2`}>Address and contact</h3>
              <div className="grid content-start gap-3">
                <FieldBox label="Country">
                  <CountrySelect value={c.country} onChange={(country) => set({ country })} ariaLabel="Address country" live={lf.has('country')} />
                </FieldBox>
                {lf.has('address') ? (
                  c.addressParts ? (
                    <AddressFields country={c.country} parts={c.addressParts} onChange={() => undefined} readOnly />
                  ) : (
                    <Field label="Address">
                      <LinesInput rows={5} value={c.address} onChange={() => undefined} live />
                    </Field>
                  )
                ) : (
                  <>
                    <AddressFields country={c.country} parts={c.addressParts ?? {}} onChange={(addressParts) => set({ addressParts })} />
                    {c._addressWas && (
                      <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                        Split into lines from the address as it was typed — check it before you save. It was: {c._addressWas.filter((l) => l.trim()).join(' / ')}
                      </p>
                    )}
                  </>
                )}
              </div>
              <div className="grid content-start gap-3">
                <Field label="Contact name">
                  <input className={inputCls} value={c.contact.name} onChange={(e) => set({ contact: { ...c.contact, name: e.target.value } })} />
                </Field>
                <Field label="Phone">
                  {text(lf.has('phone'), c.contact.phone, (phone) => set({ contact: { ...c.contact, phone } }))}
                </Field>
                <Field label="Email">
                  {text(lf.has('email'), c.contact.email, (email) => set({ contact: { ...c.contact, email } }))}
                </Field>
              </div>
              <h3 className={`${sectionTitle} pt-3 sm:col-span-2`}>Bank and legal</h3>
              {/* The main account, and more to pick per document in its From section — kept together. */}
              <div className="space-y-3">
                <FieldBox label="Bank details" hint={lf.has('bank') ? 'The account documents use unless you pick another.' : 'The account documents use unless you pick another. A line with no detail is not printed. Press Return to add a line; one left empty between two others prints as a blank line.'}>
                  {lf.has('bank') ? (
                    c.bankRows ? (
                      <BankRowsInput rows={c.bankRows} onChange={() => undefined} country={c.country ?? legal} readOnly />
                    ) : (
                      <LinesInput rows={3} value={c.bank} onChange={() => undefined} live />
                    )
                  ) : (
                    <BankRowsInput rows={c.bankRows ?? []} onChange={(bankRows) => set({ bankRows })} country={c.country ?? legal} />
                  )}
                </FieldBox>
                {lf.has('moreBanks') &&
                  (c.moreBanks ?? []).map((b) => (
                    <div key={b.id} className="grid gap-2 rounded-xl border border-sky-200 p-3 dark:border-sky-900/60">
                      <input className={liveInputCls} value={b.label} readOnly aria-label="Account name" />
                      {b.rows ? (
                        <BankRowsInput rows={b.rows} onChange={() => undefined} country={c.country ?? legal} readOnly />
                      ) : (
                        <LinesInput rows={2} value={b.lines} onChange={() => undefined} live />
                      )}
                    </div>
                  ))}
                {!lf.has('moreBanks') && (c.moreBanks ?? []).map((b, i) => {
                  const update = (patch: Partial<BankAccount>) => set({ moreBanks: (c.moreBanks ?? []).map((x, n) => (n === i ? { ...x, ...patch } : x)) });
                  return (
                    <div key={b.id} className="grid gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <input className={inputCls} value={b.label} placeholder="Name it — USD account, Barclays…" aria-label="Account name" onChange={(e) => update({ label: e.target.value })} />
                        <button type="button" className={btnGhost} onClick={() => set({ moreBanks: (c.moreBanks ?? []).filter((_, n) => n !== i) })}>
                          Remove
                        </button>
                      </div>
                      <BankRowsInput rows={b.rows ?? []} onChange={(rows) => update({ rows })} country={c.country ?? legal} />
                    </div>
                  );
                })}
                {!lf.has('moreBanks') && (
                  <button type="button" className={btnGhost} onClick={() => set({ moreBanks: [...(c.moreBanks ?? []), { id: uid(), label: '', lines: [], rows: [] }] })}>
                    + Another bank account
                  </button>
                )}
              </div>
              <div className="min-w-0">
                <span className={labelCls}>Legal footer</span>
                {lf.has('footer') ? (
                  <>
                    <div className={`${liveInputCls} min-h-[2.5rem]`} aria-live="polite">
                      {c.footer.length ? (
                        c.footer.map((l, i) => (
                          <div key={i} className={i === 0 ? 'font-semibold' : ''}>
                            {l}
                          </div>
                        ))
                      ) : (
                        <span className="text-slate-400">None yet.</span>
                      )}
                    </div>
                    <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">
                      {c.sharedFrom ? 'Follows its owner’s.' : c.footerAuto === false ? 'Customised on the Hub.' : 'Automatic: made from the business details above, in each document’s language.'}
                    </span>
                  </>
                ) : c.footerAuto ? (
                  <>
                    {/* Automatic: made from the name, registered country, numbers and address above. */}
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300" aria-live="polite">
                      {printed.footer.length ? (
                        printed.footer.map((l, i) => (
                          <div key={i} className={i === 0 ? 'font-semibold text-slate-900 dark:text-slate-100' : ''}>
                            {l}
                          </div>
                        ))
                      ) : (
                        <span className="text-slate-400">Fills in from the company name, numbers and address.</span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-slate-500 dark:text-slate-400">Automatic: made from the details above, on every page.</span>
                      <button type="button" className={`${btnGhost} u-btn--sm`} onClick={() => set({ footerAuto: false, footer: [...printed.footer] })}>
                        Customise
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <LinesInput rows={4} value={c.footer} onChange={(footer) => set({ footer })} />
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-slate-500 dark:text-slate-400">Your own, on every page. The first line prints bold — usually the registered name.</span>
                      <button type="button" className={`${btnGhost} u-btn--sm`} onClick={() => set({ footerAuto: true })}>
                        Use the automatic footer
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>

            <div>
              <h3 className={sectionTitle}>New documents start with</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <Field label="Language">
                  <select className={selectCls} value={d.language} onChange={(e) => setDefaults({ language: e.target.value as Company['defaults']['language'] })}>
                    <option value="en">English</option>
                    <option value="fr">Français</option>
                  </select>
                </Field>
                <Field label="Numbers look like">
                  <select className={selectCls} value={d.numberStyle} onChange={(e) => setDefaults({ numberStyle: e.target.value as Company['defaults']['numberStyle'] })}>
                    <option value="fr">163 000,00 €</option>
                    <option value="en">€163,000.00</option>
                  </select>
                </Field>
                <Field label="Currency">
                  <select className={selectCls} value={d.currency} onChange={(e) => setDefaults({ currency: e.target.value as Company['defaults']['currency'] })}>
                    {CURRENCY_CHOICES.map((c) => (
                      <option key={c.code} value={c.code}>{c.name}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Tax">
                  <select
                    className={selectCls}
                    value={d.taxMode}
                    onChange={(e) => {
                      const taxMode = e.target.value as Company['defaults']['taxMode'];
                      // The wording follows the mode — in French only for a French company.
                      setDefaults({ taxMode, taxNote: taxMode === 'standard' ? d.taxNote : nextTaxNote(d.taxNote, taxMode, legal, d.taxName) });
                    }}
                  >
                    <option value="export-exempt">No {taxNameOf(d)} — export</option>
                    <option value="reverse-charge">No {taxNameOf(d)} — reverse charge</option>
                    <option value="standard">{taxNameOf(d)} on each line</option>
                  </select>
                </Field>
                {d.taxMode === 'standard' ? (
                  <>
                    <Field label={`${taxNameOf(d)} rate %`}>
                      <DecimalInput value={d.taxRate} onChange={(v) => setDefaults({ taxRate: v ?? 0 })} />
                    </Field>
                    <Field label="Tax name" hint="GST, Sales tax… Empty is VAT.">
                      <input className={inputCls} value={d.taxName ?? ''} placeholder="VAT" onChange={(e) => setDefaults({ taxName: e.target.value || undefined })} />
                    </Field>
                  </>
                ) : (
                  <Field label="Exemption wording" className="sm:col-span-2">
                    <input className={inputCls} value={d.taxNote} onChange={(e) => setDefaults({ taxNote: e.target.value })} />
                  </Field>
                )}
                <Field label="Payment terms" className="sm:col-span-2">
                  <input className={inputCls} value={d.paymentTerms} placeholder="à la commande, 30 days…" onChange={(e) => setDefaults({ paymentTerms: e.target.value })} />
                </Field>
                <Field label="Quotes valid for (days)" hint={d.validityDays <= 0 ? 'At 0, a new quote expires the day it is dated — its Valid until will be warned about.' : undefined}>
                  <DecimalInput value={d.validityDays} onChange={(v) => setDefaults({ validityDays: Math.max(0, Math.round(v ?? 0)) })} />
                </Field>
                <Field label="Invoices due after (days)">
                  <DecimalInput value={d.dueDays} onChange={(v) => setDefaults({ dueDays: Math.max(0, Math.round(v ?? 0)) })} />
                </Field>
                <Field label="Notes" className="sm:col-span-2">
                  <GrowingTextarea className={`${inputCls} resize-y`} rows={2} value={d.notes} onChange={(e) => setDefaults({ notes: e.target.value })} />
                </Field>
                <div className="flex flex-col justify-end gap-2 pb-1 text-sm text-slate-700 dark:text-slate-300">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" className="h-4 w-4 shrink-0 accent-orange-600" checked={!!d.showUnits} onChange={(e) => setDefaults({ showUnits: e.target.checked || undefined })} />
                    Show units e.g. day(s), hour(s)
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" className="h-4 w-4 shrink-0 accent-orange-600" checked={!!d.showOrigin} onChange={(e) => setDefaults({ showOrigin: e.target.checked || undefined })} />
                    Show the country of origin
                  </label>
                </div>
              </div>
            </div>

            <div>
              <h3 className={sectionTitle}>Numbering</h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {'{YEAR} {MONTH} {DAY}'} are the document’s date; {'{N}'} is the counter, and {'{N:3}'} pads it to three digits (007).
              </p>
              {(() => {
                // What the next one really gets: never a number already used (lib/numbering.ts).
                const ahead = catchUpCounters(c, documents).numbering;
                const grid = 'grid grid-cols-[6.5rem_minmax(0,1fr)_4.5rem] items-center gap-2 sm:grid-cols-[8rem_minmax(0,1fr)_6rem_minmax(0,1fr)]';
                return (
                  <div className="mt-3 space-y-2">
                    <div className={`${grid} text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400`} aria-hidden>
                      <span />
                      <span>Pattern</span>
                      <span className="text-right">Start at</span>
                      <span className="hidden sm:block">Next number</span>
                    </div>
                    {KIND_ORDER.map((k) => {
                      const n = c.numbering[k];
                      const setN = (patch: Partial<typeof n>) =>
                        set({ numbering: { ...c.numbering, [k]: { ...n, ...patch } }, _editedKinds: [...new Set([...(c._editedKinds ?? []), k])] });
                      const next = Math.max(n.next, ahead[k].next);
                      return (
                        <div key={k} className={grid}>
                          <span className="text-sm text-slate-700 dark:text-slate-300">{KIND_NAMES[k]}</span>
                          <input className={inputCls} value={wordyPattern(n.pattern)} onChange={(e) => setN({ pattern: e.target.value })} aria-label={`${KIND_NAMES[k]} number pattern`} />
                          <DecimalInput value={n.next} onChange={(v) => setN({ next: Math.max(1, Math.round(v ?? 1)) })} ariaLabel={`${KIND_NAMES[k]} numbers start at`} />
                          <span className="col-span-3 truncate text-xs text-slate-500 sm:col-span-1" title={next > n.next ? `${n.next} and up to ${next - 1} are already used` : undefined}>
                            → {formatNumber(n.pattern, todayIso(), next)}
                            {next > n.next && <span className="text-slate-400"> (the numbers before are used)</span>}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>
        );
      }}
    />
    </div>
  );
}
