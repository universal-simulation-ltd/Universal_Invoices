import { describe, expect, it } from 'vitest';
import { computeTotals, layoutBusinessDoc } from '@unisim/doc';
import { makeBackup, mergeDataset, parseBackup } from './backup';
import { convertDocument, copyDetails, duplicateDocument, newDocument, pdfFileName, pdfFingerprint, toBusinessDoc } from './convert';
import { exampleData } from './example';
import { applyHub, companyFromOrg, hasBusinessDetails, type HubBusiness, type OrgDetails } from './fromOrg';
import { moneyInputValue, parseDecimal, parseMoney } from './money';
import { addDays, defaultNumbering, formatNumber } from './numbering';
import { printedUnit, shownUnit } from './units';

describe('numbering', () => {
  it('reproduces the Sellsy number', () => {
    expect(formatNumber('DEV-{YYYY}{MM}{DD}-{N:5}', '2026-07-27', 406)).toBe('DEV-20260727-00406');
  });
  it('knows {YY} and an unpadded {N}', () => {
    expect(formatNumber('{YY}/{N}', '2026-01-05', 7)).toBe('26/7');
  });
  it('French defaults use the French initials', () => {
    const n = defaultNumbering('fr');
    expect(n.invoice.pattern.startsWith('FAC-')).toBe(true);
    expect(n['delivery-note'].pattern.startsWith('BL-')).toBe(true);
    expect(formatNumber(n.invoice.pattern, '2026-11-03', n.invoice.next)).toBe('FAC-20261103-010');
  });
  it('adds days across a month end without a time-zone slip', () => {
    expect(addDays('2026-07-27', 180)).toBe('2027-01-23');
    expect(addDays('2026-02-27', 2)).toBe('2026-03-01');
  });
});

describe('money input', () => {
  it.each([
    ['1 234,56', 'fr', 123456],
    ['1234.56', 'en', 123456],
    ['1,234', 'en', 123400],
    ['1,5', 'en', 150],
    ['1.234', 'fr', 123400],
    ['1.234.567,89', 'en', 123456789],
    ['€50', 'en', 5000],
    ['60 000', 'fr', 6000000],
    ['-12,5', 'fr', -1250],
    ['36,00,000', 'en', 360000000],
    ['INR 36,00,000', 'en', 360000000],
    ['₹4,25,000.50', 'en', 42500050],
    ['Rs. 500', 'en', 50000],
  ] as const)('parses %s (%s)', (text, style, minor) => {
    expect(parseMoney(text, style)).toBe(minor);
  });
  it('refuses what is not a number', () => {
    expect(parseMoney('abc', 'en')).toBeNull();
    expect(parseMoney('', 'en')).toBeNull();
  });
  it('round-trips into the box', () => {
    expect(moneyInputValue(123450, 'fr')).toBe('1234,50');
    expect(moneyInputValue(5000, 'en')).toBe('50');
    expect(parseDecimal('2,5')).toBe(2.5);
  });
});

describe('documents', () => {
  const { company, client, doc } = exampleData('2026-10-29');

  it('a new document takes the next number and advances the counter', () => {
    const before = company.numbering.invoice.next;
    const r = newDocument('invoice', company, '2026-10-29', client);
    expect(r.doc.number).toBe(`INV-20261029-${String(before).padStart(3, "0")}`);
    expect(r.company.numbering.invoice.next).toBe(before + 1);
    expect(r.doc.dueDate).toBe('2026-11-28');
    expect(r.doc.validUntil).toBeUndefined();
  });

  it('converting a quote to an invoice keeps the lines and points back', () => {
    const r = convertDocument(doc, 'invoice', company, '2026-11-02');
    expect(r.doc.kind).toBe('invoice');
    expect(r.doc.sourceId).toBe(doc.id);
    expect(r.doc.number).not.toBe(doc.number);
    expect(computeTotals(r.doc).gross).toBe(computeTotals(doc).gross);
    expect(r.doc.lines.map((l) => l.id)).not.toEqual(doc.lines.map((l) => l.id));
  });

  it('a duplicate is a fresh draft with no source', () => {
    const r = duplicateDocument({ ...doc, status: 'sent' }, company, '2026-11-02');
    expect(r.doc.status).toBe('draft');
    expect(r.doc.sourceId).toBeUndefined();
  });

  it('the example lays out as a one-page quote with VAT rows', () => {
    const pages = layoutBusinessDoc(toBusinessDoc(doc));
    expect(pages).toHaveLength(1);
    const texts = pages[0].ops.flatMap((o) => (o.op === 'text' ? [o.text] : []));
    expect(texts).toContain('VAT 20%');
    expect(texts).toContain('Total excl. tax');
  });

  it('blank lines inside the address, delivery and bank blocks print; those around them do not', () => {
    const typed = ['', 'A', '', '  ', 'B', ''];
    const bd = toBusinessDoc({ ...doc, deliverTo: typed, client: { ...doc.client, address: typed }, issuer: { ...doc.issuer, address: typed, bank: typed } });
    for (const block of [bd.client.address, bd.deliverTo, bd.issuer.address, bd.issuer.bank]) expect(block).toEqual(['A', '', '', 'B']);
    // And all four blocks reach the page.
    const ops = layoutBusinessDoc(bd)[0].ops.flatMap((o) => (o.op === 'text' && (o.text === 'A' || o.text === 'B') ? [o] : []));
    expect(ops.filter((o) => o.text === 'A')).toHaveLength(4);
    expect(ops.filter((o) => o.text === 'B')).toHaveLength(4);
    expect(toBusinessDoc({ ...doc, issuer: { ...doc.issuer, bank: ['', ' '] } }).issuer.bank).toEqual([]);
  });

  it('formatted notes print formatted; plain notes print as typed and keep their fingerprint', () => {
    const plain = { ...doc, notes: 'Prices **exclude** delivery' };
    expect(toBusinessDoc(plain).notesMarkup).toBeUndefined();
    const texts = layoutBusinessDoc(toBusinessDoc(plain))[0].ops.flatMap((o) => (o.op === 'text' ? [o.text] : []));
    expect(texts).toContain('Prices **exclude** delivery');
    const formatted = { ...doc, notes: 'Prices **exclude** delivery', notesMarkup: true as const };
    const ops = layoutBusinessDoc(toBusinessDoc(formatted))[0].ops;
    expect(ops.some((o) => o.op === 'text' && o.text === 'exclude' && o.font === 'helvB')).toBe(true);
    // Signed before formatted notes existed: the same fingerprint.
    expect(pdfFingerprint({ ...plain, notesMarkup: undefined })).toBe(pdfFingerprint(plain));
    expect(pdfFingerprint(formatted)).not.toBe(pdfFingerprint(plain));
    expect(copyDetails(doc, formatted).notesMarkup).toBe(true);
  });

  it('names the file after the number and client, safely', () => {
    expect(pdfFileName({ ...doc, number: 'Q/1', client: { ...doc.client, name: 'A: B' } })).toBe('Q-1 - A- B.pdf');
  });
});

describe('backup', () => {
  const { company, client, product, doc } = exampleData('2026-10-29');
  const data = { companies: [company], clients: [client], products: [product], folders: [], documents: [doc] };

  it('round-trips', () => {
    const back = parseBackup(JSON.stringify(makeBackup(data)));
    expect(back.documents[0].number).toBe(doc.number);
  });

  it('rejects other files and newer versions', () => {
    expect(() => parseBackup('{"app":"something-else"}')).toThrow();
    expect(() => parseBackup('not json')).toThrow();
    expect(() => parseBackup(JSON.stringify({ ...makeBackup(data), version: 99 }))).toThrow(/newer/);
  });

  it('merges: keeps both sides, newer wins, deletes nothing', () => {
    const older = { ...client, name: 'Old name', updatedAt: client.updatedAt - 1000 };
    const newer = { ...client, name: 'New name', updatedAt: client.updatedAt + 1000 };
    const extra = { ...client, id: 'only-in-backup' };
    const r = mergeDataset({ ...data, clients: [older] }, { ...data, clients: [newer, extra] });
    expect(r.write.clients.map((c) => c.name)).toEqual(['New name', client.name]);
    expect(r.added).toBe(1);
    expect(r.updated).toBe(1);
    const same = mergeDataset(data, data);
    expect(same.added + same.updated).toBe(0);
  });
});

describe('company from the hub (platform 0318 + 0354)', () => {
  const org: OrgDetails = {
    id: 'org-1',
    name: 'HRV Simulation',
    legal_name: 'HAPTIQUE ET REALITE VIRTUELLE',
    address_lines: ["Centre d'Affaires Technopolis", '', '53810 Changé', 'France'],
    vat_number: 'FR78793796806',
    registration_number: 'SIRET 79379680600032',
    phone: '+33 2 44 47 23 20',
    public_email: 'contact@example.com',
    bank_details: ['BIC : EXAMPLE', 'IBAN : FR76 0000'],
  };

  it('a fresh company takes the registered name, address, bank and the automatic legal footer', () => {
    const c = companyFromOrg(org, undefined, 'James Markey', () => 'new-id');
    expect(c.id).toBe('new-id');
    expect(c.orgId).toBe('org-1');
    expect(c.name).toBe('HAPTIQUE ET REALITE VIRTUELLE');
    expect(c.address).toEqual(["Centre d'Affaires Technopolis", '53810 Changé', 'France']);
    expect(c.contact).toEqual({ name: 'James Markey', phone: '+33 2 44 47 23 20', email: 'contact@example.com' });
    expect(c.bank).toEqual(['BIC : EXAMPLE', 'IBAN : FR76 0000']);
    expect(c.registeredCountry).toBe('FR');
    expect(c.legalIds).toEqual({ registration: 'SIRET 79379680600032', vat: 'FR78793796806' });
    expect(c.footerAuto).toBe(true);
    expect(c.footer[0]).toBe('HAPTIQUE ET REALITE VIRTUELLE');
    expect(c.footer.join(' ')).toContain('FR78793796806');
  });

  it('a company with only a name on the hub keeps what was typed here, and the app’s own settings', () => {
    const { company } = exampleData('2026-10-29');
    const mine = { ...company, orgId: 'org-1', numbering: { ...company.numbering, invoice: { pattern: 'X-{N}', next: 42 } } };
    const c = companyFromOrg({ id: 'org-1', name: 'HRV Simulation' }, mine, 'Someone', () => 'unused');
    expect(c.id).toBe(mine.id);
    expect(c.address).toEqual(mine.address);
    expect(c.bank).toEqual(mine.bank);
    expect(c.footer).toEqual(mine.footer);
    expect(c.contact.name).toBe(mine.contact.name);
    expect(c.numbering.invoice).toEqual({ pattern: 'X-{N}', next: 42 });
    expect(c.name).toBe('HRV Simulation');
  });

  it('once the hub has details it owns them all — a blank there is a blank here — but never the app’s own settings', () => {
    const { company } = exampleData('2026-10-29');
    const mine = {
      ...company,
      orgId: 'org-1',
      legalIds: { registration: 'OLD', eori: 'GB000' },
      defaults: { ...company.defaults, paymentTerms: '30 days', currency: 'GBP' as const },
      numbering: { ...company.numbering, quote: { pattern: 'Q-{N:4}', next: 77 } },
    };
    const hub: HubBusiness = {
      address_country: 'GB',
      address_parts: { line1: '1 High Street', town: 'Leeds', postcode: 'ls1 1aa' },
      registered_country: 'GB',
      legal_ids: { registration: 'ignored — the column wins', jurisdiction: 'England and Wales' },
      bank_rows: [{ label: 'Sort code', value: '12-34-56' }, { label: 'Account number', value: '12345678' }, { label: 'IBAN', value: ' ' }],
      more_banks: [{ id: 'usd', label: 'USD account', rows: [{ label: 'SWIFT', value: 'ABCDGB2L' }] }],
      footer_auto: false,
      footer_lines: ['ACME LTD', ' ', 'Registered in England and Wales No. 01234567'],
    };
    const c = companyFromOrg({ id: 'org-1', name: 'Acme', registration_number: '01234567', vat_number: '' }, mine, 'Someone', () => 'x', hub);
    expect(c.country).toBe('GB');
    expect(c.registeredCountry).toBe('GB');
    expect(c.address).toEqual(['1 High Street', 'Leeds', 'LS1 1AA', 'United Kingdom']);
    // EORI removed on the hub is removed here; the 0318 column is the registration number.
    expect(c.legalIds).toEqual({ registration: '01234567', jurisdiction: 'England and Wales' });
    expect(c.contact.phone).toBe('');
    expect(c.bank).toEqual(['Sort code: 12-34-56', 'Account number: 12345678']);
    expect(c.moreBanks).toEqual([{ id: 'usd', label: 'USD account', rows: [{ label: 'SWIFT', value: 'ABCDGB2L' }], lines: ['SWIFT: ABCDGB2L'] }]);
    expect(c.footer).toEqual(['ACME LTD', 'Registered in England and Wales No. 01234567']);
    expect(c.defaults).toEqual(mine.defaults);
    expect(c.numbering).toEqual(mine.numbering);
  });

  it('keeps the short name typed here unless the hub has a legal name besides its name', () => {
    const { company } = exampleData('2026-10-29');
    const mine = { ...company, orgId: 'org-1', shortName: 'EXS' };
    const hub: HubBusiness = { address_country: 'GB', registered_country: 'GB', address_parts: { line1: '1 High Street', town: 'Leeds', postcode: 'LS1 1AA' } };
    expect(companyFromOrg({ id: 'org-1', name: 'Example Studio Ltd', vat_number: 'GB1' }, mine, '', () => 'x', hub).shortName).toBe('EXS');
    expect(companyFromOrg({ id: 'org-1', name: 'Example Studio Ltd', legal_name: 'Example Studio Ltd' }, mine, '', () => 'x', hub).shortName).toBe('EXS');
    expect(companyFromOrg({ id: 'org-1', name: 'ExStudio', legal_name: 'Example Studio Ltd' }, mine, '', () => 'x', hub)).toMatchObject({ name: 'Example Studio Ltd', shortName: 'ExStudio' });
  });

  it('a French company’s lines are made in French', () => {
    const { company } = exampleData('2026-10-29');
    const mine = { ...company, orgId: 'org-1', defaults: { ...company.defaults, language: 'fr' as const } };
    const c = companyFromOrg({ id: 'org-1', name: 'HRV' }, mine, '', () => 'x', {
      address_country: 'GB',
      address_parts: { line1: '1 High Street', town: 'Leeds', postcode: 'LS1 1AA' },
      bank_rows: [{ label: 'BIC', value: 'X' }],
    });
    expect(c.address.at(-1)).toBe('Royaume-Uni');
    expect(c.bank).toEqual(['BIC : X']);
  });

  it('a sync writes only the hub’s fields onto the row as it is now', () => {
    const { company } = exampleData('2026-10-29');
    const now = { ...company, orgId: 'org-1', updatedAt: 5, numbering: { ...company.numbering, invoice: { pattern: 'INV-{N}', next: 9 } }, contact: { name: 'Me', phone: '1', email: 'a@b' } };
    const stale = { ...now, numbering: { ...now.numbering, invoice: { pattern: 'OLD-{N}', next: 3 } }, defaults: { ...now.defaults, paymentTerms: 'stale' } };
    const next = companyFromOrg({ id: 'org-1', name: 'New name', phone: '2' }, stale, '', () => 'x');
    const out = applyHub(now, next);
    expect(out.name).toBe('New name');
    expect(out.contact).toEqual({ name: 'Me', phone: '2', email: '' });
    expect(out.numbering.invoice).toEqual({ pattern: 'INV-{N}', next: 9 });
    expect(out.defaults).toEqual(now.defaults);
    expect(out.updatedAt).toBe(5);
  });

  it('knows when the hub has only a name', () => {
    expect(hasBusinessDetails({ id: 'x', name: 'Only a name' })).toBe(false);
    expect(hasBusinessDetails(org)).toBe(true);
  });
});

describe('units', () => {
  it('prints in the document language, one or many by the quantity', () => {
    expect(printedUnit('day', 1, 'en')).toBe('day');
    expect(printedUnit('day', 3, 'fr')).toBe('jours');
    expect(printedUnit('person', 2, 'en')).toBe('people');
  });
  it('knows a unit written before the list, in either language', () => {
    expect(printedUnit('unité', 2, 'en')).toBe('units');
    expect(printedUnit('Days', 1, 'fr')).toBe('jour');
    expect(shownUnit('day(s)')).toBe('day(s)');
    expect(shownUnit('person')).toBe('person / people');
  });
  it('leaves a unit not on the list as written', () => {
    expect(printedUnit(' pallet ', 4, 'fr')).toBe('pallet');
    expect(printedUnit('  ', 4, 'en')).toBeUndefined();
  });
});
