// A company's business details — address parts, country, registration
// numbers, bank rows, the automatic footer — and the printed lines made from
// them. The rule that keeps the two from drifting: the PRINTED lines
// (`address`, `bank`, `footer`) are what every document, link, backup and
// spreadsheet carries; the details are kept beside them, and a detail is only
// trusted while it still makes the lines. When the lines were changed
// somewhere else (the hub, a spreadsheet, an older device), the form splits
// them again. Pure.
//
// The hub's Business details form keeps the same fields (platform 0354:
// address_country, address_parts, registered_country, legal_ids, bank_rows,
// more_banks, footer_auto/footer_lines), and a company synced from the hub
// takes them read-only (fromOrg.ts). The hub has its own copy of the country
// tables (unisim-central src/lib/businessDetails/) — change both together.

import { formatAddress, partsMatch, splitAddress } from './address';
import { EU, countryFromText, isCountry } from './countries';
import { autoFooter, defaultTaxNote, EXPORT_NOTE_FR, isDefaultTaxNote, taxNoteInLanguage } from './legal';
import { blockLines } from './lines';
import { frenchPlace, isOverseasDepartment, isUntaxedPlace, overseasQuestion, ownRate, sameVatMarket, vatPlace, type OverseasAnswer } from './overseas';
import type { BankRow, BusinessDocLanguage, Company } from './types';

// ── Bank rows ────────────────────────────────────────────────────────────────

/** The labels to start from, by the bank's country (James: "BIC | Number, Sort Code | Number (UK only?)"). */
export function bankLabels(country: string | undefined): string[] {
  switch (country) {
    case 'GB':
      return ['Account name', 'Bank', 'Sort code', 'Account number', 'IBAN', 'BIC'];
    case 'US':
      return ['Account name', 'Bank', 'Routing number (ABA)', 'Account number', 'SWIFT'];
    case 'IN':
      return ['Account name', 'Bank', 'Account number', 'IFSC', 'SWIFT'];
    case 'CA':
      return ['Account name', 'Bank', 'Institution number', 'Transit number', 'Account number', 'SWIFT'];
    case 'AU':
      return ['Account name', 'Bank', 'BSB', 'Account number', 'SWIFT'];
    default:
      return ['Account name', 'Bank', 'IBAN', 'BIC'];
  }
}

/** Every label offered in the list, whatever the country. */
export const ALL_BANK_LABELS = [...new Set(['GB', 'US', 'IN', 'CA', 'AU', 'FR'].flatMap(bankLabels))];

/**
 * Rows ready to store and print, trimmed. A row with a name but no detail is
 * dropped (the country's usual names, not filled in); a row with NEITHER is a
 * blank line, kept between two others and dropped at either end.
 */
export function cleanRows(rows: BankRow[]): BankRow[] {
  const out = rows.map((r) => ({ label: r.label.trim(), value: r.value.trim() })).filter((r) => r.value || !r.label);
  while (out.length && !out[0].value) out.shift();
  while (out.length && !out[out.length - 1].value) out.pop();
  return out;
}

/** "Sort code: 12-34-56" — or "IBAN : …" in French. A row with no name is its detail alone; an empty row between two others is a blank line. */
export function bankLines(rows: BankRow[], language: BusinessDocLanguage = 'en'): string[] {
  const sep = language === 'fr' ? ' : ' : ': ';
  return cleanRows(rows).map((r) => (r.label ? `${r.label}${sep}${r.value}` : r.value));
}

/** Free lines → rows: "BIC : CMCIFRPP" is BIC | CMCIFRPP; a line with no colon is a detail with no name; a blank line is an empty row. */
export function splitBank(lines: string[]): BankRow[] {
  return blockLines(lines).map((l) => {
    const m = /^([^:]{1,40}?)\s*:\s*(.+)$/.exec(l);
    // "https://…" is not a label.
    return m && !/\/\/$/.test(m[2]) && !/^https?$/i.test(m[1]) ? { label: m[1].trim(), value: m[2].trim() } : { label: '', value: l };
  });
}

const sameLines = (a: string[], b: string[]) => {
  const x = a.map((l) => l.trim()).filter(Boolean);
  const y = b.map((l) => l.trim()).filter(Boolean);
  return x.length === y.length && x.every((l, i) => l === y[i]);
};

/** The rows to edit: the stored ones while they still make the lines, else the lines split. */
export function rowsFor(rows: BankRow[] | undefined, lines: string[], language: BusinessDocLanguage): BankRow[] {
  // Blank lines count: lines that gained one elsewhere (a spreadsheet) are split again, not swapped for the old rows.
  return rows && bankLines(rows, language).join('\n') === blockLines(lines).join('\n') ? rows : splitBank(lines);
}

// ── The company ──────────────────────────────────────────────────────────────

/** The registered country, else the address's. */
export const legalCountry = (c: Pick<Company, 'registeredCountry' | 'country'>) => c.registeredCountry ?? c.country;

/** A best guess at the country of a company saved before 2026-11-30, from its address and footer. */
export function guessCountry(c: Pick<Company, 'address' | 'footer'>): string | undefined {
  const last = [...c.address].reverse().find((l) => l.trim());
  const named = last ? countryFromText(last) : undefined;
  if (named) return named;
  const text = [...c.address, ...c.footer].join('\n');
  if (/\bFR\s?[0-9A-HJ-NP-Z]{2}\s?\d{3}\s?\d{3}\s?\d{3}\b|\bSIRE[TN]\b|\bRCS\b/.test(text)) return 'FR';
  if (/\bGB\s?\d{9}\b|England and Wales|Companies House/i.test(text)) return 'GB';
  if (/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/.test(c.address.join(' '))) return 'GB';
  return undefined;
}

/**
 * The company as its form edits it: business details filled in from the
 * printed lines wherever they are missing or out of date. Returns `split`
 * when the address had to be split, so the form can ask you to check it.
 * Nothing is saved until you press Save.
 */
export function businessDraft(c: Company): { company: Company; split: boolean } {
  const lang = c.defaults.language;
  let split = false;
  const out: Company = { ...c };
  if (!out.country && !out.registeredCountry) {
    const guess = guessCountry(c);
    if (guess) out.country = guess;
  }
  if (!partsMatch(out.addressParts, out.country, out.address, lang)) {
    const s = splitAddress(out.address, out.country ?? out.registeredCountry);
    out.addressParts = s.parts;
    if (s.country) out.country = s.country;
    split = out.address.some((l) => l.trim()) && !partsMatch(s.parts, out.country, out.address, lang);
  }
  if (!out.registeredCountry && out.country) out.registeredCountry = out.country;
  out.bankRows = rowsFor(out.bankRows, out.bank, lang);
  if (out.moreBanks) out.moreBanks = out.moreBanks.map((b) => ({ ...b, rows: rowsFor(b.rows, b.lines, lang) }));
  // A footer that is exactly what the details would make is the automatic one.
  if (out.footerAuto === undefined && out.footer.some((l) => l.trim()) && ([lang, 'en'] as const).some((l) => sameLines(out.footer, autoFooter(footerSource(out), l)))) out.footerAuto = true;
  return { company: out, split };
}

const footerSource = (c: Company) => ({ name: c.name, registeredCountry: legalCountry(c), legalIds: c.legalIds, address: c.address });

/** The automatic footer for this company, in its documents' language. */
export const companyAutoFooter = (c: Company, language = c.defaults.language) => autoFooter(footerSource(c), language);

/**
 * The printed lines made from the details, ready to store: the address from
 * its parts, the bank from its rows, the footer when it is automatic — and
 * the export wording in English (or the documents' language) when the company is not French (James,
 * 2026-11-30). Fields the hub or a link owns (`live`) are left as they come.
 */
export function withBusinessLines(c: Company, live: ReadonlySet<string> = new Set()): Company {
  const lang = c.defaults.language;
  const out: Company = { ...c };
  if (out.country && !isCountry(out.country)) delete out.country;
  if (out.registeredCountry && !isCountry(out.registeredCountry)) delete out.registeredCountry;
  if (out.addressParts && !live.has('address')) out.address = formatAddress(out.addressParts, out.country, lang);
  if (out.bankRows && !live.has('bank')) {
    out.bankRows = cleanRows(out.bankRows);
    out.bank = bankLines(out.bankRows, lang);
  }
  if (out.moreBanks) {
    out.moreBanks = out.moreBanks.map((b) => {
      if (!b.rows) return b;
      const rows = cleanRows(b.rows);
      return { ...b, rows, lines: bankLines(rows, lang) };
    });
  }
  if (out.legalIds) {
    const ids = Object.fromEntries(Object.entries(out.legalIds).map(([k, v]) => [k, v?.trim()]).filter(([, v]) => v));
    if (Object.keys(ids).length) out.legalIds = ids;
    else delete out.legalIds;
  }
  if (out.footerAuto && !live.has('footer')) out.footer = companyAutoFooter(out);
  const country = legalCountry(out);
  const d = out.defaults;
  if (country && country !== 'FR' && d.taxMode !== 'standard' && d.taxNote.trim() === EXPORT_NOTE_FR) {
    out.defaults = { ...d, taxNote: defaultTaxNote(d.taxMode, country, d.taxName?.trim() || 'VAT', lang) };
  } else {
    const taxNote = taxNoteInLanguage(d.taxNote, d.taxMode, country, d.taxName, lang);
    if (taxNote !== d.taxNote) out.defaults = { ...d, taxNote };
  }
  return out;
}

/** The tax wording after the mode or country changed: a wording this app wrote follows; one you typed stays. */
export function nextTaxNote(current: string, mode: Company['defaults']['taxMode'], country: string | undefined, taxName?: string, language?: Company['defaults']['language']): string {
  return isDefaultTaxNote(current) ? defaultTaxNote(mode, country, taxName?.trim() || 'VAT', language) : current;
}

const UK_POSTCODE_LINE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;

/**
 * Where a client is: the country chosen for them, else the one their address
 * ends with ("United Kingdom", "France"), else a UK postcode on its own line
 * or ending one. Undefined when nothing says.
 */
export function clientCountry(c: { country?: string; address: string[] }): string | undefined {
  if (isCountry(c.country)) return c.country;
  const lines = c.address.map((l) => l.trim()).filter(Boolean);
  const named = lines.length ? countryFromText(lines[lines.length - 1]) : undefined;
  if (named) return named;
  return lines.slice(-2).some((l) => UK_POSTCODE_LINE.test(l)) ? 'GB' : undefined;
}

/** Where a company sells from, for VAT: a French company with an overseas postcode is in that department, not on the mainland. */
export function companyPlace(c: Pick<Company, 'registeredCountry' | 'country' | 'address'>): string | undefined {
  if (isOverseasDepartment(c.country)) return c.country;
  const legal = legalCountry(c);
  return legal && vatPlace(legal === 'FR' ? frenchPlace(c.address) : legal);
}

/** Where a client is, for VAT: a French address with an overseas postcode is that place. */
export function clientPlace(c: { country?: string; address: string[] }, ours?: string): string | undefined {
  const country = clientCountry(c);
  if (country) return vatPlace(country === 'FR' ? frenchPlace(c.address) : country);
  // French addresses at home leave the country out. Only to ask: a postcode alone never sets a tax.
  if (ours === 'FR' || isOverseasDepartment(ours)) {
    const place = frenchPlace(c.address);
    if (isOverseasDepartment(place)) return place;
  }
  return undefined;
}

/** The question to ask about this client's VAT, when France's overseas rules need one. */
export function taxQuestion(company: Pick<Company, 'registeredCountry' | 'country' | 'address'>, client: { country?: string; address: string[] }): { place: string; ours: string; answers: OverseasAnswer[] } | undefined {
  const ours = companyPlace(company);
  const theirs = clientPlace(client, ours);
  if (!ours || !theirs) return undefined;
  const q = overseasQuestion(ours, theirs);
  return q && { place: theirs, ours, answers: q.answers };
}

/** The rate a company's own lines start with. */
export const companyRate = (c: Company | undefined): number => ownRate(c && companyPlace(c), c?.defaults.taxRate);

/**
 * The tax a document for this client should have, from where you and they are
 * (James, 2026-12-21: a UK company and a UK client started on "No VAT,
 * export"). Same country: tax on each line. Both in the EU with a VAT number:
 * reverse charge. Otherwise: export. Undefined when either country is unknown,
 * or when France's overseas rules depend on what is sold (`taxQuestion`), so
 * the document keeps what it had.
 */
export function taxForClient(company: Company, client: { country?: string; address: string[]; vatNumber?: string }): Company['defaults']['taxMode'] | undefined {
  const ours = companyPlace(company);
  const theirs = clientPlace(client, ours);
  if (!ours || !theirs || overseasQuestion(ours, theirs)) return undefined;
  if (sameVatMarket(ours, theirs)) return isUntaxedPlace(ours) ? 'export-exempt' : 'standard';
  if (EU.has(ours) && EU.has(theirs)) return client.vatNumber?.trim() ? 'reverse-charge' : 'standard';
  return 'export-exempt';
}
