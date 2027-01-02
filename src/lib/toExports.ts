// "Send to Universal Exports": the document is left in this browser's
// localStorage and /exports/app opens and takes it, once. Nothing goes to a
// server. The two apps share storage only on the suite's own address, so the
// action shows only there. The contract is Universal Exports' lib/invoicesHandoff.ts.

import { clientPlace } from './business';
import { minorPerUnit } from './money';
import type { Client, InvoiceDoc } from './types';

export const HANDOFF_KEY = 'universal:handoff:invoices-to-exports';
export const EXPORTS_PATH = '/exports/app';

/** Universal Exports is beside this app only on the suite's address, has no credit note, and reads every amount as hundredths, so no yen. */
export const canSendToExports = (doc: Pick<InvoiceDoc, 'kind' | 'example' | 'currency'>, host: string) => host === 'opensource.unisim.co.uk' && doc.kind !== 'credit-note' && minorPerUnit(doc.currency) === 100;

/** Exports takes no line below zero. */
export const hasNegativeLine = (doc: Pick<InvoiceDoc, 'lines'>) => doc.lines.some((l) => l.quantity < 0 || l.unitPrice < 0);

/**
 * The document as Exports reads it: named field by field, so nothing it has no
 * use for goes. Not the bank details, legal footer, logo, pictures, imported or
 * signed files, earlier versions or project steps.
 */
export function forExports(doc: InvoiceDoc, client?: Client) {
  const { issuer } = doc;
  const country = client?.country || clientPlace(doc.client);
  const contact = doc.client.contact;
  const email = contact?.email || client?.email;
  return {
    kind: doc.kind,
    number: doc.number,
    date: doc.date,
    currency: doc.currency,
    taxMode: doc.taxMode,
    notes: doc.notes,
    paymentTerms: doc.paymentTerms,
    ...(doc.discount ? { discount: doc.discount } : {}),
    lines: doc.lines.map((l) => ({
      code: l.code,
      description: l.description,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      ...(l.taxRate !== undefined ? { taxRate: l.taxRate } : {}),
      ...(l.discount ? { discount: l.discount } : {}),
    })),
    client: {
      name: doc.client.name,
      address: doc.client.address,
      ...(doc.client.vatNumber ? { vatNumber: doc.client.vatNumber } : {}),
      ...(country ? { country } : {}),
      ...(contact?.name || email ? { contact: { name: contact?.name ?? '', ...(email ? { email } : {}) } } : {}),
    },
    issuer: {
      name: issuer.name,
      ...(issuer.shortName ? { shortName: issuer.shortName } : {}),
      address: issuer.address,
      ...(issuer.country ? { country: issuer.country } : {}),
      ...(issuer.registeredCountry ? { registeredCountry: issuer.registeredCountry } : {}),
      contact: issuer.contact,
      legalIds: { registration: issuer.legalIds?.registration, vat: issuer.legalIds?.vat, eori: issuer.legalIds?.eori },
    },
  };
}

/** Leaves the document for Exports. False when this browser will not store it. */
export function leaveForExports(doc: InvoiceDoc, client: Client | undefined, accountId: string | null, storage: Pick<Storage, 'setItem'> = localStorage, now = Date.now()): boolean {
  try {
    storage.setItem(HANDOFF_KEY, JSON.stringify({ v: 1, sentAt: now, accountId, document: forExports(doc, client) }));
    return true;
  } catch {
    return false;
  }
}
