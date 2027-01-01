// jobs.ts: the phone app's view of the documents, as JOBS.
//
// Universal Business (the phone app built on this code base, Docs_UNI_SIM/
// plan-business.md) opens on a list of jobs and what each one needs next, not
// on a list of documents. A job is a journey (lib/journey.ts): the documents
// linked by "Make… from this". Nothing here is stored: it is worked out from
// the documents each time, so the website and the phone can never disagree.
// Pure.

import { computeTotals, formatMoney, wantsDecimals } from '@unisim/doc';
import { groupByJourney } from '../lib/journey';
import { isOverdue } from '../lib/owed';
import { todayIso } from '../lib/numbering';
import type { InvoiceDoc } from '../lib/types';
import { msg } from '../i18n/tr';

/** The four marks on a job's track, in order. */
export const STAGES = ['quote', 'signed', 'invoice', 'paid'] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_NAMES: Record<Stage, string> = {
  quote: msg('Quote'),
  signed: msg('Signed'),
  invoice: msg('Invoice'),
  paid: msg('Paid'),
};

/** Whose move it is. `late` is yours too: an invoice past its due date. */
export type Turn = 'you' | 'late' | 'waiting' | 'done';

export type NextKey = 'send-quote' | 'await-signature' | 'make-invoice' | 'await-payment' | 'overdue' | 'paid' | 'declined';

export const NEXT_WORDS: Record<NextKey, string> = {
  'send-quote': msg('Send the quote'),
  'await-signature': msg('Waiting for a signature'),
  'make-invoice': msg('Make the invoice'),
  'await-payment': msg('Waiting to be paid'),
  overdue: msg('Overdue'),
  paid: msg('Paid'),
  declined: msg('Declined'),
};

export interface Job {
  /** The first document's id: stable for as long as the job lasts. */
  id: string;
  /** Its documents, in journey order (estimate to delivery note). */
  docs: InvoiceDoc[];
  client: string;
  subject: string;
  example: boolean;
  /** Which marks on the track are reached. */
  reached: Record<Stage, boolean>;
  delivered: boolean;
  next: NextKey;
  turn: Turn;
  /** The invoice still to be paid, when there is one. */
  unpaid?: InvoiceDoc;
  /** The document whose total stands for the job: the latest invoice, else the latest priced one. */
  priced?: InvoiceDoc;
  /** Newest change in it, for the order of the list. */
  touched: number;
}

const PRICED = new Set(['estimate', 'quote', 'proforma', 'invoice']);
const isPaid = (d: InvoiceDoc) => !!d.paid || d.status === 'paid';
const live = (d: InvoiceDoc) => d.status !== 'cancelled';

export function jobOf(docs: InvoiceDoc[], all: InvoiceDoc[], today = todayIso()): Job {
  const kept = docs.filter(live);
  const offers = kept.filter((d) => d.kind === 'estimate' || d.kind === 'quote' || d.kind === 'proforma');
  const invoices = kept.filter((d) => d.kind === 'invoice');
  const unpaid = invoices.find((d) => !isPaid(d));
  const signed = kept.some((d) => !!d.signed || (d.kind !== 'invoice' && d.status === 'accepted'));
  const paid = invoices.length > 0 && !unpaid;
  const reached = { quote: offers.length > 0, signed, invoice: invoices.length > 0, paid };

  let next: NextKey;
  let turn: Turn;
  if (paid) [next, turn] = ['paid', 'done'];
  else if (unpaid) [next, turn] = isOverdue(unpaid, all, today) ? ['overdue', 'late'] : ['await-payment', 'waiting'];
  else if (signed) [next, turn] = ['make-invoice', 'you'];
  else if (offers.length && offers.every((d) => d.status === 'declined')) [next, turn] = ['declined', 'done'];
  else if (offers.some((d) => d.status === 'sent')) [next, turn] = ['await-signature', 'waiting'];
  else if (offers.length) [next, turn] = ['send-quote', 'you'];
  else [next, turn] = ['make-invoice', 'you'];

  const priced = [...invoices].pop() ?? [...kept].reverse().find((d) => PRICED.has(d.kind));
  const head = docs[0];
  const named = [...docs].reverse().find((d) => d.client.name.trim());
  const titled = [...docs].reverse().find((d) => d.subject.trim());
  return {
    id: head.id,
    docs,
    client: named?.client.name.trim() ?? '',
    subject: titled?.subject.trim() ?? '',
    example: docs.every((d) => !!d.example),
    reached,
    delivered: kept.some((d) => d.kind === 'delivery-note'),
    next,
    turn,
    unpaid,
    priced,
    touched: Math.max(...docs.map((d) => d.updatedAt ?? d.createdAt)),
  };
}

/** Every job, newest change first. Credit notes ride with their invoice's job; one alone is not a job. */
export function jobsOf(documents: InvoiceDoc[], today = todayIso()): Job[] {
  return groupByJourney(documents, documents)
    .filter((docs) => docs.some((d) => d.kind !== 'credit-note'))
    .map((docs) => jobOf(docs, documents, today))
    .sort((a, b) => b.touched - a.touched);
}

export interface JobSections {
  /** Your move, late ones first. */
  yours: Job[];
  waiting: Job[];
  done: Job[];
}

export function sectionsOf(jobs: Job[]): JobSections {
  const late = jobs.filter((j) => j.turn === 'late');
  return {
    yours: [...late, ...jobs.filter((j) => j.turn === 'you')],
    waiting: jobs.filter((j) => j.turn === 'waiting'),
    done: jobs.filter((j) => j.turn === 'done'),
  };
}

/** A document's total as it prints, in its own currency. */
export function totalOf(doc: InvoiceDoc): string {
  return formatMoney(computeTotals(doc).gross, doc.currency, doc.numberStyle, wantsDecimals({ ...doc, decimals: undefined }));
}

/** The total before tax, written the way the lines and the total are (its pence shown when theirs are). */
export function netOf(doc: InvoiceDoc): string {
  return formatMoney(computeTotals(doc).net, doc.currency, doc.numberStyle, wantsDecimals({ ...doc, decimals: undefined }));
}

/** What is owed, per currency (never added across currencies), largest first. */
export function owedTotals(jobs: Job[]): { currency: string; text: string; late: boolean }[] {
  const sums = new Map<string, { gross: number; sample: InvoiceDoc; late: boolean }>();
  for (const j of jobs) {
    if (!j.unpaid || j.example) continue;
    const at = sums.get(j.unpaid.currency);
    const gross = computeTotals(j.unpaid).gross;
    if (at) {
      at.gross += gross;
      at.late ||= j.turn === 'late';
    } else sums.set(j.unpaid.currency, { gross, sample: j.unpaid, late: j.turn === 'late' });
  }
  return [...sums.entries()]
    .sort((a, b) => b[1].gross - a[1].gross)
    .map(([currency, s]) => ({ currency, late: s.late, text: formatMoney(s.gross, s.sample.currency, s.sample.numberStyle, wantsDecimals({ ...s.sample, decimals: undefined })) }));
}
