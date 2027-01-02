// Factur-X: the invoice as data. An invoice or credit note turned into the
// Cross Industry Invoice XML (UN/CEFACT CII D16B, `rsm:CrossIndustryInvoice`)
// that Factur-X and ZUGFeRD 2.x carry inside the PDF, in the EN 16931
// (COMFORT) profile. French firms have to issue invoices to each other in a
// format like this one, through an approved platform: larger ones from
// 1 September 2026, small ones from 1 September 2027 (lib/france.ts).
//
// This file is the data format only. It draws no button, puts nothing in the
// PDF and sends nothing anywhere: lib/facturxFile.ts makes the files to
// download, and docs/facturx.md says what comes next.
// Pure: no DOM, no network, and the same totals as the printed PDF
// (`computeTotals` from @unisim/doc), so the two cannot disagree.
//
// The model has no delivery date and no "goods or services" answer outside
// France's overseas rules, so some VAT categories are a judgement from the
// tax mode, the tax note and where the two parties are. `facturXVat` is that
// judgement in one place, and `options.category` overrides it.

import { computeTotals, currencyDecimals, depositDue, notesPlainText, unitNet as unitNetOf } from '@unisim/doc';

import { splitAddress, type AddressParts } from './address';
import { clientCountry, clientPlace, companyPlace } from './business';
import { EU, countryFromText } from './countries';
import { blockLines } from './lines';
import { unitOf } from './units';
import type { CurrencyCode, InvoiceDoc } from './types';

/** The profile this file writes. */
export const FACTURX_PROFILE = 'EN 16931';
/** BT-24, the specification identifier of the EN 16931 (COMFORT) profile. */
export const FACTURX_GUIDELINE = 'urn:cen.eu:en16931:2017';
/** The name the file must have once it is attached to the PDF. */
export const FACTURX_FILE_NAME = 'factur-x.xml';

const NS = {
  rsm: 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100',
  qdt: 'urn:un:unece:uncefact:data:standard:QualifiedDataType:100',
  ram: 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100',
  udt: 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100',
};

/**
 * The VAT category codes of EN 16931 (UNTDID 5305) this file can write:
 *   S standard rate, Z zero rated, E exempt, AE reverse charge,
 *   G export outside the EU, O outside the scope of VAT.
 * K (goods to another EU country) is not written: it needs a delivery date
 * and a delivery country (BR-IC-11, BR-IC-12), and the model has no date.
 */
export type FacturXCategory = 'S' | 'Z' | 'E' | 'AE' | 'G' | 'O';

export interface FacturXIssue {
  /** A stable name for the UI to translate from, e.g. `seller-country`. */
  code: string;
  /** The EN 16931 rule it comes from, when there is one: "BR-09". */
  rule?: string;
  /** Plain English. */
  message: string;
  /** What the message names (a line number, the name of a tax), for a screen that says it in another language. */
  vars?: Record<string, string | number>;
}

export interface FacturXOptions {
  /** The VAT category of a document with no VAT (not `standard`), in place of the one worked out. */
  category?: Exclude<FacturXCategory, 'S' | 'Z'>;
}

export interface FacturXResult {
  /** The XML, or null when `problems` is not empty. */
  xml: string | null;
  profile: typeof FACTURX_PROFILE;
  guideline: typeof FACTURX_GUIDELINE;
  /** What stops a valid file being made. Each is something to fill in or change on the document. */
  problems: FacturXIssue[];
  /** What was left out or guessed. The file is still valid. */
  warnings: FacturXIssue[];
}

// ── Numbers, dates, text ─────────────────────────────────────────────────────

/** Minor units as a decimal with the currency's places: 123456 is "1234.56", and "123456" in yen. */
export function facturXAmount(minor: number, currency?: CurrencyCode): string {
  const v = Math.round(minor);
  if (currencyDecimals(currency) === 0) return String(v);
  const abs = Math.abs(v);
  return `${v < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** A number with up to `max` places and at least `min`: 2.5 is "2.5", 20 is "20.00" with min 2. */
function decimal(value: number, min: number, max: number): string {
  const fixed = (Math.round(value * 10 ** max) / 10 ** max).toFixed(max);
  const [whole, frac = ''] = fixed.split('.');
  const kept = frac.replace(/0+$/, '').padEnd(min, '0');
  return kept ? `${whole}.${kept}` : whole;
}

const isoDate = (s: string | undefined): s is string => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
/** ISO `YYYY-MM-DD` as format 102, `YYYYMMDD`. */
const date102 = (iso: string) => iso.replace(/-/g, '');

/** Text safe to put in XML: the five entities, and no character XML 1.0 forbids. */
function esc(text: string): string {
  return text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

type Attrs = Record<string, string>;
/** An element with text in it. Nothing at all when the text is empty. */
function leaf(name: string, text: string | undefined, attrs: Attrs = {}): string {
  const t = text?.trim();
  if (!t) return '';
  const a = Object.entries(attrs).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
  return `<${name}${a}>${esc(t)}</${name}>`;
}
/** An element around other elements. Nothing at all when it would be empty, unless `keep`. */
function node(name: string, children: (string | undefined | false)[], keep = false): string {
  const inner = children.filter(Boolean).join('');
  if (!inner) return keep ? `<${name}/>` : '';
  return `<${name}>${inner}</${name}>`;
}
const dateTime = (name: string, iso: string) => node(name, [leaf('udt:DateTimeString', date102(iso), { format: '102' })]);

// ── Units ────────────────────────────────────────────────────────────────────

/**
 * The app's units as UN/ECE Recommendation 20 codes. C62 is "one": a unit of
 * count with no better code, and what anything typed by hand becomes.
 */
const UNIT_CODES: Record<string, string> = {
  unit: 'C62',
  item: 'H87',
  set: 'SET',
  licence: 'C62',
  seat: 'C62',
  package: 'LS',
  session: 'C62',
  person: 'IE',
  hour: 'HUR',
  'half day': 'C62',
  day: 'DAY',
  week: 'WEE',
  month: 'MON',
  year: 'ANN',
};

/** The Recommendation 20 code of a line's unit, as written on the line. */
export function facturXUnitCode(written: string): string {
  const unit = unitOf(written);
  return (unit && UNIT_CODES[unit.key]) || 'C62';
}

// ── VAT ──────────────────────────────────────────────────────────────────────

export interface FacturXVat {
  category: Exclude<FacturXCategory, 'S' | 'Z'>;
  /** BT-121, from the VATEX code list. */
  reasonCode?: string;
  /** BT-120: the wording printed under the totals, else a plain default. */
  reason: string;
}

const REASON_CODES: Partial<Record<FacturXVat['category'], string>> = {
  AE: 'VATEX-EU-AE',
  G: 'VATEX-EU-G',
  O: 'VATEX-EU-O',
};
const DEFAULT_REASONS: Record<FacturXVat['category'], { en: string; fr: string }> = {
  E: { en: 'Exempt from VAT', fr: 'Exonération de TVA' },
  AE: { en: 'Reverse charge', fr: 'Autoliquidation' },
  G: { en: 'Export outside the EU', fr: 'Exportation hors UE' },
  O: { en: 'Not subject to VAT', fr: 'TVA non applicable' },
};

type VatDoc = Pick<InvoiceDoc, 'taxMode' | 'taxNote' | 'taxSupply' | 'issuer' | 'client' | 'language'>;

/**
 * The VAT category of a document that charges no VAT, from the app's own tax
 * settings. Undefined for `standard`, where each line has a rate.
 *
 *   Reverse charge                                  AE
 *   No VAT, and the note cites art. 293 B (the
 *     French small business scheme)                 E, VATEX-FR-FRANCHISE
 *   No VAT, and VAT does not apply at all: the
 *     note says so, the seller is in French Guiana
 *     or Mayotte, or it is a service answered as
 *     taxed nowhere (lib/overseas.ts)               O
 *   No VAT, and the note names an export, or the
 *     buyer is outside the seller's VAT area        G
 *   No VAT, and nothing says why                    E, with the note as the reason
 */
export function facturXVat(doc: VatDoc, options: FacturXOptions = {}): FacturXVat | undefined {
  if (doc.taxMode === 'standard') return undefined;
  const note = doc.taxNote.trim();
  const make = (category: FacturXVat['category'], reasonCode = REASON_CODES[category]): FacturXVat => ({
    category,
    ...(reasonCode ? { reasonCode } : {}),
    reason: note || DEFAULT_REASONS[category][doc.language === 'fr' ? 'fr' : 'en'],
  });
  // The small business scheme is its own code whatever the category asked for says about E.
  const franchise = /293\s*B/i.test(note);
  if (options.category) return make(options.category, options.category === 'E' && franchise ? 'VATEX-FR-FRANCHISE' : undefined);
  if (doc.taxMode === 'reverse-charge') return make('AE');
  if (franchise) return make('E', 'VATEX-FR-FRANCHISE');

  const ours = companyPlace(doc.issuer);
  const theirs = clientPlace({ address: doc.client.address }, ours);
  const notApplicable = /non applicable|not applicable|not subject|outside the scope|hors champ|art\.?\s*259|294,\s*1\b/i.test(note);
  if (notApplicable || ours === 'GF' || ours === 'YT' || doc.taxSupply === 'service-business') return make('O');
  const saysExport = /export|esport|ausfuhr|art\.?\s*262|art\.?\s*146/i.test(note);
  const abroad = !!ours && !!theirs && ours !== theirs && !(EU.has(ours) && EU.has(theirs));
  if (saysExport || abroad) return make('G');
  return make('E');
}

// ── Parties ──────────────────────────────────────────────────────────────────

const compact = (s: string | undefined) => (s ?? '').replace(/[\s.\-_/]/g, '').toUpperCase();
/** A VAT number as EN 16931 wants it (BR-CO-09): no spaces, starting with the country's two letters. */
const vatId = (s: string | undefined): string | undefined => {
  const v = compact(s).replace(/^(?:TVA|VAT|VATNO|NO)?:?/, '');
  return /^[A-Z]{2}[A-Z0-9+*]{2,15}$/.test(v) ? v : undefined;
};

function address(parts: AddressParts, country: string): string {
  // Two lines of the same address beyond the first two are joined in line 2 by splitAddress.
  return node('ram:PostalTradeAddress', [
    leaf('ram:PostcodeCode', parts.postcode),
    leaf('ram:LineOne', parts.line1),
    leaf('ram:LineTwo', parts.line2),
    leaf('ram:CityName', parts.town),
    leaf('ram:CountryID', country),
    leaf('ram:CountrySubDivisionName', parts.county ?? parts.state),
  ]);
}

/** An IBAN with a correct check: ISO 13616's mod 97. */
function validIban(iban: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rem = 0;
  for (const ch of moved) {
    const n = ch >= 'A' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of n) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1;
}

/** The account to pay into, when the bank lines hold an IBAN: "IBAN : FR76 …", "BIC: CMCIFRPP". */
function bankAccount(lines: string[]): { iban: string; bic?: string; name?: string } | undefined {
  let iban: string | undefined;
  let bic: string | undefined;
  let name: string | undefined;
  for (const line of blockLines(lines)) {
    const m = /^([^:]{1,40}?)\s*:\s*(.+)$/.exec(line);
    const label = m ? m[1].trim() : '';
    const value = (m ? m[2] : line).trim();
    const packed = compact(value);
    if (!iban && validIban(packed)) iban = packed;
    else if (!bic && /bic|swift/i.test(label) && /^[A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/.test(packed)) bic = packed;
    else if (!name && /account name|titulaire|nom du compte|bénéficiaire|beneficiary/i.test(label)) name = value;
  }
  return iban ? { iban, bic, name } : undefined;
}

// ── The document ─────────────────────────────────────────────────────────────

const TYPE_CODES = { invoice: '380', 'credit-note': '381' } as const;

/**
 * An invoice or credit note as Factur-X XML, in the EN 16931 profile.
 *
 * `xml` is null when the document cannot make a valid file: `problems` says
 * what is missing (a country, a VAT number, a description). `warnings` lists
 * what was left out of a file that is still valid.
 */
export function toFacturX(doc: InvoiceDoc, options: FacturXOptions = {}): FacturXResult {
  const amount = (minor: number) => facturXAmount(minor, doc.currency);
  const problems: FacturXIssue[] = [];
  const warnings: FacturXIssue[] = [];
  type Vars = Record<string, string | number>;
  const problem = (code: string, message: string, rule?: string, vars?: Vars) => problems.push({ code, message, ...(rule ? { rule } : {}), ...(vars ? { vars } : {}) });
  const warn = (code: string, message: string, vars?: Vars) => warnings.push({ code, message, ...(vars ? { vars } : {}) });
  const done = (xml: string | null): FacturXResult => ({ xml: problems.length ? null : xml, profile: FACTURX_PROFILE, guideline: FACTURX_GUIDELINE, problems, warnings });

  if (doc.kind !== 'invoice' && doc.kind !== 'credit-note') {
    problem('kind', 'Only an invoice or a credit note can be an e-invoice.');
    return done(null);
  }
  const credit = doc.kind === 'credit-note';
  const fr = doc.language === 'fr';
  const { issuer, client } = doc;

  if (!doc.number.trim()) problem('number', 'The document has no number.', 'BR-02');
  if (!isoDate(doc.date)) problem('date', 'The document has no date.', 'BR-03');

  // ── Totals: the PDF's own, so the XML and the page agree. ──
  const totals = computeTotals(doc);
  const standard = doc.taxMode === 'standard';
  const vat = facturXVat(doc, options);
  if (standard && doc.taxName?.trim() && !/^(vat|tva)$/i.test(doc.taxName.trim())) {
    warn('tax-name', `The tax is called ${doc.taxName.trim()} on the document. An e-invoice can only call it VAT.`, { name: doc.taxName.trim() });
  }

  type Group = { category: FacturXCategory; rate: number; lines: number; base: number; tax: number };
  const categoryOf = (rate: number): FacturXCategory => (vat ? vat.category : rate > 0 ? 'S' : 'Z');
  const rateOf = (rate: number | undefined) => (standard ? (rate ?? 0) : 0);

  // ── Lines ──
  const lineXml: string[] = [];
  const groups = new Map<number, Group>();
  let lineNo = 0;
  doc.lines.forEach((line, i) => {
    const net = totals.lines[i];
    const [first = '', ...rest] = line.description.split('\n').map((l) => l.trim()).filter(Boolean);
    const code = line.code.trim();
    // A row nobody filled in is not a line of the invoice.
    if (!first && !code && net === 0) return;
    lineNo++;
    const name = first || code;
    if (!name) problem('line-name', `Line ${lineNo} has no description.`, 'BR-25', { n: lineNo });

    // BR-27, BR-28: a price is never negative, so a negative one puts its sign on the quantity.
    const flip = line.unitPrice < 0 ? -1 : 1;
    const gross = Math.abs(line.unitPrice);
    const unitNet = Math.abs(unitNetOf(line));
    const off = gross - unitNet;
    const rate = rateOf(line.taxRate);
    if (rate < 0) problem('line-rate', `Line ${lineNo} has a negative tax rate.`, undefined, { n: lineNo });
    const category = categoryOf(rate);
    const group = groups.get(rate) ?? { category, rate, lines: 0, base: 0, tax: 0 };
    group.lines += net;
    groups.set(rate, group);
    const unitCode = facturXUnitCode(line.unit);
    const origin = line.origin?.trim() ? countryFromText(line.origin) : undefined;

    lineXml.push(
      node('ram:IncludedSupplyChainTradeLineItem', [
        node('ram:AssociatedDocumentLineDocument', [leaf('ram:LineID', String(lineNo))]),
        node('ram:SpecifiedTradeProduct', [
          leaf('ram:SellerAssignedID', code),
          leaf('ram:Name', name),
          leaf('ram:Description', first ? rest.join('\n') : ''),
          origin && node('ram:OriginTradeCountry', [leaf('ram:ID', origin)]),
        ]),
        node('ram:SpecifiedLineTradeAgreement', [
          off > 0 &&
            node('ram:GrossPriceProductTradePrice', [
              leaf('ram:ChargeAmount', amount(gross)),
              node('ram:AppliedTradeAllowanceCharge', [
                node('ram:ChargeIndicator', [leaf('udt:Indicator', 'false')]),
                leaf('ram:ActualAmount', amount(off)),
              ]),
            ]),
          node('ram:NetPriceProductTradePrice', [leaf('ram:ChargeAmount', amount(unitNet))]),
        ]),
        node('ram:SpecifiedLineTradeDelivery', [leaf('ram:BilledQuantity', decimal(line.quantity * flip, 0, 4), { unitCode })]),
        node('ram:SpecifiedLineTradeSettlement', [
          node('ram:ApplicableTradeTax', [
            leaf('ram:TypeCode', 'VAT'),
            leaf('ram:CategoryCode', category),
            leaf('ram:RateApplicablePercent', decimal(rate, 2, 4)),
          ]),
          node('ram:SpecifiedTradeSettlementLineMonetarySummation', [leaf('ram:LineTotalAmount', amount(net))]),
        ]),
      ]),
    );
  });
  if (!lineNo) problem('lines', 'The document has no lines.', 'BR-16');

  // ── The VAT breakdown: one row per rate, its base after the document's discount. ──
  if (standard) {
    for (const t of totals.taxes) {
      const g = groups.get(t.rate);
      if (g) Object.assign(g, { base: t.base, tax: t.tax });
    }
  } else {
    const g = groups.get(0);
    if (g) g.base = totals.net;
  }
  const breakdown = [...groups.values()].sort((a, b) => a.rate - b.rate);
  // The discount off the whole document, as an allowance on each rate (BG-20).
  // A rate whose lines are negative gets its share back: a charge (BG-21).
  let allowances = 0;
  let charges = 0;
  const discountReason = fr ? 'Remise' : 'Discount';
  const allowanceXml = breakdown.map((g) => {
    const diff = g.lines - g.base;
    if (!diff) return '';
    if (diff > 0) allowances += diff;
    else charges -= diff;
    return node('ram:SpecifiedTradeAllowanceCharge', [
      node('ram:ChargeIndicator', [leaf('udt:Indicator', diff > 0 ? 'false' : 'true')]),
      leaf('ram:ActualAmount', amount(Math.abs(diff))),
      diff > 0 && leaf('ram:ReasonCode', '95'),
      leaf('ram:Reason', discountReason),
      node('ram:CategoryTradeTax', [
        leaf('ram:TypeCode', 'VAT'),
        leaf('ram:CategoryCode', g.category),
        leaf('ram:RateApplicablePercent', decimal(g.rate, 2, 4)),
      ]),
    ]);
  });
  const taxTotal = breakdown.reduce((sum, g) => sum + g.tax, 0);

  // ── Seller ──
  const sellerHome = issuer.country ?? issuer.registeredCountry;
  const seller = splitAddress(blockLines(issuer.address), sellerHome);
  if (!seller.country) problem('seller-country', 'The country of your company is not known. Choose it in the company’s details.', 'BR-09');
  if (!issuer.name.trim()) problem('seller-name', 'Your company has no name.', 'BR-06');
  const registered = issuer.registeredCountry ?? seller.country;
  const french = !!registered && ['FR', 'GP', 'MQ', 'RE', 'GF', 'YT'].includes(registered);
  const registration = issuer.legalIds?.registration?.trim();
  const regDigits = (registration ?? '').replace(/\D/g, '');
  let siren: string | undefined;
  let siret: string | undefined;
  if (french && registration) {
    if (regDigits.length === 14) [siren, siret] = [regDigits.slice(0, 9), regDigits];
    else if (regDigits.length === 9) siren = regDigits;
    else warn('seller-siret', 'The SIRET of your company is not 14 digits (or a 9 digit SIREN), so it is written as typed.');
  }
  if (french && !registration) warn('seller-siren', 'Your company has no SIRET. French e-invoicing needs the SIREN of the seller.');
  const sellerVatTyped = issuer.legalIds?.vat?.trim();
  const sellerVat = vatId(sellerVatTyped);
  if (sellerVatTyped && !sellerVat) warn('seller-vat-format', 'Your VAT number does not start with a country code, so it is written as a tax number, not a VAT number.');

  // ── Buyer ──
  const buyer = splitAddress(blockLines(client.address), clientCountry({ address: client.address }));
  if (!client.name.trim()) problem('buyer-name', 'The client has no name.', 'BR-07');
  if (!buyer.country) problem('buyer-country', 'The country of the client is not known. Add it as the last line of their address.', 'BR-11');
  const buyerVat = vatId(client.vatNumber);
  if (client.vatNumber?.trim() && !buyerVat) warn('buyer-vat-format', 'The VAT number of the client does not start with a country code, so it is left out.');

  // ── What each VAT category needs (BR-S-02, BR-Z-02, BR-E-02, BR-AE-02, BR-G-02, BR-O-02). ──
  const categories = new Set(breakdown.map((g) => g.category));
  const outOfScope = categories.has('O');
  if (!outOfScope && categories.size && !sellerVatTyped) {
    problem('seller-vat', 'Your company has no VAT number. An e-invoice with this VAT treatment needs one.', `BR-${[...categories][0]}-02`);
  }
  // BR-CO-26: the seller is known by a registration number or a VAT number.
  if (!registration && !(sellerVat && !outOfScope)) problem('seller-id', 'Your company has neither a registration number nor a VAT number.', 'BR-CO-26');
  if (categories.has('AE') && !buyerVat) problem('buyer-vat', 'A reverse charge invoice needs the VAT number of the client.', 'BR-AE-02');
  if (outOfScope && (sellerVatTyped || buyerVat)) warn('vat-left-out', 'VAT does not apply to this document, so the VAT numbers are left out of the file.');

  // ── Delivery ──
  let shipTo = '';
  if (doc.deliverTo && blockLines(doc.deliverTo).length) {
    const to = splitAddress(blockLines(doc.deliverTo));
    if (to.country) shipTo = node('ram:ShipToTradeParty', [address(to.parts, to.country)]);
    else warn('deliver-to', 'The delivery address does not end with its country, so it is left out.');
  }

  // ── Payment ──
  const paid = !credit && !!doc.paid;
  // Payments so far (2026-12-31): what has come in is prepaid, the rest is due.
  const prepaid = credit ? 0 : paid ? totals.gross : Math.min(totals.gross, (doc.payments ?? []).reduce((sum, p) => sum + Math.max(0, Math.round(p.amount || 0)), 0));
  const due = totals.gross - prepaid;
  let terms = credit ? '' : doc.paymentTerms.trim();
  const dueDate = !credit && isoDate(doc.dueDate) ? doc.dueDate : undefined;
  if (!credit && !paid && doc.deposit && doc.deposit.percent > 0 && doc.deposit.percent < 100) {
    const now = depositDue(totals.gross, doc.deposit.percent);
    const money = (v: number) => `${amount(v)} ${doc.currency}`;
    const sentence = fr
      ? `Acompte de ${doc.deposit.percent} % à régler maintenant : ${money(now)}. Solde : ${money(totals.gross - now)}.`
      : `Deposit of ${doc.deposit.percent}% due now: ${money(now)}. Balance: ${money(totals.gross - now)}.`;
    terms = [terms, sentence].filter(Boolean).join('\n');
  }
  // BR-CO-25: an amount to pay needs a due date or payment terms.
  if (due > 0 && !terms && !dueDate) {
    if (credit) terms = fr ? 'Avoir : aucun paiement dû.' : 'Credit note: no payment due.';
    else problem('payment-terms', 'The invoice has neither a due date nor payment terms.', 'BR-CO-25');
  }
  const account = credit ? undefined : bankAccount(issuer.bank);
  if (!credit && !account && blockLines(issuer.bank).length) warn('bank', 'The bank details hold no IBAN, so they are left out of the file.');
  if (doc.endUser?.trim()) warn('end-user', 'Who the document is for ("For:") has no place in this profile and is left out.');

  if (problems.length) return done(null);

  // ── Notes ──
  const notes = [doc.subject.trim(), notesPlainText(doc.notes, !!doc.notesMarkup).trim()].filter(Boolean);

  const taxRegistration = (id: string, scheme: 'VA' | 'FC') => node('ram:SpecifiedTaxRegistration', [leaf('ram:ID', id, { schemeID: scheme })]);
  const contact = issuer.contact;
  const sellerXml = node('ram:SellerTradeParty', [
    siret && leaf('ram:GlobalID', siret, { schemeID: '0009' }),
    leaf('ram:Name', issuer.name),
    node('ram:SpecifiedLegalOrganization', [
      siren ? leaf('ram:ID', siren, { schemeID: '0002' }) : leaf('ram:ID', registration),
      issuer.shortName?.trim() !== issuer.name.trim() && leaf('ram:TradingBusinessName', issuer.shortName),
    ]),
    node('ram:DefinedTradeContact', [
      leaf('ram:PersonName', contact?.name),
      node('ram:TelephoneUniversalCommunication', [leaf('ram:CompleteNumber', contact?.phone)]),
      node('ram:EmailURIUniversalCommunication', [leaf('ram:URIID', contact?.email)]),
    ]),
    address(seller.parts, seller.country!),
    !outOfScope && sellerVatTyped && (sellerVat ? taxRegistration(sellerVat, 'VA') : taxRegistration(sellerVatTyped, 'FC')),
  ]);
  const buyerXml = node('ram:BuyerTradeParty', [
    leaf('ram:ID', client.reference),
    leaf('ram:Name', client.name),
    node('ram:DefinedTradeContact', [
      leaf('ram:PersonName', client.contact?.name),
      node('ram:EmailURIUniversalCommunication', [leaf('ram:URIID', client.contact?.email)]),
    ]),
    address(buyer.parts, buyer.country!),
    !outOfScope && buyerVat && taxRegistration(buyerVat, 'VA'),
  ]);

  const settlement = node('ram:ApplicableHeaderTradeSettlement', [
    leaf('ram:InvoiceCurrencyCode', doc.currency),
    account &&
      node('ram:SpecifiedTradeSettlementPaymentMeans', [
        // UNTDID 4461: 30 is a credit transfer.
        leaf('ram:TypeCode', '30'),
        node('ram:PayeePartyCreditorFinancialAccount', [leaf('ram:IBANID', account.iban), leaf('ram:AccountName', account.name)]),
        node('ram:PayeeSpecifiedCreditorFinancialInstitution', [leaf('ram:BICID', account.bic)]),
      ]),
    ...breakdown.map((g) =>
      node('ram:ApplicableTradeTax', [
        leaf('ram:CalculatedAmount', amount(g.tax)),
        leaf('ram:TypeCode', 'VAT'),
        vat && leaf('ram:ExemptionReason', vat.reason),
        leaf('ram:BasisAmount', amount(g.base)),
        leaf('ram:CategoryCode', g.category),
        vat && leaf('ram:ExemptionReasonCode', vat.reasonCode),
        leaf('ram:RateApplicablePercent', decimal(g.rate, 2, 4)),
      ]),
    ),
    ...allowanceXml,
    node('ram:SpecifiedTradePaymentTerms', [leaf('ram:Description', terms), dueDate && dateTime('ram:DueDateDateTime', dueDate)]),
    node('ram:SpecifiedTradeSettlementHeaderMonetarySummation', [
      leaf('ram:LineTotalAmount', amount(totals.subtotal)),
      charges > 0 && leaf('ram:ChargeTotalAmount', amount(charges)),
      allowances > 0 && leaf('ram:AllowanceTotalAmount', amount(allowances)),
      leaf('ram:TaxBasisTotalAmount', amount(totals.net)),
      leaf('ram:TaxTotalAmount', amount(taxTotal), { currencyID: doc.currency }),
      leaf('ram:GrandTotalAmount', amount(totals.gross)),
      prepaid > 0 && leaf('ram:TotalPrepaidAmount', amount(prepaid)),
      leaf('ram:DuePayableAmount', amount(due)),
    ]),
    credit &&
      doc.creditOf?.number.trim() &&
      node('ram:InvoiceReferencedDocument', [
        leaf('ram:IssuerAssignedID', doc.creditOf.number),
        isoDate(doc.creditOf.date) &&
          node('ram:FormattedIssueDateTime', [leaf('qdt:DateTimeString', date102(doc.creditOf.date), { format: '102' })]),
      ]),
  ]);

  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<rsm:CrossIndustryInvoice xmlns:rsm="${NS.rsm}" xmlns:qdt="${NS.qdt}" xmlns:ram="${NS.ram}" xmlns:udt="${NS.udt}">` +
    node('rsm:ExchangedDocumentContext', [node('ram:GuidelineSpecifiedDocumentContextParameter', [leaf('ram:ID', FACTURX_GUIDELINE)])]) +
    node('rsm:ExchangedDocument', [
      leaf('ram:ID', doc.number),
      leaf('ram:TypeCode', TYPE_CODES[doc.kind]),
      dateTime('ram:IssueDateTime', doc.date),
      ...notes.map((n) => node('ram:IncludedNote', [leaf('ram:Content', n)])),
    ]) +
    node('rsm:SupplyChainTradeTransaction', [
      ...lineXml,
      node('ram:ApplicableHeaderTradeAgreement', [
        sellerXml,
        buyerXml,
        node('ram:BuyerOrderReferencedDocument', [leaf('ram:IssuerAssignedID', doc.reference)]),
      ]),
      node('ram:ApplicableHeaderTradeDelivery', [shipTo], true),
      settlement,
    ]) +
    '</rsm:CrossIndustryInvoice>\n';
  return done(xml);
}
