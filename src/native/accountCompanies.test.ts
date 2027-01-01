import { describe, expect, it } from 'vitest';
import type { CloudPayload } from '../lib/cloud';
import { defaultNumbering } from '../lib/numbering';
import type { Company } from '../lib/types';
import { companiesFromAccount } from './AccountCompanies';

const company = (id: string, name: string, updatedAt: number, extra: Partial<Company> = {}): Company => ({
  id,
  name,
  address: [],
  contact: { name: '', phone: '', email: '' },
  bank: [],
  footer: [],
  defaults: { language: 'en', numberStyle: 'en', currency: 'GBP', taxMode: 'standard', taxNote: '', taxRate: 20, paymentTerms: '', notes: '', validityDays: 30, dueDays: 30 },
  numbering: defaultNumbering('en'),
  updatedAt,
  ...extra,
});

const copy = (companies: Company[], deleted: CloudPayload['deleted'] = []): CloudPayload => ({
  app: 'universal-invoices',
  version: 1,
  savedAt: 0,
  companies,
  clients: [{ id: 'cl', name: 'A client', address: [], reference: '', email: '', updatedAt: 9 }],
  products: [],
  folders: [],
  documents: [],
  deleted,
});

describe('companies from the account', () => {
  it('brings in the ones this phone does not have, and nothing but companies', () => {
    const got = companiesFromAccount([company('a', 'Typed here', 5)], copy([company('b', 'From the website', 3)]));
    expect(got.map((c) => c.name)).toEqual(['From the website']);
  });
  it('takes the newer of the two for one both have, and leaves a newer one here alone', () => {
    expect(companiesFromAccount([company('a', 'Old name', 1)], copy([company('a', 'New name', 2)])).map((c) => c.name)).toEqual(['New name']);
    expect(companiesFromAccount([company('a', 'Edited here', 3)], copy([company('a', 'Older', 2)]))).toEqual([]);
  });
  it('skips the example and one deleted on the website', () => {
    const got = companiesFromAccount([], copy([company('x', 'Example', 1, { example: true }), company('d', 'Deleted', Date.now() - 1000)], [{ table: 'companies', id: 'd', at: Date.now() }]));
    expect(got).toEqual([]);
  });
});
