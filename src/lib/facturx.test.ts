import { computeTotals } from '@unisim/doc';
import { describe, expect, it } from 'vitest';
import { blankLine, newDocument } from './convert';
import { exampleData } from './example';
import { FACTURX_GUIDELINE, facturXAmount, facturXUnitCode, facturXVat, toFacturX, type FacturXOptions } from './facturx';
import { all, checkFacturX, one, parseXml, textOf, type XmlNode } from './facturxCheck';
import { EXPORT_NOTE_FR, NOT_APPLICABLE_NOTE_FR, OVERSEAS_GOODS_NOTE_FR, OVERSEAS_SERVICE_NOTE_FR } from './legal';
import type { Client, Company, DocLine, InvoiceDoc } from './types';

// Every name and number here is made up. The IBAN is the usual French example one, whose check digits are right.
const seller = (patch: Partial<Company> = {}): Company => ({
  ...exampleData('2027-09-01').company,
  example: undefined,
  id: 'co',
  name: 'Atelier Exemple SAS',
  shortName: 'Atelier Exemple',
  address: ['12 rue de la Paix', '75002 Paris', 'France'],
  country: 'FR',
  registeredCountry: 'FR',
  legalIds: { registration: '123 456 782 00011', vat: 'FR32 123456782' },
  contact: { name: 'Camille Exemple', phone: '+33 1 00 00 00 00', email: 'camille@example.com' },
  bank: ['Titulaire : Atelier Exemple SAS', 'IBAN : FR76 3000 6000 0112 3456 7890 189', 'BIC : AGRIFRPP'],
  ...patch,
  defaults: { ...exampleData('2027-09-01').company.defaults, language: 'fr', numberStyle: 'fr', currency: 'EUR', taxMode: 'standard', taxRate: 20, paymentTerms: 'Paiement à 30 jours', ...patch.defaults },
});

const buyer = (patch: Partial<Client> = {}): Client => ({
  id: 'cl',
  name: 'Client Modèle SARL',
  address: ['5 avenue des Tests', '69001 Lyon', 'France'],
  reference: 'C-042',
  contact: { name: 'Dominique Modèle', role: 'Achats' },
  email: 'achats@example.org',
  vatNumber: 'FR05 987654321',
  country: 'FR',
  updatedAt: 0,
  ...patch,
});

const line = (patch: Partial<DocLine>): DocLine => ({ ...blankLine(20), ...patch });

const LINES: DocLine[] = [
  line({ code: 'LIC-12', description: 'Licence logicielle\n12 mois', quantity: 3, unit: 'seat', unitPrice: 33333, discount: { percent: 10 }, origin: 'France' }),
  line({ code: 'WS', description: 'Atelier sur site', quantity: 2.5, unit: 'day', unitPrice: 95017 }),
  line({ description: 'Livres', quantity: 7, unit: 'item', unitPrice: 1999, taxRate: 5.5 }),
];

function invoice(patch: Partial<InvoiceDoc> = {}, company = seller(), client = buyer(), kind: 'invoice' | 'credit-note' = 'invoice'): InvoiceDoc {
  const { doc } = newDocument(kind, company, '2027-09-01', client);
  return { ...doc, lines: LINES, ...patch };
}

/** The XML of a document that must make one, checked against every rule in facturxCheck.ts. */
function valid(doc: InvoiceDoc, options?: FacturXOptions): XmlNode {
  const result = toFacturX(doc, options);
  expect(result.problems).toEqual([]);
  expect(checkFacturX(result.xml!)).toEqual([]);
  return parseXml(result.xml!);
}

const SETTLEMENT = 'rsm:SupplyChainTradeTransaction/ram:ApplicableHeaderTradeSettlement';
const SUM = `${SETTLEMENT}/ram:SpecifiedTradeSettlementHeaderMonetarySummation`;
const AGREEMENT = 'rsm:SupplyChainTradeTransaction/ram:ApplicableHeaderTradeAgreement';
const breakdown = (root: XmlNode) =>
  all(root, `${SETTLEMENT}/ram:ApplicableTradeTax`).map((t) => ({
    category: textOf(t, 'ram:CategoryCode'),
    rate: textOf(t, 'ram:RateApplicablePercent'),
    base: textOf(t, 'ram:BasisAmount'),
    tax: textOf(t, 'ram:CalculatedAmount'),
    reason: textOf(t, 'ram:ExemptionReason'),
    code: textOf(t, 'ram:ExemptionReasonCode'),
  }));

describe('Factur-X: a French invoice with VAT', () => {
  const doc = invoice({ reference: 'PO 33393', subject: 'Formation de printemps', notes: 'Merci **beaucoup**.', notesMarkup: true });
  const root = valid(doc);
  const totals = computeTotals(doc);

  it('is an EN 16931 invoice: guideline, type 380, date in format 102, currency', () => {
    expect(textOf(root, 'rsm:ExchangedDocumentContext/ram:GuidelineSpecifiedDocumentContextParameter/ram:ID')).toBe(FACTURX_GUIDELINE);
    expect(FACTURX_GUIDELINE).toBe('urn:cen.eu:en16931:2017');
    expect(textOf(root, 'rsm:ExchangedDocument/ram:ID')).toBe(doc.number);
    expect(textOf(root, 'rsm:ExchangedDocument/ram:TypeCode')).toBe('380');
    const date = one(root, 'rsm:ExchangedDocument/ram:IssueDateTime/udt:DateTimeString')!;
    expect(date.text).toBe('20270901');
    expect(date.attrs.format).toBe('102');
    expect(textOf(root, `${SETTLEMENT}/ram:InvoiceCurrencyCode`)).toBe('EUR');
    expect(textOf(root, `${AGREEMENT}/ram:BuyerOrderReferencedDocument/ram:IssuerAssignedID`)).toBe('PO 33393');
    // The subject and the notes, without their markup.
    expect(all(root, 'rsm:ExchangedDocument/ram:IncludedNote/ram:Content').map((n) => n.text)).toEqual(['Formation de printemps', 'Merci beaucoup.']);
  });

  it('carries the totals the PDF prints, to the cent', () => {
    expect(textOf(root, `${SUM}/ram:LineTotalAmount`)).toBe(facturXAmount(totals.subtotal));
    expect(textOf(root, `${SUM}/ram:TaxBasisTotalAmount`)).toBe(facturXAmount(totals.net));
    expect(textOf(root, `${SUM}/ram:GrandTotalAmount`)).toBe(facturXAmount(totals.gross));
    expect(textOf(root, `${SUM}/ram:DuePayableAmount`)).toBe(facturXAmount(totals.gross));
    expect(one(root, `${SUM}/ram:TaxTotalAmount`)!.attrs.currencyID).toBe('EUR');
    // 3 x 300.00 (333.33 less 10%, rounded once) + 2.5 x 950.17 + 7 x 19.99
    expect(totals.lines).toEqual([90000, 237543, 13993]);
    expect(breakdown(root)).toEqual([
      { category: 'S', rate: '5.50', base: '139.93', tax: '7.70', reason: undefined, code: undefined },
      { category: 'S', rate: '20.00', base: '3275.43', tax: '655.09', reason: undefined, code: undefined },
    ]);
    expect(textOf(root, `${SUM}/ram:TaxTotalAmount`)).toBe('662.79');
    expect(textOf(root, `${SUM}/ram:GrandTotalAmount`)).toBe('4078.15');
  });

  it('writes each line: name, code, origin, unit code, the catalogue price and its discount', () => {
    const lines = all(root, 'rsm:SupplyChainTradeTransaction/ram:IncludedSupplyChainTradeLineItem');
    expect(lines.map((l) => textOf(l, 'ram:AssociatedDocumentLineDocument/ram:LineID'))).toEqual(['1', '2', '3']);
    const [first, second, third] = lines;
    expect(textOf(first, 'ram:SpecifiedTradeProduct/ram:SellerAssignedID')).toBe('LIC-12');
    expect(textOf(first, 'ram:SpecifiedTradeProduct/ram:Name')).toBe('Licence logicielle');
    expect(textOf(first, 'ram:SpecifiedTradeProduct/ram:Description')).toBe('12 mois');
    expect(textOf(first, 'ram:SpecifiedTradeProduct/ram:OriginTradeCountry/ram:ID')).toBe('FR');
    expect(textOf(first, 'ram:SpecifiedLineTradeAgreement/ram:GrossPriceProductTradePrice/ram:ChargeAmount')).toBe('333.33');
    expect(textOf(first, 'ram:SpecifiedLineTradeAgreement/ram:GrossPriceProductTradePrice/ram:AppliedTradeAllowanceCharge/ram:ActualAmount')).toBe('33.33');
    expect(textOf(first, 'ram:SpecifiedLineTradeAgreement/ram:NetPriceProductTradePrice/ram:ChargeAmount')).toBe('300.00');
    expect(one(first, 'ram:SpecifiedLineTradeDelivery/ram:BilledQuantity')!.attrs.unitCode).toBe('C62');
    const qty = one(second, 'ram:SpecifiedLineTradeDelivery/ram:BilledQuantity')!;
    expect([qty.text, qty.attrs.unitCode]).toEqual(['2.5', 'DAY']);
    expect(one(second, 'ram:SpecifiedLineTradeAgreement/ram:GrossPriceProductTradePrice')).toBeUndefined();
    expect(textOf(third, 'ram:SpecifiedLineTradeSettlement/ram:ApplicableTradeTax/ram:RateApplicablePercent')).toBe('5.50');
    expect(textOf(third, 'ram:SpecifiedLineTradeSettlement/ram:SpecifiedTradeSettlementLineMonetarySummation/ram:LineTotalAmount')).toBe('139.93');
  });

  it('names the seller and the buyer: SIREN, SIRET, VAT numbers, addresses in parts', () => {
    const s = one(root, `${AGREEMENT}/ram:SellerTradeParty`)!;
    expect(textOf(s, 'ram:Name')).toBe('Atelier Exemple SAS');
    const siret = one(s, 'ram:GlobalID')!;
    expect([siret.text, siret.attrs.schemeID]).toEqual(['12345678200011', '0009']);
    const siren = one(s, 'ram:SpecifiedLegalOrganization/ram:ID')!;
    expect([siren.text, siren.attrs.schemeID]).toEqual(['123456782', '0002']);
    expect(textOf(s, 'ram:SpecifiedLegalOrganization/ram:TradingBusinessName')).toBe('Atelier Exemple');
    const vat = one(s, 'ram:SpecifiedTaxRegistration/ram:ID')!;
    expect([vat.text, vat.attrs.schemeID]).toEqual(['FR32123456782', 'VA']);
    expect(one(s, 'ram:PostalTradeAddress')!.children.map((c) => [c.name, c.text])).toEqual([
      ['ram:PostcodeCode', '75002'],
      ['ram:LineOne', '12 rue de la Paix'],
      ['ram:CityName', 'Paris'],
      ['ram:CountryID', 'FR'],
    ]);
    expect(textOf(s, 'ram:DefinedTradeContact/ram:EmailURIUniversalCommunication/ram:URIID')).toBe('camille@example.com');
    const b = one(root, `${AGREEMENT}/ram:BuyerTradeParty`)!;
    expect(textOf(b, 'ram:ID')).toBe('C-042');
    expect(textOf(b, 'ram:Name')).toBe('Client Modèle SARL');
    expect(textOf(b, 'ram:SpecifiedTaxRegistration/ram:ID')).toBe('FR05987654321');
    expect(textOf(b, 'ram:PostalTradeAddress/ram:CountryID')).toBe('FR');
    expect(textOf(b, 'ram:PostalTradeAddress/ram:CityName')).toBe('Lyon');
  });

  it('says how and when to pay: the IBAN, the terms, the due date', () => {
    const means = one(root, `${SETTLEMENT}/ram:SpecifiedTradeSettlementPaymentMeans`)!;
    expect(textOf(means, 'ram:TypeCode')).toBe('30');
    expect(textOf(means, 'ram:PayeePartyCreditorFinancialAccount/ram:IBANID')).toBe('FR7630006000011234567890189');
    expect(textOf(means, 'ram:PayeePartyCreditorFinancialAccount/ram:AccountName')).toBe('Atelier Exemple SAS');
    expect(textOf(means, 'ram:PayeeSpecifiedCreditorFinancialInstitution/ram:BICID')).toBe('AGRIFRPP');
    expect(textOf(root, `${SETTLEMENT}/ram:SpecifiedTradePaymentTerms/ram:Description`)).toBe('Paiement à 30 jours');
    expect(textOf(root, `${SETTLEMENT}/ram:SpecifiedTradePaymentTerms/ram:DueDateDateTime/udt:DateTimeString`)).toBe(doc.dueDate!.replace(/-/g, ''));
  });
});

describe('Factur-X: discounts, payments and credit notes', () => {
  it('spreads a discount on the whole document over the rates, as allowances that add up', () => {
    const doc = invoice({ discount: { percent: 7 } });
    const root = valid(doc);
    const totals = computeTotals(doc);
    const allowances = all(root, `${SETTLEMENT}/ram:SpecifiedTradeAllowanceCharge`);
    expect(allowances.map((a) => textOf(a, 'ram:CategoryTradeTax/ram:RateApplicablePercent'))).toEqual(['5.50', '20.00']);
    expect(allowances.every((a) => textOf(a, 'ram:ChargeIndicator/udt:Indicator') === 'false' && textOf(a, 'ram:ReasonCode') === '95')).toBe(true);
    expect(textOf(root, `${SUM}/ram:AllowanceTotalAmount`)).toBe(facturXAmount(totals.discount));
    expect(textOf(root, `${SUM}/ram:TaxBasisTotalAmount`)).toBe(facturXAmount(totals.net));
    expect(breakdown(root).map((b) => [b.rate, b.base, b.tax])).toEqual(totals.taxes.map((t) => [t.rate.toFixed(2), facturXAmount(t.base), facturXAmount(t.tax)]));
    expect(textOf(root, `${SUM}/ram:GrandTotalAmount`)).toBe(facturXAmount(totals.gross));
  });

  it('holds its sums on awkward amounts: thirds, many lines, three rates, a fixed discount', () => {
    const lines = Array.from({ length: 40 }, (_, i) => line({ description: `Ligne ${i + 1}`, quantity: (i % 7) + 1 / 3, unitPrice: 1001 + i * 37, taxRate: [20, 10, 5.5, 0][i % 4], ...(i % 5 === 0 ? { discount: { amount: 333 } } : {}) }));
    const root = valid(invoice({ lines, discount: { amount: 12345 } }));
    expect(breakdown(root).map((b) => [b.category, b.rate])).toEqual([['Z', '0.00'], ['S', '5.50'], ['S', '10.00'], ['S', '20.00']]);
    // Zero rated: no exemption reason.
    expect(breakdown(root)[0].reason).toBeUndefined();
  });

  it('puts the sign of a negative price on the quantity', () => {
    const root = valid(invoice({ lines: [...LINES, line({ description: 'Reprise', quantity: 1, unitPrice: -5000 })] }));
    const last = all(root, 'rsm:SupplyChainTradeTransaction/ram:IncludedSupplyChainTradeLineItem')[3];
    expect(textOf(last, 'ram:SpecifiedLineTradeDelivery/ram:BilledQuantity')).toBe('-1');
    expect(textOf(last, 'ram:SpecifiedLineTradeAgreement/ram:NetPriceProductTradePrice/ram:ChargeAmount')).toBe('50.00');
    expect(textOf(last, 'ram:SpecifiedLineTradeSettlement/ram:SpecifiedTradeSettlementLineMonetarySummation/ram:LineTotalAmount')).toBe('-50.00');
  });

  it('leaves out a row nobody filled in', () => {
    const root = valid(invoice({ lines: [blankLine(20), ...LINES, blankLine(20)] }));
    expect(all(root, 'rsm:SupplyChainTradeTransaction/ram:IncludedSupplyChainTradeLineItem')).toHaveLength(3);
  });

  it('shows a paid invoice as paid in full, nothing due', () => {
    const doc = invoice({ paid: { date: '2027-09-10' }, status: 'paid' });
    const root = valid(doc);
    expect(textOf(root, `${SUM}/ram:TotalPrepaidAmount`)).toBe(facturXAmount(computeTotals(doc).gross));
    expect(textOf(root, `${SUM}/ram:DuePayableAmount`)).toBe('0.00');
  });

  it('writes a deposit into the payment terms, the whole amount still due', () => {
    const doc = invoice({ deposit: { percent: 50 } });
    const root = valid(doc);
    expect(textOf(root, `${SETTLEMENT}/ram:SpecifiedTradePaymentTerms/ram:Description`)).toBe('Paiement à 30 jours\nAcompte de 50 % à régler maintenant : 2039.08 EUR. Solde : 2039.07 EUR.');
    expect(textOf(root, `${SUM}/ram:DuePayableAmount`)).toBe('4078.15');
  });

  it('makes a credit note type 381, naming the invoice it takes back, with no bank account', () => {
    const doc = invoice({ creditOf: { number: 'FA-2027-0041', date: '2027-08-15' }, paymentTerms: '', dueDate: undefined }, seller(), buyer(), 'credit-note');
    const root = valid(doc);
    expect(textOf(root, 'rsm:ExchangedDocument/ram:TypeCode')).toBe('381');
    expect(textOf(root, `${SETTLEMENT}/ram:InvoiceReferencedDocument/ram:IssuerAssignedID`)).toBe('FA-2027-0041');
    const of = one(root, `${SETTLEMENT}/ram:InvoiceReferencedDocument/ram:FormattedIssueDateTime/qdt:DateTimeString`)!;
    expect([of.text, of.attrs.format]).toEqual(['20270815', '102']);
    expect(one(root, `${SETTLEMENT}/ram:SpecifiedTradeSettlementPaymentMeans`)).toBeUndefined();
    expect(textOf(root, `${SETTLEMENT}/ram:SpecifiedTradePaymentTerms/ram:Description`)).toBe('Avoir : aucun paiement dû.');
    // Amounts stay positive: the type code says it is a credit.
    expect(Number(textOf(root, `${SUM}/ram:GrandTotalAmount`))).toBeGreaterThan(0);
  });

  it('writes a delivery address that names its country, and escapes what XML reserves', () => {
    const root = valid(invoice({ deliverTo: ['Entrepôt <Nord> & Fils', '59000 Lille', 'France'], subject: 'R&D "phase 2" <urgent>' }));
    expect(one(root, 'rsm:SupplyChainTradeTransaction/ram:ApplicableHeaderTradeDelivery/ram:ShipToTradeParty/ram:PostalTradeAddress')!.children.map((c) => c.text)).toEqual(['59000', 'Entrepôt <Nord> & Fils', 'Lille', 'FR']);
    expect(textOf(root, 'rsm:ExchangedDocument/ram:IncludedNote/ram:Content')).toBe('R&D "phase 2" <urgent>');
  });
});

describe('Factur-X: the VAT category of a document with no VAT', () => {
  const noVat = (patch: Partial<InvoiceDoc>, company = seller(), client = buyer()) =>
    invoice({ taxMode: 'export-exempt', lines: LINES.map((l) => ({ ...l, taxRate: undefined })), ...patch }, company, client);
  const usClient = buyer({ address: ['1 Main Street', 'Springfield, IL 62701', 'United States'], country: 'US', vatNumber: undefined });
  const deClient = buyer({ address: ['Musterstraße 1', '10115 Berlin', 'Germany'], country: 'DE', vatNumber: 'DE123456789' });

  it('an export outside the EU is G, with the note as the reason', () => {
    const doc = noVat({ taxNote: EXPORT_NOTE_FR }, seller(), usClient);
    expect(facturXVat(doc)).toEqual({ category: 'G', reasonCode: 'VATEX-EU-G', reason: EXPORT_NOTE_FR });
    const root = valid(doc);
    expect(breakdown(root)).toEqual([{ category: 'G', rate: '0.00', base: facturXAmount(computeTotals(doc).net), tax: '0.00', reason: EXPORT_NOTE_FR, code: 'VATEX-EU-G' }]);
    expect(textOf(root, `${SUM}/ram:TaxTotalAmount`)).toBe('0.00');
    expect(textOf(root, `${SUM}/ram:GrandTotalAmount`)).toBe(textOf(root, `${SUM}/ram:TaxBasisTotalAmount`));
  });

  it('is G from where the two are when the note does not say, and for goods to an overseas department', () => {
    expect(facturXVat(noVat({ taxNote: '' }, seller(), usClient))?.category).toBe('G');
    expect(facturXVat(noVat({ taxNote: OVERSEAS_GOODS_NOTE_FR, taxSupply: 'goods' }))?.category).toBe('G');
  });

  it('a reverse charge is AE, and needs the VAT number of the client', () => {
    const doc = noVat({ taxMode: 'reverse-charge', taxNote: 'Autoliquidation' }, seller(), deClient);
    expect(breakdown(valid(doc))[0]).toMatchObject({ category: 'AE', code: 'VATEX-EU-AE', reason: 'Autoliquidation', tax: '0.00' });
    const without = toFacturX(noVat({ taxMode: 'reverse-charge', taxNote: 'Autoliquidation' }, seller(), { ...deClient, vatNumber: undefined }));
    expect(without.xml).toBeNull();
    expect(without.problems.map((p) => [p.code, p.rule])).toEqual([['buyer-vat', 'BR-AE-02']]);
  });

  it('the French small business scheme (art. 293 B) is E with its own code', () => {
    const doc = noVat({ taxNote: 'TVA non applicable, art. 293 B du CGI' });
    expect(breakdown(valid(doc))[0]).toMatchObject({ category: 'E', code: 'VATEX-FR-FRANCHISE', reason: 'TVA non applicable, art. 293 B du CGI' });
  });

  it('where VAT does not apply at all it is O, and the VAT numbers are left out', () => {
    for (const patch of [{ taxNote: NOT_APPLICABLE_NOTE_FR }, { taxNote: OVERSEAS_SERVICE_NOTE_FR, taxSupply: 'service-business' as const }]) {
      const result = toFacturX(noVat(patch));
      const root = valid(noVat(patch));
      expect(breakdown(root)[0]).toMatchObject({ category: 'O', code: 'VATEX-EU-O' });
      expect(one(root, `${AGREEMENT}/ram:SellerTradeParty/ram:SpecifiedTaxRegistration`)).toBeUndefined();
      expect(one(root, `${AGREEMENT}/ram:BuyerTradeParty/ram:SpecifiedTaxRegistration`)).toBeUndefined();
      expect(result.warnings.map((w) => w.code)).toContain('vat-left-out');
    }
    // A seller in French Guiana, where there is no VAT.
    const guiana = seller({ address: ['1 rue Exemple', '97300 Cayenne', 'France'], country: 'GF', legalIds: { registration: '123 456 782 00011' } });
    expect(breakdown(valid(noVat({ taxNote: '' }, guiana)))[0]).toMatchObject({ category: 'O', reason: 'TVA non applicable' });
  });

  it('with nothing to say why, it is E with the note as the reason, and the caller can choose', () => {
    const doc = noVat({ taxNote: 'Formation professionnelle continue' });
    expect(breakdown(valid(doc))[0]).toMatchObject({ category: 'E', reason: 'Formation professionnelle continue', code: undefined });
    expect(breakdown(valid(doc, { category: 'G' }))[0]).toMatchObject({ category: 'G', code: 'VATEX-EU-G' });
    expect(facturXVat(invoice())).toBeUndefined();
  });

  it('a line at 0% on a document with VAT is zero rated', () => {
    const root = valid(invoice({ lines: [LINES[0], line({ description: 'Port', quantity: 1, unitPrice: 1500, taxRate: 0 })] }));
    expect(breakdown(root).map((b) => [b.category, b.rate, b.tax])).toEqual([['Z', '0.00', '0.00'], ['S', '20.00', '180.00']]);
  });
});

describe('Factur-X: what stops a file being made', () => {
  const codes = (doc: InvoiceDoc) => {
    const r = toFacturX(doc);
    expect(r.xml).toBeNull();
    return r.problems.map((p) => p.code);
  };

  it('only invoices and credit notes', () => {
    for (const kind of ['quote', 'estimate', 'proforma', 'delivery-note'] as const) expect(codes({ ...invoice(), kind })).toEqual(['kind']);
  });

  it('a number, a date, a line, names and countries', () => {
    expect(codes(invoice({ number: ' ', date: '2027-02-30', lines: [] }))).toEqual(['number', 'date', 'lines']);
    expect(codes(invoice({}, seller(), buyer({ name: '', address: ['5 avenue des Tests', 'Lyon'], country: undefined })))).toEqual(['buyer-name', 'buyer-country']);
    expect(codes(invoice({}, seller({ address: ['12 rue de la Paix'], country: undefined, registeredCountry: undefined })))).toEqual(['seller-country']);
    expect(codes(invoice({ lines: [line({ description: '', quantity: 1, unitPrice: 100 })] }))).toEqual(['line-name']);
  });

  it('a VAT number when VAT is charged, and a due date or terms when there is something to pay', () => {
    const r = toFacturX(invoice({}, seller({ legalIds: { registration: '123 456 782 00011' } })));
    expect(r.problems).toEqual([{ code: 'seller-vat', rule: 'BR-S-02', message: 'Your company has no VAT number. An e-invoice with this VAT treatment needs one.' }]);
    expect(codes(invoice({ paymentTerms: '', dueDate: undefined }))).toEqual(['payment-terms']);
    expect(codes(invoice({}, seller({ legalIds: {} })))).toEqual(['seller-vat', 'seller-id']);
  });

  it('warns about what it leaves out of a file that is still valid', () => {
    const r = toFacturX(invoice({ endUser: 'Université', deliverTo: ['Quai 3'], taxName: 'GST' }, seller({ bank: ['Sort code: 00-00-00', 'Account: 00000000'], legalIds: { registration: '123', vat: 'FR32 123456782' } })));
    expect(r.problems).toEqual([]);
    expect(checkFacturX(r.xml!)).toEqual([]);
    expect(r.warnings.map((w) => w.code)).toEqual(['tax-name', 'seller-siret', 'deliver-to', 'bank', 'end-user']);
  });
});

describe('Factur-X: units and amounts', () => {
  it('maps the app’s units to Recommendation 20, in either language, and anything else to C62', () => {
    expect(['hour', 'heures', 'day', 'jour', 'week', 'mois', 'year', 'item', 'set', 'person', 'package', 'unit', 'half day', 'pallet', ''].map(facturXUnitCode)).toEqual(
      ['HUR', 'HUR', 'DAY', 'DAY', 'WEE', 'MON', 'ANN', 'H87', 'SET', 'IE', 'LS', 'C62', 'C62', 'C62', 'C62'],
    );
  });

  it('writes amounts with a point and two places', () => {
    expect([0, 5, 123456, -1, -150].map((v) => facturXAmount(v))).toEqual(['0.00', '0.05', '1234.56', '-0.01', '-1.50']);
  });
});

describe('The Factur-X check catches a broken file', () => {
  const xml = toFacturX(invoice({ discount: { percent: 7 } })).xml!;
  const rules = (broken: string) => [...new Set(checkFacturX(broken).map((f) => f.rule))];
  const swap = (from: string | RegExp, to: string) => {
    const out = xml.replace(from, to);
    expect(out).not.toBe(xml);
    return out;
  };

  it('passes the file as made', () => expect(checkFacturX(xml)).toEqual([]));

  it('totals that do not add up', () => {
    expect(rules(swap(/<ram:LineTotalAmount>3415\.36</, '<ram:LineTotalAmount>3415.37<'))).toEqual(['BR-CO-10', 'BR-CO-13']);
    expect(rules(swap(/<ram:GrandTotalAmount>[^<]+</, '<ram:GrandTotalAmount>1.00<'))).toEqual(['BR-CO-15', 'BR-CO-16']);
    expect(rules(swap(/<ram:AllowanceTotalAmount>[^<]+</, '<ram:AllowanceTotalAmount>1.00<'))).toEqual(['BR-CO-11', 'BR-CO-13']);
    expect(rules(swap(/<ram:TaxTotalAmount currencyID="EUR">[^<]+</, '<ram:TaxTotalAmount currencyID="EUR">1.00<'))).toEqual(['BR-CO-15', 'BR-CO-14']);
    expect(rules(swap(/<ram:DuePayableAmount>[^<]+</, '<ram:DuePayableAmount>1.00<'))).toEqual(['BR-CO-16']);
  });

  it('tax that is not base times rate, and a base that is not its lines', () => {
    expect(rules(swap(/<ram:CalculatedAmount>609\.23</, '<ram:CalculatedAmount>609.24<'))).toEqual(['BR-CO-17', 'BR-CO-14']);
    expect(rules(swap(/<ram:BasisAmount>3046\.15</, '<ram:BasisAmount>3046.16<'))).toEqual(['BR-S-08']);
    expect(rules(swap('<ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>5.50', '<ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>6.00'))).toContain('BR-CO-18');
  });

  it('a wrong shape, a bad code, a bad date, three decimals', () => {
    expect(rules('<a><b></a>')).toEqual(['shape']);
    expect(rules(swap('<ram:TypeCode>380</ram:TypeCode><ram:IssueDateTime>', '<ram:IssueDateTime>').replace('</ram:IssueDateTime>', '</ram:IssueDateTime><ram:TypeCode>380</ram:TypeCode>'))).toEqual(['shape']);
    expect(rules(swap('<ram:TypeCode>380<', '<ram:TypeCode>999<'))).toEqual(['code-list']);
    expect(rules(swap('format="102">20270901', 'format="102">2027-09-01'))).toEqual(['code-list']);
    expect(rules(swap('urn:cen.eu:en16931:2017', 'urn:example'))).toEqual(['BR-01']);
    expect(rules(swap(/<ram:DuePayableAmount>([^<]+)</, '<ram:DuePayableAmount>$10<'))).toContain('BR-DEC');
    expect(rules(swap(/<ram:CountryID>FR<\/ram:CountryID>/, '<ram:CountryID>France</ram:CountryID>'))).toEqual(['code-list']);
  });

  it('what a category needs', () => {
    expect(rules(swap(/<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">FR32123456782<\/ram:ID><\/ram:SpecifiedTaxRegistration>/, ''))).toEqual(['BR-S-02']);
    expect(rules(swap('<ram:BasisAmount>3046.15', '<ram:ExemptionReason>x</ram:ExemptionReason><ram:BasisAmount>3046.15'))).toEqual(['BR-S-10']);
    expect(rules(xml.replace(/<ram:GlobalID.*?<\/ram:GlobalID>|<ram:SpecifiedLegalOrganization>.*?<\/ram:SpecifiedLegalOrganization>|<ram:SpecifiedTaxRegistration>.*?<\/ram:SpecifiedTaxRegistration>/g, ''))).toEqual(['BR-CO-26', 'BR-S-02']);
    expect(rules(swap(/<ram:SpecifiedTradePaymentTerms>.*<\/ram:SpecifiedTradePaymentTerms>/, ''))).toEqual(['BR-CO-25']);
  });
});

// The official schema is not in the repository (docs/facturx.md). With a copy
// on disk and xmllint installed, this runs every fixture through it:
//   FACTURX_XSD=/path/to/Factur-X_EN16931.xsd npm test -- facturx
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
describe.skipIf(!env.FACTURX_XSD)('Factur-X against the official EN 16931 schema (xmllint)', () => {
  it('validates every kind of document this file makes', async () => {
    const load = (name: string) => import(/* @vite-ignore */ `node:${name}`);
    const fs = await load('fs');
    const os = await load('os');
    const { execFileSync } = await load('child_process');
    const us = buyer({ address: ['1 Main Street', 'Springfield, IL 62701', 'United States'], country: 'US', vatNumber: undefined });
    const bare = LINES.map((l) => ({ ...l, taxRate: undefined }));
    const docs: InvoiceDoc[] = [
      invoice({ reference: 'PO 1', subject: 'Sujet', notes: 'Notes', deliverTo: ['59000 Lille', 'France'], discount: { percent: 7 }, deposit: { percent: 30 } }),
      invoice({ paid: {}, lines: [...LINES, line({ description: 'Reprise', quantity: 1, unitPrice: -5000, taxRate: 0 })], discount: { amount: 1000 } }),
      invoice({ creditOf: { number: 'FA-1', date: '2027-08-15' } }, seller(), buyer(), 'credit-note'),
      invoice({ taxMode: 'export-exempt', taxNote: EXPORT_NOTE_FR, lines: bare }, seller(), us),
      invoice({ taxMode: 'reverse-charge', taxNote: 'Autoliquidation', lines: bare }),
      invoice({ taxMode: 'export-exempt', taxNote: NOT_APPLICABLE_NOTE_FR, lines: bare }),
      invoice({ taxMode: 'export-exempt', taxNote: 'TVA non applicable, art. 293 B du CGI', lines: bare }),
      invoice({}, seller({ address: ['1 Example Street', 'Bristol BS1 1AA', 'United Kingdom'], country: 'GB', registeredCountry: 'GB', legalIds: { registration: '00000000', vat: 'GB000000000' } })),
    ];
    const dir = fs.mkdtempSync(`${os.tmpdir()}/facturx-`);
    docs.forEach((doc, i) => {
      const { xml, problems } = toFacturX(doc);
      expect(problems).toEqual([]);
      const file = `${dir}/${i}.xml`;
      fs.writeFileSync(file, xml);
      // Throws, with xmllint's message, when the file does not validate.
      execFileSync('xmllint', ['--noout', '--nonet', '--schema', env.FACTURX_XSD, file], { stdio: 'pipe' });
    });
    if (env.FACTURX_KEEP) console.log(`Factur-X files kept in ${dir}`);
    else fs.rmSync(dir, { recursive: true });
  });
});
