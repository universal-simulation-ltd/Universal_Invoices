import { businessDocToPdf, layoutBusinessDoc, type BusinessPdfResult } from '@unisim/doc';
import { toBusinessDoc } from './convert';
import type { InvoiceDoc } from './types';

/**
 * The PDF for one document. The preview and the download are this same call,
 * so what you see is what you send.
 */
export function renderPdf(doc: InvoiceDoc): BusinessPdfResult {
  return businessDocToPdf(toBusinessDoc(doc), { producer: 'Universal Invoices' });
}

/** Where everything on the page sits, for the preview's hit areas. */
export const layoutPdf = (doc: InvoiceDoc) => layoutBusinessDoc(toBusinessDoc(doc));
