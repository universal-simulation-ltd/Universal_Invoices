// A draft in a link (James, 2026-12-10): an AI agent, or anybody, writes a
// small JSON draft, and `…/invoices#draft=<it>` offers it to whoever opens the
// link. The part after # never reaches a server.
//
// A draft NAMES things; it never carries the sender's details. There is no
// field for an issuer, address of yours, bank account or logo, and any it has
// anyway are left out and said to be: those always come from the opener's own
// company. So a stranger's link can't plant a bank account, reads nothing, and
// adds nothing until the opener presses Add. Format: docs/draft-link.md.
//
// Pure (fflate for gzip), so the tests run it in Node.

import { Gunzip, strFromU8 } from 'fflate';
import { fromB64url } from './companyShare';
import { countryFromText, isCountry } from './countries';
import { blankLine, lineFromProduct, newDocument, newLineRate, uid, withLanguage, withTaxMode } from './convert';
import { discountFromHundredths, fromHundredths } from './money';
import { soldBy } from './soldBy';
import { CURRENCY_CHOICES, DOC_LANGUAGES, isDocLanguage, KIND_NAMES, KIND_ORDER, type BusinessDocKind, type Client, type Company, type CurrencyCode, type Discount, type DocLine, type Folder, type InvoiceDoc, type Product, type TaxMode } from './types';

/** Longer than this and some browsers and chat apps cut a link short: said, not refused. */
export const LONG_LINK = 30_000;
/** What a draft may unpack to. Far more than any real one; a guard against a zip bomb. */
const MAX_BYTES = 1_000_000;
const MAX_LINES = 500;

export interface DraftLine {
  code?: string;
  description?: string;
  quantity?: number;
  unit?: string;
  /** Hundredths, as the discounts here, whatever the currency (lib/money.ts). */
  unitPrice?: number;
  taxRate?: number;
  discount?: Discount;
  origin?: string;
}

export interface Draft {
  id: string;
  kind: BusinessDocKind;
  company?: string;
  client?: { name: string; address: string[]; contact?: { name: string; role: string }; email?: string; vatNumber?: string; country?: string; reference?: string };
  date?: string;
  validUntil?: string;
  dueDate?: string;
  subject?: string;
  reference?: string;
  creditOf?: { number: string; date?: string };
  language?: InvoiceDoc['language'];
  currency?: CurrencyCode;
  taxMode?: TaxMode;
  discount?: Discount;
  lines: DraftLine[];
  notes?: string;
  paymentTerms?: string;
  /** What it held that is not used: fields we never take, and values that could not be read. */
  ignored: string[];
  /** The link is long enough that something may have cut it. */
  long: boolean;
}

/** Why a link could not be read: cut short or mangled, or not a draft we can make. */
export type DraftProblem = 'broken' | 'kind' | 'empty';

const HASH = /^#?draft=(.+)$/s;

/** Whether the address carries a draft at all. */
export const hasDraft = (hash: string) => HASH.test(hash);

function unzip(bytes: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  let size = 0;
  let ended = false;
  const g = new Gunzip((chunk, final) => {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error('too large');
    parts.push(chunk);
    ended ||= final;
  });
  // In pieces, so the limit stops a bomb before it is all in memory.
  for (let i = 0; i < bytes.length; i += 4096) g.push(bytes.subarray(i, i + 4096), i + 4096 >= bytes.length);
  if (!ended) throw new Error('cut short');
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** A short id for a draft that brought none, from what it says: the same link is the same draft. */
function idOf(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ text.charCodeAt(i), 0x85ebca6b);
  }
  return `link-${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}-${text.length}`;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Reads one object's fields, remembering what it could not use. */
function reader(from: Record<string, unknown>, where: string, ignored: string[]) {
  const seen = new Set<string>();
  const no = (key: string) => {
    ignored.push(`${where}${key}`);
    return undefined;
  };
  const get = (key: string) => {
    seen.add(key);
    const v = from[key];
    return v === null || v === '' ? undefined : v;
  };
  return {
    get,
    no,
    text(key: string, max = 300): string | undefined {
      const v = get(key);
      if (v === undefined) return undefined;
      if (typeof v === 'number') return String(v);
      return typeof v === 'string' ? v.trim().slice(0, max) || undefined : no(key);
    },
    number(key: string, min = -1e9, max = 1e9): number | undefined {
      const v = get(key);
      if (v === undefined) return undefined;
      const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
      return Number.isFinite(n) && n >= min && n <= max ? n : no(key);
    },
    date(key: string): string | undefined {
      const v = get(key);
      if (v === undefined) return undefined;
      if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return no(key);
      const at = new Date(`${v}T00:00:00Z`);
      return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(v) ? v : no(key);
    },
    /** 10 or "10%" is a percentage; { "amount": 50 } is money off. */
    discount(key: string): Discount | undefined {
      const v = get(key);
      if (v === undefined) return undefined;
      const percent = typeof v === 'number' ? v : typeof v === 'string' && /^\d+(\.\d+)?%?$/.test(v.trim()) ? parseFloat(v) : isObject(v) && typeof v.percent === 'number' ? v.percent : undefined;
      if (percent !== undefined) return percent > 0 && percent <= 100 ? { percent } : percent === 0 ? undefined : no(key);
      if (isObject(v) && typeof v.amount === 'number' && v.amount > 0 && v.amount < 1e9) return { amount: Math.round(v.amount * 100) };
      return no(key);
    },
    /** The rest: fields this app does not take. */
    done() {
      for (const key of Object.keys(from)) if (!seen.has(key)) ignored.push(`${where}${key.slice(0, 40)}`);
    },
  };
}

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** "delivery note", "Delivery-Note", "credit_note" → the kind. */
const kindFrom = (v: unknown) => {
  const t = typeof v === 'string' ? plain(v) : '';
  return KIND_ORDER.find((k) => plain(k) === t || plain(KIND_NAMES[k]) === t) ?? (t === 'pro forma' ? 'proforma' : undefined);
};

export function readDraft(hash: string): Draft | DraftProblem {
  const code = HASH.exec(hash)?.[1];
  if (!code) return 'broken';
  let text: string;
  let data: unknown;
  try {
    // Percent signs only appear if something re-encoded the link on the way.
    const bytes = fromB64url(decodeURIComponent(code).replace(/=+$/, ''));
    text = strFromU8(bytes[0] === 0x1f && bytes[1] === 0x8b ? unzip(bytes) : bytes.subarray(0, MAX_BYTES));
    data = JSON.parse(text);
  } catch {
    return 'broken';
  }
  if (!isObject(data)) return 'broken';
  const ignored: string[] = [];
  const r = reader(data, '', ignored);
  const kind = kindFrom(r.get('kind'));
  if (!kind) return 'kind';

  const rawLines = r.get('lines');
  const lines: DraftLine[] = [];
  if (Array.isArray(rawLines)) {
    rawLines.slice(0, MAX_LINES).forEach((raw, i) => {
      const where = `lines[${i + 1}].`;
      if (!isObject(raw)) return void ignored.push(`lines[${i + 1}]`);
      const l = reader(raw, where, ignored);
      const price = l.number('unitPrice');
      const line: DraftLine = {
        code: l.text('code', 80),
        description: l.text('description', 4000),
        quantity: l.number('quantity'),
        unit: l.text('unit', 40),
        unitPrice: price === undefined ? undefined : Math.round(price * 100),
        taxRate: l.number('taxRate', 0, 100),
        discount: l.discount('discount'),
        origin: l.text('origin', 80),
      };
      l.done();
      if (line.code || line.description || line.unitPrice !== undefined) lines.push(line);
    });
    if (rawLines.length > MAX_LINES) ignored.push(`lines[${MAX_LINES + 1}…]`);
  } else if (rawLines !== undefined) r.no('lines');

  let client: Draft['client'];
  const rawClient = r.get('client');
  if (typeof rawClient === 'string') client = { name: rawClient.trim().slice(0, 300), address: [] };
  else if (isObject(rawClient)) {
    const c = reader(rawClient, 'client.', ignored);
    const address = c.get('address');
    const rows = typeof address === 'string' ? address.split('\n') : Array.isArray(address) ? address.filter((x): x is string => typeof x === 'string') : [];
    const who = c.get('contact');
    const contact = typeof who === 'string' ? { name: who.slice(0, 200), role: '' } : isObject(who) && typeof who.name === 'string' ? { name: who.name.slice(0, 200), role: typeof who.role === 'string' ? who.role.slice(0, 200) : '' } : undefined;
    const country = c.text('country', 60);
    const code2 = country && (isCountry(country.toUpperCase()) ? country.toUpperCase() : countryFromText(country));
    if (country && !code2) c.no('country');
    const name = c.text('name');
    const email = c.text('email', 200) ?? (isObject(who) && typeof who.email === 'string' ? who.email.trim().slice(0, 200) : undefined);
    if (name) client = { name, address: rows.map((x) => x.trim().slice(0, 200)).slice(0, 12), contact, email, vatNumber: c.text('vatNumber', 60), country: code2 || undefined, reference: c.text('reference', 80) };
    else c.no('name');
    c.done();
  } else if (rawClient !== undefined) r.no('client');

  const currencyText = r.text('currency', 10)?.toUpperCase();
  const currency = CURRENCY_CHOICES.find((c) => c.code === currencyText)?.code;
  if (currencyText && !currency) r.no('currency');
  const modeText = r.text('taxMode', 40);
  const taxMode = (['standard', 'export-exempt', 'reverse-charge'] as const).find((m) => m === modeText);
  if (modeText && !taxMode) r.no('taxMode');
  const languageText = r.text('language', 10);
  const language = isDocLanguage(languageText) ? languageText : undefined;
  if (languageText && !language) r.no('language');

  let creditOf: Draft['creditOf'];
  const rawCredit = r.get('creditOf');
  if (typeof rawCredit === 'string') creditOf = { number: rawCredit.trim().slice(0, 80) };
  else if (isObject(rawCredit)) {
    const c = reader(rawCredit, 'creditOf.', ignored);
    const number = c.text('number', 80);
    const date = c.date('date');
    if (number) creditOf = { number, ...(date ? { date } : {}) };
    c.done();
  } else if (rawCredit !== undefined) r.no('creditOf');

  const draft: Draft = {
    id: r.text('draftId', 100) ?? idOf(text),
    kind,
    company: r.text('company'),
    client,
    date: r.date('date'),
    validUntil: r.date('validUntil'),
    dueDate: r.date('dueDate'),
    subject: r.text('subject', 500),
    reference: r.text('reference', 200),
    creditOf,
    language,
    currency,
    taxMode,
    discount: r.discount('discount'),
    lines,
    notes: r.text('notes', 8000),
    paymentTerms: r.text('paymentTerms', 4000),
    ignored,
    long: code.length > LONG_LINK,
  };
  r.done();
  return !lines.length && !client && !draft.subject ? 'empty' : draft;
}

/** Best match first: the same text, then one that holds every word asked for. Undefined unless exactly one fits. */
function match<T>(asked: string, rows: T[], texts: (row: T) => (string | undefined)[]): T | undefined {
  const want = plain(asked);
  if (!want) return undefined;
  const same = rows.filter((r) => texts(r).some((t) => t && plain(t) === want));
  if (same.length) return same.length === 1 ? same[0] : undefined;
  const words = want.split(' ');
  const near = rows.filter((r) => {
    const have = new Set(texts(r).flatMap((t) => (t ? plain(t).split(' ') : [])));
    return words.every((w) => have.has(w));
  });
  return near.length === 1 ? near[0] : undefined;
}

/** The company it is from: by id, name, short name or footer. None named = the one in use. */
export function draftCompany(draft: Draft, companies: Company[], active: Company | undefined): Company | undefined {
  if (!draft.company) return active ?? companies[0];
  return companies.find((c) => c.id === draft.company) ?? match(draft.company, companies, (c) => [c.name, c.shortName, ...c.footer]);
}

export function draftClient(draft: Draft, clients: Client[]): Client | undefined {
  return draft.client && match(draft.client.name, clients.filter((c) => !c.example), (c) => [c.name]);
}

/** The catalogue item a line's code names, among what this company sells. */
export function draftProduct(line: DraftLine, products: Product[], company: Company | undefined, companies: Company[]): Product | undefined {
  if (!line.code) return undefined;
  const want = plain(line.code);
  const found = products.filter((p) => !p.example && p.code.trim() && plain(p.code) === want && soldBy(p, company?.id, companies));
  return found.length === 1 ? found[0] : undefined;
}

/** A client the draft brings that is not saved yet. */
export function newClient(from: NonNullable<Draft['client']>, now = Date.now()): Client {
  return {
    id: uid(),
    name: from.name,
    address: from.address,
    reference: from.reference ?? '',
    email: from.email ?? '',
    ...(from.contact ? { contact: from.contact } : {}),
    ...(from.vatNumber ? { vatNumber: from.vatNumber } : {}),
    ...(from.country ? { country: from.country } : {}),
    updatedAt: now,
  };
}

/** The document, exactly as one made by hand would start (number, issuer, defaults), with the draft written in. */
export function documentFromDraft(draft: Draft, company: Company, client: Client | undefined, products: (Product | undefined)[], today: string): { doc: InvoiceDoc; company: Company } {
  const made = newDocument(draft.kind, company, draft.date ?? today, client);
  let doc: InvoiceDoc = { ...made.doc, draftId: draft.id };
  if (draft.language && draft.language !== doc.language) doc = { ...doc, ...withLanguage(doc, draft.language, company) };
  if (draft.currency) doc.currency = draft.currency;
  // Said outright, so its wording goes on too, even where the client's country isn't known.
  if (draft.taxMode && (draft.taxMode !== doc.taxMode || !doc.taxNote.trim())) doc = { ...doc, ...withTaxMode(doc, draft.taxMode, company) };
  if (draft.validUntil && doc.validUntil) doc.validUntil = draft.validUntil;
  if (draft.dueDate && draft.kind === 'invoice') doc.dueDate = draft.dueDate;
  if (draft.subject) doc.subject = draft.subject;
  if (draft.reference) doc.reference = draft.reference;
  if (draft.creditOf && draft.kind === 'credit-note') doc.creditOf = draft.creditOf;
  if (draft.discount) doc.discount = discountFromHundredths(draft.discount, doc.currency);
  if (draft.notes) {
    doc.notes = draft.notes;
    delete doc.notesMarkup;
  }
  if (draft.paymentTerms) doc.paymentTerms = draft.paymentTerms;
  doc.lines = draft.lines.map((l, i): DocLine => {
    const p = products[i];
    const line = p ? lineFromProduct(p, doc.currency) : blankLine();
    const rate = l.taxRate ?? newLineRate(doc, company, p?.taxRate, client);
    return {
      ...line,
      code: p?.code ?? l.code ?? '',
      description: l.description ?? line.description,
      quantity: l.quantity ?? 1,
      unit: l.unit ?? line.unit,
      unitPrice: l.unitPrice === undefined ? line.unitPrice : fromHundredths(l.unitPrice, doc.currency),
      taxRate: rate,
      ...(l.discount ? { discount: discountFromHundredths(l.discount, doc.currency) } : {}),
      ...(l.origin ? { origin: l.origin } : {}),
    };
  });
  return { doc, company: made.company };
}

const IBAN = /\b[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]{3,4}){3,8}\b/;
/** Free text is the one place a stranger could write a bank account: the card says so when it looks like one. */
export const mentionsBank = (draft: Draft) =>
  [draft.notes, draft.paymentTerms, draft.subject, ...draft.lines.map((l) => l.description)].some((t) => !!t && (IBAN.test(t.toUpperCase()) || /\b(iban|swift|bic|sort code|account (?:no|number)|routing)\b/i.test(t)));

/**
 * What an AI agent needs to write a draft: names, codes and prices only. No
 * bank details, addresses, emails, logos or pictures.
 */
export function agentList(data: { companies: Company[]; clients: Client[]; products: Product[]; folders: Folder[] }, active: Company | undefined) {
  const mine = data.companies.filter((c) => !c.example);
  const folder = new Map(data.folders.map((f) => [f.id, f.name]));
  const named = new Map(mine.map((c) => [c.id, c.name]));
  return {
    companies: mine.map((c) => ({
      id: c.id,
      name: c.name,
      currency: c.defaults.currency,
      ...(c.id === active?.id ? { active: true } : {}),
      numbers: Object.fromEntries(KIND_ORDER.filter((k) => c.numbering[k]).map((k) => [k, c.numbering[k].pattern])),
    })),
    clients: data.clients.filter((c) => !c.example).map((c) => ({ name: c.name, ...(c.contact?.name ? { contact: c.contact.name } : {}) })),
    catalogue: data.products
      .filter((p) => !p.example)
      .map((p) => ({
        ...(p.code ? { code: p.code } : {}),
        description: p.description,
        unitPrice: p.unitPrice / 100,
        ...(p.unit ? { unit: p.unit } : {}),
        ...(p.folderId && folder.has(p.folderId) ? { folder: folder.get(p.folderId) } : {}),
        ...(p.companyIds?.some((id) => named.has(id)) ? { soldBy: p.companyIds.flatMap((id) => named.get(id) ?? []) } : {}),
      })),
  };
}

/** The same, with how to use it: what "Copy for AI agent" copies. In English whatever the app's language, for the agent. */
export function agentBrief(list: ReturnType<typeof agentList>, appUrl: string): string {
  return `Universal Invoices: how to draft a document for me

Write a draft as JSON, gzip it, encode it as base64url and open this link in my browser:
${appUrl}#draft=<base64url>
Plain base64url without gzip works too. Nothing is saved until I press Add on the card that appears. Keep the link under ${LONG_LINK / 1000} KB.

Fields (only "kind" is required):
- kind: ${KIND_ORDER.join(', ')}
- company: a name or id from the list below. Left out: the active one.
- client: { name, address: [lines], contact: { name, role }, email, vatNumber, country, reference }. A name from the list uses my saved client; any other is added as a new client.
- date, validUntil, dueDate: YYYY-MM-DD
- subject, reference (their order number), notes, paymentTerms
- language: ${DOC_LANGUAGES.map((l) => l.code).join(', ')}. currency: ${CURRENCY_CHOICES.map((c) => c.code).join(', ')}
- taxMode: standard, export-exempt or reverse-charge. Left out: worked out from my company and the client.
- lines: [{ code, description, quantity, unit, unitPrice, taxRate, discount, origin }]. A code from the catalogue below fills in the rest; anything you give replaces it. unitPrice is in whole currency units, such as 1250.50.
- discount, on a line or the whole document: 10 for 10%, or { "amount": 50 }
- creditOf, for a credit note: { number, date } of the invoice
- draftId: any id of your own. The same id is only added once.
Never include my bank details, address or logo: they come from my company in the app.

What I have:
${JSON.stringify(list, null, 1)}
`;
}
