// A signed-in company's details (the hub's My Company → Business details,
// platform 0318 + 0354) → a Company in this app. Pure, so it is tested in
// Node; the logo is fetched separately, because that needs the network and a
// canvas, and the 0354 columns are read by OrgSync's own query (the SDK's
// useOrg() selects only 0318's).
//
// The split (James, 2026-11-30: "all business details like address and bank
// details should be tinted blue and they should have to click to the hub to
// edit … Anything that would only be invoicing specific should remain
// unsync'd e.g. number format, payment terms etc."):
//   HUB      name, registered country and its numbers, address and its country,
//            phone, email, bank accounts (main + more), legal footer, logo.
//   THIS APP the contact person, what new documents start with (language,
//            number style, currency, tax, payment terms, validity, due days,
//            notes, show units / origin), numbering — never touched by a sync.

import { formatAddress, type AddressPart, type AddressParts } from './address';
import { bankLines, cleanRows, companyAutoFooter, guessCountry } from './business';
import { isCountry } from './countries';
import { defaultTaxNote, type LegalIdKey, type LegalIds } from './legal';
import { blockLines } from './lines';
import { defaultNumbering } from './numbering';
import type { BankAccount, BankRow, Company } from './types';

/** The part of the SDK's `Organisation` this reads — all optional until 0318 is applied. */
export interface OrgDetails {
  id: string;
  name: string;
  logo_url?: string | null;
  legal_name?: string | null;
  address_lines?: string[] | null;
  vat_number?: string | null;
  registration_number?: string | null;
  phone?: string | null;
  public_email?: string | null;
  website?: string | null;
  bank_details?: string[] | null;
}

/**
 * The hub's structured business details (platform 0354). Null when the hub
 * has never saved them (a company saved before 0354): then the printed lines
 * above are used and split here.
 */
export interface HubBusiness {
  address_country?: string | null;
  address_parts?: AddressParts | null;
  registered_country?: string | null;
  legal_ids?: LegalIds | null;
  bank_rows?: BankRow[] | null;
  more_banks?: { id?: string; label?: string; rows?: BankRow[] }[] | null;
  /** true / null = made from the details here, in the document's language; false = `footer_lines`. */
  footer_auto?: boolean | null;
  footer_lines?: string[] | null;
}

/** What OrgSync selects from `organisations` beside useOrg()'s columns. */
export const HUB_BUSINESS_COLUMNS = 'address_country, address_parts, registered_country, legal_ids, bank_rows, more_banks, footer_auto, footer_lines';

const tidy = (xs: string[] | null | undefined) => (xs ?? []).map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean);
const str = (s: unknown) => (typeof s === 'string' ? s.trim() : '');

const PARTS: AddressPart[] = ['line1', 'line2', 'town', 'county', 'state', 'postcode'];
function cleanParts(p: AddressParts | null | undefined): AddressParts | undefined {
  if (!p || typeof p !== 'object') return undefined;
  const out: AddressParts = {};
  for (const k of PARTS) if (str(p[k])) out[k] = str(p[k]);
  return Object.keys(out).length ? out : undefined;
}
/** The hub's rows, whatever shape they arrive in, its blank lines included. */
function hubRows(rows: BankRow[] | null | undefined): BankRow[] {
  return cleanRows((Array.isArray(rows) ? rows : []).map((r) => ({ label: str(r?.label), value: str(r?.value) })));
}
function cleanIds(ids: Partial<Record<string, unknown>>): LegalIds | undefined {
  const out = Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, str(v)]).filter(([, v]) => v)) as LegalIds;
  return Object.keys(out).length ? out : undefined;
}

/** Whether the hub has anything beyond the name to bring in. */
export function hasBusinessDetails(org: OrgDetails, hub?: HubBusiness | null): boolean {
  return !!(
    org.legal_name?.trim() ||
    tidy(org.address_lines).length ||
    org.vat_number?.trim() ||
    org.registration_number?.trim() ||
    org.phone?.trim() ||
    org.public_email?.trim() ||
    tidy(org.bank_details).length ||
    (hub && (cleanParts(hub.address_parts) || hub.registered_country || cleanIds(hub.legal_ids ?? {}) || hubRows(hub.bank_rows).length || (hub.more_banks ?? []).length))
  );
}

/**
 * Fold the hub's details into `existing` (the Company already linked to this
 * org, if there is one) or start a new one.
 *
 * Once the hub has business details it OWNS them: every business field is
 * the hub's, a blank included (a number removed on the hub is removed here).
 * Before it has any — a company with only a name — what was typed here stays.
 * The app's own settings — numbering, defaults, the contact person — are never
 * touched. The printed lines (address, bank, footer) are made here, in the
 * company's document language, from the hub's parts and rows.
 */
export function companyFromOrg(org: OrgDetails, existing: Company | undefined, contactName: string, makeId: () => string, hub?: HubBusiness | null): Company {
  const hubCountry = isCountry(hub?.address_country ?? undefined) ? (hub!.address_country as string) : undefined;
  const hubRegistered = isCountry(hub?.registered_country ?? undefined) ? (hub!.registered_country as string) : undefined;
  // A new one's country from the hub, else its address, so its no-VAT wording is French only for a French company.
  const country = existing
    ? undefined
    : (hubRegistered ?? hubCountry ?? guessCountry({ address: tidy(org.address_lines), footer: [org.vat_number ?? ''] }));
  const base: Company = existing ?? {
    id: makeId(),
    name: org.name,
    address: [],
    contact: { name: contactName, phone: '', email: '' },
    bank: [],
    footer: [],
    defaults: {
      language: 'en',
      numberStyle: 'en',
      currency: 'EUR',
      taxMode: 'export-exempt',
      taxNote: defaultTaxNote('export-exempt', country),
      taxRate: 20,
      paymentTerms: '',
      notes: '',
      validityDays: 180,
      dueDays: 30,
    },
    numbering: defaultNumbering('en'),
    ...(country ? { country: hubCountry ?? country, registeredCountry: country } : {}),
    updatedAt: Date.now(),
  };
  const name = org.legal_name?.trim() || org.name || base.name;
  const linked: Company = { ...base, orgId: org.id, name, contact: { ...base.contact, name: base.contact.name || contactName } };
  if (!hasBusinessDetails(org, hub)) return linked;

  const lang = base.defaults.language;
  const parts = cleanParts(hub?.address_parts);
  const addressCountry = hubCountry ?? (parts ? undefined : base.country);
  const rows = hub?.bank_rows != null ? hubRows(hub.bank_rows) : undefined;
  const legalIds = cleanIds({
    ...(hub?.legal_ids ?? {}),
    // The 0318 columns are the hub's own record of these two.
    registration: org.registration_number ?? '',
    vat: org.vat_number ?? '',
  });
  // The hub's name is the short one when it also has a different legal name.
  // The hub has no short name of its own, so otherwise the one typed here stays.
  const hubShort = org.legal_name?.trim() && org.name?.trim() && org.name.trim() !== org.legal_name.trim() ? org.name.trim() : undefined;
  const shortName = hubShort ?? base.shortName;
  const out: Company = {
    ...linked,
    shortName,
    country: addressCountry,
    registeredCountry: hubRegistered ?? base.registeredCountry ?? addressCountry,
    addressParts: parts,
    address: parts ? formatAddress(parts, addressCountry, lang) : tidy(org.address_lines),
    legalIds,
    contact: { ...linked.contact, phone: org.phone?.trim() ?? '', email: org.public_email?.trim() ?? '' },
    bankRows: rows,
    bank: rows ? bankLines(rows, lang) : blockLines((org.bank_details ?? []).map(str)),
    // Accounts the hub has never listed (before 0354) stay as they were; once it lists them, its list is the list.
    moreBanks: hub?.more_banks != null ? hub.more_banks.map(hubAccount(lang)).filter((b) => b.label || b.lines.length) : base.moreBanks,
    footerAuto: hub?.footer_auto !== false,
  };
  if (!out.shortName) delete out.shortName;
  if (!out.country) delete out.country;
  if (!out.registeredCountry) delete out.registeredCountry;
  if (!out.addressParts) delete out.addressParts;
  if (!out.legalIds) delete out.legalIds;
  if (!out.bankRows) delete out.bankRows;
  if (!out.moreBanks) delete out.moreBanks;
  out.footer = out.footerAuto ? companyAutoFooter(out, lang) : tidy(hub?.footer_lines);
  return out;
}

const hubAccount =
  (lang: Company['defaults']['language']) =>
  (b: { id?: string; label?: string; rows?: BankRow[] }, i: number): BankAccount => {
    const rows = hubRows(b.rows);
    return { id: str(b.id) || `hub-${i}`, label: str(b.label), rows, lines: bankLines(rows, lang) };
  };

/** The fields of a Company the hub can own. */
export type LiveField =
  | 'name'
  | 'address'
  | 'country'
  | 'registeredCountry'
  | 'phone'
  | 'email'
  | 'bank'
  | 'moreBanks'
  | 'footer'
  | 'logo'
  | LegalIdKey;

const ALL_LEGAL: LegalIdKey[] = ['registration', 'vat', 'eori', 'jurisdiction', 'legalForm', 'capital', 'rcs', 'ape', 'court', 'taxNumber', 'directors', 'pan', 'iec', 'state', 'acn'];

/** Every business detail: what a synced (or shared) company takes read-only. */
export const BUSINESS_FIELDS: readonly LiveField[] = ['name', 'address', 'country', 'registeredCountry', 'phone', 'email', 'bank', 'moreBanks', 'footer', ...ALL_LEGAL];

/**
 * Which fields follow the hub: every business detail, read-only here and
 * edited on the hub (James, 2026-11-30). The logo only when the hub has one —
 * it is Branding, not a business detail.
 */
export function liveFields(org: OrgDetails): Set<LiveField> {
  const out = new Set<LiveField>(BUSINESS_FIELDS);
  if (org.logo_url) out.add('logo');
  return out;
}

/** The Company keys a hub sync writes. Everything else is this app's. */
const HUB_KEYS = ['orgId', 'name', 'shortName', 'country', 'registeredCountry', 'addressParts', 'address', 'legalIds', 'bankRows', 'bank', 'moreBanks', 'footerAuto', 'footer', 'logo', 'orgLogoUrl'] as const;

const hubPick = (c: Company) => JSON.stringify([...HUB_KEYS.filter((k) => k !== 'logo' && k !== 'orgLogoUrl').map((k) => c[k] ?? null), c.contact.phone, c.contact.email]);

/** Whether syncing `next` over `stored` would change anything the hub owns (the logo is compared by URL, elsewhere). */
export function hubFieldsDiffer(next: Company, stored: Company): boolean {
  return hubPick(next) !== hubPick(stored);
}

/**
 * `now` (the row as stored NOW) with the hub's fields from `hub` — and only
 * those. Numbering, defaults, the contact person and the row's date are
 * `now`'s, so a sync can never undo an edit or move a counter back, and it
 * never wins a backup merge over a real edit on another device.
 */
export function applyHub(now: Company, hub: Company): Company {
  const out = { ...now } as Record<string, unknown>;
  for (const k of HUB_KEYS) {
    if (hub[k] === undefined) delete out[k];
    else out[k] = hub[k];
  }
  return { ...(out as unknown as Company), contact: { ...now.contact, phone: hub.contact.phone, email: hub.contact.email } };
}
