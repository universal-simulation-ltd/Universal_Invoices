// An invoice made again on a rhythm (a monthly retainer, a yearly licence).
// Nothing runs in the background and nothing is sent: when a copy is due, the
// Documents list says so and one press makes it. Pure.

import { duplicateDocument } from './convert';
import { addDays, todayIso } from './numbering';
import type { Company, InvoiceDoc, RepeatEvery } from './types';
import { msg } from '../i18n/tr';

export const REPEATS: { value: RepeatEvery; label: string }[] = [
  { value: 'week', label: msg('Every week') },
  { value: 'month', label: msg('Every month') },
  { value: 'quarter', label: msg('Every 3 months') },
  { value: 'year', label: msg('Every year') },
];

const MONTHS: Record<Exclude<RepeatEvery, 'week'>, number> = { month: 1, quarter: 3, year: 12 };
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The date one step on. A month's step keeps the day where the month has it,
 * and stops at the month's last day where it has not: 31 January, then 28
 * February. `anchorDay` is the day to come back to (31), so March is the 31st
 * again and not the 28th.
 */
export function stepDate(iso: string, every: RepeatEvery, anchorDay?: number): string {
  if (every === 'week') return addDays(iso, 7);
  const [y, m, d] = iso.split('-').map(Number);
  const months = y * 12 + (m - 1) + MONTHS[every];
  const year = Math.floor(months / 12);
  const month = (months % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${pad(month)}-${pad(Math.min(anchorDay ?? d, last))}`;
}

/** The invoices with a copy due today or earlier. Examples and cancelled ones never are. */
export function dueRepeats(documents: InvoiceDoc[], today = todayIso()): InvoiceDoc[] {
  return documents.filter((d) => d.kind === 'invoice' && !d.example && d.status !== 'cancelled' && !!d.recurring && d.recurring.next <= today);
}

/** How many copies a press makes for one invoice at most, however long the app was closed. */
export const MAX_CATCH_UP = 12;

/**
 * The copies due for `source` up to `today`, each dated the day it fell due,
 * with a new number and the same gap to its due date. The source keeps the
 * rhythm, moved on past today. Money received, the signed copy, when it was
 * sent and its reminders belong to the original and stay behind.
 */
export function makeRepeats(source: InvoiceDoc, company: Company, today = todayIso()): { docs: InvoiceDoc[]; company: Company; source: InvoiceDoc } {
  const docs: InvoiceDoc[] = [];
  if (!source.recurring) return { docs, company, source };
  const { every } = source.recurring;
  const anchor = Number(source.date.slice(8, 10)) || undefined;
  const gap = source.dueDate ? Math.round((Date.parse(source.dueDate) - Date.parse(source.date)) / 86_400_000) : undefined;
  let next = source.recurring.next;
  let from = company;
  while (next <= today && docs.length < MAX_CATCH_UP) {
    const out = duplicateDocument(source, from, next);
    from = out.company;
    docs.push({ ...out.doc, ...(gap !== undefined && gap >= 0 ? { dueDate: addDays(next, gap) } : {}) });
    next = stepDate(next, every, anchor);
  }
  // Further behind than the cap: the rhythm starts again from today, not with a burst.
  while (next <= today) next = stepDate(next, every, anchor);
  return { docs, company: from, source: { ...source, recurring: { every, next } } };
}
