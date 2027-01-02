// Typing money in. Amounts are stored as integer minor units; this is the
// other direction — "1 234,56", "1,234.56", "€50", "50" → cents.

import { currencyDecimals } from '@unisim/doc';
import type { CurrencyCode, Discount, InvoiceDoc, NumberStyle } from './types';

/** Minor units in one of a currency: 100, or 1 for the yen. No currency given is 100. */
export const minorPerUnit = (currency?: CurrencyCode): number => 10 ** currencyDecimals(currency);

/** The same number of pounds, euros or yen, in another currency's minor units: 1550 (£15.50) is ¥16. */
export function rescale(minor: number, from: CurrencyCode | undefined, to: CurrencyCode | undefined): number {
  const [a, b] = [minorPerUnit(from), minorPerUnit(to)];
  return a === b ? minor : Math.round((minor * b) / a);
}

/**
 * The catalogue has no currency of its own: its prices, a draft link's and an
 * imported PDF's are kept in hundredths, whatever they are in. On a document
 * in yen, or on screen for a company in yen, they are whole yen.
 */
export const fromHundredths = (hundredths: number, currency: CurrencyCode | undefined): number => rescale(hundredths, undefined, currency);
export const toHundredths = (minor: number, currency: CurrencyCode | undefined): number => rescale(minor, currency, undefined);

/** A discount from hundredths, a percentage as it is. */
export const discountFromHundredths = (d: Discount, currency: CurrencyCode | undefined): Discount => ('amount' in d ? { amount: fromHundredths(d.amount, currency) } : d);

/** Every amount a document holds, for a currency with other minor units: the symbol changes and the numbers stay (£15.00, ¥15). */
export function amountsIn(doc: InvoiceDoc, currency: CurrencyCode): Pick<InvoiceDoc, 'currency' | 'lines'> & Partial<InvoiceDoc> {
  const to = (minor: number) => rescale(minor, doc.currency, currency);
  const off = (d: Discount): Discount => ('amount' in d ? { amount: to(d.amount) } : d);
  return {
    currency,
    lines: doc.lines.map((l) => ({ ...l, unitPrice: to(l.unitPrice), ...(l.discount ? { discount: off(l.discount) } : {}) })),
    ...(doc.discount ? { discount: off(doc.discount) } : {}),
    ...(doc.payments ? { payments: doc.payments.map((p) => ({ ...p, amount: to(p.amount) })) } : {}),
    ...(doc.imported?.statedTotal !== undefined ? { imported: { ...doc.imported, statedTotal: to(doc.imported.statedTotal) } } : {}),
  };
}

/**
 * Parse what someone typed. The style decides which of ',' and '.' is the
 * decimal point when only one of them appears ("1,234" is 1234 in English and
 * 1.234 in French); when both appear, the LAST one is the decimal point,
 * whatever the style — nobody writes "1.234,56" meaning anything else.
 * Yen have no decimals, so "1,500" and "1.500" are both fifteen hundred there.
 * Returns null for anything that is not a number.
 */
export function parseMoney(input: string, style: NumberStyle, currency?: CurrencyCode): number | null {
  const unit = minorPerUnit(currency);
  const cleaned = input.replace(/[\s\u00a0\u202f€£$₹¥￥]|INR|JPY|Rs\.?/gi, '');
  if (!cleaned) return null;
  if (!/^-?[\d.,]+$/.test(cleaned)) return null;
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  let decimal: ',' | '.' | null;
  if (lastComma >= 0 && lastDot >= 0) decimal = lastComma > lastDot ? ',' : '.';
  else if (lastComma >= 0) decimal = (style === 'fr' && unit > 1) || cleaned.length - lastComma - 1 !== 3 ? ',' : null;
  else if (lastDot >= 0) decimal = (style === 'en' && unit > 1) || cleaned.length - lastDot - 1 !== 3 ? '.' : null;
  else decimal = null;
  const group = decimal === ',' ? '.' : decimal === '.' ? ',' : /[.,]/;
  const normal = cleaned.split(group).join('').replace(',', '.');
  const value = Number(normal);
  if (!Number.isFinite(value)) return null;
  return Math.round(value * unit);
}

/** Minor units → what goes back in the input box: "1234.5" → "1 234,50". */
export function moneyInputValue(minor: number | undefined, style: NumberStyle, currency?: CurrencyCode): string {
  if (minor === undefined) return '';
  if (minorPerUnit(currency) === 1) return String(minor);
  const negative = minor < 0;
  const abs = Math.abs(minor);
  const whole = String(Math.floor(abs / 100));
  const cents = String(abs % 100).padStart(2, '0');
  const text = cents === '00' ? whole : `${whole}${style === 'fr' ? ',' : '.'}${cents}`;
  return negative ? `-${text}` : text;
}

/** A quantity or a rate: "2,5" or "2.5" → 2.5. */
export function parseDecimal(input: string): number | null {
  const cleaned = input.replace(/[\s\u00a0%]/g, '').replace(',', '.');
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** A discount as typed: "10%" (or "10 %") is a percentage, anything else an amount. Null when it is neither. */
export function parseDiscount(input: string, style: NumberStyle, currency?: CurrencyCode): Discount | null {
  const t = input.trim();
  if (t.endsWith('%')) {
    const percent = parseDecimal(t.slice(0, -1));
    return percent === null || percent < 0 || percent > 100 ? null : { percent };
  }
  const amount = parseMoney(t, style, currency);
  return amount === null || amount < 0 ? null : { amount };
}

/** A discount back into its box: "10%" or "1234,50". */
export function discountInputValue(discount: Discount | undefined, style: NumberStyle, currency?: CurrencyCode): string {
  if (!discount) return '';
  if ('percent' in discount) return `${style === 'fr' ? String(discount.percent).replace('.', ',') : discount.percent}%`;
  return moneyInputValue(discount.amount, style, currency);
}
