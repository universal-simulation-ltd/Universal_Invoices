import { describe, expect, it } from 'vitest';
import { newDocument } from './convert';
import { exampleData } from './example';
import { canSendToExports, forExports, HANDOFF_KEY, hasNegativeLine, leaveForExports } from './toExports';
import type { Client, InvoiceDoc } from './types';

const { company } = exampleData('2026-12-01');
const pic = { dataUrl: 'data:PIC', width: 1, height: 1 };
const client: Client = { id: 'cl', name: 'Buyer', address: ['1 Road', 'France'], reference: '', email: 'buy@example.com', country: 'FR', updatedAt: 1 };
const doc: InvoiceDoc = {
  ...newDocument('proforma', { ...company, bank: ['IBAN: SECRET'], logo: pic, footer: ['FOOTER'], bankRows: [{ label: 'IBAN', value: 'SECRET' }], moreBanks: [{ id: 'b', label: 'USD', lines: ['SECRET'] }] }, '2026-12-01').doc,
  client: { name: 'Buyer', address: ['1 Road', 'France'], reference: '' },
  lines: [{ id: 'l', code: 'A', description: 'Kit', quantity: 2, unit: '', unitPrice: 5000, taxRate: 20, discount: { percent: 10 }, image: pic }],
  imported: { file: { name: 'IMPORTED', type: '', size: 1, dataUrl: 'data:X' }, checked: true },
  signed: { file: { name: 'SIGNED', type: '', size: 1, dataUrl: 'data:X' }, fingerprint: 'f', at: 1 },
  journey: {},
  versions: [],
  versionImages: { a: pic },
};

describe('Send to Universal Exports', () => {
  it('sends what Exports reads, and not the bank details, footer, pictures, files or versions', () => {
    const text = JSON.stringify(forExports(doc, client));
    for (const no of ['SECRET', 'FOOTER', 'data:', 'IMPORTED', 'SIGNED', 'versions', 'journey', 'bank']) expect(text).not.toContain(no);
    expect(forExports(doc, client)).toMatchObject({
      kind: 'proforma',
      number: doc.number,
      lines: [{ code: 'A', quantity: 2, unitPrice: 5000, taxRate: 20, discount: { percent: 10 } }],
      client: { name: 'Buyer', country: 'FR', contact: { name: '', email: 'buy@example.com' } },
      issuer: { name: company.name },
    });
  });
  it('reads the country from the address when the client is not saved', () => {
    expect(forExports(doc).client.country).toBe('FR');
  });
  it('is offered on the suite’s address only, and never for a credit note', () => {
    expect(canSendToExports(doc, 'opensource.unisim.co.uk')).toBe(true);
    expect(canSendToExports(doc, 'localhost')).toBe(false);
    expect(canSendToExports({ ...doc, kind: 'credit-note' }, 'opensource.unisim.co.uk')).toBe(false);
    expect(hasNegativeLine(doc)).toBe(false);
    expect(hasNegativeLine({ lines: [{ ...doc.lines[0], unitPrice: -1 }] })).toBe(true);
  });
  it('leaves version 1 of the note with the account, or says it could not', () => {
    const kept: Record<string, string> = {};
    expect(leaveForExports(doc, client, 'u1', { setItem: (k, v) => void (kept[k] = v) }, 5)).toBe(true);
    expect(JSON.parse(kept[HANDOFF_KEY])).toMatchObject({ v: 1, sentAt: 5, accountId: 'u1', document: { number: doc.number } });
    expect(leaveForExports(doc, client, null, { setItem: () => { throw new Error('full'); } })).toBe(false);
  });
});
