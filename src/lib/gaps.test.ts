// Payments so far, sending and reminders, invoices made again, reports and
// statements, more languages and currencies, the accent colour, and the
// French late-payment wording (2026-12-31).
import { describe, expect, it } from 'vitest';
import { newDocument, pdfFingerprint, toBusinessDoc } from './convert';
import { exampleData } from './example';
import { toFacturX } from './facturx';
import { frenchLateWording, hasLateWording, withLateWording } from './legal';
import { balanceOf, daysLate, isOverdue, isPartPaid, paidSoFar } from './owed';
import { layoutPdf, renderPdf } from './pdf';
import { dueRepeats, makeRepeats, stepDate } from './recurring';
import { reportsFor, statementsFor } from './reports';
import { mailtoHref, reminderMail, sendMail } from './send';
import { CURRENCY_CHOICES, DOC_LANGUAGES, type Company, type InvoiceDoc } from './types';
import { printedUnit } from './units';

const company = (patch: Partial<Company> = {}): Company => ({ ...exampleData('2026-12-01').company, example: undefined, id: 'co', ...patch });
const invoice = (patch: Partial<InvoiceDoc> = {}): InvoiceDoc => ({
  ...newDocument('invoice', company(), '2026-11-01').doc,
  id: 'inv',
  number: 'INV-1',
  dueDate: '2026-12-01',
  language: 'en',
  numberStyle: 'en',
  currency: 'GBP',
  taxMode: 'standard',
  client: { name: 'Acme Ltd', address: ['1 High Street', 'London', 'United Kingdom'], reference: '', contact: { name: 'Sam', role: '', email: 'sam@acme.example' } },
  lines: [{ id: 'l', code: '', description: 'Work', quantity: 1, unit: '', unitPrice: 10000, taxRate: 20 }],
  ...patch,
});
const words = (d: InvoiceDoc) => JSON.stringify(layoutPdf(d));
const today = '2026-12-25';

describe('payments so far', () => {
  const part = invoice({ payments: [{ id: 'a', date: '2026-11-20', amount: 5000 }, { id: 'b', amount: 1000 }] });
  it('adds up, leaves a balance, and still counts as late', () => {
    expect(paidSoFar(part)).toBe(6000);
    expect(balanceOf(part, [part])).toBe(6000);
    expect(isPartPaid(part)).toBe(true);
    expect(isOverdue(part, [part], today)).toBe(true);
    expect(daysLate(part, today)).toBe(24);
  });
  it('covering the total is not late, and never goes below nothing', () => {
    const all = invoice({ payments: [{ id: 'a', amount: 99999 }] });
    expect(balanceOf(all, [all])).toBe(0);
    expect(isOverdue(all, [all], today)).toBe(false);
    expect(paidSoFar(invoice({ paid: {} }))).toBe(12000);
    expect(isPartPaid(invoice({ paid: {}, payments: part.payments }))).toBe(false);
  });
  it('prints a row each and the balance; paid in full prints its own rows', () => {
    const w = words(part);
    expect(w).toContain('Paid on 20/11/2026');
    expect(w).toContain('Balance due');
    expect(w).toContain('"£60"');
    expect(toBusinessDoc(invoice({ paid: {}, payments: part.payments })).payments).toBeUndefined();
    expect(toBusinessDoc({ ...part, kind: 'quote' }).payments).toBeUndefined();
  });
  it('changes the fingerprint only when there is one', () => {
    expect(pdfFingerprint(invoice({ payments: [] }))).toBe(pdfFingerprint(invoice()));
    expect(pdfFingerprint(part)).not.toBe(pdfFingerprint(invoice()));
  });
  it('is the prepaid amount in Factur-X', () => {
    const fr = invoice({
      issuer: { ...invoice().issuer, address: ['1 rue de la Paix', '75002 Paris', 'France'], legalIds: { vat: 'FR12345678901', registration: '12345678900012' }, registeredCountry: 'FR' },
      client: { ...invoice().client, address: ['2 rue Neuve', '69001 Lyon', 'France'], vatNumber: 'FR98765432109' },
      currency: 'EUR',
      payments: part.payments,
    });
    const { xml } = toFacturX(fr);
    expect(xml).toContain('<ram:TotalPrepaidAmount>60.00</ram:TotalPrepaidAmount>');
    expect(xml).toContain('<ram:DuePayableAmount>60.00</ram:DuePayableAmount>');
  });
});

describe('sending and reminders', () => {
  it('writes the message in the document’s language, to the contact', () => {
    const mail = sendMail(invoice(), { link: 'https://example.test/d/1' });
    expect(mail.to).toBe('sam@acme.example');
    expect(mail.subject).toBe(`Invoice INV-1 from ${invoice().issuer.name}`);
    expect(mail.body).toContain('Hello Sam,');
    expect(mail.body).toContain('Invoice INV-1 of 01/11/2026, for £120.00.');
    expect(mail.body).toContain('It is due on 01/12/2026.');
    expect(mail.body).toContain('https://example.test/d/1');
    expect(mail.body).not.toMatch(/\n\n\n/);
    const de = sendMail(invoice({ language: 'de', numberStyle: 'fr', currency: 'EUR' }));
    expect(de.body).toContain('Guten Tag Sam,');
    expect(de.body).toContain('Rechnung INV-1 vom 01/11/2026 über 120,00\u00a0€.');
  });
  it('a delivery note has no amount; a paid invoice no due date', () => {
    expect(sendMail(invoice({ kind: 'delivery-note' })).body).toContain('Delivery note INV-1 of 01/11/2026.');
    expect(sendMail(invoice({ paid: {} })).body).not.toContain('due on');
  });
  it('a reminder asks for what is left', () => {
    const part = invoice({ payments: [{ id: 'a', amount: 2000 }] });
    const mail = reminderMail(part, [part]);
    expect(mail.subject).toContain('Reminder: Invoice INV-1');
    expect(mail.body).toContain('£100.00 still to pay');
    expect(mail.body).toContain('due on 01/12/2026');
  });
  it('every language has every sentence', () => {
    for (const { code } of DOC_LANGUAGES) {
      const d = invoice({ language: code });
      for (const m of [sendMail(d, { link: 'x' }), reminderMail(d, [d], { link: 'x' })]) {
        expect(m.subject).not.toContain('undefined');
        expect(m.body).not.toContain('undefined');
        expect(m.body.split('\n').length).toBeGreaterThan(5);
      }
    }
  });
  it('makes a mailto address', () => {
    const href = mailtoHref({ to: 'sam@acme.example', subject: 'A & B', body: 'One\nTwo' });
    expect(href).toBe('mailto:sam@acme.example?subject=A%20%26%20B&body=One%0D%0ATwo');
  });
});

describe('an invoice made again', () => {
  it('steps by week, month, quarter and year, and comes back to the day', () => {
    expect(stepDate('2026-12-25', 'week')).toBe('2027-01-01');
    expect(stepDate('2026-01-31', 'month')).toBe('2026-02-28');
    expect(stepDate('2026-02-28', 'month', 31)).toBe('2026-03-31');
    expect(stepDate('2026-11-15', 'quarter')).toBe('2027-02-15');
    expect(stepDate('2028-02-29', 'year')).toBe('2029-02-28');
  });
  it('is due from its next date; not an example, cancelled or another kind', () => {
    const due = invoice({ recurring: { every: 'month', next: '2026-12-01' } });
    expect(dueRepeats([due], today)).toEqual([due]);
    expect(dueRepeats([invoice({ recurring: { every: 'month', next: '2026-12-26' } })], today)).toEqual([]);
    expect(dueRepeats([{ ...due, example: true }, { ...due, status: 'cancelled' }, { ...due, kind: 'quote' }], today)).toEqual([]);
  });
  it('makes each missed copy with a new number, its own dates, and none of the original’s history', () => {
    const src = invoice({ recurring: { every: 'month', next: '2026-11-01' }, date: '2026-10-01', dueDate: '2026-10-31', payments: [{ id: 'a', amount: 1 }], paid: {}, status: 'paid', sentAt: 1, reminders: [1] });
    const out = makeRepeats(src, company(), today);
    expect(out.docs.map((d) => d.date)).toEqual(['2026-11-01', '2026-12-01']);
    expect(out.docs.map((d) => d.dueDate)).toEqual(['2026-12-01', '2026-12-31']);
    expect(new Set(out.docs.map((d) => d.number)).size).toBe(2);
    for (const d of out.docs) {
      expect(d.paid ?? d.payments ?? d.sentAt ?? d.reminders ?? d.recurring ?? d.sourceId).toBeUndefined();
      expect(d.status).toBe('draft');
      expect(d.lines[0].unitPrice).toBe(10000);
    }
    expect(out.source.recurring).toEqual({ every: 'month', next: '2027-01-01' });
    expect(out.company.numbering.invoice.next).toBe(company().numbering.invoice.next + 2);
  });
  it('stops at twelve copies and starts again from today', () => {
    const out = makeRepeats(invoice({ recurring: { every: 'week', next: '2026-01-01' } }), company(), today);
    expect(out.docs).toHaveLength(12);
    expect(out.source.recurring!.next > today).toBe(true);
  });
});

describe('reports and statements', () => {
  const a = invoice({ id: 'a', number: 'INV-1', date: '2026-11-01', dueDate: '2026-12-01' });
  const b = invoice({ id: 'b', number: 'INV-2', date: '2026-12-10', dueDate: '2027-01-09', payments: [{ id: 'p', amount: 2000 }] });
  const c = invoice({ id: 'c', number: 'INV-3', date: '2026-12-11', paid: {}, status: 'paid', client: { ...invoice().client, name: 'Beta SARL' } });
  const eur = invoice({ id: 'e', number: 'INV-4', currency: 'EUR', date: '2026-12-12', dueDate: '2026-08-01' });
  const note: InvoiceDoc = { ...invoice({ id: 'n', number: 'CN-1', date: '2026-12-15' }), kind: 'credit-note', creditOf: { number: 'INV-1' }, lines: [{ id: 'l', code: '', description: 'Work', quantity: 1, unit: '', unitPrice: 2500, taxRate: 20 }] };
  const other = invoice({ id: 'x', companyId: 'elsewhere' });
  const quote = invoice({ id: 'q', kind: 'quote' });
  const all = [a, b, c, eur, note, other, quote, { ...a, id: 'ex', example: true }, { ...a, id: 'cx', status: 'cancelled' as const }];

  it('adds up what was invoiced in the range, per currency, less credit notes', () => {
    const [euro, gbp] = reportsFor(all, 'co', { from: '2026-12-01', to: '2026-12-31' }, today);
    expect(gbp.currency).toBe('GBP');
    expect(gbp.invoiced).toEqual({ net: 10000 + 10000 - 2500, tax: 2000 + 2000 - 500, gross: 12000 + 12000 - 3000 });
    expect(gbp.months).toEqual([{ month: '2026-12', net: 17500, tax: 3500, gross: 21000 }]);
    expect(gbp.taxes).toEqual([{ rate: 20, base: 17500, tax: 3500 }]);
    expect(gbp.received).toBe(2000 + 12000);
    expect(euro.currency).toBe('EUR');
    expect(euro.invoiced.gross).toBe(12000);
  });
  it('says who owes what today, whatever the range, and how late', () => {
    const [euro, gbp] = reportsFor(all, 'co', { from: '2020-01-01', to: '2020-01-02' }, today);
    expect(gbp.invoiced.gross).toBe(0);
    // INV-1: 120 less a 30 credit note, 24 days late; INV-2: 120 less 20, not due yet.
    expect(gbp.owed).toEqual([{ client: 'Acme Ltd', balance: 9000 + 10000, late: 9000, invoices: 2 }]);
    expect(gbp.owedTotal).toBe(19000);
    expect(gbp.aged).toEqual({ notDue: 10000, to30: 9000, to60: 0, to90: 0, over90: 0 });
    expect(euro.aged.over90).toBe(12000);
  });
  it('a statement lists a client’s invoices and credit notes with what is left', () => {
    const [, s] = statementsFor(all, 'co', ' acme ltd ');
    expect(s.currency).toBe('GBP');
    expect(s.rows.map((r) => [r.number, r.amount, r.paid, r.balance])).toEqual([
      ['INV-1', 12000, 0, 9000],
      ['INV-2', 12000, 2000, 10000],
      ['CN-1', -3000, 0, 0],
    ]);
    expect(s.balance).toBe(19000);
    expect(statementsFor(all, 'co', 'Acme Ltd')).toHaveLength(2);
    expect(statementsFor(all, 'co', 'Beta SARL', {}, true)).toEqual([]);
    expect(statementsFor(all, 'co', 'Nobody')).toEqual([]);
  });
});

describe('more languages, currencies and a colour', () => {
  it('prints every language with nothing the font cannot spell', () => {
    for (const { code } of DOC_LANGUAGES) {
      const d = invoice({ language: code, showUnits: true, showOrigin: true, lines: [{ id: 'l', code: '', description: 'Work', quantity: 3, unit: 'day', unitPrice: 10000, taxRate: 20, origin: 'France' }] });
      expect(renderPdf(d).dropped).toEqual([]);
    }
    expect(words(invoice({ language: 'es' }))).toContain('Factura INV-1');
    expect(printedUnit('day', 3, 'de')).toBe('Tage');
    expect(printedUnit('day', 1, 'it')).toBe('giorno');
    expect(printedUnit('unité', 2, 'pt')).toBe('unidades');
  });
  it('prints every currency', () => {
    for (const { code } of CURRENCY_CHOICES) expect(renderPdf(invoice({ currency: code })).dropped).toEqual([]);
    expect(words(invoice({ currency: 'CHF' }))).toContain('CHF\u00a0120"');
    expect(words(invoice({ currency: 'CAD' }))).toContain('CA$120"');
  });
  it('a company’s colour goes on its documents, and into the fingerprint', () => {
    const doc = newDocument('invoice', company({ accent: '#ea580c' }), '2026-11-01').doc;
    expect(doc.issuer.accent).toBe('#ea580c');
    expect(toBusinessDoc(doc).accent).toBe('#ea580c');
    expect(toBusinessDoc(invoice()).accent).toBeUndefined();
    expect(pdfFingerprint({ ...invoice(), issuer: { ...invoice().issuer, accent: '#ea580c' } })).not.toBe(pdfFingerprint(invoice()));
  });
});

describe('French late-payment wording', () => {
  it('has the 40 € charge for a business only', () => {
    expect(frenchLateWording(true)).toContain('40 €');
    expect(frenchLateWording(false)).not.toContain('40 €');
    for (const b of [true, false]) {
      expect(frenchLateWording(b)).toContain('Pénalités de retard');
      expect(frenchLateWording(b)).toContain('Escompte pour paiement anticipé : néant.');
    }
  });
  it('is added once, after the terms', () => {
    const terms = withLateWording('30 jours net', true);
    expect(terms.startsWith('30 jours net. Pénalités de retard')).toBe(true);
    expect(withLateWording(terms, true)).toBe(terms);
    expect(hasLateWording('Pénalité de retard : 15 %')).toBe(true);
    expect(withLateWording('', false)).toBe(frenchLateWording(false));
  });
});
