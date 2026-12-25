import { gzipSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { toB64url } from './companyShare';
import { newDocument, pdfFingerprint } from './convert';
import { agentBrief, agentList, documentFromDraft, draftClient, draftCompany, draftProduct, hasDraft, LONG_LINK, mentionsBank, newClient, readDraft, type Draft } from './draft';
import { exampleData } from './example';
import type { Client, Company, Product } from './types';

const link = (draft: unknown, zip = true) => {
  const bytes = strToU8(JSON.stringify(draft));
  return `#draft=${toB64url(zip ? gzipSync(bytes) : bytes)}`;
};
const read = (draft: unknown) => {
  const d = readDraft(link(draft));
  if (typeof d === 'string') throw new Error(d);
  return d;
};
const company = (patch: Partial<Company> = {}): Company => ({ ...exampleData('2026-12-01').company, example: undefined, id: 'co', name: 'Harbour Training Ltd', shortName: 'HT', bank: ['IBAN: GB00 MINE'], ...patch });
const client: Client = { id: 'cl', name: 'Hôpital Général', address: ['1 rue X', 'France'], reference: '', email: '', updatedAt: 1 };
const product: Product = { id: 'p', code: 'KIT-1', description: 'Training kit', unit: 'kit', unitPrice: 125000, updatedAt: 1 };

const full = {
  draftId: 'a1',
  kind: 'proforma',
  company: 'Harbour Training',
  client: { name: 'New Place', address: ['2 High St', 'Leeds'], contact: { name: 'Sam Lee', role: 'Buyer' }, email: 'sam@example.com', vatNumber: 'GB1', country: 'United Kingdom', reference: 'C9' },
  date: '2026-12-20',
  validUntil: '2027-01-31',
  subject: 'Kits',
  reference: 'PO 7',
  language: 'fr',
  currency: 'eur',
  taxMode: 'reverse-charge',
  discount: '5%',
  lines: [
    { code: 'kit 1', quantity: 2 },
    { description: 'Delivery', unitPrice: 45.5, quantity: 1, unit: 'trip', taxRate: 5, discount: { amount: 5.5 }, origin: 'France' },
  ],
  notes: 'Thank you',
  paymentTerms: '50% now',
};

describe('reading a draft link', () => {
  it('reads every field, gzipped or not', () => {
    const d = read(full);
    expect(d).toMatchObject({
      id: 'a1',
      kind: 'proforma',
      date: '2026-12-20',
      validUntil: '2027-01-31',
      currency: 'EUR',
      language: 'fr',
      taxMode: 'reverse-charge',
      discount: { percent: 5 },
      client: { name: 'New Place', country: 'GB', contact: { name: 'Sam Lee', role: 'Buyer' }, vatNumber: 'GB1', reference: 'C9' },
      ignored: [],
      long: false,
    });
    expect(d.lines[1]).toMatchObject({ unitPrice: 4550, discount: { amount: 550 }, taxRate: 5, origin: 'France', unit: 'trip' });
    expect({ ...(readDraft(link(full, false)) as Draft), long: false }).toEqual(d);
    expect(hasDraft(link(full))).toBe(true);
    expect(hasDraft('#k=abc')).toBe(false);
  });

  it('never takes the sender’s details, and says what it left out', () => {
    const d = read({ kind: 'invoice', subject: 'x', issuer: { name: 'Evil' }, bank: ['IBAN X'], iban: 'X', logo: 'data:', number: 'INV-1', lines: [{ description: 'a', image: 'x' }] });
    expect(d.ignored).toEqual(expect.arrayContaining(['issuer', 'bank', 'iban', 'logo', 'number', 'lines[1].image']));
    const { doc } = documentFromDraft(d, company(), undefined, [undefined], '2026-12-25');
    expect(doc.issuer).toEqual(newDocument('invoice', company(), '2026-12-25').doc.issuer);
    expect(JSON.stringify(doc)).not.toContain('Evil');
  });

  it('says so when text looks like bank details', () => {
    expect(mentionsBank(read({ kind: 'invoice', subject: 'x', notes: 'Pay to FR76 3000 6000 0112 3456 7890 189' }))).toBe(true);
    expect(mentionsBank(read({ kind: 'invoice', subject: 'x', paymentTerms: 'Sort code 00-00-00' }))).toBe(true);
    expect(mentionsBank(read(full))).toBe(false);
  });

  it('leaves out what it cannot read rather than guess', () => {
    const d = read({ kind: 'invoice', subject: 'x', date: '2026-02-31', currency: 'XYZ', taxMode: 'zero', lines: [{ description: 'a', unitPrice: '1,250', quantity: 'two' }, 7] });
    expect(d.ignored).toEqual(expect.arrayContaining(['date', 'currency', 'taxMode', 'lines[1].unitPrice', 'lines[1].quantity', 'lines[2]']));
    expect(d.lines).toEqual([expect.objectContaining({ description: 'a', unitPrice: undefined })]);
  });

  it('refuses broken, cut short, empty and unknown ones, and a zip bomb', () => {
    const whole = link(full);
    expect(readDraft(whole.slice(0, -30))).toBe('broken');
    expect(readDraft('#draft=%%%')).toBe('broken');
    expect(readDraft(link([1]))).toBe('broken');
    expect(readDraft(link({ kind: 'receipt', subject: 'x' }))).toBe('kind');
    expect(readDraft(link({ kind: 'invoice' }))).toBe('empty');
    expect(readDraft(`#draft=${toB64url(gzipSync(new Uint8Array(5_000_000).fill(32)))}`)).toBe('broken');
  });

  it('warns about a very long link', () => {
    const noise = Array.from({ length: LONG_LINK }, (_, i) => String.fromCharCode(33 + ((i * 7919) % 90))).join('');
    const lines = Array.from({ length: 12 }, (_, i) => ({ description: noise.slice(i * 2500, (i + 1) * 2500) }));
    expect((readDraft(link({ kind: 'quote', lines }, false)) as Draft).long).toBe(true);
  });

  it('knows the same link again without an id', () => {
    const rest = { ...full, draftId: undefined };
    expect(read(rest).id).toBe(read(rest).id);
    expect(read(rest).id).not.toBe(read({ ...rest, subject: 'Other' }).id);
  });
});

describe('what a draft names', () => {
  const other = company({ id: 'co2', name: 'Harbour Marine Ltd', shortName: undefined, footer: [] });
  it('finds a company by id, name, short name or footer, and leaves a doubt to be picked', () => {
    const all = [company(), other];
    expect(draftCompany(read({ ...full, company: 'co2' }), all, undefined)?.id).toBe('co2');
    expect(draftCompany(read(full), all, undefined)?.id).toBe('co');
    expect(draftCompany(read({ ...full, company: 'ht' }), all, undefined)?.id).toBe('co');
    expect(draftCompany(read({ ...full, company: 'Harbour' }), all, undefined)).toBeUndefined();
    expect(draftCompany(read({ ...full, company: 'Nobody' }), all, all[0])).toBeUndefined();
    expect(draftCompany(read({ ...full, company: undefined }), all, other)?.id).toBe('co2');
  });
  it('finds a client whatever the accents and case', () => {
    expect(draftClient(read({ ...full, client: 'hopital general' }), [client])?.id).toBe('cl');
    expect(draftClient(read(full), [client])).toBeUndefined();
  });
  it('finds a catalogue item by its code only, among what the company sells', () => {
    const co = company();
    expect(draftProduct({ code: 'kit-1' }, [product], co, [co, other])?.id).toBe('p');
    expect(draftProduct({ code: 'KIT-9' }, [product], co, [co, other])).toBeUndefined();
    expect(draftProduct({ code: 'KIT-1' }, [{ ...product, companyIds: ['co2'] }], co, [co, other])).toBeUndefined();
  });
});

describe('the document from a draft', () => {
  it('is numbered and filled like one made by hand, with the draft written in', () => {
    const co = company();
    const d = read(full);
    const who = newClient(d.client!);
    const { doc, company: next } = documentFromDraft(d, co, who, [product, undefined], '2026-12-25');
    const hand = newDocument('proforma', co, '2026-12-20', who);
    expect(doc.number).toBe(hand.doc.number);
    expect(next.numbering).toEqual(hand.company.numbering);
    expect(doc.issuer.bank).toEqual(co.bank);
    expect(doc).toMatchObject({ draftId: 'a1', clientId: who.id, date: '2026-12-20', validUntil: '2027-01-31', subject: 'Kits', reference: 'PO 7', language: 'fr', currency: 'EUR', taxMode: 'reverse-charge', discount: { percent: 5 }, notes: 'Thank you', paymentTerms: '50% now' });
    expect(doc.lines[0]).toMatchObject({ productId: 'p', code: 'KIT-1', description: 'Training kit', unitPrice: 125000, quantity: 2, unit: 'kit' });
    expect(doc.lines[1]).toMatchObject({ description: 'Delivery', unitPrice: 4550, taxRate: 5 });
  });
  it('the draft’s id is not printed: it does not change the PDF’s fingerprint', () => {
    const { doc } = documentFromDraft(read(full), company(), undefined, [], '2026-12-25');
    expect(pdfFingerprint(doc)).toBe(pdfFingerprint({ ...doc, draftId: undefined }));
  });
});

describe('the list for an AI agent', () => {
  it('has names, codes and prices, and no bank details, addresses, emails or pictures', () => {
    const co = company({ logo: { dataUrl: 'data:image/jpeg;base64,LOGO', width: 1, height: 1 } });
    const text = agentBrief(agentList({ companies: [co], clients: [{ ...client, email: 'who@example.com', contact: { name: 'Ana', role: '' } }], products: [{ ...product, image: { dataUrl: 'data:PIC', width: 1, height: 1 } }], folders: [] }, co), 'https://example.com/invoices/');
    for (const yes of ['Harbour Training Ltd', '"active": true', 'KIT-1', '1250', 'Hôpital Général', 'Ana', 'https://example.com/invoices/#draft=']) expect(text).toContain(yes);
    for (const no of ['MINE', 'rue X', 'who@example.com', 'data:', ...co.address, co.contact.email].filter(Boolean)) expect(text).not.toContain(no);
  });
});
