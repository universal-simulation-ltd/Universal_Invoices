import { BUSINESS_LABELS } from '@unisim/doc';
import { describe, expect, it } from 'vitest';
import { convertDocument, newDocument, pdfFingerprint, toBusinessDoc } from './convert';
import { exampleData } from './example';
import { journeyOf, stepsOf } from './journey';
import { upgrade } from './legacy';
import { maxCounters, withCreditNumbering } from './numbering';
import { creditedState, isOverdue } from './owed';
import { layoutPdf } from './pdf';
import type { Company, InvoiceDoc, Numbering } from './types';

const company = (patch: Partial<Company> = {}): Company => ({ ...exampleData('2026-12-01').company, example: undefined, id: 'co', ...patch });
const invoice = (patch: Partial<InvoiceDoc> = {}): InvoiceDoc => ({
  ...newDocument('invoice', company(), '2026-11-01').doc,
  id: 'inv',
  number: 'INV-1',
  dueDate: '2026-12-01',
  lines: [{ id: 'l', code: '', description: 'Work', quantity: 1, unit: '', unitPrice: 10000, taxRate: 20 }],
  notes: 'Delivery in March',
  ...patch,
});
const words = (d: InvoiceDoc) => JSON.stringify(layoutPdf(d));

describe('overdue', () => {
  const today = '2026-12-25';
  it('is an invoice past its due date, not paid, cancelled or an example', () => {
    expect(isOverdue(invoice(), [], today)).toBe(true);
    expect(isOverdue(invoice({ dueDate: today }), [], today)).toBe(false);
    expect(isOverdue(invoice({ dueDate: undefined }), [], today)).toBe(false);
    expect(isOverdue(invoice({ paid: {} }), [], today)).toBe(false);
    expect(isOverdue(invoice({ status: 'paid' }), [], today)).toBe(false);
    expect(isOverdue(invoice({ status: 'cancelled' }), [], today)).toBe(false);
    expect(isOverdue(invoice({ example: true }), [], today)).toBe(false);
    expect(isOverdue({ ...invoice(), kind: 'proforma' }, [], today)).toBe(false);
  });
  it('stops once credited in full, not in part', () => {
    const inv = invoice();
    const note = convertDocument(inv, 'credit-note', company(), today).doc;
    expect(creditedState(inv, [inv, note])).toBe('full');
    expect(isOverdue(inv, [inv, note], today)).toBe(false);
    const part = { ...note, lines: [{ ...note.lines[0], unitPrice: 4000 }] };
    expect(creditedState(inv, [inv, part])).toBe('part');
    expect(isOverdue(inv, [inv, part], today)).toBe(true);
    // Pointed at another invoice by hand: not this one's any more.
    expect(creditedState(inv, [inv, { ...note, creditOf: { number: 'INV-2' } }])).toBe('none');
    expect(creditedState(inv, [inv, { ...note, currency: 'USD' }])).toBe('none');
  });
});

describe('credit notes', () => {
  it('start as the whole invoice, name it, take their own number and leave the invoice alone', () => {
    const inv = invoice({ paid: { date: '2026-12-02' }, deposit: { percent: 50 } });
    const before = structuredClone(inv);
    const { doc, company: next } = convertDocument(inv, 'credit-note', company(), '2026-12-25');
    expect(doc).toMatchObject({ kind: 'credit-note', number: 'CN-20261225-010', creditOf: { number: 'INV-1', date: '2026-11-01' }, sourceId: 'inv', notes: '' });
    expect(doc.paid).toBeUndefined();
    expect(doc.deposit).toBeUndefined();
    expect(doc.dueDate).toBeUndefined();
    expect(next.numbering['credit-note'].next).toBe(11);
    expect(next.numbering.invoice).toEqual(company().numbering.invoice);
    expect(inv).toEqual(before);
  });
  it('print their own words, no bank details, and put the invoice’s words back', () => {
    const own = structuredClone(BUSINESS_LABELS.en.kind);
    const doc = convertDocument(invoice(), 'credit-note', company(), '2026-12-25').doc;
    const text = words(doc);
    expect(text).toContain('Credit note CN-20261225-010');
    expect(text).toContain('Credits invoice: INV-1, 01/11/2026');
    expect(text).toContain('Total credited');
    expect(text).not.toContain('Example Bank');
    expect(words({ ...doc, language: 'fr' })).toContain('Avoir CN-');
    expect(BUSINESS_LABELS.en.kind).toEqual(own);
    expect(words(invoice())).toContain('Invoice INV-1');
    expect(toBusinessDoc(invoice()).kind).toBe('invoice');
  });
  it('are not a step of the project, but belong to it', () => {
    const inv = invoice();
    const note = convertDocument(inv, 'credit-note', company(), '2026-12-25').doc;
    const j = journeyOf(inv, [inv, note]);
    expect(j.members).toHaveLength(2);
    expect(stepsOf(j).map((s) => s.kind)).toEqual(['estimate', 'quote', 'proforma', 'invoice', 'delivery-note']);
  });
  it('change the fingerprint only when they name an invoice', () => {
    const doc = convertDocument(invoice(), 'credit-note', company(), '2026-12-25').doc;
    expect(pdfFingerprint(doc)).not.toBe(pdfFingerprint({ ...doc, creditOf: undefined }));
  });
});

describe('numbering for companies from before credit notes', () => {
  const old = (invoicePattern: string, patch: Partial<Company> = {}) => {
    const numbering = { ...company().numbering, invoice: { pattern: invoicePattern, next: 41 } } as Record<string, Numbering>;
    delete numbering['credit-note'];
    return company({ numbering: numbering as Company['numbering'], ...patch });
  };
  it('follows the invoice pattern and leaves every other counter as it was', () => {
    const c = old('FAC-{YEAR}-{N:5}', { defaults: { ...company().defaults, language: 'fr' } });
    const up = upgrade({ companies: [c] }).companies[0];
    expect(up.numbering['credit-note']).toEqual({ pattern: 'AV-{YEAR}-{N:5}', next: 10 });
    expect({ ...up.numbering, 'credit-note': undefined }).toEqual({ ...c.numbering, 'credit-note': undefined });
    expect(up.updatedAt).toBe(c.updatedAt);
    expect(withCreditNumbering(up)).toBe(up);
    expect(withCreditNumbering(old('{YEAR}/{N}')).numbering['credit-note'].pattern).toBe('CN-{YEAR}/{N}');
  });
  it('keeps a shared company’s initials, and starts at 1 like its others', () => {
    const c = old('INV-{YEAR}-{N:3}-JB', { sharedFrom: {} as Company['sharedFrom'] });
    expect(withCreditNumbering(c).numbering['credit-note']).toEqual({ pattern: 'CN-{YEAR}-{N:3}-JB', next: 1 });
  });
  it('is not lost to an older copy of the company winning a merge', () => {
    const c = old('INV-{N}');
    const up = withCreditNumbering(c).numbering;
    expect(maxCounters(c.numbering, { ...up, 'credit-note': { ...up['credit-note'], next: 14 } })['credit-note'].next).toBe(14);
  });
});
