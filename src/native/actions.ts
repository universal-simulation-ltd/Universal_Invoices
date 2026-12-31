// actions.ts: what the phone's buttons do to the store, apart from the screens.

import { saveBlob } from '@unisim/media/save';
import { pdfFileName } from '../lib/convert';
import { renderPdf } from '../lib/pdf';
import type { Company, InvoiceDoc } from '../lib/types';
import { ownCompanies, useAppStore } from '../stores/appStore';
import { signedBlob } from './signing';

/** The PDF to the phone's share sheet (a download in a browser). A draft becomes Sent. */
export function sendDocument(doc: InvoiceDoc) {
  // A signed copy that is still of this document is what goes.
  saveBlob(signedBlob(doc) ?? renderPdf(doc).blob, doc.signed && signedBlob(doc) ? doc.signed.file.name : pdfFileName(doc));
  if (doc.status === 'draft') useAppStore.getState().updateDocument({ ...doc, status: 'sent' });
}

/** Whether "+" can make a document straight away, or must ask for the business first. */
export const hasBusiness = (companies: Company[]) => ownCompanies(companies).length > 0;
