import { describe, expect, it } from 'vitest';
import { newDocument } from '../lib/convert';
import { blankBusiness, clientFromFields, companyFromForm, lineAmount, missingToSend, moved, withClient } from './edit';

const form = { ...blankBusiness('GB'), name: ' Acme Ltd ', address: '1 High St\n\n Leeds ', bank: 'Sort 00-00-00\nAcc 12345678', email: 'a@acme.test', phone: '0113' };

describe('companyFromForm', () => {
  it('starts in the currency of the country', () => {
    expect(blankBusiness('GB').currency).toBe('GBP');
    expect(blankBusiness('DE').currency).toBe('EUR');
    expect(blankBusiness(undefined).currency).toBe('EUR');
  });
  it('keeps the address and bank as printed lines, trimmed', () => {
    const c = companyFromForm(form, 'GB', 1);
    expect(c.name).toBe('Acme Ltd');
    expect(c.address).toEqual(['1 High St', 'Leeds']);
    expect(c.bank).toEqual(['Sort 00-00-00', 'Acc 12345678']);
    expect(c.addressParts).toBeUndefined();
  });
  it('charges tax only when asked, and prints no export wording otherwise', () => {
    expect(companyFromForm(form, 'GB').defaults.taxMode).toBe('export-exempt');
    expect(companyFromForm(form, 'GB').defaults.taxNote).toBe('');
    const taxed = companyFromForm({ ...form, chargesTax: true, taxRate: 20 }, 'GB');
    expect(taxed.defaults.taxMode).toBe('standard');
    expect(taxed.defaults.taxRate).toBe(20);
  });
  it('makes a company a document can be numbered from', () => {
    const { doc } = newDocument('quote', companyFromForm(form, 'GB'), '2026-12-31');
    expect(doc.number).toBeTruthy();
    expect(doc.currency).toBe('GBP');
    expect(doc.validUntil).toBe('2027-01-30');
  });
});

describe('a document on the phone', () => {
  const company = companyFromForm({ ...form, chargesTax: true }, 'GB');
  const { doc } = newDocument('quote', company, '2026-12-31');
  it('needs a client and a line before it goes', () => {
    expect(missingToSend(doc)).toEqual(['client', 'lines']);
    const client = clientFromFields({ name: 'Bolt & Co', address: '2 Low Rd', email: '', reference: '' });
    const withC = withClient(doc, company, client);
    expect(withC.client.name).toBe('Bolt & Co');
    expect(withC.clientId).toBe(client.id);
    expect(missingToSend(withC)).toEqual(['lines']);
    const line = { id: 'l', code: '', description: 'Work', quantity: 2, unit: '', unitPrice: 5000, taxRate: 20 };
    expect(missingToSend({ ...withC, lines: [line] })).toEqual([]);
    expect(lineAmount({ ...withC, lines: [line] }, line)).toContain('100');
  });
  it('moves a line one place and stops at the ends', () => {
    expect(moved(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moved(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moved(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
  });
});

describe('changing your business', () => {
  it('keeps what the page does not ask', async () => {
    const { blankBusiness, companyFromForm, companyWithForm, formOfCompany } = await import('./edit');
    const made = companyFromForm({ ...blankBusiness('GB'), name: 'A Ltd', address: '1 Road\nTown', chargesTax: true }, 'GB', 1);
    const kept = { ...made, footer: ['Registered in England'], addressParts: { line1: '1 Road', city: 'Town' } as never };
    const form = formOfCompany(kept);
    expect(form).toMatchObject({ name: 'A Ltd', address: '1 Road\nTown', chargesTax: true, currency: 'GBP' });
    const renamed = companyWithForm(kept, { ...form, name: 'B Ltd' }, 2);
    expect(renamed).toMatchObject({ id: made.id, name: 'B Ltd', footer: ['Registered in England'], updatedAt: 2 });
    expect(renamed.addressParts).toBeDefined();
    expect(renamed.defaults.taxNote).toBe(made.defaults.taxNote);
    const moved = companyWithForm(kept, { ...form, address: '2 Lane\nCity', chargesTax: false }, 3);
    expect(moved.address).toEqual(['2 Lane', 'City']);
    expect(moved.addressParts).toBeUndefined();
    expect(moved.defaults).toMatchObject({ taxMode: 'export-exempt', taxNote: '' });
  });
});
