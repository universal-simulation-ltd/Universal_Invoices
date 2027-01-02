// The app's stored records. The PDF model (`BusinessDoc`) lives in
// @unisim/doc; these are what sit in IndexedDB, and `toBusinessDoc` in
// `convert.ts` is the one bridge between the two.

import type {
  BusinessDiscount,
  BusinessDocKind as AnyBusinessDocKind,
  BusinessDocLanguage,
  CurrencyCode,
  NumberStyle,
  TaxMode,
} from '@unisim/doc';

import type { AddressParts } from './address';
import type { CompanyShareLink, SharedFrom } from './companyShare';
import type { LegalIds } from './legal';
import { msg } from '../i18n/tr';

export type { BusinessDocLanguage, CurrencyCode, NumberStyle, TaxMode };

/**
 * The six kinds this app makes. @unisim/doc 0.18 added a packing list for
 * Universal Exports; it is not one of Invoices' documents. The credit note
 * is this app's own: it is drawn as an invoice with other words (lib/pdf.ts).
 */
export type BusinessDocKind = Exclude<AnyBusinessDocKind, 'packing-list'> | 'credit-note';

/**
 * A percentage, or an amount in minor units — per unit on a line, off the
 * subtotal on a whole document (James, 2026-11-03: "remove list price,
 * instead catalogue price, and then later discount by item or for the whole
 * transaction"). Replaces the old struck-through list price: lib/legacy.ts
 * turns one into the other.
 */
export type Discount = BusinessDiscount;

/** A picture already converted to JPEG (white behind any transparency). */
export interface StoredImage {
  /** `data:image/jpeg;base64,…` */
  dataUrl: string;
  width: number;
  height: number;
}

export interface Numbering {
  /**
   * Tokens: {YEAR} {MONTH} {DAY} {N} {N:3} (zero-padded to 3), and {YEAR:2}
   * for the last two digits of the year. The short codes from before
   * 2026-11-30 — {YYYY} {YY} {MM} {DD} — still work (lib/numbering.ts).
   */
  pattern: string;
  /** The number the NEXT document of this kind gets. */
  next: number;
}

export interface CompanyDefaults {
  language: BusinessDocLanguage;
  numberStyle: NumberStyle;
  currency: CurrencyCode;
  taxMode: TaxMode;
  taxNote: string;
  /** Percent, for `standard`. */
  taxRate: number;
  /** What the tax is called: "GST" for India. Unset = VAT. */
  taxName?: string;
  paymentTerms: string;
  notes: string;
  /** Quotes, estimates and proformas: valid-until = date + this. */
  validityDays: number;
  /** Invoices: due date = date + this. */
  dueDays: number;
  /** Ticks Show units on new documents. Off by default (James, 2026-11-11). */
  showUnits?: boolean;
  /** Ticks Show the country of origin on new documents. */
  showOrigin?: boolean;
}

/** One line of bank details: "Sort code" | "12-34-56". */
export interface BankRow {
  label: string;
  value: string;
}

export interface BankAccount {
  id: string;
  /** What it is called in the list: "USD account", "Barclays". Not printed. */
  label: string;
  /** As printed — made from `rows` on save when there are rows. */
  lines: string[];
  /** Name | detail (lib/business.ts). Absent = `lines` as typed. */
  rows?: BankRow[];
}

/** A company you send documents from. You may have more than one. */
export interface Company {
  id: string;
  /**
   * The built-in example (lib/example.ts) — one of each kind at most, shown
   * with an Example chip and a dashed border, and deleted as soon as you make
   * a real one of the same kind (James, 2026-10-30).
   */
  example?: boolean;
  /**
   * The Universal ID company this one was brought in from (the hub's My
   * Company → Business details). LIVE while you are signed in to it: the
   * details the hub knows follow it (OrgSync.tsx); Duplicate makes a copy that
   * does not.
   */
  orgId?: string;
  /** The hub logo `logo` was made from — re-fetched only when the hub's changes. */
  orgLogoUrl?: string;
  name: string;
  /**
   * A short or trading name, printed after the name at the top of the
   * sender's column: "Universal Simulation Ltd (UNI·SIM)" (James, 2026-12-21).
   * From the hub when its company has a legal name besides its name.
   */
  shortName?: string;
  logo?: StoredImage;
  address: string[];
  contact: { name: string; phone: string; email: string };
  /** The main bank account, one line each — from the hub when the company is synced. */
  bank: string[];
  /**
   * More accounts to choose from on a document (James, 2026-11-03: "let the
   * user select between multiple banks"): a EUR and a USD account, say.
   */
  moreBanks?: BankAccount[];
  footer: string[];
  /**
   * One colour for its documents' title, table headings and total due, as
   * `#rrggbb` (@unisim/doc 0.27.0). Unset = black, as every document was before.
   */
  accent?: string;
  // ── Business details (2026-11-30; lib/business.ts). The printed `address`,
  // `bank` and `footer` above are MADE from these on save, so everything that
  // prints or compares those lines is unchanged. Each is optional: a company
  // saved before has none, and its lines are split into them when its form
  // opens (and only saved if you save).
  /** The address's country, ISO alpha-2 ("GB"). */
  country?: string;
  /** The address line by line, laid out for `country` (lib/address.ts). */
  addressParts?: AddressParts;
  /** Where the company is registered, ISO alpha-2. Sets the number labels, the footer and the tax wording. */
  registeredCountry?: string;
  /** Registration, VAT, EORI and the country's other numbers (lib/legal.ts). */
  legalIds?: LegalIds;
  /** The main account as Name | detail rows. */
  bankRows?: BankRow[];
  /** The legal footer is made from the details (lib/legal.ts `autoFooter`); unset = `footer` as typed. */
  footerAuto?: boolean;
  defaults: CompanyDefaults;
  numbering: Record<BusinessDocKind, Numbering>;
  /**
   * Its link, when you have shared it (lib/companyShare.ts): the row and the
   * secret, kept here so each of your devices keeps the link current.
   */
  shareLink?: CompanyShareLink;
  /**
   * Added from someone else's link: its details follow theirs while the link
   * lasts; documents made from it stay with you.
   */
  sharedFrom?: SharedFrom;
  updatedAt: number;
}

export interface Client {
  id: string;
  /**
   * The built-in example (lib/example.ts) — one of each kind at most, shown
   * with an Example chip and a dashed border, and deleted as soon as you make
   * a real one of the same kind (James, 2026-10-30).
   */
  example?: boolean;
  name: string;
  address: string[];
  /** Their number in your books ("No. client"). */
  reference: string;
  /** The person documents are for — printed "Attn: name, role" under the address (James, 2026-11-03). */
  contact?: { name: string; role: string };
  /** The contact's email, printed under it. */
  email: string;
  /** Their VAT number, printed "VAT no." under their address (2026-12-21). */
  vatNumber?: string;
  /**
   * Where they are, ISO alpha-2 ("GB"). Unset = read from the address's last
   * line. Picks a new document's tax (lib/business.ts taxForClient).
   */
  country?: string;
  updatedAt: number;
}

export interface Product {
  id: string;
  /**
   * The built-in example (lib/example.ts) — one of each kind at most, shown
   * with an Example chip and a dashed border, and deleted as soon as you make
   * a real one of the same kind (James, 2026-10-30).
   */
  example?: boolean;
  code: string;
  description: string;
  unit: string;
  /** The catalogue price, minor units. Discounts are given on documents. */
  unitPrice: number;
  taxRate?: number;
  /**
   * Where it was made ("France", "China"), for customs (James, 2026-11-11:
   * "add origin of product to the catalogue and give option to add it on to
   * the documents"). Copied onto a line with the item; printed only on a
   * document that ticks Show the country of origin.
   */
  origin?: string;
  image?: StoredImage;
  /** The catalogue folder it sits in (lib/arrange.ts); unknown or gone = the top level. */
  folderId?: string;
  /**
   * The companies it is sold by (lib/soldBy.ts). None = all your companies:
   * offered on every company's documents, but sent by no company's link.
   */
  companyIds?: string[];
  /** Its place in its folder or at the top level, dragged into place. None yet = after the placed ones, by code. */
  order?: number;
  updatedAt: number;
}

/**
 * A folder in the catalogue (James, 2026-10-31: "allow click and drag to
 * reorganise catalogue, have option to create a folder and drag items in").
 * One level: folders hold products, not folders. Deleting one moves its
 * products back out — it never deletes them.
 */
export interface Folder {
  id: string;
  name: string;
  /** Its place among the top level's folders and loose products. */
  order?: number;
  updatedAt: number;
}

export interface DocLine {
  id: string;
  /** The catalogue item it came from, if any — a hint, never re-read. */
  productId?: string;
  image?: StoredImage;
  code: string;
  description: string;
  quantity: number;
  unit: string;
  /** The catalogue price, before this line's discount. Minor units. */
  unitPrice: number;
  /** Off each unit: the PDF prints the catalogue price struck through above the discounted one. */
  discount?: Discount;
  taxRate?: number;
  /** Country of origin, from the catalogue item or typed. Printed under the description when the document shows origins. */
  origin?: string;
}

/** One payment received: minor units, the day it came in, and a word on how ("Bank transfer"). */
export interface Payment {
  id: string;
  date?: string;
  amount: number;
  note?: string;
}

export type RepeatEvery = 'week' | 'month' | 'quarter' | 'year';

/** A document's copy of the client's contact person. */
export interface ClientContact {
  name: string;
  role: string;
  email: string;
}

/** A file kept with a document: an imported PDF, or a step done elsewhere. */
export interface Attachment {
  name: string;
  /** MIME type. */
  type: string;
  /** Bytes, for the size shown beside it. */
  size: number;
  /** `data:…;base64,…` */
  dataUrl: string;
}

/**
 * A step of a document's journey done outside the app (James, 2026-11-03: "if
 * I have done them elsewhere I can upload, generate in platform or just
 * manually tick / mark not needed").
 */
export type JourneyMark =
  | { state: 'uploaded'; file: Attachment; at: number }
  | { state: 'done'; at: number }
  | { state: 'skipped'; at: number };

export type DocStatus = 'draft' | 'sent' | 'accepted' | 'declined' | 'paid' | 'cancelled';

/**
 * What a document between mainland France and an overseas department sells,
 * which decides its VAT (lib/overseas.ts). `checked` = the question was put
 * away and the tax was set by hand.
 */
export type TaxSupply = 'goods' | 'service-business' | 'service-consumer' | 'checked';

/**
 * A document. The issuer and the client are SNAPSHOTS, taken when the
 * document is created: a quote you sent in July must not change because you
 * moved office in October. "Refresh from company/client" re-takes them on
 * purpose.
 */
export interface InvoiceDoc {
  id: string;
  /**
   * The built-in example (lib/example.ts) — one of each kind at most, shown
   * with an Example chip and a dashed border, and deleted as soon as you make
   * a real one of the same kind (James, 2026-10-30).
   */
  example?: boolean;
  kind: BusinessDocKind;
  status: DocStatus;
  companyId: string;
  issuer: Omit<Company, 'id' | 'defaults' | 'numbering' | 'updatedAt'>;
  clientId?: string;
  client: { name: string; address: string[]; reference: string; contact?: ClientContact; vatNumber?: string };
  number: string;
  date: string;
  validUntil?: string;
  dueDate?: string;
  subject: string;
  /**
   * The client's own reference for it, usually their purchase order number:
   * printed "Your ref." under the date, and carried on to the invoice
   * (James, 2026-12-21, after two proformas made from a dealer's POs).
   */
  reference?: string;
  /** Credit notes: the invoice it takes back, all or part. Printed "Credits invoice:" under the date. */
  creditOf?: { number: string; date?: string };
  /** Who it is for when that is not the client (a dealer ordering for a university): printed "For:". */
  endUser?: string;
  /** Where it goes when that is not the client's address: printed under "Deliver to:". */
  deliverTo?: string[];
  /** A part paid up front: "Deposit due now (50%)" and "Balance" under the total. Priced kinds only. */
  deposit?: { percent: number };
  /**
   * Paid in full (James, 2026-12-21: "add a paid mark"): a PAID stamp on the
   * PDF, and "Paid on" and "Balance due" under the total (@unisim/doc
   * 0.25.0). Invoices and proformas. `status` is 'paid' while it is set.
   */
  paid?: { date?: string };
  /**
   * Money that has come in so far, when it is not all of it: each prints as a
   * "Paid on" row under the total, then "Balance due" (@unisim/doc 0.27.0).
   * Invoices and proformas. Kept when the last one settles it and `paid` is set.
   */
  payments?: Payment[];
  /** When it was last sent to the client from here (lib/send.ts). Not printed. */
  sentAt?: number;
  /** When each reminder went, oldest first (lib/send.ts). Not printed. */
  reminders?: number[];
  /**
   * An invoice made again on a rhythm (lib/recurring.ts): `next` is the date
   * of the next copy. Nothing runs by itself: the app says when one is due.
   */
  recurring?: { every: RepeatEvery; next: string };
  language: BusinessDocLanguage;
  numberStyle: NumberStyle;
  currency: CurrencyCode;
  taxMode: TaxMode;
  taxNote: string;
  /** The answer to the overseas VAT question, when there was one. Not printed. */
  taxSupply?: TaxSupply;
  /** What the tax is called on the totals: "GST 18%" (@unisim/doc 0.20.0). Unset = VAT. */
  taxName?: string;
  lines: DocLine[];
  /** Off the whole document, after the lines' own discounts and before tax. */
  discount?: Discount;
  notes: string;
  /**
   * `notes` is written with basic formatting — **bold**, *italic*,
   * __underline__ (@unisim/doc 0.21.0's notes markup). Set by the notes editor
   * once they are edited there; notes from before print exactly as typed.
   */
  notesMarkup?: true;
  paymentTerms: string;
  /** Undefined = the kind's default (on for quotes, estimates, delivery notes). */
  signature?: boolean;
  /**
   * Print each line's unit ("3 days") under its price. Off unless ticked
   * (James, 2026-11-11: "by default have the unit label empty on the
   * documents unless the user specifies it to be shown"); the lines keep
   * their units either way.
   */
  showUnits?: boolean;
  /** Print each line's country of origin under its description. Off unless ticked. */
  showOrigin?: boolean;
  /** The draft link it came from (lib/draft.ts), so the same link is not added twice. */
  draftId?: string;
  /** The document this one was made from ("Convert to invoice"). */
  sourceId?: string;
  /**
   * The journey's steps that have no document here — uploaded, done
   * elsewhere, or not needed (lib/journey.ts). Kept on the journey's FIRST
   * document only; deleting it hands them to the next one.
   */
  journey?: Partial<Record<BusinessDocKind, JourneyMark>>;
  /**
   * Read from a PDF ("Import PDF"): the file as it came, and the total it
   * printed. Until you tick that the amounts match (`checked`), making
   * another document from it asks first (James, 2026-11-03: "the user will
   * need to verify amount etc").
   */
  imported?: { file: Attachment; statedTotal?: number; checked: boolean };
  /**
   * The copy signed in Universal Signatures (James, 2026-11-03). While
   * `fingerprint` still matches the document (lib/convert.ts
   * `pdfFingerprint`) the preview, Download and Share use it; after an edit
   * it is kept but said to be of an earlier version.
   */
  signed?: { file: Attachment; fingerprint: string; at: number; verifyUrl?: string; /** Who signed, when it was taken on the phone (src/native/signing.ts). */ by?: string };
  /**
   * Sent to the client to sign through Universal Signatures, from the phone
   * app (src/native/signRequest.ts). `state` is what the server last said.
   */
  signRequest?: { id: string; certId?: string; to: string; at: number; state: 'pending' | 'signed' | 'declined' };
  /**
   * Earlier versions to go back to, oldest first (lib/versions.ts; James,
   * 2026-11-10: "save snapshots … rewind to before my changes"). Taken on
   * Download, Share and Sign, before a currency conversion or a restore, and
   * by hand. Kept on the document, so backups and the online copy carry them.
   */
  versions?: DocVersion[];
  /** The pictures the versions' lines show, each kept once however many versions use it. */
  versionImages?: Record<string, StoredImage>;
  createdAt: number;
  updatedAt: number;
}

/** The tax's name as the screens say it: "GST", or VAT when the document does not name one. */
export const taxNameOf = (doc: { taxName?: string }) => doc.taxName?.trim() || msg('VAT');

/** The currencies a document can be in, for every picker. INR prints as the code: the PDF has no rupee sign. */
export const CURRENCY_CHOICES: { code: CurrencyCode; name: string }[] = [
  { code: 'EUR', name: msg('Euro (€)') },
  { code: 'GBP', name: msg('Pound sterling (£)') },
  { code: 'USD', name: msg('US dollar ($)') },
  { code: 'INR', name: msg('Indian rupee (INR)') },
  { code: 'CHF', name: msg('Swiss franc (CHF)') },
  { code: 'CAD', name: msg('Canadian dollar (CA$)') },
  { code: 'AUD', name: msg('Australian dollar (A$)') },
  { code: 'NZD', name: msg('New Zealand dollar (NZ$)') },
  { code: 'SEK', name: msg('Swedish krona (SEK)') },
  { code: 'NOK', name: msg('Norwegian krone (NOK)') },
  { code: 'DKK', name: msg('Danish krone (DKK)') },
  { code: 'PLN', name: msg('Polish zloty (PLN)') },
  { code: 'CZK', name: msg('Czech koruna (CZK)') },
  { code: 'TRY', name: msg('Turkish lira (TRY)') },
  { code: 'AED', name: msg('UAE dirham (AED)') },
  { code: 'SGD', name: msg('Singapore dollar (S$)') },
  { code: 'HKD', name: msg('Hong Kong dollar (HK$)') },
  { code: 'ZAR', name: msg('South African rand (ZAR)') },
  { code: 'MXN', name: msg('Mexican peso (MX$)') },
  { code: 'BRL', name: msg('Brazilian real (R$)') },
  // No decimals: amounts in yen are whole yen, not hundredths (lib/money.ts).
  { code: 'JPY', name: msg('Japanese yen (¥)') },
];

/**
 * The languages a document prints in, under their own names. Not Turkish: the
 * PDF's built-in font cannot spell it. Legal wording the app writes (the tax
 * note, the automatic footer) follows the language, in the standard phrases in
 * lib/legal.ts; a French company's tax note is always the French one.
 */
export const DOC_LANGUAGES: { code: BusinessDocLanguage; name: string }[] = [
  { code: 'en', name: 'English' },
  { code: 'fr', name: 'Français' },
  { code: 'es', name: 'Español' },
  { code: 'it', name: 'Italiano' },
  { code: 'de', name: 'Deutsch' },
  { code: 'pt', name: 'Português' },
];
export const isDocLanguage = (v: unknown): v is BusinessDocLanguage => DOC_LANGUAGES.some((l) => l.code === v);

export type VersionReason = 'download' | 'share' | 'sign' | 'manual' | 'convert' | 'restore';

/** A line as a version keeps it: its picture by reference into `versionImages`. */
export type VersionLine = Omit<DocLine, 'image'> & { imageRef?: string };

/** What a version restores: everything the editor's form edits. */
export type VersionData = Omit<Pick<InvoiceDoc, VersionedField>, 'lines'> & { lines: VersionLine[] };

export const VERSIONED_FIELDS = [
  'issuer', 'number', 'date', 'validUntil', 'dueDate', 'subject', 'clientId', 'client',
  'lines', 'discount', 'paymentTerms', 'notes', 'taxMode', 'currency', 'taxNote', 'language', 'numberStyle', 'signature',
  'showUnits', 'showOrigin', 'taxName', 'notesMarkup', 'reference', 'endUser', 'deliverTo', 'deposit', 'paid', 'taxSupply', 'creditOf', 'payments',
] as const satisfies readonly (keyof InvoiceDoc)[];
export type VersionedField = (typeof VERSIONED_FIELDS)[number];

export interface DocVersion {
  id: string;
  at: number;
  reason: VersionReason;
  /** Typed when saved by hand ("Before the USD change"). */
  name?: string;
  /** `pdfFingerprint` of the document as it was: an unchanged document is not saved twice. */
  fingerprint: string;
  /** For the list: the total and currency it had. */
  total: number;
  currency: CurrencyCode;
  data: VersionData;
}

/**
 * The steps of the journey: a rough estimate, then the firm quote, then
 * proforma, invoice and delivery note (James, 2026-11-03: "put estimate
 * before quote"). A credit note is not a step: most projects never need one.
 */
export const JOURNEY_KINDS: BusinessDocKind[] = ['estimate', 'quote', 'proforma', 'invoice', 'delivery-note'];

/** Every kind, in the order of every list of them. */
export const KIND_ORDER: BusinessDocKind[] = ['estimate', 'quote', 'proforma', 'invoice', 'credit-note', 'delivery-note'];

/** UI names — the app's own language is English; the PDF's is per document. */
export const KIND_NAMES: Record<BusinessDocKind, string> = {
  quote: msg('Quote'),
  estimate: msg('Estimate'),
  proforma: msg('Proforma'),
  invoice: msg('Invoice'),
  'credit-note': msg('Credit note'),
  'delivery-note': msg('Delivery note'),
};

/** The plural, for the Documents sidebar ("Proformas", "Delivery notes"). */
export const kindPlural = (kind: BusinessDocKind) => KIND_PLURALS[kind];
const KIND_PLURALS: Record<BusinessDocKind, string> = {
  quote: msg('Quotes'),
  estimate: msg('Estimates'),
  proforma: msg('Proformas'),
  invoice: msg('Invoices'),
  'credit-note': msg('Credit notes'),
  'delivery-note': msg('Delivery notes'),
};

/**
 * One line on what each kind is for, under its name in the New document menu
 * — few people know an estimate from a proforma.
 */
export const KIND_HINTS: Record<BusinessDocKind, string> = {
  quote: msg('A fixed price you are offering. Once accepted, it becomes the invoice.'),
  estimate: msg('A rough price that may change once the work is done.'),
  proforma: msg('An invoice in advance, to be paid before you deliver.'),
  invoice: msg('A request for payment for work done or goods sent.'),
  'credit-note': msg('Takes back all or part of an invoice you have already sent.'),
  'delivery-note': msg('What was delivered, without prices, for the customer to sign.'),
};

export const STATUS_NAMES: Record<DocStatus, string> = {
  draft: 'Draft',
  sent: 'Sent',
  accepted: 'Accepted',
  declined: 'Declined',
  paid: 'Paid',
  cancelled: 'Cancelled',
};
