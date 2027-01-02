// Your data as a spreadsheet, and back (James, 2026-10-30: "a way to export
// individual (e.g. a single company) and all data into spreadsheet to be
// imported to a different account").
//
// One sheet per kind of record — Companies, Clients, Catalogue, Documents —
// plus Lines (a document's lines, one row each), Payments (the money that has
// come in, one row each) and a Read me first. Headers
// are words, values are what you would type: prices in euros not cents,
// "Quote" not "quote", dates as 2026-10-30. Columns are found by their
// header, so reordering them in Excel is fine.
//
// Importing ADDS a row with no ID or an ID this browser has not seen, and
// UPDATES a row whose ID it has when something in it differs — the sheet
// wins, because a person editing a cell is the point. It never deletes.
//
// Not in the sheet: pictures (logos, catalogue and line images). A cell holds
// at most 32 767 characters and a logo is more. An update keeps the pictures
// already here; the JSON backup is still the complete copy.
//
// Pure, so the tests run it in Node.

import { arrange, flatten } from './arrange';
import { alpha3, countryFromText } from './countries';
import { uid } from './convert';
import { blockLines } from './lines';
import { amountsIn, minorPerUnit } from './money';
import { defaultNumbering } from './numbering';
import { REPEATS, stepDate } from './recurring';
import type { Dataset } from './backup';
import {
  KIND_NAMES,
  KIND_ORDER,
  CURRENCY_CHOICES,
  STATUS_NAMES,
  type BusinessDocKind,
  type BusinessDocLanguage,
  type NumberStyle,
  type Client,
  type Company,
  type CurrencyCode,
  type Discount,
  type DocLine,
  type DocStatus,
  type Folder,
  type InvoiceDoc,
  type Payment,
  type Product,
  type RepeatEvery,
  type TaxMode,
} from './types';
import { readXlsx, writeXlsx, type Cell, type Sheet } from './xlsx';
import { tr } from '../i18n/tr';

// ── Values ───────────────────────────────────────────────────────────────────

const TAX_NAMES: Record<TaxMode, string> = {
  'export-exempt': 'No VAT — export',
  'reverse-charge': 'No VAT — reverse charge',
  standard: 'VAT on each line',
};
const LANGUAGE_NAMES: Record<BusinessDocLanguage, string> = { en: 'English', fr: 'French', es: 'Spanish', it: 'Italian', de: 'German', pt: 'Portuguese' };
/** How numbers are written: only these two. */
const NUMBER_STYLE_NAMES: Record<NumberStyle, string> = { en: 'English', fr: 'French' };
/** A currency is read back by its code, or by its sign for those that have one here. */
const CURRENCY_SIGNS = Object.fromEntries(CURRENCY_CHOICES.map((c) => [c.code, ({ EUR: '€', GBP: '£', USD: '$', INR: '₹', JPY: '¥' } as Record<string, string>)[c.code] ?? c.code])) as Record<CurrencyCode, string>;

/** How often an invoice is made again, in the words the editor uses. */
const REPEAT_NAMES = Object.fromEntries(REPEATS.map((x) => [x.value, x.label])) as Record<RepeatEvery, string>;

const lines = (xs: string[]) => xs.join('\n');
/** An amount in the currency's units. The catalogue's have no currency: always hundredths (lib/money.ts). */
const money = (minor: number | undefined, currency?: CurrencyCode) => (minor === undefined ? null : minor / minorPerUnit(currency));
const yesNo = (b: boolean | undefined) => (b === undefined ? null : b ? 'Yes' : 'No');

const str = (v: Cell) => (v === null || v === undefined ? '' : String(v)).trim();
/** The legal footer's lines: it prints without blank ones. */
const toLines = (v: Cell) =>
  str(v)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

/** An address or bank cell's lines, the blank ones between them kept. */
const toBlock = (v: Cell) => blockLines(str(v).split(/\r?\n/));

/** A number as typed in any of the usual ways: 1234.5, "1 234,50", "€1,234.50". */
export function toNumber(v: Cell): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  let s = str(v).replace(/[\s\u00a0\u202f€£$¥￥%]/g, '');
  if (!s) return undefined;
  // Both separators: the last one is the decimal point. A comma alone is a
  // decimal comma, unless it groups thousands (1,234 or 1,234,567).
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (s.includes(',')) s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}
const toMinor = (v: Cell, currency?: CurrencyCode) => {
  const n = toNumber(v);
  return n === undefined ? undefined : Math.round(n * minorPerUnit(currency));
};

/** A discount in a cell: "10%" a percentage, a number an amount (in units, like the prices). */
const discountCell = (d: Discount | undefined, currency: CurrencyCode): Cell => (!d ? null : 'percent' in d ? `${d.percent}%` : money(d.amount, currency));
function toDiscount(v: Cell, currency: CurrencyCode): Discount | undefined {
  const t = str(v);
  if (!t) return undefined;
  if (t.endsWith('%')) {
    const percent = toNumber(t.slice(0, -1).trim());
    return percent ? { percent } : undefined;
  }
  const amount = toMinor(v, currency);
  return amount ? { amount } : undefined;
}

/** A date as text, or a date Excel turned into a serial number when someone retyped it. */
export function toIsoDate(v: Cell): string | undefined {
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const s = str(v);
  if (!s) return undefined;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const dmy = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(s);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  return undefined;
}

/** A value from a short list, matched on its name or its code, any case. */
function oneOf<K extends string>(v: Cell, names: Record<K, string>, fallback: K): K {
  const s = str(v).toLowerCase();
  if (!s) return fallback;
  for (const [code, name] of Object.entries(names) as [K, string][]) {
    if (s === code.toLowerCase() || s === name.toLowerCase()) return code;
  }
  return fallback;
}
const toYesNo = (v: Cell): boolean | undefined => {
  if (typeof v === 'boolean') return v;
  const s = str(v).toLowerCase();
  if (['yes', 'y', 'true', 'oui', '1'].includes(s)) return true;
  if (['no', 'n', 'false', 'non', '0'].includes(s)) return false;
  return undefined;
};

/** A colour as `#rrggbb`. What is not one leaves the colour as it was; an empty cell is black. */
function toColour(v: Cell, was: string | undefined): string | undefined {
  const s = str(v).toLowerCase();
  if (!s) return undefined;
  const hex = /^#?([0-9a-f]{6})$/.exec(s);
  return hex ? `#${hex[1]}` : was;
}

/** Paid in full: the day it was, or "Yes" when no day was given. */
const paidCell = (paid: InvoiceDoc['paid']): Cell => (!paid ? null : paid.date || 'Yes');
function toPaid(v: Cell): InvoiceDoc['paid'] {
  const date = toIsoDate(v);
  return date ? { date } : toYesNo(v) ? {} : undefined;
}

/** The repeat setting. With no day for the next copy, it is the first one after today, as when it is set in the app. */
function toRecurring(every: RepeatEvery | '', next: string | undefined, date: string, today: string): InvoiceDoc['recurring'] {
  if (!every) return undefined;
  if (next) return { every, next };
  const anchor = Number(date.slice(8, 10)) || undefined;
  let due = stepDate(date, every, anchor);
  while (due <= today) due = stepDate(due, every, anchor);
  return { every, next: due };
}

// ── Columns ──────────────────────────────────────────────────────────────────

interface Column<T> {
  header: string;
  width: number;
  get: (row: T) => Cell;
}

const COMPANY_COLUMNS: Column<Company>[] = [
  { header: 'ID', width: 14, get: (c) => c.id },
  { header: 'Name', width: 28, get: (c) => c.name },
  { header: 'Address', width: 30, get: (c) => lines(c.address) },
  { header: 'Contact name', width: 18, get: (c) => c.contact.name },
  { header: 'Phone', width: 16, get: (c) => c.contact.phone },
  { header: 'Email', width: 24, get: (c) => c.contact.email },
  { header: 'Bank details', width: 30, get: (c) => lines(c.bank) },
  { header: 'Legal footer', width: 40, get: (c) => lines(c.footer) },
  // The business details (2026-11-30): the address's country and where it is registered, as GBR, FRA…
  { header: 'Country', width: 9, get: (c) => (c.country ? alpha3(c.country) : null) },
  { header: 'Registered country', width: 9, get: (c) => (c.registeredCountry ? alpha3(c.registeredCountry) : null) },
  { header: 'Registration number', width: 18, get: (c) => c.legalIds?.registration ?? null },
  { header: 'VAT number', width: 18, get: (c) => c.legalIds?.vat ?? null },
  { header: 'EORI number', width: 18, get: (c) => c.legalIds?.eori ?? null },
  { header: 'Colour', width: 10, get: (c) => c.accent ?? null },
  { header: 'Language', width: 10, get: (c) => LANGUAGE_NAMES[c.defaults.language] },
  { header: 'Numbers look like', width: 12, get: (c) => LANGUAGE_NAMES[c.defaults.numberStyle] },
  { header: 'Currency', width: 9, get: (c) => c.defaults.currency },
  { header: 'Tax', width: 22, get: (c) => TAX_NAMES[c.defaults.taxMode] },
  { header: 'VAT rate %', width: 9, get: (c) => c.defaults.taxRate },
  { header: 'Tax name', width: 10, get: (c) => c.defaults.taxName ?? null },
  { header: 'Exemption wording', width: 30, get: (c) => c.defaults.taxNote },
  { header: 'Payment terms', width: 20, get: (c) => c.defaults.paymentTerms },
  { header: 'Notes', width: 24, get: (c) => c.defaults.notes },
  { header: 'Quotes valid for (days)', width: 10, get: (c) => c.defaults.validityDays },
  { header: 'Invoices due after (days)', width: 10, get: (c) => c.defaults.dueDays },
  ...KIND_ORDER.flatMap((k): Column<Company>[] => [
    { header: `${KIND_NAMES[k]} numbers`, width: 22, get: (c) => c.numbering[k].pattern },
    { header: `Next ${KIND_NAMES[k].toLowerCase()}`, width: 8, get: (c) => c.numbering[k].next },
  ]),
];

const CLIENT_COLUMNS: Column<Client>[] = [
  { header: 'ID', width: 14, get: (c) => c.id },
  { header: 'Name', width: 28, get: (c) => c.name },
  { header: 'Address', width: 30, get: (c) => lines(c.address) },
  { header: 'Reference', width: 14, get: (c) => c.reference },
  { header: 'Contact name', width: 20, get: (c) => c.contact?.name ?? '' },
  { header: 'Contact role', width: 16, get: (c) => c.contact?.role ?? '' },
  { header: 'Email', width: 24, get: (c) => c.email },
  { header: 'VAT no.', width: 16, get: (c) => c.vatNumber ?? null },
  { header: 'Country', width: 10, get: (c) => c.country ?? null },
];

/** `folder` is the name of the folder it sits in (the catalogue's arrangement). */
const PRODUCT_COLUMNS: Column<Product & { folder: string }>[] = [
  { header: 'ID', width: 14, get: (p) => p.id },
  { header: 'Folder', width: 16, get: (p) => p.folder || null },
  { header: 'Code', width: 14, get: (p) => p.code },
  { header: 'Description', width: 40, get: (p) => p.description },
  { header: 'Unit', width: 8, get: (p) => p.unit },
  { header: 'Catalogue price', width: 12, get: (p) => money(p.unitPrice) },
  { header: 'VAT rate %', width: 9, get: (p) => p.taxRate ?? null },
  { header: 'Country of origin', width: 14, get: (p) => p.origin ?? null },
];

const DOCUMENT_COLUMNS: Column<InvoiceDoc>[] = [
  { header: 'ID', width: 14, get: (d) => d.id },
  { header: 'Kind', width: 12, get: (d) => KIND_NAMES[d.kind] },
  { header: 'Number', width: 20, get: (d) => d.number },
  { header: 'Status', width: 10, get: (d) => STATUS_NAMES[d.status] },
  { header: 'Date', width: 11, get: (d) => d.date },
  { header: 'Valid until', width: 11, get: (d) => d.validUntil ?? null },
  { header: 'Due', width: 11, get: (d) => d.dueDate ?? null },
  { header: 'Paid on', width: 11, get: (d) => paidCell(d.paid) },
  { header: 'Repeats', width: 14, get: (d) => (d.recurring ? REPEAT_NAMES[d.recurring.every] : null) },
  { header: 'Next copy', width: 11, get: (d) => d.recurring?.next ?? null },
  { header: 'Company ID', width: 14, get: (d) => d.companyId },
  { header: 'Client ID', width: 14, get: (d) => d.clientId ?? null },
  { header: 'Client name', width: 24, get: (d) => d.client.name },
  { header: 'Client address', width: 30, get: (d) => lines(d.client.address) },
  { header: 'Client reference', width: 14, get: (d) => d.client.reference },
  { header: 'Client contact name', width: 20, get: (d) => d.client.contact?.name ?? '' },
  { header: 'Client contact role', width: 16, get: (d) => d.client.contact?.role ?? '' },
  { header: 'Client contact email', width: 24, get: (d) => d.client.contact?.email ?? '' },
  { header: 'Subject', width: 30, get: (d) => d.subject },
  { header: 'Your ref.', width: 16, get: (d) => d.reference ?? null },
  { header: 'Client VAT no.', width: 16, get: (d) => d.client.vatNumber ?? null },
  { header: 'For', width: 24, get: (d) => d.endUser ?? null },
  { header: 'Deliver to', width: 30, get: (d) => (d.deliverTo?.length ? lines(d.deliverTo) : null) },
  { header: 'Deposit %', width: 9, get: (d) => d.deposit?.percent ?? null },
  { header: 'Language', width: 10, get: (d) => LANGUAGE_NAMES[d.language] },
  { header: 'Numbers look like', width: 12, get: (d) => LANGUAGE_NAMES[d.numberStyle] },
  { header: 'Currency', width: 9, get: (d) => d.currency },
  { header: 'Discount', width: 10, get: (d) => discountCell(d.discount, d.currency) },
  { header: 'Tax', width: 22, get: (d) => TAX_NAMES[d.taxMode] },
  { header: 'Tax name', width: 10, get: (d) => d.taxName ?? null },
  { header: 'Exemption wording', width: 30, get: (d) => d.taxNote },
  { header: 'Payment terms', width: 20, get: (d) => d.paymentTerms },
  { header: 'Notes', width: 24, get: (d) => d.notes },
  { header: 'Credits invoice', width: 20, get: (d) => d.creditOf?.number ?? null },
  { header: 'Credits invoice dated', width: 11, get: (d) => d.creditOf?.date ?? null },
  { header: 'Signature box', width: 9, get: (d) => yesNo(d.signature) },
  { header: 'Made from (ID)', width: 14, get: (d) => d.sourceId ?? null },
  // The issuer as printed — a snapshot, so a document does not change when
  // its company does (types.ts).
  { header: 'From: name', width: 24, get: (d) => d.issuer.name },
  { header: 'From: address', width: 30, get: (d) => lines(d.issuer.address) },
  { header: 'From: contact name', width: 18, get: (d) => d.issuer.contact.name },
  { header: 'From: phone', width: 16, get: (d) => d.issuer.contact.phone },
  { header: 'From: email', width: 24, get: (d) => d.issuer.contact.email },
  { header: 'From: bank details', width: 30, get: (d) => lines(d.issuer.bank) },
  { header: 'From: legal footer', width: 40, get: (d) => lines(d.issuer.footer) },
  { header: 'From: colour', width: 10, get: (d) => d.issuer.accent ?? null },
];

interface LineRow {
  doc: InvoiceDoc;
  line: DocLine;
}
const LINE_COLUMNS: Column<LineRow>[] = [
  { header: 'Document ID', width: 14, get: (r) => r.doc.id },
  { header: 'Document number', width: 20, get: (r) => r.doc.number },
  { header: 'Line ID', width: 14, get: (r) => r.line.id },
  { header: 'Catalogue ID', width: 14, get: (r) => r.line.productId ?? null },
  { header: 'Code', width: 14, get: (r) => r.line.code },
  { header: 'Description', width: 40, get: (r) => r.line.description },
  { header: 'Quantity', width: 9, get: (r) => r.line.quantity },
  { header: 'Unit', width: 8, get: (r) => r.line.unit },
  { header: 'Unit price', width: 12, get: (r) => money(r.line.unitPrice, r.doc.currency) },
  { header: 'Discount', width: 10, get: (r) => discountCell(r.line.discount, r.doc.currency) },
  { header: 'VAT rate %', width: 9, get: (r) => r.line.taxRate ?? null },
  { header: 'Country of origin', width: 14, get: (r) => r.line.origin ?? null },
];

interface PaymentRow {
  doc: InvoiceDoc;
  payment: Payment;
}
const PAYMENT_COLUMNS: Column<PaymentRow>[] = [
  { header: 'Document ID', width: 14, get: (r) => r.doc.id },
  { header: 'Document number', width: 20, get: (r) => r.doc.number },
  { header: 'Payment ID', width: 14, get: (r) => r.payment.id },
  { header: 'Date', width: 11, get: (r) => r.payment.date ?? null },
  { header: 'Amount', width: 12, get: (r) => money(r.payment.amount, r.doc.currency) },
  { header: 'How', width: 24, get: (r) => r.payment.note ?? null },
];

const SHEETS = { companies: 'Companies', clients: 'Clients', products: 'Catalogue', documents: 'Documents', lines: 'Lines', payments: 'Payments' } as const;

const README: Cell[][] = [
  ['Universal Invoices — your data as a spreadsheet'],
  ['One row per company, client, catalogue item and document; a document’s lines are on the Lines sheet, one row each.'],
  ['To import: Universal Invoices → menu → Advanced → Import… and choose this file. It adds and updates; it never deletes.'],
  ['Keep a row’s ID and the import updates that row. Leave ID empty to add a new one.'],
  ['Prices are in the currency’s units (1234.50, not cents). Dates are written 2026-10-30.'],
  ['A Discount is 10% for a percentage, or a plain number for an amount — per unit on the Lines sheet, off the whole document on Documents.'],
  ['Columns are found by their header, so you can reorder them — but keep the header names.'],
  ['On the Catalogue sheet, Folder is the folder an item sits in: type a new name to make that folder, or clear it to take the item out.'],
  ['Money received so far is on the Payments sheet, one row per payment. Delete a row to take that payment off its document.'],
  ['On Documents, Repeats is Every week, Every month, Every 3 months or Every year. Nothing is made by itself: the app says when the next copy is due.'],
  ['A Colour is written #1d4ed8. Leave it empty for black.'],
  ['Pictures (logos, catalogue images) are not in a spreadsheet. Use Advanced → Export a backup for a complete copy.'],
];

function table<T>(name: string, columns: Column<T>[], rows: T[]): Sheet {
  return {
    name,
    widths: columns.map((c) => c.width),
    rows: [columns.map((c) => c.header), ...rows.map((r) => columns.map((c) => c.get(r)))],
  };
}

/** The workbook for these rows. Examples are left out — they are the app's, not yours. */
export function toWorkbook(data: Dataset): Sheet[] {
  const real = <T extends { example?: boolean }>(xs: T[]) => xs.filter((x) => !x.example);
  const documents = real(data.documents);
  // In the catalogue's own order, folder by folder.
  const folderName = new Map(data.folders.map((f) => [f.id, f.name]));
  const products = flatten(arrange(real(data.products), data.folders)).map((p) => ({ ...p, folder: (p.folderId && folderName.get(p.folderId)) || '' }));
  return [
    { name: 'Read me', rows: README, widths: [110] },
    table(SHEETS.companies, COMPANY_COLUMNS, real(data.companies)),
    table(SHEETS.clients, CLIENT_COLUMNS, real(data.clients)),
    table(SHEETS.products, PRODUCT_COLUMNS, products),
    table(SHEETS.documents, DOCUMENT_COLUMNS, documents),
    table(SHEETS.lines, LINE_COLUMNS, documents.flatMap((doc) => doc.lines.map((line) => ({ doc, line })))),
    table(SHEETS.payments, PAYMENT_COLUMNS, documents.flatMap((doc) => (doc.payments ?? []).map((payment) => ({ doc, payment })))),
  ];
}

export function exportXlsx(data: Dataset): Uint8Array {
  return writeXlsx(toWorkbook(data));
}

/**
 * What goes with a selection, so it imports whole somewhere else: a company
 * brings its documents; a document brings its company, its client and the
 * catalogue items its lines came from. Clients and catalogue items go alone.
 */
export function selectionFor(data: Dataset, table: keyof Dataset, ids: string[]): Dataset {
  const want = new Set(ids);
  let documents: InvoiceDoc[] = [];
  let companies: Company[] = [];
  let clients: Client[] = [];
  let products: Product[] = [];
  if (table === 'companies') {
    companies = data.companies.filter((c) => want.has(c.id));
    documents = data.documents.filter((d) => want.has(d.companyId));
  } else if (table === 'documents') {
    documents = data.documents.filter((d) => want.has(d.id));
  } else if (table === 'clients') {
    clients = data.clients.filter((c) => want.has(c.id));
  } else {
    products = data.products.filter((p) => want.has(p.id));
  }
  if (documents.length) {
    const companyIds = new Set([...companies.map((c) => c.id), ...documents.map((d) => d.companyId)]);
    const clientIds = new Set([...clients.map((c) => c.id), ...documents.flatMap((d) => (d.clientId ? [d.clientId] : []))]);
    const productIds = new Set([...products.map((p) => p.id), ...documents.flatMap((d) => d.lines.flatMap((l) => (l.productId ? [l.productId] : [])))]);
    companies = data.companies.filter((c) => companyIds.has(c.id));
    clients = data.clients.filter((c) => clientIds.has(c.id));
    products = data.products.filter((p) => productIds.has(p.id));
  }
  // The folders those catalogue items sit in, so they import into the same ones.
  const folderIds = new Set(products.flatMap((p) => (p.folderId ? [p.folderId] : [])));
  const folders = data.folders.filter((f) => folderIds.has(f.id));
  return { companies, clients, products, folders, documents };
}

// ── Importing ────────────────────────────────────────────────────────────────

type Row = (header: string) => Cell;

/** The data rows of a sheet as header → value lookups. Blank rows skipped. */
function rowsOf(sheets: Sheet[], name: string): Row[] {
  const sheet = sheets.find((s) => s.name.trim().toLowerCase() === name.toLowerCase());
  if (!sheet || !sheet.rows.length) return [];
  const headers = (sheet.rows[0] ?? []).map((h) => str(h).toLowerCase());
  return sheet.rows
    .slice(1)
    .filter((r) => r.some((v) => str(v) !== ''))
    .map((r) => (header: string) => {
      const i = headers.indexOf(header.toLowerCase());
      return i < 0 ? undefined : r[i];
    });
}

/** Whether a sheet has this column at all — an empty cell reads the same as a missing column. */
function hasColumn(sheets: Sheet[], name: string, header: string): boolean {
  const sheet = sheets.find((s) => s.name.trim().toLowerCase() === name.toLowerCase());
  return !!sheet?.rows[0]?.some((h) => str(h).toLowerCase() === header.toLowerCase());
}

const optional = (v: string) => v || undefined;

export interface ImportPlan {
  /** Rows to write: new ones, and existing ones the sheet changes. */
  write: Dataset;
  added: number;
  updated: number;
  /** Things the import worked around, in words. */
  notes: string[];
}

/** Compare two rows ignoring key order and the timestamps. */
function same(a: unknown, b: unknown): boolean {
  const norm = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .filter(([k, x]) => x !== undefined && k !== 'updatedAt' && k !== 'createdAt')
          .sort(([x], [y]) => x.localeCompare(y))
          .map(([k, x]) => [k, norm(x)]),
      );
    }
    return v;
  };
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

export function planImport(current: Dataset, bytes: Uint8Array, now = Date.now(), makeId: () => string = uid): ImportPlan {
  const sheets = readXlsx(bytes);
  const known = [SHEETS.companies, SHEETS.clients, SHEETS.products, SHEETS.documents].map((n) => n.toLowerCase());
  if (!sheets.some((s) => known.includes(s.name.trim().toLowerCase()))) {
    throw new Error(tr('That spreadsheet has none of the Companies, Clients, Catalogue or Documents sheets. Export one from Universal Invoices to see the layout.'));
  }
  const notes: string[] = [];
  let added = 0;
  let updated = 0;
  const write: Dataset = { companies: [], clients: [], products: [], folders: [], documents: [] };

  /** Add, update or skip one row; returns the row as it now stands. */
  function settle<T extends { id: string; updatedAt: number }>(table: keyof Dataset, existing: T | undefined, next: T): T {
    if (!existing) {
      added++;
      (write[table] as unknown as T[]).push(next);
      return next;
    }
    if (same(existing, next)) return existing;
    updated++;
    (write[table] as unknown as T[]).push(next);
    return next;
  }
  const idOf = (r: Row) => str(r('ID'));

  // Companies first: documents need them.
  const companies = new Map(current.companies.map((c) => [c.id, c]));
  // Columns a sheet from before 2026-11-30 does not have: their values stay as they are here.
  const companyHas = (h: string) => hasColumn(sheets, SHEETS.companies, h);
  for (const r of rowsOf(sheets, SHEETS.companies)) {
    const id = idOf(r) || makeId();
    const old = companies.get(id);
    const name = str(r('Name'));
    if (!name && !old) continue;
    const lang = oneOf(r('Language'), LANGUAGE_NAMES, old?.defaults.language ?? 'en');
    const numbering = old?.numbering ?? defaultNumbering(lang);
    const next: Company = {
      ...old,
      id,
      example: undefined,
      name: name || old!.name,
      address: toBlock(r('Address')),
      contact: { name: str(r('Contact name')), phone: str(r('Phone')), email: str(r('Email')) },
      bank: toBlock(r('Bank details')),
      footer: toLines(r('Legal footer')),
      defaults: {
        language: lang,
        numberStyle: oneOf(r('Numbers look like'), NUMBER_STYLE_NAMES, old?.defaults.numberStyle ?? (lang === 'en' ? 'en' : 'fr')),
        currency: oneOf(r('Currency'), CURRENCY_SIGNS, old?.defaults.currency ?? 'EUR'),
        taxMode: oneOf(r('Tax'), TAX_NAMES, old?.defaults.taxMode ?? 'export-exempt'),
        taxRate: toNumber(r('VAT rate %')) ?? old?.defaults.taxRate ?? 20,
        taxName: companyHas('Tax name') ? optional(str(r('Tax name'))) : old?.defaults.taxName,
        taxNote: str(r('Exemption wording')),
        paymentTerms: str(r('Payment terms')),
        notes: str(r('Notes')),
        validityDays: Math.max(0, Math.round(toNumber(r('Quotes valid for (days)')) ?? old?.defaults.validityDays ?? 180)),
        dueDays: Math.max(0, Math.round(toNumber(r('Invoices due after (days)')) ?? old?.defaults.dueDays ?? 30)),
      },
      numbering: Object.fromEntries(
        KIND_ORDER.map((k) => [
          k,
          {
            pattern: str(r(`${KIND_NAMES[k]} numbers`)) || numbering[k].pattern,
            next: Math.max(1, Math.round(toNumber(r(`Next ${KIND_NAMES[k].toLowerCase()}`)) ?? numbering[k].next)),
          },
        ]),
      ) as Company['numbering'],
      updatedAt: now,
    };
    if (!next.example) delete next.example;
    if (next.defaults.taxName === undefined) delete next.defaults.taxName;
    if (companyHas('Colour')) next.accent = toColour(r('Colour'), old?.accent);
    if (next.accent === undefined) delete next.accent;
    for (const [header, key] of [['Country', 'country'], ['Registered country', 'registeredCountry']] as const) {
      if (!companyHas(header)) continue;
      const code = countryFromText(str(r(header)));
      if (code) next[key] = code;
      else delete next[key];
    }
    const ids = { ...old?.legalIds };
    for (const [header, key] of [['Registration number', 'registration'], ['VAT number', 'vat'], ['EORI number', 'eori']] as const) {
      if (!companyHas(header)) continue;
      const value = str(r(header));
      if (value) ids[key] = value;
      else delete ids[key];
    }
    if (Object.keys(ids).length) next.legalIds = ids;
    else delete next.legalIds;
    // A footer changed in the sheet is your own from now on.
    if (old?.footerAuto && !same(old.footer, next.footer)) delete next.footerAuto;
    companies.set(id, settle('companies', old, next));
  }

  const clients = new Map(current.clients.map((c) => [c.id, c]));
  const clientVatColumn = hasColumn(sheets, SHEETS.clients, 'VAT no.');
  const clientCountryColumn = hasColumn(sheets, SHEETS.clients, 'Country');
  for (const r of rowsOf(sheets, SHEETS.clients)) {
    const id = idOf(r) || makeId();
    const old = clients.get(id);
    const name = str(r('Name'));
    if (!name && !old) continue;
    const contact = { name: str(r('Contact name')), role: str(r('Contact role')) };
    const next: Client = { ...old, id, name: name || old!.name, address: toBlock(r('Address')), reference: str(r('Reference')), email: str(r('Email')), updatedAt: now };
    if (contact.name || contact.role) next.contact = contact;
    else delete next.contact;
    // A sheet from before the column keeps what the client had.
    if (clientVatColumn) next.vatNumber = optional(str(r('VAT no.')));
    if (next.vatNumber === undefined) delete next.vatNumber;
    if (clientCountryColumn) {
      const typed = str(r('Country'));
      next.country = typed ? countryFromText(typed) : undefined;
    }
    if (next.country === undefined) delete next.country;
    delete next.example;
    clients.set(id, settle('clients', old, next));
  }

  // A folder is found by its name (any case); a name not here yet makes one.
  const folders = new Map(current.folders.map((f) => [f.name.trim().toLowerCase(), f]));
  const folderFor = (name: string): Folder => {
    const have = folders.get(name.toLowerCase());
    if (have) return have;
    const made: Folder = { id: makeId(), name, updatedAt: now };
    folders.set(name.toLowerCase(), settle('folders', undefined, made));
    return made;
  };

  const products = new Map(current.products.map((p) => [p.id, p]));
  const folderColumn = hasColumn(sheets, SHEETS.products, 'Folder');
  // No Country of origin column (a sheet from before 2026-11-11) keeps the origins there are.
  const originColumn = hasColumn(sheets, SHEETS.products, 'Country of origin');
  const lineOriginColumn = hasColumn(sheets, SHEETS.lines, 'Country of origin');
  for (const r of rowsOf(sheets, SHEETS.products)) {
    const id = idOf(r) || makeId();
    const old = products.get(id);
    const description = str(r('Description'));
    if (!description && !str(r('Code')) && !old) continue;
    // No Folder column (an older sheet) leaves an item where it is.
    const folderName = folderColumn ? str(r('Folder')) : undefined;
    const folderId = folderName === undefined ? old?.folderId : folderName ? folderFor(folderName).id : undefined;
    const next: Product = {
      ...old,
      id,
      code: str(r('Code')),
      description,
      unit: str(r('Unit')),
      // "Unit price" in a sheet from before 2026-11-03.
      unitPrice: toMinor(r('Catalogue price') ?? r('Unit price')) ?? 0,
      taxRate: toNumber(r('VAT rate %')),
      origin: originColumn ? optional(str(r('Country of origin'))) : old?.origin,
      folderId,
      updatedAt: now,
    };
    delete next.example;
    delete (next as { listPrice?: number }).listPrice;
    if (next.taxRate === undefined) delete next.taxRate;
    if (next.origin === undefined) delete next.origin;
    if (next.folderId === undefined) delete next.folderId;
    products.set(id, settle('products', old, next));
  }

  // Lines and payments, grouped by document ID — or number, for a document typed in with no ID.
  const byDocument = (name: string) => {
    const out = new Map<string, Row[]>();
    for (const r of rowsOf(sheets, name)) {
      const key = str(r('Document ID')) || `#${str(r('Document number'))}`;
      if (key === '#') continue;
      out.set(key, [...(out.get(key) ?? []), r]);
    }
    return out;
  };
  const linesByKey = byDocument(SHEETS.lines);
  const paymentsByKey = byDocument(SHEETS.payments);
  // No Payments sheet (a file from before 2027-01-02) keeps the payments there are.
  const paymentsSheet = hasColumn(sheets, SHEETS.payments, 'Amount');
  const today = new Date(now).toISOString().slice(0, 10);

  const documents = new Map(current.documents.map((d) => [d.id, d]));
  const docRows = rowsOf(sheets, SHEETS.documents);
  // No Tax name column (a sheet from before 2026-11-30) keeps the name a document has.
  const taxNameColumn = hasColumn(sheets, SHEETS.documents, 'Tax name');
  // Added 2026-12-21: a sheet without them keeps what the document had.
  const has = (header: string) => hasColumn(sheets, SHEETS.documents, header);
  const orderColumns = { ref: has('Your ref.'), vat: has('Client VAT no.'), endUser: has('For'), deliverTo: has('Deliver to'), deposit: has('Deposit %') };
  for (const r of docRows) {
    const givenId = idOf(r);
    const id = givenId || makeId();
    const old = documents.get(id);
    const number = str(r('Number'));
    if (!number && !old) continue;

    // Its company: the one it names, else the first of yours, else one made
    // from the "From" columns, so the document is never orphaned.
    let company = companies.get(str(r('Company ID')));
    if (!company) {
      company = [...companies.values()].find((c) => !c.example);
      if (!company) {
        const made: Company = {
          id: str(r('Company ID')) || makeId(),
          name: str(r('From: name')) || 'Your company',
          address: toBlock(r('From: address')),
          contact: { name: str(r('From: contact name')), phone: str(r('From: phone')), email: str(r('From: email')) },
          bank: toBlock(r('From: bank details')),
          footer: toLines(r('From: legal footer')),
          defaults: {
            language: oneOf(r('Language'), LANGUAGE_NAMES, 'en'),
            numberStyle: oneOf(r('Numbers look like'), NUMBER_STYLE_NAMES, 'en'),
            currency: oneOf(r('Currency'), CURRENCY_SIGNS, 'EUR'),
            taxMode: oneOf(r('Tax'), TAX_NAMES, 'export-exempt'),
            taxNote: str(r('Exemption wording')),
            taxRate: 20,
            paymentTerms: str(r('Payment terms')),
            notes: '',
            validityDays: 180,
            dueDays: 30,
          },
          numbering: defaultNumbering(oneOf(r('Language'), LANGUAGE_NAMES, 'en')),
          updatedAt: now,
        };
        company = settle('companies', undefined, made);
        companies.set(made.id, company);
        notes.push(tr('{name} was added from a document’s “From” details, because the spreadsheet had no company for it.', { name: made.name }));
      } else if (str(r('Company ID'))) {
        notes.push(tr('{number} named a company that is not here; it now comes from {company}.', { number: number || tr('A document'), company: company.name }));
      }
    }

    // First: how many decimals the amounts below have.
    const currency = oneOf(r('Currency'), CURRENCY_SIGNS, old?.currency ?? company.defaults.currency);
    // What the sheet leaves as it was is in the currency it was in.
    const kept = old && old.currency !== currency ? { ...old, ...amountsIn(old, currency) } : old;
    const lineRows = linesByKey.get(givenId) ?? linesByKey.get(`#${number}`) ?? [];
    const oldLines = new Map((old?.lines ?? []).map((l) => [l.id, l]));
    const docLines: DocLine[] = lineRows.length || !kept
      ? lineRows.map((lr) => {
          const lineId = str(lr('Line ID')) || makeId();
          const was = oldLines.get(lineId);
          const productId = optional(str(lr('Catalogue ID')));
          const line: DocLine = {
            id: lineId,
            productId,
            // Pictures are not in the sheet: keep the one here, or the catalogue item's.
            image: was?.image ?? (productId ? products.get(productId)?.image : undefined),
            code: str(lr('Code')),
            description: str(lr('Description')),
            quantity: toNumber(lr('Quantity')) ?? 1,
            unit: str(lr('Unit')),
            unitPrice: toMinor(lr('Unit price'), currency) ?? 0,
            discount: toDiscount(lr('Discount'), currency),
            taxRate: toNumber(lr('VAT rate %')),
            origin: lineOriginColumn ? optional(str(lr('Country of origin'))) : was?.origin,
          };
          // A sheet from before 2026-11-03: a list price above the price is that price less a discount.
          const list = toMinor(lr('List price'), currency);
          if (list !== undefined && list > line.unitPrice && !line.discount) Object.assign(line, { unitPrice: list, discount: { amount: list - line.unitPrice } });
          for (const k of ['productId', 'image', 'discount', 'taxRate', 'origin'] as const) if (line[k] === undefined) delete line[k];
          return line;
        })
      : kept.lines;

    const payments = !paymentsSheet
      ? kept?.payments
      : (paymentsByKey.get(givenId) ?? paymentsByKey.get(`#${number}`) ?? []).map((pr): Payment => {
          const on = toIsoDate(pr('Date'));
          const note = str(pr('How'));
          return { id: str(pr('Payment ID')) || makeId(), ...(on ? { date: on } : {}), amount: toMinor(pr('Amount'), currency) ?? 0, ...(note ? { note } : {}) };
        });

    const date = toIsoDate(r('Date')) ?? old?.date ?? today;
    const clientId = optional(str(r('Client ID')));
    const next: InvoiceDoc = {
      ...kept,
      id,
      kind: oneOf<BusinessDocKind>(r('Kind'), KIND_NAMES, old?.kind ?? 'quote'),
      status: oneOf<DocStatus>(r('Status'), STATUS_NAMES, old?.status ?? 'draft'),
      companyId: company.id,
      issuer: {
        name: str(r('From: name')) || company.name,
        // A document keeps the logo it was made with; a new one takes its company's.
        logo: old ? old.issuer.logo : company.logo,
        // Its colour too.
        accent: has('From: colour') ? toColour(r('From: colour'), old?.issuer.accent) : old ? old.issuer.accent : company.accent,
        address: r('From: address') !== undefined ? toBlock(r('From: address')) : company.address,
        contact: {
          name: str(r('From: contact name')),
          phone: str(r('From: phone')),
          email: str(r('From: email')),
        },
        bank: r('From: bank details') !== undefined ? toBlock(r('From: bank details')) : company.bank,
        footer: r('From: legal footer') !== undefined ? toLines(r('From: legal footer')) : company.footer,
        ...(old?.issuer.orgId ? { orgId: old.issuer.orgId } : {}),
      },
      clientId: clientId && clients.has(clientId) ? clientId : undefined,
      client: { name: str(r('Client name')), address: toBlock(r('Client address')), reference: str(r('Client reference')) },
      number: number || old!.number,
      date,
      validUntil: toIsoDate(r('Valid until')),
      dueDate: toIsoDate(r('Due')),
      paid: has('Paid on') ? toPaid(r('Paid on')) : old?.paid,
      payments: payments?.length ? payments : undefined,
      recurring: has('Repeats') ? toRecurring(oneOf<RepeatEvery | ''>(r('Repeats'), { '': '', ...REPEAT_NAMES }, ''), toIsoDate(r('Next copy')), date, today) : old?.recurring,
      subject: str(r('Subject')),
      reference: orderColumns.ref ? optional(str(r('Your ref.'))) : old?.reference,
      endUser: orderColumns.endUser ? optional(str(r('For'))) : old?.endUser,
      deliverTo: orderColumns.deliverTo ? (toBlock(r('Deliver to')).length ? toBlock(r('Deliver to')) : undefined) : old?.deliverTo,
      deposit: orderColumns.deposit ? (Number(r('Deposit %')) > 0 ? { percent: Number(r('Deposit %')) } : undefined) : old?.deposit,
      language: oneOf(r('Language'), LANGUAGE_NAMES, old?.language ?? company.defaults.language),
      numberStyle: oneOf(r('Numbers look like'), NUMBER_STYLE_NAMES, old?.numberStyle ?? company.defaults.numberStyle),
      currency,
      taxMode: oneOf(r('Tax'), TAX_NAMES, old?.taxMode ?? company.defaults.taxMode),
      taxNote: str(r('Exemption wording')),
      taxName: taxNameColumn ? optional(str(r('Tax name'))) : old?.taxName,
      lines: docLines,
      discount: toDiscount(r('Discount'), currency),
      notes: str(r('Notes')),
      paymentTerms: str(r('Payment terms')),
      signature: toYesNo(r('Signature box')),
      sourceId: optional(str(r('Made from (ID)'))),
      createdAt: old?.createdAt ?? now,
      updatedAt: now,
    };
    {
      const contact = { name: str(r('Client contact name')), role: str(r('Client contact role')), email: str(r('Client contact email')) };
      if (contact.name || contact.role || contact.email) next.client.contact = contact;
      const vat = orderColumns.vat ? optional(str(r('Client VAT no.'))) : old?.client.vatNumber;
      if (vat) next.client.vatNumber = vat;
    }
    if (next.kind === 'credit-note' && r('Credits invoice') !== undefined) {
      const of = str(r('Credits invoice'));
      const dated = toIsoDate(r('Credits invoice dated'));
      if (of) next.creditOf = { number: of, ...(dated ? { date: dated } : {}) };
      else delete next.creditOf;
    }
    delete next.example;
    for (const k of ['clientId', 'validUntil', 'dueDate', 'signature', 'sourceId', 'discount', 'taxName', 'reference', 'endUser', 'deliverTo', 'deposit', 'paid', 'payments', 'recurring'] as const) if (next[k] === undefined) delete next[k];
    if (next.issuer.logo === undefined) delete next.issuer.logo;
    if (next.issuer.accent === undefined) delete next.issuer.accent;
    documents.set(id, settle('documents', old, next));
  }
  if (!docRows.length && linesByKey.size) notes.push(tr('The Lines sheet was skipped: lines only come in with their document on the Documents sheet.'));

  return { write, added, updated, notes };
}
