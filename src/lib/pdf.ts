import { BUSINESS_LABELS, businessDocToPdf, layoutBusinessDoc, type BusinessPdfResult } from '@unisim/doc';
import { toBusinessDoc } from './convert';
import type { InvoiceDoc } from './types';

// @unisim/doc has no credit note of its own. One is laid out exactly as an
// invoice, so it is drawn as one with these words in place of the invoice's:
// the title, "Credits invoice:" where the client's reference goes, and the
// total. Drop this, and `asCreditNote`, once the package has the kind.
const CREDIT_WORDS = {
  en: { title: 'Credit note', yourRef: 'Credits invoice:', totalDue: 'Total credited' },
  fr: { title: 'Avoir', yourRef: 'Avoir sur facture :', totalDue: 'Total à votre crédit' },
} as const;

/** Runs a (synchronous) drawing with the credit note's words, and always puts the invoice's back. */
function asCreditNote<T>(doc: InvoiceDoc, draw: () => T): T {
  if (doc.kind !== 'credit-note') return draw();
  const words = CREDIT_WORDS[doc.language];
  const own = BUSINESS_LABELS[doc.language];
  BUSINESS_LABELS[doc.language] = { ...own, yourRef: words.yourRef, totalDue: words.totalDue, kind: { ...own.kind, invoice: words.title } };
  try {
    return draw();
  } finally {
    BUSINESS_LABELS[doc.language] = own;
  }
}

/**
 * The PDF for one document. The preview and the download are this same call,
 * so what you see is what you send.
 */
export function renderPdf(doc: InvoiceDoc): BusinessPdfResult {
  return asCreditNote(doc, () => businessDocToPdf(toBusinessDoc(doc), { producer: 'Universal Invoices' }));
}

/** Where everything on the page sits, for the preview's hit areas. */
export const layoutPdf = (doc: InvoiceDoc) => asCreditNote(doc, () => layoutBusinessDoc(toBusinessDoc(doc)));
