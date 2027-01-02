// A check of a Factur-X file (lib/facturx.ts) against the rules of EN 16931
// that can be worked out from the file alone: its shape, its code lists and
// its arithmetic. It is not the official validator. The official XSD and
// Schematron are not bundled; docs/facturx.md says how to run the XSD.
//
// Pure, and it reads the XML with a small parser of its own (elements,
// attributes and text are all a CII file has), so it needs no DOM: the tests
// run it in Node, and a later step can run it in the browser before a file
// leaves the app.

import { minorPerUnit } from './money';
import type { CurrencyCode } from './types';

export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e] ?? all;
  });

/** XML as a tree. Throws on anything that is not well formed. No DTD, CDATA or mixed content: a CII file has none. */
export function parseXml(xml: string): XmlNode {
  const src = xml.replace(/^\ufeff/, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  if (/<!/.test(src)) throw new Error('DOCTYPE and CDATA are not allowed');
  const root: XmlNode = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const tag = /<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/g;
  let last = 0;
  for (let m = tag.exec(src); m; m = tag.exec(src)) {
    const between = src.slice(last, m.index);
    if (/[<>]/.test(between)) throw new Error(`Stray markup near "${between.trim().slice(0, 30)}"`);
    const top = stack[stack.length - 1];
    top.text += unescape(between);
    last = tag.lastIndex;
    const [, close, name, rawAttrs, selfClose] = m;
    if (close) {
      if (top.name !== name || stack.length === 1) throw new Error(`</${name}> closes <${top.name}>`);
      stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of rawAttrs.matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = unescape(a[2] ?? a[3] ?? '');
    const el: XmlNode = { name, attrs, children: [], text: '' };
    top.children.push(el);
    if (!selfClose) stack.push(el);
  }
  if (/[<>]/.test(src.slice(last)) || stack.length !== 1) throw new Error('Unclosed element');
  if (root.children.length !== 1) throw new Error('There must be one root element');
  for (const el of walk(root.children[0])) {
    if (el.children.length && el.text.trim()) throw new Error(`<${el.name}> mixes text and elements`);
    if (el.children.length) el.text = '';
  }
  return root.children[0];
}

function* walk(node: XmlNode): Generator<XmlNode> {
  yield node;
  for (const c of node.children) yield* walk(c);
}

/** The descendants a path of element names leads to: `all(doc, 'a/b')` is every b child of every a child. */
export function all(node: XmlNode, path: string): XmlNode[] {
  let found = [node];
  for (const step of path.split('/')) found = found.flatMap((n) => n.children.filter((c) => c.name === step));
  return found;
}
export const one = (node: XmlNode, path: string): XmlNode | undefined => all(node, path)[0];
export const textOf = (node: XmlNode, path: string): string | undefined => one(node, path)?.text.trim();

export interface FacturXFinding {
  /** The EN 16931 rule, or `shape` and `code-list` for the checks that have no number. */
  rule: string;
  message: string;
}

const NS: Record<string, string> = {
  'xmlns:rsm': 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100',
  'xmlns:ram': 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100',
  'xmlns:udt': 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100',
  'xmlns:qdt': 'urn:un:unece:uncefact:data:standard:QualifiedDataType:100',
};

/** The order of the children the schema gives each of these elements. A child not listed is a finding. */
const ORDER: Record<string, string[]> = {
  'rsm:CrossIndustryInvoice': ['rsm:ExchangedDocumentContext', 'rsm:ExchangedDocument', 'rsm:SupplyChainTradeTransaction'],
  'rsm:ExchangedDocumentContext': ['ram:BusinessProcessSpecifiedDocumentContextParameter', 'ram:GuidelineSpecifiedDocumentContextParameter'],
  'rsm:ExchangedDocument': ['ram:ID', 'ram:TypeCode', 'ram:IssueDateTime', 'ram:IncludedNote'],
  'rsm:SupplyChainTradeTransaction': ['ram:IncludedSupplyChainTradeLineItem', 'ram:ApplicableHeaderTradeAgreement', 'ram:ApplicableHeaderTradeDelivery', 'ram:ApplicableHeaderTradeSettlement'],
  'ram:IncludedSupplyChainTradeLineItem': ['ram:AssociatedDocumentLineDocument', 'ram:SpecifiedTradeProduct', 'ram:SpecifiedLineTradeAgreement', 'ram:SpecifiedLineTradeDelivery', 'ram:SpecifiedLineTradeSettlement'],
  'ram:SpecifiedTradeProduct': ['ram:GlobalID', 'ram:SellerAssignedID', 'ram:BuyerAssignedID', 'ram:Name', 'ram:Description', 'ram:ApplicableProductCharacteristic', 'ram:DesignatedProductClassification', 'ram:OriginTradeCountry'],
  'ram:SpecifiedLineTradeAgreement': ['ram:BuyerOrderReferencedDocument', 'ram:GrossPriceProductTradePrice', 'ram:NetPriceProductTradePrice'],
  'ram:GrossPriceProductTradePrice': ['ram:ChargeAmount', 'ram:BasisQuantity', 'ram:AppliedTradeAllowanceCharge'],
  'ram:NetPriceProductTradePrice': ['ram:ChargeAmount', 'ram:BasisQuantity'],
  'ram:SpecifiedLineTradeSettlement': ['ram:ApplicableTradeTax', 'ram:BillingSpecifiedPeriod', 'ram:SpecifiedTradeAllowanceCharge', 'ram:SpecifiedTradeSettlementLineMonetarySummation', 'ram:AdditionalReferencedDocument', 'ram:ReceivableSpecifiedTradeAccountingAccount'],
  'ram:ApplicableTradeTax': ['ram:CalculatedAmount', 'ram:TypeCode', 'ram:ExemptionReason', 'ram:BasisAmount', 'ram:CategoryCode', 'ram:ExemptionReasonCode', 'ram:TaxPointDate', 'ram:DueDateTypeCode', 'ram:RateApplicablePercent'],
  'ram:CategoryTradeTax': ['ram:TypeCode', 'ram:CategoryCode', 'ram:RateApplicablePercent'],
  'ram:ApplicableHeaderTradeAgreement': ['ram:BuyerReference', 'ram:SellerTradeParty', 'ram:BuyerTradeParty', 'ram:SellerTaxRepresentativeTradeParty', 'ram:SellerOrderReferencedDocument', 'ram:BuyerOrderReferencedDocument', 'ram:ContractReferencedDocument', 'ram:AdditionalReferencedDocument', 'ram:SpecifiedProcuringProject'],
  'ram:SellerTradeParty': ['ram:ID', 'ram:GlobalID', 'ram:Name', 'ram:Description', 'ram:SpecifiedLegalOrganization', 'ram:DefinedTradeContact', 'ram:PostalTradeAddress', 'ram:URIUniversalCommunication', 'ram:SpecifiedTaxRegistration'],
  'ram:BuyerTradeParty': ['ram:ID', 'ram:GlobalID', 'ram:Name', 'ram:Description', 'ram:SpecifiedLegalOrganization', 'ram:DefinedTradeContact', 'ram:PostalTradeAddress', 'ram:URIUniversalCommunication', 'ram:SpecifiedTaxRegistration'],
  'ram:ShipToTradeParty': ['ram:ID', 'ram:GlobalID', 'ram:Name', 'ram:PostalTradeAddress'],
  'ram:SpecifiedLegalOrganization': ['ram:ID', 'ram:TradingBusinessName'],
  'ram:DefinedTradeContact': ['ram:PersonName', 'ram:DepartmentName', 'ram:TelephoneUniversalCommunication', 'ram:EmailURIUniversalCommunication'],
  'ram:PostalTradeAddress': ['ram:PostcodeCode', 'ram:LineOne', 'ram:LineTwo', 'ram:LineThree', 'ram:CityName', 'ram:CountryID', 'ram:CountrySubDivisionName'],
  'ram:ApplicableHeaderTradeDelivery': ['ram:ShipToTradeParty', 'ram:ActualDeliverySupplyChainEvent', 'ram:DespatchAdviceReferencedDocument', 'ram:ReceivingAdviceReferencedDocument'],
  'ram:ApplicableHeaderTradeSettlement': ['ram:CreditorReferenceID', 'ram:PaymentReference', 'ram:TaxCurrencyCode', 'ram:InvoiceCurrencyCode', 'ram:PayeeTradeParty', 'ram:SpecifiedTradeSettlementPaymentMeans', 'ram:ApplicableTradeTax', 'ram:BillingSpecifiedPeriod', 'ram:SpecifiedTradeAllowanceCharge', 'ram:SpecifiedTradePaymentTerms', 'ram:SpecifiedTradeSettlementHeaderMonetarySummation', 'ram:InvoiceReferencedDocument', 'ram:ReceivableSpecifiedTradeAccountingAccount'],
  'ram:SpecifiedTradeSettlementPaymentMeans': ['ram:TypeCode', 'ram:Information', 'ram:ApplicableTradeSettlementFinancialCard', 'ram:PayerPartyDebtorFinancialAccount', 'ram:PayeePartyCreditorFinancialAccount', 'ram:PayeeSpecifiedCreditorFinancialInstitution'],
  'ram:SpecifiedTradeAllowanceCharge': ['ram:ChargeIndicator', 'ram:CalculationPercent', 'ram:BasisAmount', 'ram:ActualAmount', 'ram:ReasonCode', 'ram:Reason', 'ram:CategoryTradeTax'],
  'ram:AppliedTradeAllowanceCharge': ['ram:ChargeIndicator', 'ram:CalculationPercent', 'ram:BasisAmount', 'ram:ActualAmount', 'ram:ReasonCode', 'ram:Reason'],
  'ram:SpecifiedTradePaymentTerms': ['ram:Description', 'ram:DueDateDateTime', 'ram:DirectDebitMandateID'],
  'ram:SpecifiedTradeSettlementHeaderMonetarySummation': ['ram:LineTotalAmount', 'ram:ChargeTotalAmount', 'ram:AllowanceTotalAmount', 'ram:TaxBasisTotalAmount', 'ram:TaxTotalAmount', 'ram:RoundingAmount', 'ram:GrandTotalAmount', 'ram:TotalPrepaidAmount', 'ram:DuePayableAmount'],
  'ram:InvoiceReferencedDocument': ['ram:IssuerAssignedID', 'ram:FormattedIssueDateTime'],
};

/** The VAT categories of EN 16931, and the invoice type codes Factur-X takes. */
const CATEGORIES = new Set(['S', 'Z', 'E', 'AE', 'K', 'G', 'O', 'L', 'M']);
const TYPE_CODES = new Set(['380', '381', '384', '389', '386', '261', '751']);
const GUIDELINES = new Set(['urn:cen.eu:en16931:2017']);
const AMOUNT = /^-?\d+(\.\d{1,2})?$/;

/**
 * What is wrong with a Factur-X file in the EN 16931 profile. Empty when it
 * passes every check here:
 *
 *   shape       well formed, the four namespaces, every element in schema order
 *   code-list   type code, currency, country, VAT category, date format 102
 *   BR-01 to BR-16, BR-21 to BR-27    what must be there, on the document and each line
 *   BR-CO-10, 11, 12, 13, 14, 15, 16  the totals add up
 *   BR-CO-17, BR-CO-18                tax is base times rate, per category and rate
 *   BR-x-08, 09, 10 (S, Z, E, AE, G, O, K)  each category's base, tax and exemption reason
 *   BR-x-02, BR-AE-02, BR-O-02, BR-CO-09    the VAT numbers each category needs
 *   BR-CO-26                          the seller is identified
 *   BR-CO-25                          a due date or payment terms when there is something to pay
 *   BR-DEC                            no amount has more than two decimals
 */
export function checkFacturX(xml: string): FacturXFinding[] {
  const out: FacturXFinding[] = [];
  const bad = (rule: string, message: string) => out.push({ rule, message });
  let root: XmlNode;
  try {
    root = parseXml(xml);
  } catch (e) {
    return [{ rule: 'shape', message: `Not well formed: ${(e as Error).message}` }];
  }
  if (root.name !== 'rsm:CrossIndustryInvoice') return [{ rule: 'shape', message: `The root is <${root.name}>, not rsm:CrossIndustryInvoice` }];
  for (const [attr, uri] of Object.entries(NS)) if (root.attrs[attr] !== uri) bad('shape', `${attr} is missing or wrong`);

  // ── Shape: every element in the order the schema gives. ──
  for (const el of walk(root)) {
    const order = ORDER[el.name];
    if (!order) continue;
    let at = -1;
    for (const c of el.children) {
      const i = order.indexOf(c.name);
      if (i < 0) bad('shape', `<${c.name}> is not allowed in <${el.name}>`);
      else if (i < at) bad('shape', `<${c.name}> is out of order in <${el.name}>`);
      else at = i;
    }
  }
  for (const el of walk(root)) if (!el.children.length && !el.text.trim() && el.name !== 'ram:ApplicableHeaderTradeDelivery') bad('shape', `<${el.name}> is empty`);

  const need = (node: XmlNode | undefined, path: string, rule: string, what: string): string | undefined => {
    const v = node && textOf(node, path);
    if (!v) bad(rule, `${what} is missing`);
    return v;
  };
  const dateOk = (el: XmlNode | undefined, what: string) => {
    if (!el) return;
    const v = el.text.trim();
    const real = /^\d{8}$/.test(v) && !Number.isNaN(Date.parse(`${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}T00:00:00Z`));
    if (el.attrs.format !== '102' || !real) bad('code-list', `${what} is not a date in format 102`);
  };
  for (const el of walk(root)) if (el.name === 'udt:DateTimeString' || el.name === 'qdt:DateTimeString') dateOk(el, 'A date');

  // ── The document ──
  const guideline = need(root, 'rsm:ExchangedDocumentContext/ram:GuidelineSpecifiedDocumentContextParameter/ram:ID', 'BR-01', 'The specification identifier');
  if (guideline && !GUIDELINES.has(guideline)) bad('BR-01', `The specification identifier ${guideline} is not the EN 16931 profile`);
  const header = one(root, 'rsm:ExchangedDocument');
  need(header, 'ram:ID', 'BR-02', 'The invoice number');
  if (!one(root, 'rsm:ExchangedDocument/ram:IssueDateTime/udt:DateTimeString')) bad('BR-03', 'The issue date is missing');
  const type = need(header, 'ram:TypeCode', 'BR-04', 'The invoice type code');
  if (type && !TYPE_CODES.has(type)) bad('code-list', `The invoice type code ${type} is not one Factur-X takes`);

  const trade = one(root, 'rsm:SupplyChainTradeTransaction');
  const agreement = trade && one(trade, 'ram:ApplicableHeaderTradeAgreement');
  const settlement = trade && one(trade, 'ram:ApplicableHeaderTradeSettlement');
  if (!trade || !agreement || !settlement || !one(trade, 'ram:ApplicableHeaderTradeDelivery')) {
    bad('shape', 'The agreement, delivery or settlement block is missing');
    return out;
  }
  const currency = need(settlement, 'ram:InvoiceCurrencyCode', 'BR-05', 'The currency');
  if (currency && !/^[A-Z]{3}$/.test(currency)) bad('code-list', `The currency ${currency} is not an ISO 4217 code`);
  // Money in whole minor units (cents, or yen), so sums are exact.
  const unit = minorPerUnit(currency as CurrencyCode);
  const cents = (s: string | undefined) => (s && AMOUNT.test(s) ? Math.round(Number(s) * unit) : NaN);
  const seller = one(agreement, 'ram:SellerTradeParty');
  const buyer = one(agreement, 'ram:BuyerTradeParty');
  need(seller, 'ram:Name', 'BR-06', 'The seller’s name');
  need(buyer, 'ram:Name', 'BR-07', 'The buyer’s name');
  if (!seller || !one(seller, 'ram:PostalTradeAddress')) bad('BR-08', 'The seller’s address is missing');
  need(seller, 'ram:PostalTradeAddress/ram:CountryID', 'BR-09', 'The seller’s country');
  if (!buyer || !one(buyer, 'ram:PostalTradeAddress')) bad('BR-10', 'The buyer’s address is missing');
  need(buyer, 'ram:PostalTradeAddress/ram:CountryID', 'BR-11', 'The buyer’s country');
  for (const el of walk(root)) {
    if (el.name === 'ram:CountryID' && !/^[A-Z]{2}$/.test(el.text.trim())) bad('code-list', `The country ${el.text.trim()} is not an ISO 3166 code`);
    if (el.name === 'ram:PostalTradeAddress' && !textOf(el, 'ram:CountryID')) bad('BR-57', 'An address has no country');
    if (/Amount$/.test(el.name) && !AMOUNT.test(el.text.trim())) bad('BR-DEC', `<${el.name}> ${el.text.trim()} is not an amount with at most two decimals`);
    if (el.name === 'ram:CategoryCode' && !CATEGORIES.has(el.text.trim())) bad('code-list', `The VAT category ${el.text.trim()} is not one of EN 16931`);
  }

  // ── VAT numbers ──
  const vatOf = (party: XmlNode | undefined) => (party ? all(party, 'ram:SpecifiedTaxRegistration/ram:ID') : []);
  const sellerVat = vatOf(seller).find((n) => n.attrs.schemeID === 'VA')?.text.trim();
  const sellerTax = vatOf(seller).find((n) => n.attrs.schemeID === 'FC')?.text.trim();
  const buyerVat = vatOf(buyer).find((n) => n.attrs.schemeID === 'VA')?.text.trim();
  for (const v of [sellerVat, buyerVat]) if (v && !/^[A-Z]{2}/.test(v)) bad('BR-CO-09', `The VAT number ${v} does not start with a country code`);

  if (seller && !textOf(seller, 'ram:ID') && !textOf(seller, 'ram:GlobalID') && !textOf(seller, 'ram:SpecifiedLegalOrganization/ram:ID') && !sellerVat) {
    bad('BR-CO-26', 'The seller has no identifier, registration number or VAT number');
  }

  // ── Lines ──
  const lines = all(trade, 'ram:IncludedSupplyChainTradeLineItem');
  if (!lines.length) bad('BR-16', 'There is no invoice line');
  const key = (category: string, rate: string) => `${category}|${Number(rate)}`;
  const lineSums = new Map<string, number>();
  let lineTotal = 0;
  const ids = new Set<string>();
  lines.forEach((line, i) => {
    const n = i + 1;
    const id = need(line, 'ram:AssociatedDocumentLineDocument/ram:LineID', 'BR-21', `Line ${n}: the identifier`);
    if (id && ids.has(id)) bad('BR-21', `Line ${n}: the identifier ${id} is used twice`);
    if (id) ids.add(id);
    const qty = one(line, 'ram:SpecifiedLineTradeDelivery/ram:BilledQuantity');
    if (!qty || !/^-?\d+(\.\d+)?$/.test(qty.text.trim())) bad('BR-22', `Line ${n}: the quantity is missing`);
    if (qty && !/^[A-Z0-9]{2,3}$/.test(qty.attrs.unitCode ?? '')) bad('BR-23', `Line ${n}: the unit code is missing`);
    const net = cents(textOf(line, 'ram:SpecifiedLineTradeSettlement/ram:SpecifiedTradeSettlementLineMonetarySummation/ram:LineTotalAmount'));
    if (Number.isNaN(net)) bad('BR-24', `Line ${n}: the net amount is missing`);
    need(line, 'ram:SpecifiedTradeProduct/ram:Name', 'BR-25', `Line ${n}: the item name`);
    const price = Number(textOf(line, 'ram:SpecifiedLineTradeAgreement/ram:NetPriceProductTradePrice/ram:ChargeAmount') ?? NaN);
    if (Number.isNaN(price)) bad('BR-26', `Line ${n}: the net price is missing`);
    if (price < 0) bad('BR-27', `Line ${n}: the net price is negative`);
    const gross = textOf(line, 'ram:SpecifiedLineTradeAgreement/ram:GrossPriceProductTradePrice/ram:ChargeAmount');
    if (gross !== undefined) {
      if (Number(gross) < 0) bad('BR-28', `Line ${n}: the gross price is negative`);
      const off = Number(textOf(line, 'ram:SpecifiedLineTradeAgreement/ram:GrossPriceProductTradePrice/ram:AppliedTradeAllowanceCharge/ram:ActualAmount') ?? 0);
      if (Math.abs(Number(gross) - off - price) > 0.00005) bad('BR-CO-price', `Line ${n}: the gross price less its discount is not the net price`);
    }
    // The net amount is the quantity times the net price, to the cent.
    if (qty && !Number.isNaN(price) && !Number.isNaN(net) && Math.abs(Number(qty.text) * price * unit - net) > 1) {
      bad('BR-line-net', `Line ${n}: the net amount is not the quantity times the net price`);
    }
    const tax = one(line, 'ram:SpecifiedLineTradeSettlement/ram:ApplicableTradeTax');
    const category = need(tax, 'ram:CategoryCode', 'BR-CO-04', `Line ${n}: the VAT category`);
    const rate = textOf(tax ?? line, 'ram:RateApplicablePercent') ?? '0';
    if (tax && textOf(tax, 'ram:TypeCode') !== 'VAT') bad('code-list', `Line ${n}: the tax type is not VAT`);
    if (category === 'S' && !(Number(rate) > 0)) bad('BR-S-05', `Line ${n}: a standard rated line needs a rate above zero`);
    if (category && category !== 'S' && Number(rate) !== 0) bad(`BR-${category}-05`, `Line ${n}: a line in category ${category} must have a rate of zero`);
    if (category && !Number.isNaN(net)) {
      lineSums.set(key(category, rate), (lineSums.get(key(category, rate)) ?? 0) + net);
      lineTotal += net;
    }
  });

  // ── Allowances and charges on the document ──
  let allowanceTotal = 0;
  let chargeTotal = 0;
  for (const ac of all(settlement, 'ram:SpecifiedTradeAllowanceCharge')) {
    const charge = textOf(ac, 'ram:ChargeIndicator/udt:Indicator');
    const amount = cents(textOf(ac, 'ram:ActualAmount'));
    const category = textOf(ac, 'ram:CategoryTradeTax/ram:CategoryCode');
    const rate = textOf(ac, 'ram:CategoryTradeTax/ram:RateApplicablePercent') ?? '0';
    const what = charge === 'true' ? 'charge' : 'allowance';
    if (charge !== 'true' && charge !== 'false') bad('shape', 'An allowance or charge does not say which it is');
    if (Number.isNaN(amount) || amount < 0) bad(charge === 'true' ? 'BR-36' : 'BR-31', `A document ${what} has no amount`);
    if (!category) bad(charge === 'true' ? 'BR-37' : 'BR-32', `A document ${what} has no VAT category`);
    if (!textOf(ac, 'ram:Reason') && !textOf(ac, 'ram:ReasonCode')) bad(charge === 'true' ? 'BR-38' : 'BR-33', `A document ${what} has no reason`);
    if (Number.isNaN(amount) || !category) continue;
    if (charge === 'true') chargeTotal += amount;
    else allowanceTotal += amount;
    const k = key(category, rate);
    if (!lineSums.has(k)) bad('BR-CO-18', `A document ${what} is in a VAT category no line is in`);
    lineSums.set(k, (lineSums.get(k) ?? 0) + (charge === 'true' ? amount : -amount));
  }

  // ── Totals ──
  const sum = one(settlement, 'ram:SpecifiedTradeSettlementHeaderMonetarySummation');
  const total = (name: string, rule: string, what: string, optional = false): number => {
    const v = sum && textOf(sum, name);
    if (v === undefined) {
      if (!optional) bad(rule, `${what} is missing`);
      return optional ? 0 : NaN;
    }
    return cents(v);
  };
  const tLines = total('ram:LineTotalAmount', 'BR-12', 'The sum of the line net amounts');
  const tCharges = total('ram:ChargeTotalAmount', '', '', true);
  const tAllowances = total('ram:AllowanceTotalAmount', '', '', true);
  const tBasis = total('ram:TaxBasisTotalAmount', 'BR-13', 'The total without VAT');
  const tTax = total('ram:TaxTotalAmount', '', '', true);
  const tGrand = total('ram:GrandTotalAmount', 'BR-14', 'The total with VAT');
  const tPrepaid = total('ram:TotalPrepaidAmount', '', '', true);
  const tRounding = total('ram:RoundingAmount', '', '', true);
  const tDue = total('ram:DuePayableAmount', 'BR-15', 'The amount due');
  const taxTotalEl = sum && one(sum, 'ram:TaxTotalAmount');
  if (taxTotalEl && taxTotalEl.attrs.currencyID !== currency) bad('BR-53', 'The VAT total does not name the invoice currency');
  if (tLines !== lineTotal) bad('BR-CO-10', 'The sum of the line net amounts is not the sum of the lines');
  if (tAllowances !== allowanceTotal) bad('BR-CO-11', 'The sum of allowances is not the sum of the document’s allowances');
  if (tCharges !== chargeTotal) bad('BR-CO-12', 'The sum of charges is not the sum of the document’s charges');
  if (tBasis !== tLines - tAllowances + tCharges) bad('BR-CO-13', 'The total without VAT is not the lines less allowances plus charges');
  if (tGrand !== tBasis + tTax) bad('BR-CO-15', 'The total with VAT is not the total without VAT plus the VAT');
  if (tDue !== tGrand - tPrepaid + tRounding) bad('BR-CO-16', 'The amount due is not the total less what is already paid');

  // ── The VAT breakdown ──
  const breakdown = all(settlement, 'ram:ApplicableTradeTax');
  if (!breakdown.length) bad('BR-CO-18', 'There is no VAT breakdown');
  let taxSum = 0;
  const seen = new Set<string>();
  const categories = new Set<string>();
  for (const row of breakdown) {
    const category = need(row, 'ram:CategoryCode', 'BR-47', 'A VAT breakdown row’s category') ?? '';
    const rateText = textOf(row, 'ram:RateApplicablePercent');
    if (rateText === undefined) bad('BR-48', `The VAT breakdown row ${category} has no rate`);
    const rate = rateText ?? '0';
    const base = cents(need(row, 'ram:BasisAmount', 'BR-45', `The VAT breakdown row ${category}: the taxable amount`));
    const tax = cents(need(row, 'ram:CalculatedAmount', 'BR-46', `The VAT breakdown row ${category}: the tax amount`));
    if (textOf(row, 'ram:TypeCode') !== 'VAT') bad('code-list', 'A VAT breakdown row’s tax type is not VAT');
    const k = key(category, rate);
    if (seen.has(k)) bad('BR-CO-18', `Two VAT breakdown rows are for ${category} at ${rate}%`);
    seen.add(k);
    categories.add(category);
    if (!Number.isNaN(tax)) taxSum += tax;
    // BR-S-08 and its like: the taxable amount is the lines, less allowances, plus charges, of that category and rate.
    if (!lineSums.has(k)) bad(`BR-${category}-08`, `The VAT breakdown has ${category} at ${rate}%, and no line does`);
    else if (lineSums.get(k) !== base) bad(`BR-${category}-08`, `The taxable amount of ${category} at ${rate}% is not the sum of its lines`);
    // BR-CO-17: tax is the taxable amount times the rate, rounded to the cent.
    if (!Number.isNaN(base) && !Number.isNaN(tax) && Math.abs((base * Number(rate)) / 100 - tax) > 0.5 + 1e-6) bad('BR-CO-17', `The tax of ${category} at ${rate}% is not its taxable amount times the rate`);
    if (category !== 'S' && tax !== 0) bad(`BR-${category}-09`, `Category ${category} must have no tax`);
    const reason = textOf(row, 'ram:ExemptionReason') || textOf(row, 'ram:ExemptionReasonCode');
    if ((category === 'S' || category === 'Z') && reason) bad(`BR-${category}-10`, `Category ${category} must not give an exemption reason`);
    if (category !== 'S' && category !== 'Z' && category && !reason) bad(`BR-${category}-10`, `Category ${category} must give an exemption reason`);
  }
  for (const k of lineSums.keys()) if (!seen.has(k)) bad('BR-CO-18', `The lines in ${k.replace('|', ' at ')}% have no VAT breakdown row`);
  if (tTax !== taxSum) bad('BR-CO-14', 'The VAT total is not the sum of the VAT breakdown');

  // ── What each category needs of the parties ──
  for (const category of categories) {
    if (category === 'O') {
      if (sellerVat || buyerVat) bad('BR-O-02', 'A document outside the scope of VAT must not carry VAT numbers');
      if (categories.size > 1) bad('BR-O-11', 'A document outside the scope of VAT must have no other VAT category');
    } else if (!sellerVat && !sellerTax) bad(`BR-${category}-02`, `Category ${category} needs the seller’s VAT number`);
    if ((category === 'AE' || category === 'K') && !buyerVat) bad(`BR-${category}-02`, `Category ${category} needs the buyer’s VAT number`);
    if (category === 'K' && !one(trade, 'ram:ApplicableHeaderTradeDelivery/ram:ActualDeliverySupplyChainEvent')) bad('BR-IC-11', 'Goods to another EU country need a delivery date');
  }

  // ── Payment ──
  const terms = one(settlement, 'ram:SpecifiedTradePaymentTerms');
  if (tDue > 0 && !(terms && (textOf(terms, 'ram:Description') || one(terms, 'ram:DueDateDateTime')))) bad('BR-CO-25', 'There is something to pay and neither a due date nor payment terms');
  for (const means of all(settlement, 'ram:SpecifiedTradeSettlementPaymentMeans')) {
    const code = need(means, 'ram:TypeCode', 'BR-49', 'The payment means code');
    const account = one(means, 'ram:PayeePartyCreditorFinancialAccount');
    if ((code === '30' || code === '58') && !(account && (textOf(account, 'ram:IBANID') || textOf(account, 'ram:ProprietaryID')))) bad('BR-61', 'A credit transfer needs the account to pay into');
  }
  if (type === '381' && one(settlement, 'ram:InvoiceReferencedDocument') && !textOf(settlement, 'ram:InvoiceReferencedDocument/ram:IssuerAssignedID')) bad('BR-55', 'The invoice a credit note takes back has no number');
  return out;
}
