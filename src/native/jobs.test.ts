import { describe, expect, it } from 'vitest';
import { exampleData } from '../lib/example';
import type { InvoiceDoc } from '../lib/types';
import { jobOf, jobsOf, owedTotals, sectionsOf } from './jobs';

const TODAY = '2026-12-31';
const base = exampleData(TODAY).doc;
let n = 0;
const doc = (patch: Partial<InvoiceDoc>): InvoiceDoc => {
  n += 1;
  return { ...base, example: undefined, id: `d${n}`, createdAt: n, updatedAt: n, sourceId: undefined, signed: undefined, paid: undefined, status: 'draft', ...patch };
};
const signedMark = { file: { id: 'f', name: 's.pdf', type: 'application/pdf', size: 1, at: 1 }, fingerprint: 'x', at: 1 } as unknown as InvoiceDoc['signed'];

describe('a job', () => {
  it('starts as a quote that is yours to send', () => {
    const q = doc({ kind: 'quote' });
    const job = jobOf([q], [q], TODAY);
    expect(job.next).toBe('send-quote');
    expect(job.turn).toBe('you');
    expect(job.reached).toEqual({ quote: true, signed: false, invoice: false, paid: false });
  });

  it('waits once the quote is sent, and is yours again once it is signed', () => {
    const sent = doc({ kind: 'quote', status: 'sent' });
    expect(jobOf([sent], [sent], TODAY).next).toBe('await-signature');
    const signed = doc({ kind: 'quote', status: 'sent', signed: signedMark });
    const job = jobOf([signed], [signed], TODAY);
    expect(job.next).toBe('make-invoice');
    expect(job.reached.signed).toBe(true);
  });

  it('follows its invoice: waiting, overdue, paid', () => {
    const q = doc({ kind: 'quote', status: 'accepted' });
    const due = doc({ kind: 'invoice', sourceId: q.id, status: 'sent', dueDate: '2027-01-30' });
    expect(jobOf([q, due], [q, due], TODAY).next).toBe('await-payment');
    const late = { ...due, dueDate: '2026-12-01' };
    const job = jobOf([q, late], [q, late], TODAY);
    expect(job.next).toBe('overdue');
    expect(job.turn).toBe('late');
    const paid = { ...late, paid: { date: TODAY }, status: 'paid' as const };
    expect(jobOf([q, paid], [q, paid], TODAY).turn).toBe('done');
  });

  it('is finished when every offer was declined', () => {
    const q = doc({ kind: 'quote', status: 'declined' });
    expect(jobOf([q], [q], TODAY).next).toBe('declined');
  });
});

describe('the list', () => {
  it('is one job per journey, late ones first under yours', () => {
    const q1 = doc({ kind: 'quote' });
    const q2 = doc({ kind: 'quote', status: 'accepted' });
    const inv = doc({ kind: 'invoice', sourceId: q2.id, status: 'sent', dueDate: '2026-12-01' });
    const alone = doc({ kind: 'credit-note' });
    const jobs = jobsOf([q1, q2, inv, alone], TODAY);
    expect(jobs).toHaveLength(2);
    const s = sectionsOf(jobs);
    expect(s.yours.map((j) => j.turn)).toEqual(['late', 'you']);
    expect(s.waiting).toEqual([]);
  });

  it('adds what is owed per currency and leaves the example out', () => {
    const a = doc({ kind: 'invoice', status: 'sent', currency: 'GBP' });
    const b = doc({ kind: 'invoice', status: 'sent', currency: 'GBP' });
    const c = doc({ kind: 'invoice', status: 'sent', currency: 'EUR' });
    const ex = doc({ kind: 'invoice', status: 'sent', currency: 'USD', example: true });
    const owed = owedTotals(jobsOf([a, b, c, ex], TODAY));
    expect(owed.map((o) => o.currency).sort()).toEqual(['EUR', 'GBP']);
  });
});
