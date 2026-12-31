// What was invoiced, the tax on it, and who still owes what: worked out from
// the documents each time, never stored. This is a summary of the documents
// made here, not accounts: money that came in is only what was marked on an
// invoice. One report per currency, because amounts in two do not add up. Pure.

import { computeTotals } from '@unisim/doc';
import { inRange, type DateRange } from './dateRange';
import { todayIso } from './numbering';
import { balanceOf, daysLate, paidSoFar } from './owed';
import type { CurrencyCode, InvoiceDoc } from './types';

export interface Sum {
  net: number;
  tax: number;
  gross: number;
}

export interface OwedRow {
  /** The client's name as the invoices print it. */
  client: string;
  /** Still to pay, all of their invoices. */
  balance: number;
  /** The part of it past its due date. */
  late: number;
  invoices: number;
}

/** What is owed by how long it has been due: not yet, then by 30 days. */
export interface Aged {
  notDue: number;
  to30: number;
  to60: number;
  to90: number;
  over90: number;
}

export interface Report {
  currency: CurrencyCode;
  /** Invoices dated in the range, less the credit notes dated in it. */
  invoiced: Sum;
  /** The same, month by month ("2026-12"), oldest first. Months with nothing are left out. */
  months: ({ month: string } & Sum)[];
  /** Per tax rate, for the documents that charge tax. */
  taxes: { rate: number; base: number; tax: number }[];
  /** Marked as received on the invoices dated in the range. */
  received: number;
  /** Still owed today, on every invoice whatever its date. */
  owed: OwedRow[];
  owedTotal: number;
  aged: Aged;
}

const counts = (d: InvoiceDoc, companyId: string | undefined) =>
  !d.example && d.status !== 'cancelled' && (!companyId || d.companyId === companyId) && (d.kind === 'invoice' || d.kind === 'credit-note');

const blank = (): Sum => ({ net: 0, tax: 0, gross: 0 });
const add = (sum: Sum, t: { net: number; gross: number }, sign: number) => {
  sum.net += sign * t.net;
  sum.gross += sign * t.gross;
  sum.tax += sign * (t.gross - t.net);
};

export function reportsFor(documents: InvoiceDoc[], companyId: string | undefined, range: DateRange, today = todayIso()): Report[] {
  const mine = documents.filter((d) => counts(d, companyId));
  const currencies = [...new Set(mine.map((d) => d.currency))].sort();
  return currencies.map((currency) => {
    const docs = mine.filter((d) => d.currency === currency);
    const invoiced = blank();
    const months = new Map<string, Sum>();
    const rates = new Map<number, { base: number; tax: number }>();
    let received = 0;
    for (const d of docs) {
      if (!inRange(d.date, range)) continue;
      const sign = d.kind === 'credit-note' ? -1 : 1;
      const t = computeTotals(d);
      add(invoiced, t, sign);
      const key = d.date.slice(0, 7);
      if (!months.has(key)) months.set(key, blank());
      add(months.get(key)!, t, sign);
      for (const band of t.taxes) {
        const r = rates.get(band.rate) ?? { base: 0, tax: 0 };
        r.base += sign * band.base;
        r.tax += sign * band.tax;
        rates.set(band.rate, r);
      }
      if (d.kind === 'invoice') received += Math.min(paidSoFar(d), Math.max(0, t.gross));
    }
    const byClient = new Map<string, OwedRow>();
    const aged: Aged = { notDue: 0, to30: 0, to60: 0, to90: 0, over90: 0 };
    for (const d of docs) {
      if (d.kind !== 'invoice') continue;
      const balance = balanceOf(d, documents);
      if (balance <= 0) continue;
      const late = daysLate(d, today);
      const key = d.client.name.trim();
      const row = byClient.get(key.toLowerCase()) ?? { client: key, balance: 0, late: 0, invoices: 0 };
      row.balance += balance;
      row.invoices += 1;
      if (late > 0) row.late += balance;
      byClient.set(key.toLowerCase(), row);
      aged[late <= 0 ? 'notDue' : late <= 30 ? 'to30' : late <= 60 ? 'to60' : late <= 90 ? 'to90' : 'over90'] += balance;
    }
    const owed = [...byClient.values()].sort((a, b) => b.balance - a.balance || a.client.localeCompare(b.client));
    return {
      currency,
      invoiced,
      months: [...months].sort((a, b) => a[0].localeCompare(b[0])).map(([month, sum]) => ({ month, ...sum })),
      taxes: [...rates].sort((a, b) => a[0] - b[0]).map(([rate, r]) => ({ rate, ...r })),
      received,
      owed,
      owedTotal: owed.reduce((sum, r) => sum + r.balance, 0),
      aged,
    };
  });
}

/** One row of a client's statement: an invoice, or a credit note against one. */
export interface StatementRow {
  date: string;
  number: string;
  kind: 'invoice' | 'credit-note';
  dueDate?: string;
  /** The document's total; a credit note's is below nothing. */
  amount: number;
  /** Received on it (invoices). */
  paid: number;
  /** Still to pay on it (invoices; nothing for a credit note, which is counted in its invoice's). */
  balance: number;
}

export interface Statement {
  client: string;
  currency: CurrencyCode;
  rows: StatementRow[];
  /** What the client still owes in this currency. */
  balance: number;
}

/**
 * A client's statement: every invoice and credit note in the range, oldest
 * first, and what is left to pay, one statement per currency. With
 * `openOnly`, only the invoices with something left on them.
 */
export function statementsFor(documents: InvoiceDoc[], companyId: string | undefined, client: string, range: DateRange = {}, openOnly = false): Statement[] {
  const name = client.trim().toLowerCase();
  const theirs = documents.filter((d) => counts(d, companyId) && d.client.name.trim().toLowerCase() === name && inRange(d.date, range));
  return [...new Set(theirs.map((d) => d.currency))].sort().map((currency) => {
    const rows: StatementRow[] = theirs
      .filter((d) => d.currency === currency)
      .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))
      .map((d) => {
        const gross = computeTotals(d).gross;
        if (d.kind === 'credit-note') return { date: d.date, number: d.number, kind: 'credit-note' as const, amount: -gross, paid: 0, balance: 0 };
        return { date: d.date, number: d.number, kind: 'invoice' as const, dueDate: d.dueDate, amount: gross, paid: Math.min(paidSoFar(d), Math.max(0, gross)), balance: balanceOf(d, documents) };
      })
      .filter((r) => !openOnly || r.balance > 0);
    return { client: client.trim(), currency, rows, balance: rows.reduce((sum, r) => sum + r.balance, 0) };
  }).filter((s) => s.rows.length > 0);
}
