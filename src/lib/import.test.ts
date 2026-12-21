import { describe, expect, it } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { computeTotals, layoutBusinessDoc } from '@unisim/doc';
import { clientSnapshot, companyForImport, toBusinessDoc, convertDocument, copyDetails, documentFromPurchaseOrder, importedDocument, newDocument, withCataloguePictures } from './convert';
import { exampleData } from './example';
import { copySource, groupByJourney, journeyOf, nextStep, passedBy, relinkAfterDelete, sourceFor, startOf, stepsOf } from './journey';
import { changedBy, upgrade } from './legacy';
import { counterAfter } from './numbering';
import { renderPdf } from './pdf';
import { textPages } from './pdfText';
import { readBusinessPdf, readDate, readPurchaseOrder, type PdfTextPage } from './readPdf';
import type { InvoiceDoc } from './types';
import { printedUnit } from './units';

// Every PDF here is one this app made from the invented example, read back:
// no real document is ever committed (the repo is public).
async function readBack(doc: InvoiceDoc) {
  const bytes = new Uint8Array(await renderPdf(doc).blob.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data: bytes, verbosity: 0, isEvalSupported: false }).promise;
  return readBusinessPdf(await textPages(pdf));
}

describe('import PDF', () => {
  const { company, client, product, doc } = exampleData('2026-10-29');

  it('reads back a quote this app printed', async () => {
    // Units ticked on, so they print and can be read back (off by default since 2026-11-11).
    const read = await readBack({ ...doc, showUnits: true, client: clientSnapshot(client), notes: 'Thanks for your business.\nSecond line' });
    expect(read).toMatchObject({
      kind: 'quote',
      number: doc.number,
      date: '2026-10-29',
      validUntil: doc.validUntil,
      subject: 'Training programme, spring term',
      client: {
        name: 'Sample Customer GmbH',
        address: ['Musterstraße 1', '10115 Berlin', 'Germany'],
        reference: 'C-001',
        contact: { name: 'Sam Sample', role: 'Buyer', email: 'buyer@example.org' },
      },
      issuer: { name: 'Example Studio Ltd', address: ['1 Example Street', 'Bristol BS1 1AA', 'United Kingdom'], contact: { name: 'Alex Example' } },
      notes: 'Thanks for your business.\nSecond line',
      paymentTerms: doc.paymentTerms,
      currency: 'GBP',
      numberStyle: 'en',
      taxRate: 20,
      statedTotal: computeTotals(doc).gross,
    });
    // The unit as printed: one or many by the quantity (lib/units.ts).
    expect(read.lines.map(({ code, quantity, unit, unitPrice, discount }) => ({ code, quantity, unit, unitPrice, discount }))).toEqual(
      doc.lines.map(({ code, quantity, unit, unitPrice, discount }) => ({ code, quantity, unit: printedUnit(unit, quantity, 'en') ?? '', unitPrice, discount })),
    );
  });

  it("prints the sender's name, short name, company no. and VAT no. in its column, and reads its address back without them", async () => {
    const issuer = { ...doc.issuer, shortName: 'EXS', registeredCountry: 'GB', legalIds: { registration: '01234567', vat: 'GB000000000' } };
    const sender = layoutBusinessDoc(toBusinessDoc({ ...doc, issuer }))[0]
      .ops.filter((o) => o.op === 'text' && o.section === 'issuer')
      .map((o) => (o as { text: string }).text);
    expect(sender).toEqual(expect.arrayContaining(['Example Studio Ltd (EXS)', 'Company no.: 01234567', 'VAT no.: GB000000000']));
    const read = await readBack({ ...doc, issuer, client: clientSnapshot(client) });
    expect(read.issuer).toMatchObject({ name: 'Example Studio Ltd', address: ['1 Example Street', 'Bristol BS1 1AA', 'United Kingdom'] });
  });

  it('reads French numbers, a wrapped description and a delivery note with no prices', async () => {
    const long = 'Haptic and VR dental training simulator, supplied with its stand, cables, software and a printed manual in English';
    const fr = await readBack({ ...doc, kind: 'estimate', numberStyle: 'fr', currency: 'EUR', lines: [{ ...doc.lines[1], description: `Simulator\n\n${long}`, unitPrice: 3750000 }] });
    expect(fr.kind).toBe('estimate');
    expect(fr.numberStyle).toBe('fr');
    expect(fr.lines[0]).toMatchObject({ unitPrice: 3750000, description: `Simulator\n\n${long}` });
    const dn = await readBack({ ...doc, kind: 'delivery-note' });
    expect(dn.lines.map((l) => l.quantity)).toEqual([10, 2, 12]);
  });

  it('becomes a document that keeps its number and moves the counter past it', async () => {
    const read = await readBack({ ...doc, kind: 'invoice', number: 'INV-20261029-00411', dueDate: '2026-11-28' });
    const file = { name: 'x.pdf', type: 'application/pdf', size: 1, dataUrl: 'data:application/pdf;base64,' };
    const mine = [{ ...company, example: false }];
    const from = companyForImport(read, mine)!;
    const r = importedDocument(read, from, file, 'quote', '2026-11-03');
    expect(r.doc).toMatchObject({ kind: 'invoice', number: 'INV-20261029-00411', dueDate: '2026-11-28', imported: { checked: false } });
    expect(computeTotals(r.doc).gross).toBe(read.statedTotal);
    expect(r.company.numbering.invoice.next).toBe(412);
  });

  it('reads back an order placed through a dealer: their ref., VAT no., For, Deliver to and a deposit', async () => {
    const order: InvoiceDoc = {
      ...doc,
      kind: 'proforma',
      reference: 'PO 4321',
      endUser: 'Example University',
      deliverTo: ['2 Dealer Park', 'Testford TF1 1AA'],
      deposit: { percent: 50 },
      client: { ...clientSnapshot(client), vatNumber: 'GB123456789' },
    };
    const read = await readBack(order);
    expect(read).toMatchObject({
      reference: 'PO 4321',
      endUser: 'Example University',
      deliverTo: ['2 Dealer Park', 'Testford TF1 1AA'],
      client: { name: 'Sample Customer GmbH', address: ['Musterstraße 1', '10115 Berlin', 'Germany'], vatNumber: 'GB123456789' },
      statedTotal: computeTotals(order).gross,
    });
    expect(read.lines).toHaveLength(order.lines.length);
    const file = { name: 'x.pdf', type: 'application/pdf', size: 1, dataUrl: 'data:application/pdf;base64,' };
    const r = importedDocument(read, company, file, 'quote', '2026-11-03');
    expect(r.doc).toMatchObject({ reference: 'PO 4321', endUser: 'Example University', client: { vatNumber: 'GB123456789' } });
  });

  it('carries their ref., For and Deliver to on to the invoice, but not the deposit', () => {
    const offer: InvoiceDoc = { ...doc, kind: 'proforma', reference: 'PO 4321', endUser: 'Example University', deliverTo: ['2 Dealer Park'], deposit: { percent: 50 } };
    const inv = convertDocument(offer, 'invoice', company, '2026-11-03').doc;
    expect(inv).toMatchObject({ reference: 'PO 4321', endUser: 'Example University', deliverTo: ['2 Dealer Park'] });
    expect(inv.deposit).toBeUndefined();
    expect(convertDocument(offer, 'quote', company, '2026-11-03').doc.deposit).toEqual({ percent: 50 });
    // The contact typed on the document goes with it, not the company's.
    const own = { ...offer, issuer: { ...offer.issuer, contact: { name: 'Pat Other', phone: '1', email: 'pat@example.org' } } };
    expect(convertDocument(own, 'invoice', company, '2026-11-03').doc.issuer.contact.name).toBe('Pat Other');
  });

  it('reads a whole-document discount and an amount off a line', async () => {
    const read = await readBack({ ...doc, discount: { percent: 5 }, lines: [{ ...doc.lines[1], discount: { amount: 15000 } }] });
    expect(read.discount).toEqual({ percent: 5 });
    expect(read.lines[0]).toMatchObject({ unitPrice: 95000, discount: { amount: 15000 } });
    expect(read.statedTotal).toBe(computeTotals({ ...doc, discount: { percent: 5 }, lines: [{ ...doc.lines[1], discount: { amount: 15000 } }] }).gross);
  });

  it('gives imported lines the picture of the catalogue item with their code', () => {
    const picture = { dataUrl: 'data:image/jpeg;base64,', width: 1, height: 1 };
    const lines = [
      { id: 'a', code: 'lic-12 ', description: '', quantity: 1, unit: '', unitPrice: 0 },
      { id: 'b', code: 'NOPE', description: '', quantity: 1, unit: '', unitPrice: 0 },
    ];
    const [hit, miss] = withCataloguePictures(lines, [{ ...product, code: 'LIC-12', image: picture }]);
    expect(hit).toMatchObject({ image: picture, productId: product.id });
    expect(miss.image).toBeUndefined();
  });

  it('reads the date shapes people print', () => {
    expect(readDate('27/09/2026')).toBe('2026-09-27');
    expect(readDate('09/27/2026')).toBe('2026-09-27');
    expect(readDate('2026-09-27')).toBe('2026-09-27');
    expect(readDate('27 septembre 2026')).toBe('2026-09-27');
    expect(readDate('September 27, 2026')).toBe('2026-09-27');
    expect(readDate('soon')).toBeUndefined();
  });

  it('only moves a counter for a number that fits its pattern', () => {
    const n = { pattern: 'DEV-{YYYY}{MM}{DD}-{N:5}', next: 7 };
    expect(counterAfter(n, 'DEV-20260927-00411').next).toBe(412);
    expect(counterAfter(n, 'DEV-20260927-00003').next).toBe(7);
    expect(counterAfter(n, 'Q-411')).toBe(n);
  });
});

// A purchase order as a printed form lays it out: invented names and prices,
// the shape of a real one (labels in the artwork, so the number, date and
// "for" line sit unlabelled on the right; the amounts right-aligned and close).
function poPage(): PdfTextPage {
  const items: PdfTextPage['items'] = [];
  const t = (str: string, x: number, y: number, h = 9) => items.push({ str, x, y, width: str.length * h * 0.5, height: h });
  t('Example Dealer Supplies Ltd', 35, 37);
  t('1 Trade Close', 35, 52);
  t('Testford', 35, 66);
  t('TF1 1AA', 35, 80);
  t('Purchase Order', 360, 94);
  t('Page', 490, 94);
  t('1', 532, 94);
  t('VAT Reg No:', 35, 94);
  t('999999999', 98, 94);
  t('Example Studio', 35, 188);
  t('77001', 476, 188);
  t('21/12/2026', 476, 211);
  t('Example University', 476, 232);
  t('Qty', 35, 312, 12);
  t('Product Code', 65, 312, 12);
  t('Description', 159, 312, 12);
  t('Unit', 425, 312, 12);
  t('Net', 465, 312, 12);
  t('VAT', 526, 312, 12);
  t('6.00', 35, 331);
  t('NON-STOCK', 65, 331);
  t('Training simulator', 159, 331);
  t('17,000.00', 410, 331);
  t('102,000.00', 459, 331);
  t('20,400.00', 506, 331);
  t('2.00', 35, 348);
  t('HS-2', 65, 348);
  t('Spare handpiece', 159, 348);
  t('1,500.00', 415, 348);
  t('3,000.00', 469, 348);
  t('600.00', 516, 348);
  t('Total Net Amount', 360, 702);
  t('105,000.00', 501, 702);
  t('Total VAT Amount', 360, 745);
  t('21,000.00', 506, 752);
  t('Order Total', 360, 764);
  t('126,000.00', 501, 776);
  return { width: 595, height: 842, items };
}

describe('a client\'s purchase order', () => {
  const { company, client } = exampleData('2026-10-29');

  it('reads the buyer, their number and date, the lines and the totals by their shape', () => {
    const po = readPurchaseOrder([poPage()])!;
    expect(po).toMatchObject({
      client: { name: 'Example Dealer Supplies Ltd', address: ['1 Trade Close', 'Testford', 'TF1 1AA'], vatNumber: '999999999' },
      number: '77001',
      date: '2026-12-21',
      taxRate: 20,
      statedTotal: 12600000,
      numberStyle: 'en',
    });
    expect(po.lines).toEqual([
      { code: '', description: 'Training simulator', quantity: 6, unit: '', unitPrice: 1700000 },
      { code: 'HS-2', description: 'Spare handpiece', quantity: 2, unit: '', unitPrice: 150000 },
    ]);
    expect(po.unplaced).toContain('Example University');
  });

  it('is not a purchase order without the title', () => {
    const page = poPage();
    expect(readPurchaseOrder([{ ...page, items: page.items.filter((i) => i.str !== 'Purchase Order') }])).toBeNull();
  });

  it('becomes a proforma of ours that adds up to their total', () => {
    const po = readPurchaseOrder([poPage()])!;
    const saved = { ...client, example: undefined, name: 'Example Dealer Supplies Ltd' };
    const { doc } = documentFromPurchaseOrder(po, company, undefined, 'proforma', '2026-12-21', [saved]);
    expect(doc).toMatchObject({ kind: 'proforma', reference: 'PO 77001', clientId: saved.id, taxMode: 'standard', client: { vatNumber: '999999999' } });
    expect(doc.number).not.toBe('77001');
    expect(computeTotals(doc).gross).toBe(po.statedTotal);
  });

  it('is not mistaken for a document of ours', async () => {
    const read = await readBack(exampleData('2026-10-29').doc);
    expect(read.kind).toBe('quote');
  });
});

describe('journey', () => {
  const { company, doc: quote } = exampleData('2026-10-29');
  const est = { ...newDocument('estimate', company, '2026-10-01').doc, createdAt: 1 };
  const q = { ...quote, sourceId: est.id, createdAt: 2 };
  const inv = { ...convertDocument(q, 'invoice', company, '2026-10-30').doc, createdAt: 3 };
  const docs = [est, q, inv];

  it('walks the documents made from each other, from the first', () => {
    const j = journeyOf(inv, docs);
    expect(j.root.id).toBe(est.id);
    expect(j.members.map((d) => d.kind)).toEqual(['estimate', 'quote', 'invoice']);
    const steps = stepsOf(j);
    expect(steps.map((s) => s.state)).toEqual(['made', 'made', 'todo', 'made', 'todo']);
    expect(nextStep(steps, 'quote')).toBe('proforma');
    expect(sourceFor(steps, 'delivery-note', inv).id).toBe(inv.id);
  });

  it('shows marks, and starts where the journey starts', () => {
    const lone = { ...quote, journey: { 'delivery-note': { state: 'done' as const, at: 1 }, proforma: { state: 'skipped' as const, at: 1 } } };
    const steps = stepsOf(journeyOf(lone, [lone]));
    expect(steps.map((s) => s.state)).toEqual(['todo', 'made', 'skipped', 'todo', 'done']);
    expect(startOf(steps)).toBe(1);
  });

  it('greys a step left blank before a later one, and copies from the last step before', () => {
    const steps = stepsOf(journeyOf(inv, docs));
    expect(steps.map((_, i) => passedBy(steps, i))).toEqual([false, false, true, false, false]);
    const blank = { ...newDocument('proforma', company, '2026-10-31').doc, sourceId: q.id, createdAt: 4 };
    const all = [...docs, blank];
    expect(copySource(stepsOf(journeyOf(blank, all)), blank, all)?.id).toBe(q.id);
    const copied = copyDetails(blank, q);
    expect(copied).toMatchObject({ id: blank.id, number: blank.number, kind: 'proforma', sourceId: q.id, notes: q.notes });
    expect(copied.lines.map((l) => l.description)).toEqual(q.lines.map((l) => l.description));
    expect(copied.lines[0].id).not.toBe(q.lines[0].id);
  });

  it('groups a list by journey, where its newest row is', () => {
    const lone = { ...newDocument('invoice', company, '2026-10-15').doc, createdAt: 4 };
    // Newest first, as Documents lists them; the quote is filtered out.
    const groups = groupByJourney([inv, lone, est], [...docs, lone]);
    expect(groups.map((g) => g.map((d) => d.id))).toEqual([[est.id, inv.id], [lone.id]]);
  });

  it('stays whole when a document in it is deleted', () => {
    const marked = { ...est, journey: { proforma: { state: 'skipped' as const, at: 1 } } };
    const middle = relinkAfterDelete([marked, q, inv], [q.id]);
    expect(middle).toEqual([expect.objectContaining({ id: inv.id, sourceId: est.id })]);
    const first = relinkAfterDelete([marked, q, inv], [est.id]);
    expect(first).toEqual([expect.objectContaining({ id: q.id, journey: marked.journey })]);
    expect(first[0].sourceId).toBeUndefined();
  });
});

describe('list prices become discounts', () => {
  const { product, doc } = exampleData('2026-10-29');
  it('keeps every total to the cent', () => {
    const old = { ...doc, lines: [{ ...doc.lines[1], unitPrice: 24000, listPrice: 30000 }, { ...doc.lines[2], listPrice: 100 }] } as unknown as InvoiceDoc;
    const { documents, products } = upgrade({ documents: [old], products: [{ ...product, listPrice: 99 } as typeof product] });
    expect(documents![0].lines[0]).toMatchObject({ unitPrice: 30000, discount: { amount: 6000 } });
    expect('listPrice' in documents![0].lines[0]).toBe(false);
    expect(documents![0].lines[1].discount).toBeUndefined();
    expect(computeTotals(documents![0]).lines[0]).toBe(Math.round(doc.lines[1].quantity * 24000));
    expect('listPrice' in products![0]).toBe(false);
    expect(changedBy([doc], upgrade({ documents: [doc] }).documents!)).toEqual([]);
  });
});
