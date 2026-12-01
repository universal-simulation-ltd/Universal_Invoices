import { describe, expect, it } from 'vitest';
import { computeTotals } from '@unisim/doc';
import { convertPrices } from './currencyConvert';
import { exampleData } from './example';
import type { DocLine, InvoiceDoc } from './types';

const line = (unitPrice: number, quantity = 1, extra: Partial<DocLine> = {}): DocLine => ({
  id: `l${unitPrice}-${quantity}`,
  code: '',
  description: 'Item',
  quantity,
  unit: '',
  unitPrice,
  ...extra,
});

const proforma = (lines: DocLine[], patch: Partial<InvoiceDoc> = {}): InvoiceDoc => ({
  ...exampleData('2026-11-10').doc,
  currency: 'EUR',
  taxMode: 'export-exempt',
  discount: undefined,
  lines,
  ...patch,
});

describe('convertPrices', () => {
  it('80 000 EUR to exactly 95 000 USD — the case it was built for', () => {
    const doc = proforma([line(5_000_000), line(1_733_333, 1), line(1_266_667, 1)]);
    expect(computeTotals(doc).gross).toBe(8_000_000);
    const r = convertPrices(doc, 'USD', { total: 9_500_000 })!;
    expect(r.currency).toBe('USD');
    expect(r.rate).toBeCloseTo(1.1875, 10);
    expect(r.total).toBe(9_500_000);
    expect(computeTotals({ ...doc, lines: r.lines, discount: r.discount }).gross).toBe(9_500_000);
  });

  it('lands on the exact total with tax on each line, nudging a line bought once', () => {
    const doc = proforma([line(33_333, 3, { taxRate: 20 }), line(12_345, 1, { taxRate: 20 })], { taxMode: 'standard' });
    const r = convertPrices(doc, 'USD', { total: 1_234_567 })!;
    expect(r.total).toBe(1_234_567);
  });

  it('a rate multiplies every price and leaves percentages alone', () => {
    const doc = proforma([line(10_000, 2, { discount: { percent: 10 } }), line(25_000, 1, { discount: { amount: 1_000 } })], {
      discount: { amount: 2_000 },
    });
    const r = convertPrices(doc, 'GBP', { rate: 0.85 })!;
    expect(r.lines.map((l) => l.unitPrice)).toEqual([8_500, 21_250]);
    expect(r.lines[0].discount).toEqual({ percent: 10 });
    expect(r.lines[1].discount).toEqual({ amount: 850 });
    expect(r.discount).toEqual({ amount: 1_700 });
    expect(r.rate).toBe(0.85);
  });

  it('keeps quantities, descriptions and the rest of each line', () => {
    const doc = proforma([line(1_000, 4, { description: 'Bolts', unit: 'box' })]);
    const r = convertPrices(doc, 'USD', { rate: 2 })!;
    expect(r.lines[0]).toMatchObject({ description: 'Bolts', unit: 'box', quantity: 4, unitPrice: 2_000 });
  });

  it('refuses nonsense: no total to scale from, a zero or negative rate', () => {
    expect(convertPrices(proforma([]), 'USD', { total: 100 })).toBeNull();
    expect(convertPrices(proforma([line(100)]), 'USD', { rate: 0 })).toBeNull();
    expect(convertPrices(proforma([line(100)]), 'USD', { rate: -1 })).toBeNull();
  });
});

describe('convertPrices — landing on the total', () => {
  it('reaches it with no line bought once, using two lines together', () => {
    const doc = proforma([line(10_000, 2), line(10_000, 3)]);
    const r = convertPrices(doc, 'USD', { total: 1_234_567 })!;
    expect(r.total).toBe(1_234_567);
  });

  it('comes as close as it can when no prices land exactly (the example: even quantities and 20% VAT)', () => {
    // Every line is bought an even number of times, so the net moves 2 cents
    // at a time and the gross jumps 94 999,99 → 95 000,02: 95 000,00 cannot be
    // made from whole-cent prices at all.
    const { doc } = exampleData('2026-11-10');
    const r = convertPrices(doc, 'EUR', { total: 9_500_000 })!;
    expect(Math.abs(r.total - 9_500_000)).toBeLessThanOrEqual(3);
  });
});

describe('convertPrices — rounding each price', () => {
  it('to the nearest 1,000: the Vezora headsets, GBP to INR at 120', () => {
    const doc = proforma([line(79_500, 12), line(75_000, 12), line(75_000, 1)], { currency: 'GBP' });
    const r = convertPrices(doc, 'INR', { rate: 120 }, 1000)!;
    expect(r.lines.map((l) => l.unitPrice)).toEqual([9_500_000, 9_000_000, 9_000_000]);
    expect(r.total).toBe(9_500_000 * 12 + 9_000_000 * 13);
  });
  it('rounds amount discounts too, and leaves percentages', () => {
    const doc = proforma([line(10_000, 1, { discount: { amount: 1_234 } }), line(5_000, 1, { discount: { percent: 10 } })]);
    const r = convertPrices(doc, 'USD', { rate: 1.17 }, 10)!;
    expect(r.lines[0].unitPrice).toBe(12_000);
    expect(r.lines[0].discount).toEqual({ amount: 1_000 });
    expect(r.lines[1].unitPrice).toBe(6_000);
    expect(r.lines[1].discount).toEqual({ percent: 10 });
  });
  it('round prices win over an exact target total', () => {
    const doc = proforma([line(5_000_000), line(1_733_333), line(1_266_667)]);
    const r = convertPrices(doc, 'USD', { total: 9_500_000 }, 100)!;
    expect(r.lines.every((l) => l.unitPrice % 10_000 === 0)).toBe(true);
    expect(Math.abs(r.total - 9_500_000)).toBeLessThan(30_000);
  });
  it('up: prices up, amount discounts down — a margin for bank charges', () => {
    const doc = proforma([line(79_500, 12), line(75_000, 12, { discount: { amount: 1_234 } })], { currency: 'GBP' });
    const r = convertPrices(doc, 'INR', { rate: 120 }, 1000, true)!;
    expect(r.lines[0].unitPrice).toBe(9_600_000);
    // 750 x 120 is already on the step and stays there.
    expect(r.lines[1].unitPrice).toBe(9_000_000);
    expect(r.lines[1].discount).toEqual({ amount: 100_000 });
  });
  it('up: unit price x quantity is each line total, and the lines add up to the total', () => {
    // The Vezora headset quote: 795 x 12, 750 x 12, 750 x 1 GBP, at 120, up to INR 1,000.
    const doc = proforma([line(79_500, 12), line(75_000, 12), line(75_000, 1)], { currency: 'GBP' });
    const r = convertPrices(doc, 'INR', { rate: 120 }, 1000, true)!;
    const t = computeTotals({ ...doc, lines: r.lines, discount: r.discount });
    expect(r.lines.map((l) => l.unitPrice)).toEqual([9_600_000, 9_000_000, 9_000_000]);
    r.lines.forEach((l, i) => expect(t.lines[i]).toBe(l.unitPrice * l.quantity));
    expect(t.lines).toEqual([115_200_000, 108_000_000, 9_000_000]);
    expect(t.gross).toBe(232_200_000);
    expect(r.total).toBe(t.gross);
  });
  it('no rounding is the old behaviour', () => {
    const doc = proforma([line(79_500, 12)], { currency: 'GBP' });
    expect(convertPrices(doc, 'INR', { rate: 1.234 }, 0)!.lines[0].unitPrice).toBe(98_103);
  });
});
