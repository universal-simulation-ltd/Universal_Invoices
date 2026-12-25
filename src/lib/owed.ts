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

/** An invoice past its due date that is not marked paid, cancelled, or credited in full. Due today is not late. */
export function isOverdue(d: InvoiceDoc, documents: InvoiceDoc[], today = todayIso()): boolean {
  if (d.kind !== 'invoice' || d.example || !d.dueDate || d.dueDate >= today) return false;
  if (d.paid || d.status === 'paid' || d.status === 'cancelled') return false;
  return computeTotals(d).gross > 0 && creditedState(d, documents) !== 'full';
}
