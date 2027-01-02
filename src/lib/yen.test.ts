import { describe, expect, it } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { computeTotals, depositDue, formatMoney } from '@unisim/doc';
import type { Dataset } from './backup';
import { blankLine, documentFromPurchaseOrder, importedDocument, lineFromProduct, newDocument } from './convert';
import { convertPrices } from './currencyConvert';
import { documentFromDraft, type Draft } from './draft';
import { exampleData } from './example';
import { facturXAmount, toFacturX } from './facturx';
import { checkFacturX } from './facturxCheck';
import { amountsIn, discountInputValue, fromHundredths, moneyInputValue, parseDiscount, parseMoney, toHundredths } from './money';
import { renderPdf } from './pdf';
import { textPages } from './pdfText';
import { readBusinessPdf, type ReadDocument, type ReadPurchaseOrder } from './readPdf';
import { exportXlsx, planImport, toWorkbook } from './spreadsheet';
import { writeXlsx } from './xlsx';
import { canSendToExports } from './toExports';
import { CURRENCY_CHOICES, type CurrencyCode, type InvoiceDoc } from './types';

// Yen have no hundredths: an amount in yen is stored as whole yen. Every other
// currency here keeps two places, and must come out exactly as it did before
// the yen arrived (the sums on the right are the ones the app had then).

const CENTS = CURRENCY_CHOICES.map((c) => c.code).filter((c) => c !== 'JPY');
const ex = exampleData('2027-01-02');
const real = <T extends { example?: boolean }>(x: T): T => {
  const y = { ...x };
  delete y.example;
  return y;
};
const [client, product] = [real(ex.client), real(ex.product)];
const companyIn = (currency: CurrencyCode) => {
  const c = real(ex.company);
  return { ...c, country: 'FR', registeredCountry: 'FR', address: ['12 rue de la Paix', '75002 Paris', 'France'], legalIds: { registration: '123 456 782 00011', vat: 'FR32 123456782' }, defaults: { ...c.defaults, currency, taxMode: 'standard' as const } };
};
const invoice = (currency: CurrencyCode, patch: Partial<InvoiceDoc> = {}): InvoiceDoc => ({
  ...newDocument('invoice', companyIn(currency), '2027-01-02', client).doc,
  currency,
  dueDate: '2027-02-01',
  lines: [
    { ...blankLine(10), id: 'a', description: 'Workshop', quantity: 3, unitPrice: 15000, discount: { amount: 500 } },
    { ...blankLine(10), id: 'b', description: 'Book', quantity: 2, unitPrice: 1980 },
  ],
  discount: { amount: 460 },
  payments: [{ id: 'p', amount: 12345, date: '2027-01-03' }],
  ...patch,
});
const dataOf = (doc: InvoiceDoc): Dataset => ({ companies: [companyIn(doc.currency)], clients: [client], products: [product], folders: [], documents: [doc] });
const cell = (data: Dataset, sheet: string, header: string) => {
  const s = toWorkbook(data).find((x) => x.name === sheet)!;
  return s.rows[1][s.rows[0].indexOf(header)];
};
const emptyData: Dataset = { companies: [], clients: [], products: [], folders: [], documents: [] };

describe('every currency with cents is as it was', () => {
  it.each(CENTS)('%s: typed, shown, scaled', (c) => {
    for (const style of ['en', 'fr'] as const) {
      for (let i = -50; i < 3000; i++) {
        const minor = i * 37;
        const typed = moneyInputValue(minor, style, c);
        expect(typed).toBe(moneyInputValue(minor, style));
        expect(parseMoney(typed, style, c)).toBe(minor);
      }
      for (const t of ['1,234', '1.234', '1 234,56', '1,234.56', '12,5', '€50', '-3.456', '0.005']) expect(parseMoney(t, style, c)).toBe(parseMoney(t, style));
    }
    expect(parseMoney('1234.56', 'en', c)).toBe(123456);
    expect(fromHundredths(12345, c)).toBe(12345);
    expect(toHundredths(12345, c)).toBe(12345);
    expect(facturXAmount(123456, c)).toBe('1234.56');
  });

  it.each(CENTS)('%s: documents, spreadsheets, catalogue', (c) => {
    const doc = invoice(c);
    expect(lineFromProduct(product, c).unitPrice).toBe(product.unitPrice);
    expect(amountsIn(doc, c)).toEqual({ currency: c, lines: doc.lines, discount: doc.discount, payments: doc.payments });
    expect(cell(dataOf(doc), 'Lines', 'Unit price')).toBe(150);
    expect(cell(dataOf(doc), 'Documents', 'Discount')).toBe(4.6);
    expect(cell(dataOf(doc), 'Payments', 'Amount')).toBe(123.45);
    const back = planImport(emptyData, exportXlsx(dataOf(doc))).write.documents[0];
    expect(back.lines.map((l) => [l.unitPrice, l.discount])).toEqual(doc.lines.map((l) => [l.unitPrice, l.discount]));
    expect(back.payments).toEqual(doc.payments);
    for (const to of CENTS) {
      const r = convertPrices(doc, to, { rate: 1.1875 })!;
      expect(r.lines.map((l) => l.unitPrice)).toEqual(doc.lines.map((l) => Math.round(l.unitPrice * 1.1875)));
      expect(r.rate).toBe(1.1875);
    }
  });
});

describe('yen', () => {
  it('is typed and shown whole, a separator always being for thousands', () => {
    expect(parseMoney('1500', 'en', 'JPY')).toBe(1500);
    expect(parseMoney('¥1,500', 'en', 'JPY')).toBe(1500);
    expect(parseMoney('1,500', 'fr', 'JPY')).toBe(1500);
    expect(parseMoney('1.500', 'en', 'JPY')).toBe(1500);
    expect(parseMoney('1 500 000', 'fr', 'JPY')).toBe(1_500_000);
    expect(parseMoney('1500.5', 'en', 'JPY')).toBe(1501);
    expect(moneyInputValue(150050, 'en', 'JPY')).toBe('150050');
    expect(moneyInputValue(-5, 'en', 'JPY')).toBe('-5');
    expect(parseDiscount('500', 'en', 'JPY')).toEqual({ amount: 500 });
    expect(parseDiscount('10%', 'en', 'JPY')).toEqual({ percent: 10 });
    expect(discountInputValue({ amount: 500 }, 'en', 'JPY')).toBe('500');
  });

  it('adds up and prints in whole yen', () => {
    const t = computeTotals(invoice('JPY'));
    // 3 × 14,500 + 2 × 1,980 − 460 = 47,000, and 10% on it.
    expect([t.subtotal, t.net, t.gross]).toEqual([47460, 47000, 51700]);
    expect(formatMoney(t.gross, 'JPY', 'en', true)).toContain('51,700');
    expect(formatMoney(t.gross, 'JPY', 'en', true)).not.toContain('.');
  });

  it('asks for a deposit in whole yen', () => {
    // 33% of 51,700 is 17,061.
    expect(depositDue(computeTotals(invoice('JPY')).gross, 33)).toBe(17061);
    const xml = toFacturX(invoice('JPY', { deposit: { percent: 33 }, payments: undefined })).xml!;
    expect(xml).toContain('17061 JPY');
    expect(xml).toContain('34639 JPY');
    expect(checkFacturX(xml)).toEqual([]);
  });

  it('takes a catalogue price, kept in hundredths, as whole yen and back', () => {
    expect(lineFromProduct({ ...product, unitPrice: 1_500_000 }, 'JPY').unitPrice).toBe(15000);
    expect(toHundredths(15000, 'JPY')).toBe(1_500_000);
  });

  it('goes out to the spreadsheet in yen and comes back', () => {
    const doc = invoice('JPY');
    expect(cell(dataOf(doc), 'Lines', 'Unit price')).toBe(15000);
    expect(cell(dataOf(doc), 'Lines', 'Discount')).toBe(500);
    expect(cell(dataOf(doc), 'Documents', 'Discount')).toBe(460);
    expect(cell(dataOf(doc), 'Payments', 'Amount')).toBe(12345);
    const plan = planImport(emptyData, exportXlsx(dataOf(doc)));
    const back = plan.write.documents[0];
    expect(back.currency).toBe('JPY');
    expect(back.lines.map((l) => [l.unitPrice, l.discount])).toEqual(doc.lines.map((l) => [l.unitPrice, l.discount]));
    expect(back.discount).toEqual(doc.discount);
    expect(back.payments).toEqual(doc.payments);
    expect(plan.write.products[0].unitPrice).toBe(product.unitPrice);
  });

  it('a sheet that changes the currency but not the lines leaves the same numbers', () => {
    const doc = invoice('GBP');
    const sheets = toWorkbook(dataOf(doc)).filter((x) => x.name !== 'Lines' && x.name !== 'Payments');
    const docs = sheets.find((x) => x.name === 'Documents')!;
    docs.rows[1][docs.rows[0].indexOf('Currency')] = 'JPY';
    const next = planImport(dataOf(doc), writeXlsx(sheets)).write.documents[0];
    expect(next.currency).toBe('JPY');
    expect(next.lines.map((l) => l.unitPrice)).toEqual([150, 20]);
    expect(next.payments![0].amount).toBe(123);
  });

  it('writes Factur-X amounts without decimals, and the check agrees with them', () => {
    const fx = toFacturX(invoice('JPY'));
    expect(fx.problems).toEqual([]);
    expect(fx.xml).toContain('<ram:GrandTotalAmount>51700</ram:GrandTotalAmount>');
    expect(fx.xml).toContain('<ram:TotalPrepaidAmount>12345</ram:TotalPrepaidAmount>');
    expect(checkFacturX(fx.xml!)).toEqual([]);
    expect(checkFacturX(fx.xml!.replace('51700', '51701')).length).toBeGreaterThan(0);
  });

  it('converts by a rate between whole units, both ways', () => {
    const eur = invoice('EUR', { lines: [{ ...blankLine(), id: 'a', description: 'x', quantity: 1, unitPrice: 10050 }], discount: undefined, taxMode: 'export-exempt' });
    const yen = convertPrices(eur, 'JPY', { rate: 160 })!;
    expect([yen.lines[0].unitPrice, yen.total, yen.rate]).toEqual([16080, 16080, 160]);
    const back = convertPrices({ ...eur, currency: 'JPY', lines: yen.lines }, 'EUR', { rate: 1 / 160 })!;
    expect(back.total).toBe(10050);
    const total = convertPrices(eur, 'JPY', { total: 16000 })!;
    expect(total.total).toBe(16000);
    expect(total.rate).toBeCloseTo(159.204, 3);
    expect(convertPrices(eur, 'JPY', { rate: 160 }, 1000, true)!.total).toBe(17000);
  });

  it('keeps the numbers when only the currency changes', () => {
    const doc = invoice('GBP', { imported: { file: {} as never, statedTotal: 51700, checked: false } });
    const yen = { ...doc, ...amountsIn(doc, 'JPY') };
    expect(yen.lines.map((l) => [l.unitPrice, l.discount])).toEqual([[150, { amount: 5 }], [20, undefined]]);
    expect([yen.discount, yen.payments![0].amount, yen.imported!.statedTotal]).toEqual([{ amount: 5 }, 123, 517]);
    expect(amountsIn(yen, 'USD').lines[0].unitPrice).toBe(15000);
  });

  it('comes in right from a draft link, whether the draft or the company says yen', () => {
    const draft: Draft = { id: 'd', kind: 'quote', lines: [{ description: 'x', unitPrice: 150000, discount: { amount: 5000 } }, { code: 'p' }], discount: { amount: 10000 }, ignored: [], long: false };
    for (const [d, company] of [[{ ...draft, currency: 'JPY' as const }, companyIn('EUR')], [draft, companyIn('JPY')]] as const) {
      const { doc } = documentFromDraft(d, company, client, [undefined, product], '2027-01-02');
      expect(doc.lines.map((l) => l.unitPrice)).toEqual([1500, product.unitPrice / 100]);
      expect([doc.lines[0].discount, doc.discount]).toEqual([{ amount: 50 }, { amount: 100 }]);
    }
  });

  it('reads back a PDF it printed', async () => {
    const doc = invoice('JPY', { discount: undefined, payments: undefined });
    const bytes = new Uint8Array(await renderPdf(doc).blob.arrayBuffer());
    const pdf = await pdfjs.getDocument({ data: bytes, verbosity: 0, isEvalSupported: false }).promise;
    const read = readBusinessPdf(await textPages(pdf));
    expect(read.currency).toBe('JPY');
    const back = importedDocument(read, companyIn('EUR'), undefined, 'invoice', '2027-01-02').doc;
    expect(back.lines.map((l) => [l.quantity, l.unitPrice])).toEqual([[3, 15000], [2, 1980]]);
    expect(computeTotals(back).gross).toBe(computeTotals(doc).gross);
  });

  it('a PDF that names no currency is in the company’s, yen included', () => {
    const lines = [{ code: '', description: 'x', quantity: 1, unit: '', unitPrice: 150000 }];
    const file = { name: 'x.pdf' } as never;
    const read = { ...({ subject: '', issuer: companyIn('JPY'), client: { name: 'C', address: [], reference: '' }, notes: '', paymentTerms: '', language: 'en', numberStyle: 'en' } as unknown as ReadDocument), lines, statedTotal: 150000 };
    const doc = importedDocument(read, companyIn('JPY'), file, 'invoice', '2027-01-02').doc;
    expect([doc.currency, doc.lines[0].unitPrice, doc.imported!.statedTotal]).toEqual(['JPY', 1500, 1500]);
    const po = { client: { name: 'C', address: [] }, lines, statedTotal: 150000, numberStyle: 'en', unplaced: [] } as unknown as ReadPurchaseOrder;
    expect(documentFromPurchaseOrder(po, companyIn('JPY'), file, 'invoice', '2027-01-02').doc.lines[0].unitPrice).toBe(1500);
  });

  it('is not sent to Universal Exports, which reads hundredths', () => {
    expect(canSendToExports(invoice('JPY'), 'opensource.unisim.co.uk')).toBe(false);
    expect(canSendToExports(invoice('EUR'), 'opensource.unisim.co.uk')).toBe(true);
  });
});
