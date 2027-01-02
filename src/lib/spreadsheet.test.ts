import { describe, expect, it } from 'vitest';
import type { Dataset } from './backup';
import { exampleData } from './example';
import { hubFieldsDiffer, liveFields, companyFromOrg, type OrgDetails } from './fromOrg';
import { exportXlsx, planImport, selectionFor, toIsoDate, toNumber, toWorkbook } from './spreadsheet';
import { readXlsx, writeXlsx } from './xlsx';
import { codeFromFileName } from './picture';

/** The example, made real — the export leaves examples out — with a picture on everything. */
function realData(): Dataset {
  const { company, client, product, doc } = exampleData('2026-10-30');
  const img = { dataUrl: 'data:image/jpeg;base64,AAAA', width: 10, height: 10 };
  const real = <T extends { example?: boolean }>(x: T): T => {
    const y = { ...x };
    delete y.example;
    return y;
  };
  return {
    companies: [{ ...real(company), logo: img }],
    clients: [real(client)],
    products: [{ ...real(product), image: img }],
    folders: [],
    documents: [{ ...real(doc), lines: doc.lines.map((l) => ({ ...l, image: img })) }],
  };
}

let n = 0;
const ids = () => `new-${++n}`;

describe('xlsx', () => {
  it('reads back what it writes: text, line breaks, numbers, yes/no, entities', () => {
    const bytes = writeXlsx([{ name: 'One', rows: [['A', 'B', 'C'], ['x & <y>\nsecond line', 1234.5, true], [null, 'é ’ €']] }]);
    const [sheet] = readXlsx(bytes);
    expect(sheet.name).toBe('One');
    expect(sheet.rows[1]).toEqual(['x & <y>\nsecond line', 1234.5, true]);
    expect(sheet.rows[2][1]).toBe('é ’ €');
    expect(sheet.rows[2][0]).toBeUndefined();
  });
  it('reads shared strings and gapped cells, as Excel saves them', async () => {
    const { zipSync, strToU8 } = await import('fflate');
    const bytes = zipSync({
      'xl/workbook.xml': strToU8('<workbook xmlns:r="r"><sheets><sheet name="Clients" sheetId="1" r:id="rId1"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
      'xl/sharedStrings.xml': strToU8('<sst><si><t>Name</t></si><si><r><t>Hel</t></r><r><t xml:space="preserve">lo </t></r></si></sst>'),
      'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="3"><c r="C3" t="s"><v>1</v></c><c r="D3"><v>7</v></c></row></sheetData></worksheet>'),
    });
    const [sheet] = readXlsx(bytes);
    expect(sheet.rows[0]).toEqual(['Name']);
    expect(sheet.rows[1]).toEqual([]);
    expect(sheet.rows[2][2]).toBe('Hello ');
    expect(sheet.rows[2][3]).toBe(7);
  });
  it('says so when the file is not a spreadsheet', () => {
    expect(() => readXlsx(new TextEncoder().encode('hello'))).toThrow(/not a spreadsheet/);
  });
});

describe('spreadsheet values', () => {
  it('reads numbers however they were typed', () => {
    expect(toNumber('1 234,50')).toBe(1234.5);
    expect(toNumber('€1,234.50')).toBe(1234.5);
    expect(toNumber('1.234,50')).toBe(1234.5);
    expect(toNumber('1,234')).toBe(1234);
    expect(toNumber('12,5')).toBe(12.5);
    expect(toNumber('')).toBeUndefined();
  });
  it('reads dates as text or as an Excel serial', () => {
    expect(toIsoDate('2026-10-30')).toBe('2026-10-30');
    expect(toIsoDate('30/10/2026')).toBe('2026-10-30');
    expect(toIsoDate(46325)).toBe('2026-10-30');
  });
});

describe('spreadsheet export and import', () => {
  it('has a Read me and a sheet per kind, with words for headers and euros for prices', () => {
    const sheets = toWorkbook(realData());
    expect(sheets.map((s) => s.name)).toEqual(['Read me', 'Companies', 'Clients', 'Catalogue', 'Documents', 'Lines', 'Payments']);
    const cat = sheets[3];
    const price = cat.rows[1][cat.rows[0].indexOf('Catalogue price')];
    expect(price).toBe(realData().products[0].unitPrice / 100);
    const docs = sheets[4];
    expect(docs.rows[1][docs.rows[0].indexOf('Kind')]).toBe('Quote');
  });
  it('leaves the examples out', () => {
    const { company, client, product, doc } = exampleData('2026-10-30');
    const sheets = toWorkbook({ companies: [company], clients: [client], products: [product], folders: [], documents: [doc] });
    expect(sheets.slice(1).every((s) => s.rows.length === 1)).toBe(true);
  });
  it('re-importing an unchanged export changes nothing', () => {
    const data = realData();
    const plan = planImport(data, exportXlsx(data), 1, ids);
    expect(plan).toMatchObject({ added: 0, updated: 0 });
  });
  it('keeps the blank lines inside bank details and addresses, through a real file', () => {
    const data = realData();
    const bank = ['Wise', '', '', 'IBAN: GB00', '', 'NatWest'];
    const block = ['1 High Street', '', 'London'];
    data.companies[0] = { ...data.companies[0], bank };
    data.clients[0] = { ...data.clients[0], address: block };
    data.documents[0] = { ...data.documents[0], deliverTo: block, client: { ...data.documents[0].client, address: block }, issuer: { ...data.documents[0].issuer, bank, address: block } };
    const plan = planImport({ companies: [], clients: [], products: [], folders: [], documents: [] }, exportXlsx(data), 1, ids);
    expect(plan.write.companies[0].bank).toEqual(bank);
    expect(plan.write.clients[0].address).toEqual(block);
    const doc = plan.write.documents[0];
    expect([doc.deliverTo, doc.client.address, doc.issuer.address, doc.issuer.bank]).toEqual([block, block, block, bank]);
    expect(planImport(data, exportXlsx(data), 1, ids)).toMatchObject({ added: 0, updated: 0 });
  });
  it('imports everything into an empty account — pictures aside', () => {
    const data = realData();
    const empty: Dataset = { companies: [], clients: [], products: [], folders: [], documents: [] };
    const plan = planImport(empty, exportXlsx(data), 1, ids);
    expect(plan.added).toBe(4);
    const doc = plan.write.documents[0];
    const was = data.documents[0];
    expect(doc.number).toBe(was.number);
    expect(doc.lines.map((l) => [l.description, l.quantity, l.unitPrice])).toEqual(was.lines.map((l) => [l.description, l.quantity, l.unitPrice]));
    expect(doc.companyId).toBe(data.companies[0].id);
    expect(plan.write.companies[0].logo).toBeUndefined();
    expect(plan.write.companies[0].numbering).toEqual(data.companies[0].numbering);
  });
  it('an edited cell updates that row and keeps its picture', () => {
    const data = realData();
    const sheets = toWorkbook(data);
    const cat = sheets[3];
    cat.rows[1][cat.rows[0].indexOf('Catalogue price')] = '2 500,00';
    const plan = planImport(data, writeXlsx(sheets), 1, ids);
    expect(plan).toMatchObject({ added: 0, updated: 1 });
    expect(plan.write.products[0].unitPrice).toBe(250000);
    expect(plan.write.products[0].image).toEqual(data.products[0].image);
  });
  it('a row with no ID is added', () => {
    const data = realData();
    const sheets = toWorkbook(data);
    const clients = sheets[2];
    clients.rows.push(['', 'New Client Ltd', '1 High Street\nLondon', 'C-9', 'a@b.c']);
    const plan = planImport(data, writeXlsx(sheets), 1, ids);
    expect(plan.added).toBe(1);
    expect(plan.write.clients[0]).toMatchObject({ name: 'New Client Ltd', address: ['1 High Street', 'London'], reference: 'C-9' });
  });
  it('a document with no company anywhere gets one from its "From" details', () => {
    const data = realData();
    const only = selectionFor(data, 'documents', [data.documents[0].id]);
    const sheets = toWorkbook({ ...only, companies: [] });
    const plan = planImport({ companies: [], clients: [], products: [], folders: [], documents: [] }, writeXlsx(sheets), 1, ids);
    expect(plan.write.companies).toHaveLength(1);
    expect(plan.write.companies[0].name).toBe(data.documents[0].issuer.name);
    expect(plan.notes.length).toBe(1);
  });
  it('a company brings its documents; a document brings its company, client and catalogue items', () => {
    const data = realData();
    expect(selectionFor(data, 'companies', [data.companies[0].id]).documents).toHaveLength(1);
    const doc = selectionFor(data, 'documents', [data.documents[0].id]);
    expect([doc.companies.length, doc.clients.length, doc.products.length]).toEqual([1, 1, 1]);
    expect(selectionFor(data, 'clients', [data.clients[0].id]).documents).toHaveLength(0);
  });
  it('carries catalogue folders by name: found, made, or cleared', () => {
    const data = realData();
    const folder = { id: 'F', name: 'Services', updatedAt: 0 };
    const product = { ...data.products[0], folderId: 'F' };
    const sheets = toWorkbook({ ...data, products: [product], folders: [folder] });
    const catalogue = sheets[3];
    const col = catalogue.rows[0].indexOf('Folder');
    expect(catalogue.rows[1][col]).toBe('Services');
    // Into a browser with no folders: the folder is made and the item goes in it.
    const fresh = planImport({ companies: [], clients: [], products: [], folders: [], documents: [] }, writeXlsx(sheets), 1, ids);
    expect(fresh.write.folders.map((f) => f.name)).toEqual(['Services']);
    expect(fresh.write.products[0].folderId).toBe(fresh.write.folders[0].id);
    // Back where it came from, with the cell cleared: out of the folder, no folder made.
    catalogue.rows[1][col] = '';
    const here = planImport({ ...data, products: [product], folders: [folder] }, writeXlsx(sheets), 1, ids);
    expect(here.write.folders).toHaveLength(0);
    expect(here.write.products[0].folderId).toBeUndefined();
  });
  describe('payments, the repeat setting and the colour', () => {
    const empty: Dataset = { companies: [], clients: [], products: [], folders: [], documents: [] };
    const payments = [{ id: 'P1', date: '2026-11-02', amount: 50050, note: 'Bank transfer' }, { id: 'P2', amount: 1000 }];
    const invoiceData = (): Dataset => {
      const data = realData();
      data.companies[0] = { ...data.companies[0], accent: '#1d4ed8' };
      const d = data.documents[0];
      data.documents[0] = { ...d, kind: 'invoice', status: 'sent', date: '2026-10-31', payments, recurring: { every: 'month', next: '2026-11-30' }, issuer: { ...d.issuer, accent: '#aa0000' } };
      return data;
    };
    const cell = (sheets: ReturnType<typeof toWorkbook>, sheet: number, header: string, value: string | number | null) => {
      sheets[sheet].rows[1][sheets[sheet].rows[0].indexOf(header)] = value;
    };
    it('go to another account whole, and come back unchanged', () => {
      const data = invoiceData();
      const plan = planImport(empty, exportXlsx(data), 1, ids);
      const doc = plan.write.documents[0];
      expect(plan.write.companies[0].accent).toBe('#1d4ed8');
      expect(doc.payments).toEqual(payments);
      expect(doc.recurring).toEqual({ every: 'month', next: '2026-11-30' });
      expect(doc.issuer.accent).toBe('#aa0000');
      expect(planImport(data, exportXlsx(data), 1, ids)).toMatchObject({ added: 0, updated: 0 });
    });
    it('carry when an invoice was paid in full, with a day or without one', () => {
      for (const paid of [{ date: '2026-11-05' }, {}]) {
        const data = invoiceData();
        data.documents[0] = { ...data.documents[0], status: 'paid', paid };
        expect(planImport(empty, exportXlsx(data), 1, ids).write.documents[0].paid).toEqual(paid);
        expect(planImport(data, exportXlsx(data), 1, ids)).toMatchObject({ added: 0, updated: 0 });
      }
    });
    it('stay as they are when the file is from before they were in it', () => {
      const data = invoiceData();
      data.documents[0].paid = { date: '2026-11-05' };
      const gone = ['Colour', 'From: colour', 'Paid on', 'Repeats', 'Next copy'];
      const sheets = toWorkbook(data).filter((s) => s.name !== 'Payments').map((s) => {
        const keep = s.rows[0].map((h) => !gone.includes(String(h)));
        return { ...s, rows: s.rows.map((r) => r.filter((_, i) => keep[i] ?? true)) };
      });
      expect(planImport(data, writeXlsx(sheets), 1, ids)).toMatchObject({ added: 0, updated: 0 });
    });
    it('follow an edit: a payment changed, added and taken off', () => {
      const data = invoiceData();
      const sheets = toWorkbook(data);
      const id = data.documents[0].id;
      sheets[6].rows = [sheets[6].rows[0], [id, '', 'P1', '2026-11-02', '600,00', 'Card'], ['', data.documents[0].number, '', '', 20, '']];
      const only = planImport(data, writeXlsx(sheets), 1, ids).write.documents[0].payments;
      expect(only).toEqual([{ id: 'P1', date: '2026-11-02', amount: 60000, note: 'Card' }]);
      sheets[6].rows[2][0] = id;
      expect(planImport(data, writeXlsx(sheets), 1, ids).write.documents[0].payments?.map((p) => p.amount)).toEqual([60000, 2000]);
      sheets[6].rows = [sheets[6].rows[0]];
      expect(planImport(data, writeXlsx(sheets), 1, ids).write.documents[0].payments).toBeUndefined();
    });
    it('a repeat typed with no day starts after today; an empty one stops it; a colour that is not one is ignored', () => {
      const data = invoiceData();
      const sheets = toWorkbook(data);
      cell(sheets, 4, 'Repeats', 'every 3 months');
      cell(sheets, 4, 'Next copy', null);
      cell(sheets, 1, 'Colour', 'blue');
      const plan = planImport(data, writeXlsx(sheets), Date.UTC(2027, 1, 1), ids);
      expect(plan.write.documents[0].recurring).toEqual({ every: 'quarter', next: '2027-04-30' });
      expect(plan.write.companies).toHaveLength(0);
      cell(sheets, 4, 'Repeats', '');
      cell(sheets, 1, 'Colour', '00AA00');
      const off = planImport(data, writeXlsx(sheets), 1, ids);
      expect(off.write.documents[0].recurring).toBeUndefined();
      expect(off.write.companies[0].accent).toBe('#00aa00');
    });
  });
  it('refuses a spreadsheet that is not one of ours', () => {
    expect(() => planImport(realData(), writeXlsx([{ name: 'Budget', rows: [['a']] }]), 1, ids)).toThrow(/none of the Companies/);
  });
});

describe('the live Universal ID company', () => {
  const org: OrgDetails = { id: 'o1', name: 'HRV', legal_name: 'HRV Simulation', address_lines: ['Laval'], bank_details: [], phone: '', logo_url: 'https://x/logo.png' };
  it('every business detail is live — edited on the hub — and the logo when the hub has one', () => {
    const live = liveFields(org);
    for (const f of ['name', 'address', 'country', 'registeredCountry', 'phone', 'email', 'bank', 'moreBanks', 'footer', 'registration', 'vat', 'eori', 'logo'] as const) expect(live.has(f)).toBe(true);
    expect(liveFields({ ...org, logo_url: null }).has('logo')).toBe(false);
  });
  it('a sync with nothing new is not a change; a hub edit is', () => {
    const c = companyFromOrg(org, undefined, 'James', () => 'c1');
    expect(hubFieldsDiffer(companyFromOrg(org, c, 'James', () => 'x'), c)).toBe(false);
    expect(hubFieldsDiffer(companyFromOrg({ ...org, address_lines: ['Paris'] }, c, 'James', () => 'x'), c)).toBe(true);
  });
});

describe('blank lines in the Hub’s bank details', () => {
  const none = { label: '', value: '' };
  const rows = [{ label: '', value: 'Wise' }, none, none, { label: 'IBAN', value: 'GB00' }];
  const org: OrgDetails = { id: 'o1', name: 'HRV', bank_details: ['Wise', '', '', 'IBAN: GB00'] };
  it('arrive with its rows, its further accounts and its older plain lines', () => {
    const c = companyFromOrg(org, undefined, '', () => 'x', { bank_rows: rows, more_banks: [{ id: 'b', label: 'USD', rows }] });
    expect(c.bank).toEqual(org.bank_details);
    expect(c.bankRows).toEqual(rows);
    expect(c.moreBanks?.[0].lines).toEqual(org.bank_details);
    expect(companyFromOrg(org, undefined, '', () => 'x', null).bank).toEqual(org.bank_details);
  });
});

describe('pictures to products', () => {
  it('the code is the file name less its extension', () => {
    expect(codeFromFileName('SKU-123.jpg')).toBe('SKU-123');
    expect(codeFromFileName('Arm v2.final.PNG')).toBe('Arm v2.final');
    expect(codeFromFileName('no-extension')).toBe('no-extension');
  });
});
