// Document numbers. A pattern per company per kind, with its own counter:
// "INV-{YEAR}{MONTH}{DAY}-{N:3}" → INV-20261103-010 (the default), or
// "DEV-{YEAR}{MONTH}{DAY}-{N:5}" → DEV-20260727-00406 (the Sellsy shape).
//
// The tokens were short codes until 2026-11-30 ({YYYY} {MM} {DD} {YY}); James
// asked for words. Both work everywhere, so a pattern saved before reads the
// same; the company form shows (and saves) the words.

import type { BusinessDocKind, BusinessDocLanguage, Company, InvoiceDoc, Numbering } from './types';

/** Every token, old and new: {YEAR} {YEAR:2} {MONTH} {DAY} {N} {N:3}, and {YYYY} {YY} {MM} {DD}. */
const TOKEN = /\{(YEAR(?::2)?|MONTH|DAY|YYYY|YY|MM|DD|N(?::(\d+))?)\}/g;
const TOKEN_SPLIT = /(\{(?:YEAR(?::2)?|MONTH|DAY|YYYY|YY|MM|DD|N(?::\d+)?)\})/;

export function formatNumber(pattern: string, isoDate: string, n: number): string {
  const [yyyy = '0000', mm = '00', dd = '00'] = isoDate.split('-');
  return pattern.replace(TOKEN, (_, token: string, pad?: string) => {
    switch (token) {
      case 'YEAR':
      case 'YYYY':
        return yyyy;
      case 'YEAR:2':
      case 'YY':
        return yyyy.slice(-2);
      case 'MONTH':
      case 'MM':
        return mm;
      case 'DAY':
      case 'DD':
        return dd;
      default:
        return String(n).padStart(pad ? Number(pad) : 1, '0');
    }
  });
}

/** A pattern with the old short codes in words: "{YYYY}{MM}{DD}" → "{YEAR}{MONTH}{DAY}". */
export const wordyPattern = (pattern: string) =>
  pattern.replace(/\{YYYY\}/g, '{YEAR}').replace(/\{YY\}/g, '{YEAR:2}').replace(/\{MM\}/g, '{MONTH}').replace(/\{DD\}/g, '{DAY}');

/**
 * Starting patterns. French ones use the French document names' initials
 * (DEVis, PROforma, FACture, AVoir, Bon de Livraison) — what a French accountant
 * expects to see; English ones the English names'. The counter is padded to
 * three digits and starts at 10 (James, 2026-11-03: "starting at 10 makes it
 * look like other documents have been done"); past 999 it just grows.
 */
export function defaultNumbering(language: BusinessDocLanguage): Record<BusinessDocKind, Numbering> {
  const p = language === 'fr'
    ? { quote: 'DEV', estimate: 'DEV', proforma: 'PRO', invoice: 'FAC', 'credit-note': 'AV', 'delivery-note': 'BL' }
    : { quote: 'QUO', estimate: 'EST', proforma: 'PRO', invoice: 'INV', 'credit-note': 'CN', 'delivery-note': 'DN' };
  const out = {} as Record<BusinessDocKind, Numbering>;
  for (const kind of Object.keys(p) as BusinessDocKind[]) {
    // Three digits (James, 2026-11-30: "set default N:X as N:3").
    out[kind] = { pattern: `${p[kind]}-{YEAR}{MONTH}{DAY}-{N:3}`, next: 10 };
  }
  return out;
}

/**
 * A company saved before credit notes (2026-12-25) gets their numbers: its own
 * invoice pattern with CN (AV in French) in place of the letters it starts
 * with, so the shape, and a shared company's initials, stay. The rest of its
 * numbering is untouched. Returns the same company when there is nothing to add.
 */
export function withCreditNumbering<C extends Pick<Company, 'numbering' | 'defaults' | 'sharedFrom'>>(company: C): C {
  if (company.numbering['credit-note']) return company;
  const prefix = company.defaults.language === 'fr' ? 'AV' : 'CN';
  const invoice = company.numbering.invoice?.pattern ?? '';
  const pattern = /^[A-Za-z]+/.test(invoice) ? invoice.replace(/^[A-Za-z]+/, prefix) : invoice ? `${prefix}-${invoice}` : defaultNumbering(company.defaults.language)['credit-note'].pattern;
  return { ...company, numbering: { ...company.numbering, 'credit-note': { pattern, next: company.sharedFrom ? 1 : 10 } } };
}

/** ISO date `days` after `iso`. Noon UTC, so no time zone can move the day. */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Today in the browser's own time zone, as ISO. */
export function todayIso(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * A number from somewhere else that fits the pattern (an imported
 * DEV-20260927-00411 against DEV-{YYYY}{MM}{DD}-{N:5}) moves the counter past
 * it, so the next one made here carries on the sequence instead of going
 * back to 1. Returns the counter unchanged when it does not fit.
 */
export function counterAfter(numbering: Numbering, number: string): Numbering {
  const used = counterIn(numbering.pattern, number);
  return used !== undefined && used >= numbering.next ? { ...numbering, next: used + 1 } : numbering;
}

const matchers = new Map<string, { re: RegExp; group: number } | null>();
/** The counter a number carries, when it fits the pattern: 406 for DEV-20260727-00406 against DEV-{YEAR}{MONTH}{DAY}-{N:5}. */
export function counterIn(pattern: string, number: string): number | undefined {
  if (!matchers.has(pattern)) {
    let groups = 0;
    let n = -1;
    const source = pattern
      .split(TOKEN_SPLIT)
      .map((part, i) => {
        if (i % 2 === 0) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        groups++;
        if (part.startsWith('{N')) n = groups;
        return part === '{YYYY}' || part === '{YEAR}' ? '(\\d{4})' : part.startsWith('{N') ? '(\\d+)' : '(\\d{2})';
      })
      .join('');
    matchers.set(pattern, n > 0 ? { re: new RegExp(`^${source}$`), group: n } : null);
  }
  const m = matchers.get(pattern);
  const hit = m ? number.trim().match(m.re) : null;
  return hit ? Number(hit[m!.group]) : undefined;
}

/**
 * Never hand out a number twice (James, 2026-11-30: a new quote got
 * QUO-20261130-002 again although the counter read 3). Each counter is moved
 * past the highest number of the company's documents that fits its pattern
 * — whatever kind they are, since a French quote and estimate share DEV — so
 * a counter that went backwards (an older copy of the company winning a
 * merge, a form saved over a newer counter, another tab) cannot reissue one.
 */
export function catchUpCounters<C extends { id: string; numbering: Record<BusinessDocKind, Numbering> }>(
  company: C,
  documents: Pick<InvoiceDoc, 'companyId' | 'number'>[],
): C {
  const numbers = documents.filter((d) => d.companyId === company.id).map((d) => d.number);
  let changed = false;
  const numbering = { ...company.numbering };
  for (const kind of Object.keys(numbering) as BusinessDocKind[]) {
    const n = numbering[kind];
    let next = n.next;
    for (const number of numbers) {
      const used = counterIn(n.pattern, number);
      if (used !== undefined && used >= next) next = used + 1;
    }
    if (next !== n.next) {
      numbering[kind] = { ...n, next };
      changed = true;
    }
  }
  return changed ? { ...company, numbering } : company;
}

/**
 * Two copies of one company meeting (the online copy, a backup): whichever
 * row wins, each counter keeps the HIGHER of the two while the pattern is the
 * same — a counter only ever goes forward by itself.
 */
export function maxCounters(winner: Record<BusinessDocKind, Numbering>, other: Record<BusinessDocKind, Numbering> | undefined): Record<BusinessDocKind, Numbering> {
  if (!other) return winner;
  let changed = false;
  const out = { ...winner };
  for (const kind of new Set([...Object.keys(out), ...Object.keys(other)]) as Set<BusinessDocKind>) {
    const o = other[kind];
    // A kind only one copy has (credit notes, from a device on an older version): kept.
    if (!out[kind]) {
      out[kind] = o;
      changed = true;
      continue;
    }
    if (o && wordyPattern(o.pattern) === wordyPattern(out[kind].pattern) && o.next > out[kind].next) {
      out[kind] = { ...out[kind], next: o.next };
      changed = true;
    }
  }
  return changed ? out : winner;
}
