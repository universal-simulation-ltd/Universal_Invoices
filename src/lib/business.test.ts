import { describe, expect, it } from 'vitest';
import { formatAddress, partsMatch, splitAddress } from './address';
import { mergeDataset } from './backup';
import { nextTaxNote, bankLines, businessDraft, clientCountry, clientPlace, cleanRows, companyRate, splitBank, taxForClient, taxQuestion, withBusinessLines } from './business';
import { mergeCloud, type CloudPayload } from './cloud';
import { alpha3, countryFromText, countryOptions, searchCountries } from './countries';
import { blankLine, convertDocument, newDocument, newLineRate, withClientTax, withOverseasAnswer, withTaxMode } from './convert';
import { exampleData } from './example';
import { autoFooter, defaultTaxNote, EXPORT_NOTE_FR, legalIdFields, registrationLine, SENDER_NUMBER_LINE, ukJurisdiction, taxNoteInLanguage, OVERSEAS_GOODS_NOTE_FR } from './legal';
import { catchUpCounters, counterIn, defaultNumbering, formatNumber, maxCounters, wordyPattern } from './numbering';
import { planImport, toWorkbook } from './spreadsheet';
import type { Client, Company, InvoiceDoc } from './types';
import { writeXlsx } from './xlsx';

const company = (patch: Partial<Company> = {}): Company => ({ ...exampleData('2026-11-30').company, example: undefined, id: 'co', ...patch });

describe('countries', () => {
  it('shows the alpha-3 code and finds a country by name, code or common name', () => {
    expect(alpha3('GB')).toBe('GBR');
    expect(countryFromText('United Kingdom')).toBe('GB');
    expect(countryFromText('Royaume-Uni')).toBe('GB');
    expect(countryFromText('UK')).toBe('GB');
    expect(countryFromText('FRA')).toBe('FR');
    expect(countryFromText('1 Avenue de France')).toBeUndefined();
  });
  it('searches by alpha-3 first, then by the start of a word', () => {
    const all = countryOptions();
    expect(searchCountries(all, 'gbr')[0].code).toBe('GB');
    expect(searchCountries(all, 'ireland').map((o) => o.code)).toContain('IE');
  });
});

describe('address lines', () => {
  it('prints the UK layout with the country last', () => {
    expect(formatAddress({ line1: '1 High Street', town: 'Guildford', county: 'Surrey', postcode: 'gu1 1aa' }, 'GB')).toEqual(['1 High Street', 'Guildford', 'Surrey', 'GU1 1AA', 'United Kingdom']);
  });
  it('prints the postcode before the town in France and Germany, and the US on one line', () => {
    expect(formatAddress({ line1: '12 rue de la Paix', postcode: '75002', town: 'Paris' }, 'FR', 'fr')).toEqual(['12 rue de la Paix', '75002 Paris', 'France']);
    expect(formatAddress({ line1: 'Musterstraße 1', postcode: '10115', town: 'Berlin' }, 'DE')).toEqual(['Musterstraße 1', '10115 Berlin', 'Germany']);
    expect(formatAddress({ line1: '1 Main St', town: 'Springfield', state: 'IL', postcode: '62701' }, 'US')).toEqual(['1 Main St', 'Springfield, IL 62701', 'United States']);
    expect(formatAddress({ line1: '12, MG Road', town: 'Mumbai', postcode: '400001', state: 'Maharashtra' }, 'IN')).toEqual(['12, MG Road', 'Mumbai - 400001', 'Maharashtra', 'India']);
  });
  it('splits an old UK address and makes the same lines back', () => {
    const old = ['1 Example Street', 'Bristol BS1 1AA', 'United Kingdom'];
    const { parts, country } = splitAddress(old);
    expect(country).toBe('GB');
    expect(parts).toMatchObject({ line1: '1 Example Street', town: 'Bristol', postcode: 'BS1 1AA' });
  });
  it('splits French, Irish, US and Indian addresses', () => {
    expect(splitAddress(['12 rue de la Paix', '75002 Paris', 'France']).parts).toEqual({ line1: '12 rue de la Paix', postcode: '75002', town: 'Paris' });
    expect(splitAddress(['1 Main Street', 'Dublin 2', 'Co. Dublin', 'D02 X285', 'Ireland']).parts).toEqual({ line1: '1 Main Street', town: 'Dublin 2', county: 'Co. Dublin', postcode: 'D02 X285' });
    expect(splitAddress(['1 Main St', 'Springfield, IL 62701', 'USA']).parts).toEqual({ line1: '1 Main St', town: 'Springfield', state: 'IL', postcode: '62701' });
    expect(splitAddress(['12, MG Road', 'Mumbai - 400001', 'Maharashtra', 'India']).parts).toEqual({ line1: '12, MG Road', town: 'Mumbai', postcode: '400001', state: 'Maharashtra' });
  });
  it('never drops a line it cannot place', () => {
    const odd = ['Suite 5', 'The Old Mill', 'Mill Lane', 'Somewhere', 'Nowhere Town'];
    const { parts } = splitAddress(odd, 'GB');
    const all = Object.values(parts).join(' ');
    for (const l of odd) expect(all).toContain(l);
  });
  it('knows when the lines were changed elsewhere', () => {
    const parts = { line1: '1 High Street', town: 'Guildford', postcode: 'GU1 1AA' };
    expect(partsMatch(parts, 'GB', formatAddress(parts, 'GB'))).toBe(true);
    expect(partsMatch(parts, 'GB', ['2 Other Road', 'Guildford', 'GU1 1AA', 'United Kingdom'])).toBe(false);
  });
});

describe('bank rows', () => {
  it('reads "Name : detail" lines and prints them back', () => {
    const rows = splitBank(['Example Bank plc', 'Sort code: 00-00-00', 'IBAN : FR76 1234']);
    expect(rows).toEqual([
      { label: '', value: 'Example Bank plc' },
      { label: 'Sort code', value: '00-00-00' },
      { label: 'IBAN', value: 'FR76 1234' },
    ]);
    expect(bankLines(rows)).toEqual(['Example Bank plc', 'Sort code: 00-00-00', 'IBAN: FR76 1234']);
    expect(bankLines(rows, 'fr')[2]).toBe('IBAN : FR76 1234');
  });
  it('a row with no detail is not printed', () => {
    expect(bankLines([{ label: 'BIC', value: '' }, { label: 'IBAN', value: 'GB00' }])).toEqual(['IBAN: GB00']);
  });
  it('an empty row between two others is a blank line, as many as there are; at either end it goes', () => {
    const none = { label: '', value: '' };
    const rows = [none, { label: '', value: 'Wise' }, none, none, { label: 'BIC', value: '' }, { label: 'IBAN', value: 'GB00' }, none];
    expect(bankLines(rows)).toEqual(['Wise', '', '', 'IBAN: GB00']);
    expect(cleanRows(rows)).toEqual(splitBank(['', 'Wise', '', '', 'IBAN: GB00', '']));
  });
  it('blank lines that arrive in the bank lines survive the company form, over older rows without them', () => {
    const bank = ['Example Bank plc', '', '', 'Sort code: 00-00-00'];
    const c = company({ bank, bankRows: splitBank(bank.filter(Boolean)) });
    expect(withBusinessLines(businessDraft(c).company).bank).toEqual(bank);
  });
});

describe('registration and the legal footer', () => {
  it('names the numbers for the country', () => {
    expect(legalIdFields('GB')[0].label).toMatch(/CRN/);
    expect(legalIdFields('FR')[0].label).toBe('SIRET');
    expect(legalIdFields('IN').find((f) => f.key === 'vat')?.label).toBe('GSTIN');
    expect(legalIdFields('GB').find((f) => f.key === 'eori')?.more).toBe(true);
  });
  it('works out where a UK company is registered from its number', () => {
    expect(ukJurisdiction('12345678')).toBe('England and Wales');
    expect(ukJurisdiction('SC123456')).toBe('Scotland');
    expect(ukJurisdiction('NI123456')).toBe('Northern Ireland');
  });
  it('writes the UK and French footers', () => {
    expect(
      autoFooter({ name: 'Universal Simulation Ltd', registeredCountry: 'GB', legalIds: { registration: '12345678', vat: 'GB123456789' }, address: ['1 High St', 'London', 'SW1A 1AA', 'United Kingdom'] }),
    ).toEqual(['Universal Simulation Ltd', 'Registered in England and Wales No. 12345678 · VAT No. GB123456789', 'Registered office: 1 High St, London, SW1A 1AA, United Kingdom']);
    const fr = autoFooter(
      { name: 'Exemple SAS', registeredCountry: 'FR', legalIds: { registration: '123 456 789 00012', rcs: 'RCS Paris', vat: 'FR12123456789', legalForm: 'SAS', capital: '10 000 €' }, address: ['12 rue de la Paix', '75002 Paris', 'France'] },
      'fr',
    );
    expect(fr[0]).toBe('Exemple SAS · SAS au capital de 10 000 €');
    expect(fr[1]).toBe('SIRET 123 456 789 00012 · RCS Paris · TVA intracommunautaire FR12123456789');
    expect(fr[2]).toBe('Siège social : 12 rue de la Paix, 75002 Paris, France');
  });
});

describe("the company number in the sender's column", () => {
  it('is named as the country names it, in the document language', () => {
    expect(registrationLine({ registration: '793 796 806 00032' }, 'FR', 'fr')).toBe('SIRET : 793 796 806 00032');
    expect(registrationLine({ registration: 'SIRET 79379680600032' }, 'FR', 'en')).toBe('SIRET: 79379680600032');
    expect(registrationLine({ registration: '01234567' }, 'GB')).toBe('Company no.: 01234567');
    expect(registrationLine({ registration: '01234567' }, undefined, 'fr')).toBe('N° d’immatriculation : 01234567');
    expect(registrationLine({ registration: 'HRB 12345' }, 'DE')).toBe('HRB 12345');
    expect(registrationLine({ vat: 'GB1' }, 'GB')).toBeUndefined();
  });
  it('is told apart from an address line when a PDF is read back', () => {
    for (const l of ['SIRET : 793 796 806 00032', 'Company no.: 01234567', 'N° TVA : FR1', 'VAT no.: GB1', 'CIF / NIF: B1', 'HRB 12345']) expect(SENDER_NUMBER_LINE.test(l)).toBe(true);
    for (const l of ['Company House', '12 Sirettes Road', '53810 CHANGE']) expect(SENDER_NUMBER_LINE.test(l)).toBe(false);
  });
});

describe('the footer and the sender number in the newer document languages', () => {
  const gb = { name: 'Example Ltd', registeredCountry: 'GB', legalIds: { registration: '01234567', vat: 'GB1' }, address: ['1 High St', 'London'] };
  it('say the same as the English ones', () => {
    expect(autoFooter(gb, 'es').slice(1)).toEqual(['Sociedad inscrita en Inglaterra y Gales con el n.º 01234567 · NIF-IVA GB1', 'Domicilio social: 1 High St, London']);
    expect(autoFooter(gb, 'it').slice(1)).toEqual(['Società registrata in Inghilterra e Galles al n. 01234567 · P. IVA GB1', 'Sede legale: 1 High St, London']);
    expect(autoFooter(gb, 'de').slice(1)).toEqual(['Eingetragen in England und Wales unter Nr. 01234567 · USt-IdNr. GB1', 'Sitz der Gesellschaft: 1 High St, London']);
    expect(autoFooter(gb, 'pt').slice(1)).toEqual(['Sociedade registada em Inglaterra e no País de Gales com o n.º 01234567 · N.º de IVA GB1', 'Sede social: 1 High St, London']);
    expect(autoFooter({ ...gb, legalIds: { registration: 'SC123456' } }, 'pt')[1]).toBe('Sociedade registada na Escócia com o n.º SC123456');
    expect(autoFooter({ ...gb, registeredCountry: 'IE' }, 'de')[1]).toBe('Eingetragen in Irland unter Nr. 01234567 · USt-IdNr. GB1');
  });
  it('are told apart from an address line when a PDF is read back', () => {
    for (const l of ['es', 'it', 'de', 'pt'] as const) expect(SENDER_NUMBER_LINE.test(registrationLine({ registration: '01234567' }, 'GB', l)!)).toBe(true);
    for (const l of ['NIF-IVA: ES1', 'P. IVA: IT1', 'USt-IdNr.: DE1', 'N.º de IVA: PT1']) expect(SENDER_NUMBER_LINE.test(l)).toBe(true);
    expect(SENDER_NUMBER_LINE.test('Registerstraße 4')).toBe(false);
  });
});

describe('the no-VAT wording', () => {
  it('is in the document language, and names only the law the company goes by', () => {
    expect(defaultTaxNote('reverse-charge', 'DE', 'VAT', 'de')).toBe('Steuerschuldnerschaft des Leistungsempfängers (Art. 196 der Richtlinie 2006/112/EG)');
    expect(defaultTaxNote('export-exempt', 'IT', 'VAT', 'it')).toMatch(/art\. 146 della direttiva/);
    expect(defaultTaxNote('reverse-charge', 'GB', 'VAT', 'es')).toBe('Inversión del sujeto pasivo (reverse charge)');
    expect(defaultTaxNote('export-exempt', undefined, 'GST', 'pt')).toBe('Sem GST: exportação');
    expect(defaultTaxNote('export-exempt', 'FR', 'VAT', 'es')).toBe(EXPORT_NOTE_FR);
    expect(defaultTaxNote('export-exempt', 'DE', 'VAT', 'fr')).toBe('Exonération de TVA : exportation hors de l’UE (art. 146 de la directive 2006/112/CE)');
    expect(defaultTaxNote('reverse-charge', 'GB', 'VAT', 'fr')).toBe('Autoliquidation (reverse charge)');
    expect(defaultTaxNote('export-exempt', 'GB', 'VAT', 'fr')).not.toMatch(/CGI/);
    expect(taxNoteInLanguage(defaultTaxNote('export-exempt', 'GB'), 'export-exempt', 'GB', undefined, 'fr')).toBe('TVA au taux zéro : exportation de biens hors du Royaume-Uni');
    for (const mode of ['export-exempt', 'reverse-charge'] as const) for (const at of ['FR', 'RE', 'GF']) expect(defaultTaxNote(mode, at, 'VAT', 'fr')).toBe(defaultTaxNote(mode, at));
  });
  it('follows a change of language, from any of them, and leaves your own words', () => {
    const es = defaultTaxNote('export-exempt', 'GB', 'VAT', 'es');
    expect(taxNoteInLanguage(defaultTaxNote('export-exempt', 'GB'), 'export-exempt', 'GB', undefined, 'es')).toBe(es);
    expect(taxNoteInLanguage(es, 'export-exempt', 'GB', undefined, 'en')).toBe(defaultTaxNote('export-exempt', 'GB'));
    expect(taxNoteInLanguage('My own words', 'export-exempt', 'GB', undefined, 'es')).toBe('My own words');
    expect(taxNoteInLanguage('', 'export-exempt', 'GB', undefined, 'es')).toBe('');
    expect(taxNoteInLanguage(OVERSEAS_GOODS_NOTE_FR, 'export-exempt', 'FR', undefined, 'es')).toBe(OVERSEAS_GOODS_NOTE_FR);
    expect(nextTaxNote(es, 'reverse-charge', 'DE', undefined, 'de')).toMatch(/^Steuerschuldnerschaft/);
  });
  it('follows for a company already in the language, on a new document and when it is saved', () => {
    const base = company();
    const en = defaultTaxNote('export-exempt', 'GB');
    const old: Company = { ...base, country: 'GB', registeredCountry: 'GB', address: ['1 High Street', 'Guildford', 'GU1 1AA'], addressParts: undefined, defaults: { ...base.defaults, language: 'es', taxMode: 'export-exempt', taxName: undefined, taxNote: en } };
    const client: Client = { id: 'cl', name: 'Acme', address: ['1 Main St'], country: 'US', reference: '', email: '', updatedAt: 1 };
    expect(newDocument('invoice', old, '2026-12-01', client).doc.taxNote).toBe(defaultTaxNote('export-exempt', 'GB', 'VAT', 'es'));
    expect(withBusinessLines(old).defaults.taxNote).toBe(defaultTaxNote('export-exempt', 'GB', 'VAT', 'es'));
    const own = { ...old, defaults: { ...old.defaults, taxNote: 'My own words' } };
    expect(newDocument('invoice', own, '2026-12-01', client).doc.taxNote).toBe('My own words');
    expect(withBusinessLines(own).defaults.taxNote).toBe('My own words');
  });
  it('is French only for a company registered in France', () => {
    expect(defaultTaxNote('export-exempt', 'FR')).toBe(EXPORT_NOTE_FR);
    expect(defaultTaxNote('export-exempt', 'GB')).not.toMatch(/TVA|CGI/);
    expect(defaultTaxNote('reverse-charge', 'DE')).toMatch(/^Reverse charge/);
    expect(defaultTaxNote('export-exempt', undefined, 'GST')).toBe('No GST: export');
  });
  it('a UK company saved with the French export wording gets the English one', () => {
    const c = withBusinessLines(company({ registeredCountry: 'GB', defaults: { ...company().defaults, taxMode: 'export-exempt', taxNote: EXPORT_NOTE_FR } }));
    expect(c.defaults.taxNote).toBe(defaultTaxNote('export-exempt', 'GB'));
    const fr = withBusinessLines(company({ registeredCountry: 'FR', defaults: { ...company().defaults, taxMode: 'export-exempt', taxNote: EXPORT_NOTE_FR } }));
    expect(fr.defaults.taxNote).toBe(EXPORT_NOTE_FR);
  });
});

describe('a company saved before the business details', () => {
  it('opens with its address and bank split, and saves the bank and footer it had when nothing changed', () => {
    const before = company({ footer: ['Example Studio Ltd', 'My own footer'] });
    const { company: draft, split } = businessDraft(before);
    // "Bristol BS1 1AA" becomes the UK layout's two lines: the form says so and shows the old text.
    expect(split).toBe(true);
    expect(draft.country).toBe('GB');
    expect(draft.registeredCountry).toBe('GB');
    expect(draft.addressParts).toMatchObject({ line1: '1 Example Street', postcode: 'BS1 1AA' });
    expect(draft.bankRows?.[1]).toEqual({ label: 'Sort code', value: '00-00-00' });
    expect(draft.footerAuto).toBeUndefined();
    const saved = withBusinessLines(draft);
    expect(saved.address).toEqual(['1 Example Street', 'Bristol', 'BS1 1AA', 'United Kingdom']);
    expect(saved.bank).toEqual(before.bank);
    expect(saved.footer).toEqual(before.footer);
  });
  it('an address already in its country’s layout is not flagged', () => {
    expect(businessDraft(company({ address: ['1 High Street', 'Guildford', 'GU1 1AA', 'United Kingdom'] })).split).toBe(false);
  });
  it('an automatic footer is made from the details on save', () => {
    const saved = withBusinessLines({ ...businessDraft(company()).company, footerAuto: true, legalIds: { registration: '00000000' } });
    expect(saved.footer[1]).toBe('Registered in England and Wales No. 00000000');
  });
  it('leaves the fields the hub owns alone', () => {
    const draft = { ...businessDraft(company()).company, addressParts: { line1: 'Changed' } };
    expect(withBusinessLines(draft, new Set(['address'])).address).toEqual(company().address);
  });
});

describe('number patterns in words', () => {
  it('reads {YEAR} {MONTH} {DAY} and still reads the old codes', () => {
    expect(formatNumber('QUO-{YEAR}{MONTH}{DAY}-{N:3}', '2026-11-30', 2)).toBe('QUO-20261130-002');
    expect(formatNumber('{YEAR:2}/{N}', '2026-01-05', 7)).toBe('26/7');
    expect(formatNumber('QUO-{YYYY}{MM}{DD}-{N:3}', '2026-11-30', 2)).toBe('QUO-20261130-002');
    expect(wordyPattern('DEV-{YYYY}{MM}{DD}-{N:5} {YY}')).toBe('DEV-{YEAR}{MONTH}{DAY}-{N:5} {YEAR:2}');
  });
  it('starts new companies at three digits', () => {
    expect(defaultNumbering('en').quote.pattern).toBe('QUO-{YEAR}{MONTH}{DAY}-{N:3}');
  });
});

describe('a number is never handed out twice', () => {
  const doc = (number: string, companyId = 'co'): Pick<InvoiceDoc, 'companyId' | 'number'> => ({ companyId, number });
  const withCounter = (next: number, pattern = 'QUO-{YEAR}{MONTH}{DAY}-{N:3}'): Company => company({ numbering: { ...defaultNumbering('en'), quote: { pattern, next } } });

  it('reads the counter out of a number in either kind of pattern', () => {
    expect(counterIn('QUO-{YEAR}{MONTH}{DAY}-{N:3}', 'QUO-20261130-002')).toBe(2);
    expect(counterIn('QUO-{YYYY}{MM}{DD}-{N:3}', 'QUO-20261130-002')).toBe(2);
    expect(counterIn('QUO-{YEAR}{MONTH}{DAY}-{N:3}', 'INV-20261130-002')).toBeUndefined();
  });
  it('moves a counter that went backwards past the numbers already used', () => {
    // James, 2026-11-30: QUO-20261130-002 existed and the counter had gone back to 2.
    const c = catchUpCounters(withCounter(2), [doc('QUO-20261130-001'), doc('QUO-20261130-002'), doc('QUO-20261130-099', 'someone-else')]);
    expect(c.numbering.quote.next).toBe(3);
    expect(newDocument('quote', c, '2026-11-30').doc.number).toBe('QUO-20261130-003');
  });
  it('leaves a counter that is ahead alone, and returns the same company when nothing moved', () => {
    const c = withCounter(10);
    expect(catchUpCounters(c, [doc('QUO-20261130-002')])).toBe(c);
  });
  it('a French quote and estimate share DEV: either one moves both', () => {
    const c = company({ numbering: defaultNumbering('fr') });
    const out = catchUpCounters(c, [doc('DEV-20261130-040')]);
    expect(out.numbering.quote.next).toBe(41);
    expect(out.numbering.estimate.next).toBe(41);
  });
  it('merging keeps the higher counter whichever copy is newer', () => {
    const a = withCounter(3).numbering;
    const b = withCounter(2, 'QUO-{YYYY}{MM}{DD}-{N:3}').numbering;
    expect(maxCounters(b, a).quote.next).toBe(3);
    expect(maxCounters(a, b)).toBe(a);
  });
  it('the online copy cannot take a counter back', () => {
    const here = { ...withCounter(3), updatedAt: 100 };
    // Another device re-synced the hub company later, with the counter it had.
    const there = { ...withCounter(2), updatedAt: 200, name: 'Renamed on the hub' };
    const copy: CloudPayload = { app: 'universal-invoices', version: 1, savedAt: 0, companies: [there], clients: [], products: [], folders: [], documents: [], deleted: [] };
    const m = mergeCloud({ companies: [here], clients: [], products: [], folders: [], documents: [] }, [], copy);
    expect(m.write.companies[0].name).toBe('Renamed on the hub');
    expect(m.write.companies[0].numbering.quote.next).toBe(3);
    expect(m.localAhead).toBe(true);
  });
  it('an older online copy with a higher counter moves this one on', () => {
    const here = { ...withCounter(2), updatedAt: 200 };
    const there = { ...withCounter(5), updatedAt: 100 };
    const copy: CloudPayload = { app: 'universal-invoices', version: 1, savedAt: 0, companies: [there], clients: [], products: [], folders: [], documents: [], deleted: [] };
    const m = mergeCloud({ companies: [here], clients: [], products: [], folders: [], documents: [] }, [], copy);
    expect(m.write.companies[0].numbering.quote.next).toBe(5);
    expect(m.write.companies[0].updatedAt).toBe(200);
  });
  it('an identical copy changes nothing', () => {
    const here = { ...withCounter(2), updatedAt: 100 };
    const copy: CloudPayload = { app: 'universal-invoices', version: 1, savedAt: 0, companies: [{ ...here }], clients: [], products: [], folders: [], documents: [], deleted: [] };
    const m = mergeCloud({ companies: [here], clients: [], products: [], folders: [], documents: [] }, [], copy);
    expect(m.write.companies).toEqual([]);
    expect(m.localAhead).toBe(false);
  });
  it('restoring a backup keeps the higher counter too', () => {
    const here = { ...withCounter(7), updatedAt: 100 };
    const backup = { ...withCounter(3), updatedAt: 200 };
    const { write } = mergeDataset({ companies: [here], clients: [], products: [], folders: [], documents: [] }, { companies: [backup], clients: [], products: [], folders: [], documents: [] });
    expect(write.companies[0].numbering.quote.next).toBe(7);
  });
});

describe('spreadsheet round trip of the new fields', () => {
  it('keeps the tax name and the business details', () => {
    const { client, product } = exampleData('2026-11-30');
    const co = company({ registeredCountry: 'IN', country: 'IN', legalIds: { registration: 'U123', vat: '27AAAAA0000A1Z5', eori: 'X' }, defaults: { ...company().defaults, taxName: 'GST' } });
    const doc = { ...newDocument('invoice', co, '2026-11-30', { ...client, example: undefined }).doc, taxMode: 'standard' as const, taxName: 'GST' };
    const data = { companies: [co], clients: [], products: [{ ...product, example: undefined }], folders: [], documents: [doc] };
    const bytes = writeXlsx(toWorkbook(data));
    const empty = { companies: [], clients: [], products: [], folders: [], documents: [] };
    const plan = planImport(empty, bytes);
    const back = plan.write.companies.find((c) => c.id === co.id)!;
    expect(back.defaults.taxName).toBe('GST');
    expect(back.registeredCountry).toBe('IN');
    expect(back.country).toBe('IN');
    expect(back.legalIds).toEqual({ registration: 'U123', vat: '27AAAAA0000A1Z5', eori: 'X' });
    expect(plan.write.documents[0].taxName).toBe('GST');
  });
});

describe('tax from where the client is', () => {
  const gb = (patch: Partial<Company> = {}) => company({ country: 'GB', registeredCountry: 'GB', defaults: { ...company().defaults, taxMode: 'export-exempt', taxRate: 20 }, ...patch });
  const client = (patch: Partial<Client> = {}): Client => ({ id: 'cl', name: 'Example Dental Ltd', address: ['1 High Street', 'Townsville', 'AB1 2CD'], reference: '', email: '', updatedAt: 0, ...patch });

  it('reads the country from the last line, else a UK postcode, else nothing', () => {
    expect(clientCountry({ address: ['Rue de Rivoli', '75001 Paris', 'France'] })).toBe('FR');
    expect(clientCountry({ address: ['1 High Street', 'Townsville', 'AB1 2CD'] })).toBe('GB');
    expect(clientCountry({ address: ['Somewhere'] })).toBeUndefined();
    expect(clientCountry({ country: 'DE', address: ['1 High Street', 'AB1 2CD'] })).toBe('DE');
  });

  it('same country: tax on each line; outside: export; EU to EU with a VAT number: reverse charge', () => {
    expect(taxForClient(gb(), client())).toBe('standard');
    expect(taxForClient(gb(), client({ country: 'US' }))).toBe('export-exempt');
    expect(taxForClient(gb(), client({ country: 'FR' }))).toBe('export-exempt');
    const fr = company({ country: 'FR', registeredCountry: 'FR' });
    expect(taxForClient(fr, client({ country: 'DE', vatNumber: 'DE123456789' }))).toBe('reverse-charge');
    expect(taxForClient(fr, client({ country: 'DE' }))).toBe('standard');
    expect(taxForClient(gb(), client({ address: ['Somewhere'] }))).toBeUndefined();
  });

  it('a new document for a UK client of a UK company starts with VAT, whatever the default', () => {
    const doc = newDocument('proforma', gb(), '2026-12-21', client()).doc;
    expect(doc.taxMode).toBe('standard');
    expect(doc.taxNote).toBe('');
    const abroad = newDocument('proforma', gb(), '2026-12-21', client({ country: 'US' })).doc;
    expect(abroad.taxMode).toBe('export-exempt');
  });

  it('no export wording until the client has a country, then it is written once', () => {
    const co = gb({ defaults: { ...company().defaults, taxMode: 'export-exempt', taxNote: defaultTaxNote('export-exempt', 'GB'), taxRate: 20 } });
    const wording = defaultTaxNote('export-exempt', 'GB');
    expect(newDocument('invoice', co, '2026-12-31').doc.taxNote).toBe('');
    expect(newDocument('invoice', co, '2026-12-31', client({ address: ['Somewhere'] })).doc.taxNote).toBe('');
    expect(newDocument('invoice', co, '2026-12-31', client({ country: 'US' })).doc.taxNote).toBe(wording);
    const blank = newDocument('invoice', co, '2026-12-31').doc;
    expect(withClientTax(blank, co, client({ country: 'US' }))).toMatchObject({ taxMode: 'export-exempt', taxNote: wording });
    expect(withClientTax(blank, co, client())).toMatchObject({ taxMode: 'standard', taxNote: '' });
    expect(withClientTax(blank, co, client({ address: ['Somewhere'] }))).toMatchObject({ taxMode: 'export-exempt', taxNote: '' });
    const own = gb({ defaults: { ...co.defaults, taxNote: 'Our own words' } });
    expect(newDocument('invoice', own, '2026-12-31').doc.taxNote).toBe('Our own words');
  });

  it('switching tax on gives untaxed lines the company rate; switching off rewrites only our own wording', () => {
    const doc = { ...newDocument('proforma', gb(), '2026-12-21').doc, lines: [{ id: 'a', code: '', description: 'x', quantity: 1, unitPrice: 100 }] } as InvoiceDoc;
    expect(withTaxMode(doc, 'standard', gb()).lines[0].taxRate).toBe(20);
    expect(withTaxMode({ ...doc, taxNote: 'Our own words' }, 'reverse-charge', gb()).taxNote).toBe('Our own words');
    expect(withTaxMode({ ...doc, taxNote: '' }, 'reverse-charge', gb()).taxNote).toBe('Reverse charge: customer to account for VAT to HMRC');
  });
});

describe('VAT between mainland France and its overseas departments (BOI-TVA-GEO-20-40)', () => {
  const fr = (patch: Partial<Company> = {}) => company({ registeredCountry: 'FR', country: 'FR', address: ['1 rue de Lyon', '69001 Lyon', 'France'], defaults: { ...company().defaults, taxMode: 'export-exempt', taxNote: 'Exonération de TVA, art. 262 I du CGI', taxRate: 20 }, ...patch });
  const at = (...address: string[]) => ({ address });
  const says = (c: Company, client: { country?: string; address: string[] }) =>
    taxQuestion(c, client)?.answers.map((a) => `${a.supply}:${a.mode === 'standard' ? a.rate : 'none'}`);
  const guadeloupe = at('Zone de Jarry', '97122 Baie-Mahault', 'France');

  it('reads the department from the postcode, the country line, or the country chosen', () => {
    expect(clientPlace(guadeloupe)).toBe('GP');
    expect(clientPlace(at('97200 Fort-de-France', 'Martinique'))).toBe('MQ');
    expect(clientPlace({ country: 'RE', address: [] })).toBe('RE');
    expect(clientPlace(at('97300 Cayenne', 'France'))).toBe('GF');
    expect(clientPlace(at('97600 Mamoudzou', 'France'))).toBe('YT');
    expect(clientPlace(at('97150 Marigot', 'France'))).toBe('MF');
    expect(clientPlace(at('75001 Paris', 'France'))).toBe('FR');
    // Oregon and Bavaria have the same digits.
    expect(clientPlace(at('Portland, OR 97110', 'United States'))).toBe('US');
    expect(clientPlace(at('97199 Ochsenfurt', 'Germany'))).toBe('DE');
  });
  it('asks, and sets nothing by itself, from the mainland', () => {
    for (const place of ['GP', 'MQ', 'RE']) {
      expect(says(fr(), { country: place, address: [] })).toEqual(['goods:none', 'service-business:8.5', 'service-consumer:own']);
      expect(taxForClient(fr(), { country: place, address: [] })).toBeUndefined();
    }
    expect(says(fr(), guadeloupe)).toEqual(['goods:none', 'service-business:8.5', 'service-consumer:own']);
    // No answer for a private person in French Guiana or Mayotte: the text leaves it open.
    for (const place of ['GF', 'YT']) expect(says(fr(), { country: place, address: [] })).toEqual(['goods:none', 'service-business:none']);
  });
  it('asks the other way round, and between Réunion and the Antilles', () => {
    const gp = fr({ address: ['97110 Pointe-à-Pitre', 'France'] });
    expect(says(gp, at('69001 Lyon', 'France'))).toEqual(['goods:none', 'service-business:20', 'service-consumer:own']);
    expect(says(gp, { country: 'RE', address: [] })).toEqual(['goods:none', 'service-business:8.5', 'service-consumer:own']);
    expect(companyRate(gp)).toBe(8.5);
    expect(taxForClient(gp, { country: 'MQ', address: [] })).toBe('standard');
    expect(taxForClient(gp, guadeloupe)).toBe('standard');
  });
  it('has no VAT inside French Guiana and Mayotte, and only warns from there', () => {
    const gf = fr({ country: 'GF', address: ['97300 Cayenne', 'Guyane française'] });
    expect(taxForClient(gf, { country: 'GF', address: [] })).toBe('export-exempt');
    expect(says(gf, at('75001 Paris', 'France'))).toEqual([]);
  });
  it('leaves everyone else alone', () => {
    expect(taxQuestion(fr(), at('75001 Paris', 'France'))).toBeUndefined();
    expect(taxForClient(fr(), at('75001 Paris', 'France'))).toBe('standard');
    expect(taxQuestion(fr(), { country: 'DE', address: [] })).toBeUndefined();
    expect(taxForClient(fr(), { country: 'PF', address: [] })).toBe('export-exempt');
    expect(taxForClient(fr(), { country: 'MC', address: [] })).toBe('standard');
    expect(taxQuestion(company({ registeredCountry: 'GB' }), guadeloupe)).toBeUndefined();
    expect(taxForClient(company({ registeredCountry: 'GB' }), guadeloupe)).toBe('export-exempt');
    // An EU company outside France: the departments are outside the EU's VAT area.
    expect(taxForClient(company({ registeredCountry: 'DE', country: 'DE' }), guadeloupe)).toBe('export-exempt');
  });
  it('puts the answer on every line, on new lines, and takes it off with the client', () => {
    const co = fr();
    const base = { ...newDocument('quote', co, '2026-12-25').doc, client: { name: 'CIST', reference: '', ...guadeloupe }, lines: [blankLine(20), blankLine()] };
    const [goods, business, consumer] = taxQuestion(co, base.client)!.answers;
    const services = { ...base, ...withOverseasAnswer(base, business, co) };
    expect(services.lines.map((l) => l.taxRate)).toEqual([8.5, 8.5]);
    expect(newLineRate(services, co)).toBe(8.5);
    expect(newLineRate(services, co, 20)).toBe(8.5);
    const export_ = withOverseasAnswer(base, goods, co);
    expect(export_).toMatchObject({ taxMode: 'export-exempt', taxNote: 'Exonération de TVA, art. 262, I et 294, 2 du CGI', taxSupply: 'goods' });
    expect(withOverseasAnswer(base, consumer, co).lines.map((l) => l.taxRate)).toEqual([20, 20]);
    const moved = withClientTax(services, co, at('75001 Paris', 'France'));
    expect(moved.lines.map((l) => l.taxRate)).toEqual([20, 20]);
    expect(moved.taxSupply).toBeUndefined();
    // Carried on to the invoice.
    expect(convertDocument(services, 'invoice', co, '2026-12-26').doc).toMatchObject({ taxMode: 'standard', taxSupply: 'service-business' });
    // Changing the tax by hand afterwards replaces wording this app wrote.
    expect(withTaxMode({ ...base, ...export_ }, 'reverse-charge', co).taxNote).toContain('Autoliquidation');
  });
});
