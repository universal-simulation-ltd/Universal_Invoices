// Fill a UK company in from its number (James, 2026-12-21). The suite's own
// lookup on opensource.unisim.co.uk asks Companies House and holds the key.
// Only the number is sent, and only
// when Look up is pressed.
//
// Nothing typed is ever replaced without asking: empty boxes are filled, and
// what differs is offered (`planFill`).

import type { AddressParts } from './address';

const LOOKUP_URL = 'https://opensource.unisim.co.uk/api/companies-house/';

export interface RegisterCompany {
  number: string;
  name: string;
  /** As Companies House writes it: "active", "dissolved", "liquidation"… */
  status: string;
  /** Null when the registered office is not a UK address. */
  parts: AddressParts | null;
}

export type LookupResult = { ok: true; company: RegisterCompany } | { ok: false; reason: 'invalid' | 'not_found' | 'unavailable' };

/** "sc 123456" → "SC123456", "232" → "00000232"; null when it cannot be a company number. */
export function ukCompanyNumber(raw: string): string | null {
  const n = raw.replace(/[\s.-]/g, '').toUpperCase();
  if (/^\d{1,8}$/.test(n)) return n.padStart(8, '0');
  return /^[A-Z]{2}\d{6}$/.test(n) || /^[A-Z]{2}\d{5}[A-Z]$/.test(n) || /^R0\d{6}$/.test(n) ? n : null;
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const UK = /^(united kingdom|great britain|uk|england|wales|scotland|northern ireland|england (and|&) wales)$/i;

/** The Worker's answer → a company; null when it is not one. */
export function readCompany(data: unknown): RegisterCompany | null {
  const d = (data ?? {}) as Record<string, unknown>;
  const number = text(d.company_number);
  const name = text(d.company_name);
  if (!number || !name) return null;
  const a = (d.registered_office_address ?? {}) as Record<string, unknown>;
  const country = text(a.country);
  const parts: AddressParts = {};
  if (text(a.address_line_1)) parts.line1 = text(a.address_line_1);
  if (text(a.address_line_2)) parts.line2 = text(a.address_line_2);
  if (text(a.locality)) parts.town = text(a.locality);
  if (text(a.region)) parts.county = text(a.region);
  if (text(a.postal_code)) parts.postcode = text(a.postal_code);
  const usable = !!parts.line1 && (!country || UK.test(country));
  return { number, name, status: text(d.company_status).replace(/-/g, ' '), parts: usable ? parts : null };
}

export async function lookUpCompany(raw: string, fetcher: typeof fetch = fetch): Promise<LookupResult> {
  const number = ukCompanyNumber(raw);
  if (!number) return { ok: false, reason: 'invalid' };
  try {
    const res = await fetcher(LOOKUP_URL + number, { credentials: 'omit' });
    if (res.status === 400) return { ok: false, reason: 'invalid' };
    if (res.status === 404) return { ok: false, reason: 'not_found' };
    if (!res.ok) return { ok: false, reason: 'unavailable' };
    const company = readCompany(await res.json());
    return company ? { ok: true, company } : { ok: false, reason: 'unavailable' };
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
}

const sameText = (a: string, b: string) => fold(a) === fold(b);
const fold = (s: string) =>
  s.toLowerCase().replace(/&/g, ' and ').replace(/\blimited\b/g, 'ltd').replace(/\bpublic ltd company\b/g, 'plc').replace(/[^a-z0-9]+/g, ' ').trim();
const partValues = (p: AddressParts) => [p.line1, p.line2, p.town, p.county, p.postcode, p.state].map((x) => x?.trim() ?? '');

export interface FillPlan {
  /** Empty boxes the register can fill. */
  fill: { name?: string; parts?: AddressParts };
  /** Filled boxes that say something else: offered, never replaced by themselves. */
  differs: { name?: string; parts?: AddressParts };
}

/**
 * What the register adds to the form. The address is taken whole or not at
 * all, so two addresses are never mixed.
 */
export function planFill(form: { name: string; parts: AddressParts }, company: RegisterCompany): FillPlan {
  const plan: FillPlan = { fill: {}, differs: {} };
  if (!sameText(form.name, company.name)) {
    if (form.name.trim()) plan.differs.name = company.name;
    else plan.fill.name = company.name;
  }
  if (company.parts) {
    const typed = partValues(form.parts).filter(Boolean);
    if (!typed.length) plan.fill.parts = company.parts;
    else {
      // A county one of them leaves out is not a different address.
      const { county: a, ...mine } = form.parts;
      const { county: b, ...theirs } = company.parts;
      const countyDiffers = !!a?.trim() && !!b?.trim() && !sameText(a, b);
      const key = (p: AddressParts) => fold(partValues(p).filter(Boolean).join(' ')).replace(/ /g, '');
      if (countyDiffers || key(mine) !== key(theirs)) plan.differs.parts = company.parts;
    }
  }
  return plan;
}
