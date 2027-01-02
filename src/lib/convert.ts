// Stored records → the @unisim/doc model, and the document lifecycle helpers
// (new, convert, refresh). Pure: no IndexedDB, no DOM — the tests run it in Node.

import { formatDate, type BusinessDoc, type PdfImage } from '@unisim/doc';
import { companyPlace, companyRate, nextTaxNote, taxForClient, taxQuestion } from './business';
import type { OverseasAnswer } from './overseas';
import { isDefaultTaxNote, registrationLine, taxNoteInLanguage } from './legal';
import { blockLines } from './lines';
import { discountFromHundredths, fromHundredths } from './money';
import { addDays, counterAfter, defaultNumbering, formatNumber } from './numbering';
import type { ReadDocument, ReadLine, ReadPurchaseOrder } from './readPdf';
import { printedUnit, unitOf } from './units';
import type { Attachment, BusinessDocKind, Client, Company, CurrencyCode, DocLine, InvoiceDoc, Product, StoredImage } from './types';

export function uid(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function imageOf(stored: StoredImage | undefined): PdfImage | null {
  if (!stored) return null;
  const base64 = stored.dataUrl.slice(stored.dataUrl.indexOf(',') + 1);
  const binary = atob(base64);
  const jpeg = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) jpeg[i] = binary.charCodeAt(i);
  return { jpeg, width: stored.width, height: stored.height };
}

/** "Origin: France" / "Origine : France", in the document's language. */
const ORIGIN_LABEL: Record<InvoiceDoc['language'], string> = { en: 'Origin: ', fr: 'Origine : ', es: 'Origen: ', it: 'Origine: ', de: 'Ursprung: ', pt: 'Origem: ' };

/**
 * A line's description as printed: with its country of origin on a line of
 * its own underneath, when the document shows origins. @unisim/doc has no
 * origin column, and a narrow column for a word or two would cost the
 * description its room.
 */
export function printedDescription(line: Pick<DocLine, 'description' | 'origin'>, doc: Pick<InvoiceDoc, 'showOrigin' | 'language'>): string {
  const origin = doc.showOrigin ? line.origin?.trim() : '';
  if (!origin) return line.description;
  return [line.description.replace(/\s+$/, ''), `${ORIGIN_LABEL[doc.language] ?? ORIGIN_LABEL.en}${origin}`].filter(Boolean).join('\n');
}

/** The legal footer prints without its blank lines. */
const lines = (xs: string[]) => xs.map((x) => x.trim()).filter(Boolean);

/** "INV-20261225-010, 25/12/2026": the invoice a credit note takes back. */
function creditOfLine(doc: InvoiceDoc): string | undefined {
  const of = doc.creditOf;
  return [of?.number.trim(), of?.date && formatDate(of.date)].filter(Boolean).join(', ') || undefined;
}

export function toBusinessDoc(doc: InvoiceDoc): BusinessDoc {
  const { issuer } = doc;
  const credit = doc.kind === 'credit-note';
  return {
    kind: doc.kind,
    language: doc.language,
    numberStyle: doc.numberStyle,
    currency: doc.currency,
    taxMode: doc.taxMode,
    taxNote: doc.taxNote.trim() || undefined,
    taxName: doc.taxName?.trim() || undefined,
    number: doc.number,
    date: doc.date,
    validUntil: doc.validUntil,
    dueDate: credit ? undefined : doc.dueDate,
    subject: doc.subject.trim() || undefined,
    // On a credit note that line names the invoice it takes back.
    reference: doc.kind === 'credit-note' ? creditOfLine(doc) : doc.reference?.trim() || undefined,
    endUser: doc.endUser?.trim() || undefined,
    deliverTo: doc.deliverTo ? blockLines(doc.deliverTo) : undefined,
    // Not on a delivery note, and not at 0% or 100% (nothing to split).
    deposit: !credit && doc.deposit && doc.deposit.percent > 0 && doc.deposit.percent < 100 ? { percent: doc.deposit.percent } : undefined,
    paid: doc.paid && (doc.kind === 'invoice' || doc.kind === 'proforma') ? { date: doc.paid.date || undefined } : undefined,
    // What has come in so far; paid in full prints its own rows instead.
    ...(!doc.paid && (doc.kind === 'invoice' || doc.kind === 'proforma') && doc.payments?.some((p) => p.amount > 0)
      ? { payments: doc.payments.filter((p) => p.amount > 0).map((p) => ({ date: p.date || undefined, amount: p.amount })) }
      : {}),
    ...(issuer.accent ? { accent: issuer.accent } : {}),
    issuer: {
      name: issuer.name,
      shortName: issuer.shortName?.trim() || undefined,
      registration: registrationLine(issuer.legalIds, issuer.registeredCountry ?? issuer.country, doc.language),
      vatNumber: issuer.legalIds?.vat?.trim() || undefined,
      logo: imageOf(issuer.logo),
      address: blockLines(issuer.address),
      contact: issuer.contact,
      // Nothing to pay: a credit note prints no bank details or payment terms.
      bank: credit ? [] : blockLines(issuer.bank),
      footer: lines(issuer.footer),
    },
    client: {
      name: doc.client.name,
      address: blockLines(doc.client.address),
      reference: doc.client.reference.trim() || undefined,
      contact: doc.client.contact,
      vatNumber: doc.client.vatNumber?.trim() || undefined,
    },
    lines: doc.lines.map((l) => ({
      image: imageOf(l.image),
      code: l.code,
      description: printedDescription(l, doc),
      quantity: l.quantity,
      // Units print only when the document asks for them (James, 2026-11-11).
      unit: doc.showUnits ? printedUnit(l.unit, l.quantity, doc.language) : undefined,
      unitPrice: l.unitPrice,
      discount: l.discount,
      taxRate: l.taxRate,
    })),
    discount: doc.discount,
    notes: doc.notes.trim() || undefined,
    ...(doc.notesMarkup ? { notesMarkup: true } : {}),
    paymentTerms: credit ? undefined : doc.paymentTerms.trim() || undefined,
    signature: doc.signature,
  };
}

export function issuerSnapshot(company: Company): InvoiceDoc['issuer'] {
  const { name, shortName, logo, address, contact, bank, footer, legalIds, accent } = company;
  const country = company.registeredCountry ?? company.country;
  // The company number and VAT number print in the sender's column, so the
  // numbers come along, with the country that names them.
  return {
    name,
    ...(shortName?.trim() ? { shortName: shortName.trim() } : {}),
    logo,
    address: [...address],
    contact: { ...contact },
    bank: [...bank],
    footer: [...footer],
    ...(accent ? { accent } : {}),
    ...(legalIds ? { legalIds: { ...legalIds } } : {}),
    ...(country ? { registeredCountry: country } : {}),
  };
}

export function clientSnapshot(client: Client): InvoiceDoc['client'] {
  const contact = { name: client.contact?.name ?? '', role: client.contact?.role ?? '', email: client.email };
  return {
    name: client.name,
    address: [...client.address],
    reference: client.reference,
    ...(contact.name || contact.role || contact.email ? { contact } : {}),
    ...(client.vatNumber?.trim() ? { vatNumber: client.vatNumber.trim() } : {}),
  };
}

/** A document's client, saved to Clients ("Save to clients"). */
export function clientFromSnapshot(snapshot: InvoiceDoc['client'], id = uid()): Client {
  const { contact, ...rest } = snapshot;
  return {
    id,
    ...rest,
    address: [...rest.address],
    ...(contact?.name || contact?.role ? { contact: { name: contact.name, role: contact.role } } : {}),
    email: contact?.email ?? '',
    updatedAt: Date.now(),
  };
}

/** Kind-specific dates: a validity for offers, a due date for invoices. */
function datesFor(kind: BusinessDocKind, date: string, company: Company): Pick<InvoiceDoc, 'validUntil' | 'dueDate'> {
  if (kind === 'invoice') return { dueDate: addDays(date, company.defaults.dueDays) };
  if (kind === 'delivery-note' || kind === 'credit-note') return {};
  return { validUntil: addDays(date, company.defaults.validityDays) };
}

/**
 * A new, numbered document. Returns the company with its counter advanced —
 * the caller saves both, so a number is never handed out twice.
 */
export function newDocument(
  kind: BusinessDocKind,
  company: Company,
  date: string,
  client?: Client,
): { doc: InvoiceDoc; company: Company } {
  const numbering = company.numbering[kind] ?? defaultNumbering(company.defaults.language)[kind];
  const now = Date.now();
  const d = company.defaults;
  const doc: InvoiceDoc = {
    id: uid(),
    kind,
    status: 'draft',
    companyId: company.id,
    issuer: issuerSnapshot(company),
    clientId: client?.id,
    client: client ? clientSnapshot(client) : { name: '', address: [], reference: '' },
    number: formatNumber(numbering.pattern, date, numbering.next),
    date,
    ...datesFor(kind, date, company),
    subject: '',
    language: d.language,
    numberStyle: d.numberStyle,
    currency: d.currency,
    taxMode: d.taxMode,
    // A company saved before its language had the wording still holds the English.
    taxNote: d.taxMode === 'standard' ? '' : taxNoteInLanguage(d.taxNote, d.taxMode, companyPlace(company), d.taxName, d.language),
    ...(d.taxName?.trim() ? { taxName: d.taxName.trim() } : {}),
    lines: [],
    notes: d.notes,
    paymentTerms: d.paymentTerms,
    ...(d.showUnits ? { showUnits: true } : {}),
    ...(d.showOrigin ? { showOrigin: true } : {}),
    createdAt: now,
    updatedAt: now,
  };
  // The client decides the tax when you and they say where you are.
  const mode = client && taxForClient(company, client);
  if (mode && mode !== doc.taxMode) Object.assign(doc, withTaxMode(doc, mode, company));
  // Until that is known, no wording: "export of goods" was printed to clients at
  // home (James, 2026-12-31). withClientTax writes it once they have a country.
  else if (!mode && doc.taxMode !== 'standard' && isDefaultTaxNote(doc.taxNote)) doc.taxNote = '';
  return {
    doc,
    company: { ...company, numbering: { ...company.numbering, [kind]: { ...numbering, next: numbering.next + 1 } }, updatedAt: now },
  };
}

/**
 * The document with another tax: wording this app wrote follows the mode, and
 * lines with no rate get the company's when tax goes on (James, 2026-12-21:
 * each line had to be set by hand).
 */
export function withTaxMode(doc: InvoiceDoc, taxMode: InvoiceDoc['taxMode'], company: Company | undefined): Pick<InvoiceDoc, 'taxMode' | 'taxNote' | 'lines'> {
  if (taxMode === 'standard') {
    const rate = companyRate(company);
    return { taxMode, taxNote: doc.taxNote, lines: doc.lines.map((l) => (l.taxRate === undefined ? { ...l, taxRate: rate } : l)) };
  }
  return { taxMode, taxNote: nextTaxNote(doc.taxNote, taxMode, company && companyPlace(company), doc.taxName, doc.language), lines: doc.lines };
}

/** The document in another language. The no-VAT wording this app wrote follows; your own stays. */
export function withLanguage(doc: InvoiceDoc, language: InvoiceDoc['language'], company: Company | undefined): Pick<InvoiceDoc, 'language' | 'taxNote'> {
  return { language, taxNote: taxNoteInLanguage(doc.taxNote, doc.taxMode, company && companyPlace(company), doc.taxName, language) };
}

type TaxPatch = Pick<InvoiceDoc, 'taxMode' | 'taxNote' | 'lines' | 'taxSupply'>;

/** The document with an answer to the overseas VAT question: its mode, its wording, and its rate on every line. */
export function withOverseasAnswer(doc: InvoiceDoc, answer: OverseasAnswer, company: Company | undefined): TaxPatch {
  if (answer.mode !== 'standard') return { taxMode: answer.mode, taxNote: answer.note ?? doc.taxNote, taxSupply: answer.supply, lines: doc.lines };
  const taxRate = answer.rate === 'own' || answer.rate === undefined ? companyRate(company) : answer.rate;
  return { taxMode: 'standard', taxNote: doc.taxNote, taxSupply: answer.supply, lines: doc.lines.map((l) => (l.taxRate === taxRate ? l : { ...l, taxRate })) };
}

/** The rate the overseas answer put on this document's lines, if it was one with a rate. */
function answeredRate(doc: InvoiceDoc, company: Company | undefined, client: { country?: string; address: string[] } = doc.client): number | undefined {
  if (!company || !doc.taxSupply || doc.taxMode !== 'standard') return undefined;
  const answer = taxQuestion(company, client)?.answers.find((a) => a.supply === doc.taxSupply);
  return answer?.mode !== 'standard' ? undefined : typeof answer.rate === 'number' ? answer.rate : companyRate(company);
}

/** The rate a line added to this document starts with; undefined when it charges no tax. `own` is the catalogue item's. */
export function newLineRate(doc: InvoiceDoc, company: Company | undefined, own?: number, client?: { country?: string; address: string[] }): number | undefined {
  if (doc.taxMode !== 'standard') return own;
  return answeredRate(doc, company, client) ?? own ?? companyRate(company);
}

/**
 * The tax once another client is picked: where they are decides it (James,
 * 2026-12-21), and the last client's overseas answer goes, with the rate it
 * put on the lines.
 */
export function withClientTax(doc: InvoiceDoc, company: Company | undefined, client: { country?: string; address: string[]; vatNumber?: string }, was?: { country?: string; address: string[] }): TaxPatch {
  const old = answeredRate(doc, company, was);
  const lines = old === undefined ? doc.lines : doc.lines.map((l) => (l.taxRate === old ? { ...l, taxRate: companyRate(company) } : l));
  const next = { ...doc, lines, taxSupply: undefined };
  const mode = company && taxForClient(company, client);
  const unworded = mode !== 'standard' && !doc.taxNote.trim();
  if (!mode || (mode === doc.taxMode && !doc.taxSupply && !unworded)) return { taxMode: doc.taxMode, taxNote: doc.taxNote, taxSupply: undefined, lines };
  return { ...withTaxMode(next, mode, company), taxSupply: undefined };
}

/**
 * "Convert to invoice" (or delivery note, or proforma): a NEW document with
 * its own number, carrying the lines, client and terms across, and pointing
 * back at its source. The source is left as it was.
 */
export function convertDocument(
  source: InvoiceDoc,
  kind: BusinessDocKind,
  company: Company,
  date: string,
): { doc: InvoiceDoc; company: Company } {
  const fresh = newDocument(kind, company, date);
  const doc = { ...copyDetails(fresh.doc, source), sourceId: source.id };
  // A credit note names the invoice, and starts as all of it. The invoice's
  // notes (delivery, warranty) are about the sale, so they stay behind.
  if (kind === 'credit-note' && source.kind === 'invoice') {
    doc.creditOf = { number: source.number, date: source.date };
    doc.notes = '';
    delete doc.notesMarkup;
  }
  return { company: fresh.company, doc };
}

/**
 * `target` with `source`'s details: who it is from and to, the lines, prices,
 * discount, notes and terms. Its own number, dates, kind and place in the
 * project stay — "Copy details from…" on a step opened empty (James,
 * 2026-11-16: "it should automatically show an empty document with a 'copy
 * details from [last document]'").
 */
export function copyDetails(target: InvoiceDoc, source: InvoiceDoc): InvoiceDoc {
  const out: InvoiceDoc = {
    ...target,
    issuer: source.issuer,
    clientId: source.clientId,
    client: { ...source.client, address: [...source.client.address], ...(source.client.contact ? { contact: { ...source.client.contact } } : {}) },
    subject: source.subject,
    reference: source.reference,
    endUser: source.endUser,
    deliverTo: source.deliverTo ? [...source.deliverTo] : undefined,
    creditOf: target.kind === 'credit-note' ? (source.creditOf ? { ...source.creditOf } : target.creditOf) : undefined,
    // The deposit is the offer's: an invoice says what it asks for itself.
    deposit: target.kind === 'invoice' || target.kind === 'credit-note' ? undefined : source.deposit ? { ...source.deposit } : undefined,
    language: source.language,
    numberStyle: source.numberStyle,
    currency: source.currency,
    taxMode: source.taxMode,
    taxNote: source.taxNote,
    taxSupply: source.taxSupply,
    ...(source.taxName ? { taxName: source.taxName } : {}),
    lines: source.lines.map((l) => ({ ...l, id: uid() })),
    notes: source.notes,
    notesMarkup: source.notesMarkup,
    paymentTerms: source.paymentTerms,
    showUnits: source.showUnits,
    showOrigin: source.showOrigin,
  };
  if (source.discount) out.discount = { ...source.discount };
  else delete out.discount;
  for (const k of ['reference', 'endUser', 'deliverTo', 'deposit', 'taxSupply', 'creditOf'] as const) if (out[k] === undefined) delete out[k];
  return out;
}

/**
 * The next step, started fresh (James, 2026-11-03: "ask the user if they want
 * to start fresh or base the information on the previous step"): a new,
 * numbered document from the company's current details and defaults, with
 * only the client carried over — and still linked into the journey.
 */
export function freshDocument(source: InvoiceDoc, kind: BusinessDocKind, company: Company, date: string): { doc: InvoiceDoc; company: Company } {
  const out = newDocument(kind, company, date);
  return {
    company: out.company,
    doc: {
      ...out.doc,
      clientId: source.clientId,
      client: { ...source.client, address: [...source.client.address], ...(source.client.contact ? { contact: { ...source.client.contact } } : {}) },
      // The client's PO and who it is for still apply to a fresh start.
      ...(source.reference ? { reference: source.reference } : {}),
      ...(source.endUser ? { endUser: source.endUser } : {}),
      ...(source.deliverTo ? { deliverTo: [...source.deliverTo] } : {}),
      sourceId: source.id,
    },
  };
}

/**
 * A copy with a fresh number — "Duplicate". Status goes back to draft. On its
 * own it starts a project of its own; `sameProject` keeps it in the source's
 * (the copy in another currency and the customs copy — James, 2026-11-11:
 * "when creating a duplicate of a document in another currency, keep it
 * within the same group of documents").
 */
export function duplicateDocument(source: InvoiceDoc, company: Company, date: string, sameProject = false): { doc: InvoiceDoc; company: Company } {
  const out = convertDocument(source, source.kind, company, date);
  return { ...out, doc: { ...out.doc, sourceId: sameProject ? source.id : undefined } };
}

/**
 * A whole project copied (James, 2026-11-10: "when ticking a grouped project
 * and making a duplicate, make a duplicate of the grouped project not just the
 * individual documents"): each document gets a fresh number, and each copy
 * points back at the COPY of its source, so the copies form their own journey
 * beside the original. A source outside `sources` leaves its copy as the new
 * project's start. "Not needed" marks come along (they describe the project's
 * shape); uploads and "done elsewhere" describe what happened to the original,
 * so they stay behind. `companies` is threaded so the numbers run on.
 */
export function duplicateJourney(
  sources: InvoiceDoc[],
  companies: Company[],
  date: string,
): { docs: InvoiceDoc[]; companies: Company[] } {
  const ordered = [...sources].sort((a, b) => a.createdAt - b.createdAt);
  const byCompany = new Map(companies.map((c) => [c.id, c]));
  const newId = new Map<string, string>();
  const docs: InvoiceDoc[] = [];
  ordered.forEach((source, i) => {
    const company = byCompany.get(source.companyId);
    if (!company) return;
    const out = duplicateDocument(source, company, date);
    byCompany.set(company.id, out.company);
    const sourceCopy = source.sourceId ? newId.get(source.sourceId) : undefined;
    const skipped = Object.fromEntries(Object.entries(source.journey ?? {}).filter(([, m]) => m?.state === 'skipped'));
    newId.set(source.id, out.doc.id);
    docs.push({
      ...out.doc,
      // Kept in the original's order: the journey sorts its members by this.
      createdAt: out.doc.createdAt + i,
      ...(sourceCopy ? { sourceId: sourceCopy } : {}),
      ...(!sourceCopy && Object.keys(skipped).length ? { journey: skipped } : {}),
    });
  });
  const touched = new Set(ordered.map((d) => d.companyId));
  return { docs, companies: [...byCompany.values()].filter((c) => touched.has(c.id)) };
}

/** A catalogue item as a line, its price in the document's currency (a catalogue price is in hundredths: lib/money.ts). */
export function lineFromProduct(p: { id: string } & Omit<DocLine, 'id' | 'quantity' | 'productId' | 'discount'>, currency: CurrencyCode): DocLine {
  return {
    id: uid(),
    productId: p.id,
    image: p.image,
    code: p.code,
    description: p.description,
    quantity: 1,
    unit: p.unit,
    unitPrice: fromHundredths(p.unitPrice, currency),
    taxRate: p.taxRate,
    ...(p.origin?.trim() ? { origin: p.origin.trim() } : {}),
  };
}

export function blankLine(taxRate?: number): DocLine {
  return { id: uid(), code: '', description: '', quantity: 1, unit: '', unitPrice: 0, taxRate };
}

/** "DEV-20260727-00406 - Medical Simulation Consultant.pdf", safe on every OS. */
export function pdfFileName(doc: InvoiceDoc): string {
  const base = [doc.number, doc.client.name].filter(Boolean).join(' - ') || 'document';
  return `${base.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120)}.pdf`;
}

/** Names compared the way people type them: no case, accents or punctuation. */
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Your company the PDF is from, by name — the active one when none matches. */
export function companyForImport(read: ReadDocument, mine: Company[], active?: Company): Company | undefined {
  const names = [read.issuer.name, ...read.issuer.footer.slice(0, 1)].map(plain).filter(Boolean);
  return mine.find((c) => names.includes(plain(c.name))) ?? active ?? mine[0];
}

/** A company made from the sender of an imported PDF, when you have none yet. */
export function companyFromRead(read: ReadDocument, now = Date.now()): Company {
  return {
    id: uid(),
    name: read.issuer.name || 'Your company',
    address: read.issuer.address,
    contact: read.issuer.contact,
    bank: read.issuer.bank,
    footer: read.issuer.footer,
    defaults: {
      language: read.language,
      numberStyle: read.numberStyle,
      currency: read.currency ?? 'EUR',
      taxMode: read.taxRate ? 'standard' : 'export-exempt',
      taxNote: '',
      taxRate: read.taxRate ?? 20,
      paymentTerms: read.paymentTerms,
      notes: '',
      validityDays: 30,
      dueDays: 30,
    },
    numbering: defaultNumbering(read.language),
    updatedAt: now,
  };
}

/** What a PDF's amounts are on a document in `currency`: the reader gives hundredths (lib/money.ts). */
const readIn = (currency: CurrencyCode) => ({
  priced: (l: ReadLine) => ({ unitPrice: fromHundredths(l.unitPrice, currency), ...(l.discount ? { discount: discountFromHundredths(l.discount, currency) } : {}) }),
  stated: (total: number | undefined) => (total === undefined ? undefined : fromHundredths(total, currency)),
});

/**
 * "Import PDF": a document from what readPdf found. It keeps the PDF's own
 * number — and moves the company's counter past it when it fits the
 * pattern — and the PDF itself, to check against. The sender is your
 * company's details when it matched by name, else what the PDF printed.
 */
export function importedDocument(
  read: ReadDocument,
  company: Company,
  file: Attachment | undefined,
  fallbackKind: BusinessDocKind,
  today: string,
): { doc: InvoiceDoc; company: Company } {
  const kind = read.kind ?? fallbackKind;
  const fresh = newDocument(kind, company, read.date ?? today);
  const matched = plain(company.name) === plain(read.issuer.name) || plain(company.name) === plain(read.issuer.footer[0] ?? '');
  const taxMode = read.taxRate ? 'standard' : company.defaults.taxMode === 'standard' ? 'export-exempt' : company.defaults.taxMode;
  const number = read.number || fresh.doc.number;
  const now = Date.now();
  const currency = read.currency ?? fresh.doc.currency;
  const { priced, stated } = readIn(currency);
  const doc: InvoiceDoc = {
    ...fresh.doc,
    status: 'sent',
    issuer: matched || !read.issuer.name ? fresh.doc.issuer : { ...read.issuer, address: [...read.issuer.address], bank: [...read.issuer.bank], footer: [...read.issuer.footer] },
    client: {
      name: read.client.name,
      address: read.client.address,
      reference: read.client.reference,
      ...(read.client.contact ? { contact: read.client.contact } : {}),
      ...(read.client.vatNumber ? { vatNumber: read.client.vatNumber } : {}),
    },
    ...(read.reference ? { reference: read.reference } : {}),
    ...(read.endUser ? { endUser: read.endUser } : {}),
    ...(read.deliverTo?.length ? { deliverTo: read.deliverTo } : {}),
    number,
    validUntil: kind === 'invoice' || kind === 'delivery-note' || kind === 'credit-note' ? undefined : (read.validUntil ?? fresh.doc.validUntil),
    dueDate: kind === 'invoice' ? (read.dueDate ?? fresh.doc.dueDate) : undefined,
    subject: read.subject,
    language: read.language,
    numberStyle: read.numberStyle,
    currency,
    taxMode,
    taxNote: taxMode === 'standard' ? '' : taxForClient(company, read.client) ? withTaxMode(fresh.doc, taxMode, company).taxNote : fresh.doc.taxNote,
    // A printed "3 jours" comes back as the list's unit, so it prints right in either language.
    lines: read.lines.map((l) => ({ id: uid(), ...l, ...priced(l), unit: unitOf(l.unit)?.key ?? l.unit, ...(read.taxRate ? { taxRate: read.taxRate } : {}) })),
    ...(read.discount ? { discount: discountFromHundredths(read.discount, currency) } : {}),
    notes: read.notes,
    paymentTerms: read.paymentTerms || fresh.doc.paymentTerms,
    ...(file ? { imported: { file, statedTotal: stated(read.statedTotal), checked: false } } : {}),
    createdAt: now,
    updatedAt: now,
  };
  if (!doc.validUntil) delete doc.validUntil;
  if (!doc.dueDate) delete doc.dueDate;
  // Its own number, not the next one: the counter only moves past it.
  const numbering = read.number ? counterAfter(company.numbering[kind] ?? defaultNumbering(company.defaults.language)[kind], read.number) : fresh.company.numbering[kind];
  return { doc, company: { ...company, numbering: { ...company.numbering, [kind]: numbering }, updatedAt: now } };
}

/**
 * A client's purchase order, made into a document of ours (James, 2026-12-21):
 * a new number from `company`, the buyer as the client (a saved client with
 * the same name when there is one), their PO number as "Your ref.", and the
 * lines at their prices. Kept with the PO, marked unchecked until the amounts
 * are ticked as matching it, like any imported PDF.
 */
export function documentFromPurchaseOrder(
  po: ReadPurchaseOrder,
  company: Company,
  file: Attachment | undefined,
  kind: BusinessDocKind,
  today: string,
  clients: Client[] = [],
): { doc: InvoiceDoc; company: Company } {
  const saved = clients.find((c) => !c.example && plain(c.name) === plain(po.client.name));
  const fresh = newDocument(kind, company, today, saved);
  const client: InvoiceDoc['client'] = saved
    ? fresh.doc.client
    : {
        name: po.client.name,
        address: [...po.client.address],
        reference: '',
        ...(po.client.email ? { contact: { name: '', role: '', email: po.client.email } } : {}),
      };
  if (po.client.vatNumber && !client.vatNumber) client.vatNumber = po.client.vatNumber;
  const placedTax = taxForClient(company, client);
  const taxMode = po.taxRate !== undefined ? 'standard' : saved ? fresh.doc.taxMode : (placedTax ?? fresh.doc.taxMode);
  const reference = po.number ? (/[a-z]/i.test(po.number) ? po.number : `PO ${po.number}`) : undefined;
  const currency = po.currency ?? fresh.doc.currency;
  const { priced, stated } = readIn(currency);
  const doc: InvoiceDoc = {
    ...fresh.doc,
    client,
    ...(reference ? { reference } : {}),
    currency,
    taxMode,
    taxNote: taxMode === 'standard' ? '' : placedTax ? withTaxMode(fresh.doc, taxMode, company).taxNote : fresh.doc.taxNote,
    lines: po.lines.map((l) => ({
      id: uid(),
      ...l,
      ...priced(l),
      ...(taxMode === 'standard' ? { taxRate: po.taxRate ?? companyRate(company) } : {}),
    })),
    ...(file ? { imported: { file, statedTotal: stated(po.statedTotal), checked: false } } : {}),
  };
  return { doc, company: fresh.company };
}

/**
 * Imported lines take their picture from the catalogue item with the same
 * code (James, 2026-11-03: "choose item images from their catalogue") — a
 * PDF's pictures are not read back. Lines that match nothing are left for
 * you to pick one for.
 */
export function withCataloguePictures(lines: DocLine[], products: Product[]): DocLine[] {
  const byCode = new Map(products.filter((p) => p.code.trim() && p.image).map((p) => [p.code.trim().toLowerCase(), p]));
  return lines.map((l) => {
    const p = !l.image && l.code.trim() ? byCode.get(l.code.trim().toLowerCase()) : undefined;
    return p ? { ...l, image: p.image, productId: p.id } : l;
  });
}

/**
 * A short fingerprint of everything that is printed — to tell whether a signed
 * copy is still of this document. Not a security measure: the signed PDF is
 * what counts.
 */
export function pdfFingerprint(doc: InvoiceDoc): string {
  const { kind, number, date, validUntil, dueDate, subject, issuer, client, lines, discount, notes, paymentTerms, taxMode, taxNote, currency, language, numberStyle, signature } = doc;
  const printed: unknown[] = [kind, number, date, validUntil, dueDate, subject, issuer, client, lines, discount, notes, paymentTerms, taxMode, taxNote, currency, language, numberStyle, signature];
  // Added 2026-11-11, and only when ticked, so a document signed before then keeps its fingerprint.
  if (doc.showUnits || doc.showOrigin) printed.push({ showUnits: !!doc.showUnits, showOrigin: !!doc.showOrigin });
  // Added 2026-11-30, likewise only when set.
  if (doc.taxName?.trim()) printed.push({ taxName: doc.taxName.trim() });
  // Added 2026-11-30 (formatted notes), likewise only when set.
  if (doc.notesMarkup) printed.push({ notesMarkup: true });
  // Added 2026-12-21 (your ref., For, Deliver to, deposit; then paid in full), likewise only when set.
  const more = { reference: doc.reference?.trim() || undefined, endUser: doc.endUser?.trim() || undefined, deliverTo: doc.deliverTo?.length ? doc.deliverTo : undefined, deposit: doc.deposit, paid: doc.paid };
  if (Object.values(more).some((v) => v !== undefined)) printed.push(more);
  // Added 2026-12-25 (credit notes), likewise only when set.
  if (doc.creditOf) printed.push({ creditOf: doc.creditOf });
  // Added 2026-12-31 (payments so far), likewise only when they print. The accent colour rides in `issuer`.
  if (!doc.paid && doc.payments?.some((p) => p.amount > 0)) printed.push({ payments: doc.payments.filter((p) => p.amount > 0).map((p) => [p.date ?? '', p.amount]) });
  const text = JSON.stringify(printed);
  // FNV-1a, 32-bit, twice over (forwards and with a different basis) — plenty to spot a change.
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x811c9dc5) >>> 0;
  }
  return `${a.toString(36)}-${b.toString(36)}-${text.length}`;
}
