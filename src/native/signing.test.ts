import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import { newDocument } from '../lib/convert';
import { blankBusiness, companyFromForm } from './edit';
import { jobOf } from './jobs';
import { canBeSigned, pdfToBeSigned, signable, signatureSpot, signedBlob, stampSignature, withSignedCopy } from './signing';

const company = companyFromForm({ ...blankBusiness('GB'), name: 'Acme Ltd' }, 'GB');
const line = { id: 'l', code: '', description: 'Work', quantity: 1, unit: '', unitPrice: 10000 };
const make = (kind: 'quote' | 'invoice' | 'delivery-note') => ({ ...newDocument(kind, company, '2026-12-31').doc, lines: [line], client: { name: 'Bolt & Co', address: [], reference: '' } });
// A 2x1 transparent PNG.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAC0lEQVR4nGNgQAcAABIAAeRkbqkAAAAASUVORK5CYII=';

describe('where a signature goes', () => {
  it('is inside the page, in the box the quote prints', () => {
    const spot = signatureSpot(make('quote'));
    expect(spot.page).toBe(0);
    expect(spot.xPct).toBeGreaterThan(0.4);
    expect(spot.xPct).toBeLessThan(1);
    expect(spot.yPct).toBeGreaterThan(0.1);
    expect(spot.yPct).toBeLessThan(1);
    expect(spot.widthPct).toBeGreaterThanOrEqual(5);
    expect(spot.widthPct).toBeLessThanOrEqual(60);
  });
  it('moves down the page as lines are added', () => {
    const quote = make('quote');
    const longer = { ...quote, lines: Array.from({ length: 8 }, (_, i) => ({ ...line, id: `l${i}` })) };
    expect(signatureSpot(longer).yPct).toBeGreaterThan(signatureSpot(quote).yPct);
  });
  it('offers and delivery notes are signed; invoices are not', () => {
    expect(canBeSigned(make('quote'))).toBe(true);
    expect(canBeSigned(make('delivery-note'))).toBe(true);
    expect(canBeSigned(make('invoice'))).toBe(false);
  });
});

describe('signing on the glass', () => {
  it('stamps a PDF that still opens, and keeps it as the signed copy', async () => {
    const quote = make('quote');
    const bytes = await stampSignature(quote, PNG, 'Signed by Sam Bolt, 31/12/2026 14:05');
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    const signed = withSignedCopy(quote, bytes, 'quote.pdf', { by: 'Sam Bolt' }, 5);
    expect(signed.status).toBe('accepted');
    expect(signed.signed?.by).toBe('Sam Bolt');
    expect(signedBlob(signed)?.size).toBe(bytes.byteLength);
    // Changed afterwards: the signed copy is of an earlier version.
    expect(signedBlob({ ...signed, subject: 'Changed' })).toBeUndefined();
    // The job has moved on to "make the invoice".
    const job = jobOf([signed], [signed]);
    expect(job.reached.signed).toBe(true);
    expect(job.next).toBe('make-invoice');
  });
  it('drops what the caption font cannot print instead of failing', async () => {
    await expect(stampSignature(make('delivery-note'), PNG, 'Signed by 山田 Ωmega')).resolves.toBeInstanceOf(Uint8Array);
  });
});

describe('a PDF sent to be signed', () => {
  it('says where to sign in the two keys Universal Signatures reads', async () => {
    const quote = make('quote');
    const pdf = await PDFDocument.load(await pdfToBeSigned(quote));
    const info = (pdf as unknown as { getInfoDict(): { get(k: unknown): unknown } }).getInfoDict();
    const read = (key: string) => {
      const raw = info.get(PDFName.of(key));
      return raw instanceof PDFString || raw instanceof PDFHexString ? JSON.parse(raw.decodeText()) : null;
    };
    const spot = signatureSpot(signable(quote));
    expect(read('UnisimSignField')).toEqual({ page: spot.page, xPct: spot.xPct, yPct: spot.yPct, widthPct: spot.widthPct });
    expect(read('UnisimSignFields')).toHaveLength(1);
  });
});
