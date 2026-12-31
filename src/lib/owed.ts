// What an invoice still asks for: past its due date and not marked paid
// (overdue), or taken back by credit notes. Worked out from the documents
// each time, never stored, so nothing already saved changes. Pure.

import { computeTotals } from '@unisim/doc';
import { todayIso } from './numbering';
import type { InvoiceDoc } from './types';

/** The credit notes made for this invoice: made from it here, or naming its number. */
export function creditNotesFor(invoice: InvoiceDoc, documents: InvoiceDoc[]): InvoiceDoc[] {
  if (invoice.kind !== 'invoice') return [];
  const number = invoice.number.trim().toLowerCase();
  return documents.filter(
    (d) =>
      d.kind === 'credit-note' &&
      d.companyId === invoice.companyId &&
      // Its number says which invoice; a link alone counts only while none is typed.
      (d.creditOf?.number.trim() ? !!number && d.creditOf.number.trim().toLowerCase() === number : d.sourceId === invoice.id),
  );
}

export type Credited = 'none' | 'part' | 'full';

/** How much of an invoice its credit notes take back. Another currency's are not counted. */
export function creditedState(invoice: InvoiceDoc, documents: InvoiceDoc[]): Credited {
  const notes = creditNotesFor(invoice, documents).filter((d) => d.currency === invoice.currency);
  const taken = notes.reduce((sum, d) => sum + computeTotals(d).gross, 0);
  if (taken <= 0) return 'none';
  return taken >= computeTotals(invoice).gross ? 'full' : 'part';
}

/** What has come in on a document: all of it once it is marked paid, else its payments added up. */
export function paidSoFar(d: InvoiceDoc): number {
  if (d.paid || d.status === 'paid') return Math.max(0, computeTotals(d).gross);
  return (d.payments ?? []).reduce((sum, p) => sum + Math.max(0, Math.round(p.amount || 0)), 0);
}

/**
 * What an invoice still asks for: its total, less what has come in and what
 * its credit notes (in its own currency) take back. Never below nothing; a
 * cancelled invoice asks for nothing.
 */
export function balanceOf(invoice: InvoiceDoc, documents: InvoiceDoc[]): number {
  if (invoice.status === 'cancelled') return 0;
  const credited = creditNotesFor(invoice, documents)
    .filter((d) => d.currency === invoice.currency)
    .reduce((sum, d) => sum + computeTotals(d).gross, 0);
  return Math.max(0, computeTotals(invoice).gross - paidSoFar(invoice) - Math.max(0, credited));
}

/** Some money has come in, and not all of it. */
export const isPartPaid = (d: InvoiceDoc) => !d.paid && d.status !== 'paid' && paidSoFar(d) > 0;

/** An invoice past its due date with something still to pay: not paid, cancelled, or credited in full. Due today is not late. */
export function isOverdue(d: InvoiceDoc, documents: InvoiceDoc[], today = todayIso()): boolean {
  if (d.kind !== 'invoice' || d.example || !d.dueDate || d.dueDate >= today) return false;
  if (d.paid || d.status === 'paid' || d.status === 'cancelled') return false;
  return computeTotals(d).gross > 0 && balanceOf(d, documents) > 0;
}

/** Whole days an invoice is past its due date: 0 when it is not. */
export function daysLate(d: InvoiceDoc, today = todayIso()): number {
  if (!d.dueDate || d.dueDate >= today) return 0;
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${d.dueDate}T00:00:00Z`)) / 86_400_000);
}
