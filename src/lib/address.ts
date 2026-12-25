// A company's address as separate lines, laid out the way its country writes
// one (James, 2026-11-30: "split the address up into multiple lines — start
// with country … and then the appropriate lines e.g. # + Road, town, post
// code, county"). The parts are kept on the company (`addressParts`); the
// printed lines (`address`) are made from them on save, so the PDF, the
// documents' snapshots and everything else that reads `address` are as they
// were. Pure, so the tests run it in Node.

import { countryFromText, countryName } from './countries';
import type { BusinessDocLanguage } from './types';
import { msg } from '../i18n/tr';

export type AddressPart = 'line1' | 'line2' | 'town' | 'county' | 'state' | 'postcode';
export type AddressParts = Partial<Record<AddressPart, string>>;

export interface AddressField {
  key: AddressPart;
  label: string;
  placeholder?: string;
  optional?: boolean;
  /** Half width beside the next field (a postcode beside its town). */
  half?: boolean;
}

export interface AddressFormat {
  fields: AddressField[];
  /** The printed lines, before the country. */
  lines: (p: AddressParts) => string[];
}

const v = (p: AddressParts, k: AddressPart) => p[k]?.trim() ?? '';
const join = (...xs: string[]) => xs.filter(Boolean).join(' ');

/** Street, then the postcode before the town on one line: France, Germany and most of Europe. */
const postcodeFirst = (street: string, streetHint: string, postcode = msg('Postcode')): AddressFormat => ({
  fields: [
    { key: 'line1', label: street, placeholder: streetHint },
    { key: 'line2', label: msg('Building, floor, PO box'), optional: true },
    { key: 'postcode', label: postcode, half: true },
    { key: 'town', label: msg('Town / city'), half: true },
  ],
  lines: (p) => [v(p, 'line1'), v(p, 'line2'), join(v(p, 'postcode'), v(p, 'town'))],
});

const FORMATS: Record<string, AddressFormat> = {
  GB: {
    fields: [
      { key: 'line1', label: msg('Number and street'), placeholder: '12 High Street' },
      { key: 'line2', label: msg('Address line 2'), placeholder: msg('Unit, building'), optional: true },
      { key: 'town', label: msg('Town / city') },
      { key: 'county', label: msg('County'), optional: true, half: true },
      { key: 'postcode', label: msg('Postcode'), placeholder: 'SW1A 1AA', half: true },
    ],
    lines: (p) => [v(p, 'line1'), v(p, 'line2'), v(p, 'town'), v(p, 'county'), v(p, 'postcode').toUpperCase()],
  },
  IE: {
    fields: [
      { key: 'line1', label: msg('Number and street'), placeholder: '1 Main Street' },
      { key: 'line2', label: msg('Address line 2'), optional: true },
      { key: 'town', label: msg('Town / city') },
      { key: 'county', label: msg('County'), placeholder: 'Co. Dublin', optional: true, half: true },
      { key: 'postcode', label: msg('Eircode'), placeholder: 'D02 X285', optional: true, half: true },
    ],
    lines: (p) => [v(p, 'line1'), v(p, 'line2'), v(p, 'town'), v(p, 'county'), v(p, 'postcode').toUpperCase()],
  },
  FR: postcodeFirst(msg('Number and street'), '12 rue de la Paix', msg('Postcode')),
  DE: postcodeFirst(msg('Street and number'), 'Musterstraße 1', msg('Postcode')),
  US: {
    fields: [
      { key: 'line1', label: msg('Street address'), placeholder: '123 Main Street' },
      { key: 'line2', label: msg('Apartment, suite, unit'), optional: true },
      { key: 'town', label: msg('City') },
      { key: 'state', label: msg('State'), placeholder: 'NY', half: true },
      { key: 'postcode', label: msg('ZIP code'), placeholder: '10001', half: true },
    ],
    lines: (p) => [v(p, 'line1'), v(p, 'line2'), [v(p, 'town'), join(v(p, 'state'), v(p, 'postcode'))].filter(Boolean).join(', ')],
  },
  CA: {
    fields: [
      { key: 'line1', label: msg('Street address') },
      { key: 'line2', label: msg('Apartment, suite, unit'), optional: true },
      { key: 'town', label: msg('City') },
      { key: 'state', label: msg('Province'), placeholder: 'ON', half: true },
      { key: 'postcode', label: msg('Postal code'), half: true },
    ],
    lines: (p) => [v(p, 'line1'), v(p, 'line2'), join(v(p, 'town'), v(p, 'state'), v(p, 'postcode').toUpperCase())],
  },
  AU: {
    fields: [
      { key: 'line1', label: msg('Street address') },
      { key: 'line2', label: msg('Address line 2'), optional: true },
      { key: 'town', label: msg('Suburb') },
      { key: 'state', label: msg('State'), placeholder: 'NSW', half: true },
      { key: 'postcode', label: msg('Postcode'), half: true },
    ],
    lines: (p) => [v(p, 'line1'), v(p, 'line2'), join(v(p, 'town').toUpperCase(), v(p, 'state'), v(p, 'postcode'))],
  },
  IN: {
    fields: [
      { key: 'line1', label: msg('Building and street'), placeholder: '12, MG Road' },
      { key: 'line2', label: msg('Area / locality'), optional: true },
      { key: 'town', label: msg('City'), half: true },
      { key: 'postcode', label: msg('PIN code'), placeholder: '400001', half: true },
      { key: 'state', label: msg('State'), placeholder: 'Maharashtra' },
    ],
    lines: (p) => [v(p, 'line1'), v(p, 'line2'), [v(p, 'town'), v(p, 'postcode')].filter(Boolean).join(' - '), v(p, 'state')],
  },
};
// The rest of Europe writes the postcode before the town too.
for (const code of ['ES', 'IT', 'NL', 'BE', 'CH', 'AT', 'PT', 'LU', 'DK', 'SE', 'NO', 'FI', 'PL', 'CZ', 'SK', 'HU', 'GR', 'HR', 'SI', 'EE', 'LV', 'LT', 'RO', 'BG', 'IS', 'LI', 'MC']) {
  FORMATS[code] ??= postcodeFirst(msg('Street and number'), '');
}

/** Anywhere else: lines, town, region, postcode. */
const GENERIC: AddressFormat = {
  fields: [
    { key: 'line1', label: msg('Address line 1') },
    { key: 'line2', label: msg('Address line 2'), optional: true },
    { key: 'town', label: msg('Town / city') },
    { key: 'state', label: msg('Region / state'), optional: true, half: true },
    { key: 'postcode', label: msg('Postcode'), optional: true, half: true },
  ],
  lines: (p) => [v(p, 'line1'), v(p, 'line2'), v(p, 'town'), join(v(p, 'state'), v(p, 'postcode'))],
};

export const addressFormat = (country: string | undefined): AddressFormat => (country && FORMATS[country]) || GENERIC;

/** The printed lines: the country's layout, then the country's name. Blank lines drop out. */
export function formatAddress(parts: AddressParts, country: string | undefined, language: BusinessDocLanguage = 'en'): string[] {
  const out = addressFormat(country).lines(parts).map((l) => l.trim()).filter(Boolean);
  if (country && out.length) out.push(countryName(country, language));
  return out;
}

const UK_POSTCODE = /\b([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})$/i;
const EIRCODE = /\b([AC-FHKNPRTV-Y]\d{2}\s?[0-9AC-FHKNPRTV-Y]{4})$/i;
const US_LAST = /^(.+?),?\s+([A-Z]{2})\s+(\d{5}(?:-\d{4})?)$/;
const PIN = /^(.+?)\s*[-–,]?\s*(\d{3}\s?\d{3})$/;
const POSTCODE_TOWN = /^((?:[A-Z]{1,3}-)?\d{4,5}|\d{2}-\d{3}|\d{3}\s\d{2}|\d{4}\s?[A-Z]{2})\s+(.+)$/i;

/**
 * Best effort: an address typed as free lines (before 2026-11-30, or brought
 * in from the hub, a link or a spreadsheet) split into parts. Its country is
 * the one its last line names, else `fallback`. NOTHING is dropped: a line
 * it cannot place joins line 2, so the form shows every word for you to check.
 */
export function splitAddress(lines: string[], fallback?: string): { parts: AddressParts; country?: string } {
  const rest = lines.map((l) => l.trim()).filter(Boolean);
  let country = fallback;
  const named = rest.length ? countryFromText(rest[rest.length - 1]) : undefined;
  if (named) {
    country = named;
    rest.pop();
  }
  const parts: AddressParts = {};
  const take = (i: number) => rest.splice(i, 1)[0];
  const findLast = (re: RegExp) => {
    for (let i = rest.length - 1; i >= 0; i--) if (re.test(rest[i])) return i;
    return -1;
  };

  if (country === 'GB' || country === 'IE') {
    const re = country === 'GB' ? UK_POSTCODE : EIRCODE;
    const i = findLast(re);
    if (i >= 0) {
      const line = take(i);
      const m = re.exec(line)!;
      parts.postcode = m[1].toUpperCase();
      const before = line.slice(0, m.index).replace(/[,\s]+$/, '');
      if (before) rest.splice(i, 0, before);
    }
    const c = country === 'IE' ? findLast(/^(co\.?|county)\s/i) : -1;
    if (c >= 0) parts.county = take(c);
    if (rest.length >= 4 && !parts.county) parts.county = rest.pop();
    if (rest.length >= 2) parts.town = rest.pop();
  } else if (country === 'US' || country === 'CA') {
    const i = findLast(country === 'US' ? US_LAST : /^(.+?),?\s+([A-Z]{2})\s+([A-Z]\d[A-Z]\s?\d[A-Z]\d)$/i);
    if (i >= 0) {
      const m = (country === 'US' ? US_LAST : /^(.+?),?\s+([A-Z]{2})\s+([A-Z]\d[A-Z]\s?\d[A-Z]\d)$/i).exec(take(i))!;
      parts.town = m[1].replace(/,$/, '');
      parts.state = m[2];
      parts.postcode = m[3].toUpperCase();
    }
  } else if (country === 'IN') {
    const i = findLast(PIN);
    if (i >= 0) {
      const m = PIN.exec(take(i))!;
      parts.town = m[1].replace(/[,\s-]+$/, '');
      parts.postcode = m[2].replace(/\s/g, '');
      // A state on the line after it.
      if (rest[i]) parts.state = take(i);
    }
  } else if (country && FORMATS[country]) {
    const i = findLast(POSTCODE_TOWN);
    if (i >= 0) {
      const m = POSTCODE_TOWN.exec(take(i))!;
      parts.postcode = m[1];
      parts.town = m[2];
    }
  } else {
    const i = findLast(POSTCODE_TOWN);
    if (i >= 0) {
      const m = POSTCODE_TOWN.exec(take(i))!;
      parts.postcode = m[1];
      parts.town = m[2];
    } else if (rest.length >= 2) parts.town = rest.pop();
  }
  if (rest.length) parts.line1 = rest.shift();
  if (rest.length) parts.line2 = rest.join(', ');
  return { parts, country };
}

/** Whether the parts still make `address` — if not, the lines were changed elsewhere and win. */
export function partsMatch(parts: AddressParts | undefined, country: string | undefined, address: string[], language: BusinessDocLanguage = 'en'): boolean {
  if (!parts) return false;
  const a = formatAddress(parts, country, language);
  const b = address.map((l) => l.trim()).filter(Boolean);
  return a.length === b.length && a.every((l, i) => l === b[i]);
}
