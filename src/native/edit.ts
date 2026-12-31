// edit.ts: the phone editor's rules, apart from its screens. Pure.
//
// The phone asks for far less than the website's forms (a company there has
// thirty fields): the few lines a first quote cannot go without. Everything
// else keeps the engine's defaults and can be filled in on the website, which
// reads the same rows.

import { computeTotals, formatMoney, wantsDecimals } from '@unisim/doc';
import { clientSnapshot, uid, withClientTax } from '../lib/convert';
import { defaultTaxNote } from '../lib/legal';
import { defaultNumbering } from '../lib/numbering';
import type { Client, Company, CurrencyCode, DocLine, InvoiceDoc } from '../lib/types';

const CURRENCY_FOR: Record<string, CurrencyCode> = { GB: 'GBP', US: 'USD', IN: 'INR' };

/** What the phone's "Your business" page asks. */
export interface BusinessForm {
  name: string;
  /** One line each, as typed. */
  address: string;
  email: string;
  phone: string;
  bank: string;
  currency: CurrencyCode;
  /** Whether you add tax to your prices, and at what rate. */
  chargesTax: boolean;
  taxRate: number;
}

const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

export function blankBusiness(country: string | undefined): BusinessForm {
  return { name: '', address: '', email: '', phone: '', bank: '', currency: (country && CURRENCY_FOR[country]) || 'EUR', chargesTax: false, taxRate: 20 };
}

/**
 * The company the documents come from. Its address and bank are kept as the
 * printed lines only: the website splits them into its detailed fields when
 * its own form opens (lib/business.ts), so nothing is lost by asking less.
 */
export function companyFromForm(form: BusinessForm, country: string | undefined, now = Date.now()): Company {
  const fr = country === 'FR';
  const taxMode = form.chargesTax ? 'standard' : 'export-exempt';
  return {
    id: uid(),
    name: form.name.trim(),
    address: lines(form.address),
    country,
    registeredCountry: country,
    contact: { name: '', phone: form.phone.trim(), email: form.email.trim() },
    bank: lines(form.bank),
    footer: [],
    footerAuto: true,
    defaults: {
      language: fr ? 'fr' : 'en',
      numberStyle: fr ? 'fr' : 'en',
      currency: form.currency,
      taxMode,
      // Not charging tax is not the same as exporting: no wording is printed
      // until the website's tax question is answered.
      taxNote: form.chargesTax ? defaultTaxNote('standard', country) : '',
      taxRate: form.taxRate,
      paymentTerms: '',
      notes: '',
      validityDays: 30,
      dueDays: 30,
    },
    numbering: defaultNumbering(fr ? 'fr' : 'en'),
    updatedAt: now,
  };
}

/** A client typed on the phone, ready to keep for next time. */
export function clientFromFields(fields: { name: string; address: string; email: string; reference: string }, now = Date.now()): Client {
  return { id: uid(), name: fields.name.trim(), address: lines(fields.address), reference: fields.reference.trim(), email: fields.email.trim(), updatedAt: now };
}

/** The document once a saved client is picked: their details, and the tax their place decides. */
export function withClient(doc: InvoiceDoc, company: Company | undefined, client: Client): InvoiceDoc {
  return { ...doc, clientId: client.id, client: clientSnapshot(client), ...withClientTax(doc, company, client, doc.client) };
}

/** One line's amount before tax, as it prints. */
export function lineAmount(doc: InvoiceDoc, line: DocLine): string {
  return formatMoney(computeTotals({ ...doc, lines: [line] }).net, doc.currency, doc.numberStyle, wantsDecimals({ ...doc, decimals: undefined }));
}

export type Missing = 'client' | 'lines';

/** What a document still needs before it can go to a client. */
export function missingToSend(doc: InvoiceDoc): Missing[] {
  const out: Missing[] = [];
  if (!doc.client.name.trim()) out.push('client');
  if (!doc.lines.some((l) => l.description.trim() || l.code.trim())) out.push('lines');
  return out;
}

/** Lines with one moved a place up or down. */
export function moved<T>(rows: T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (to < 0 || to >= rows.length) return rows;
  const next = [...rows];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}
