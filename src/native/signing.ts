// signing.ts: a signature taken on the phone's glass, put on the document.
//
// The PDF already prints a box for it ("Acceptance signature:" on a quote,
// "Received by:" on a delivery note). The layout says where that box is, so
// the drawn signature lands in it. The same spot is written into the PDF sent
// to a client to sign (signRequest.ts): Universal Signatures reads it and puts
// their signature there.
//
// pdf-lib is loaded only when something is signed.

import { BUSINESS_PAGE, businessSections } from '@unisim/doc';
import { pdfFingerprint } from '../lib/convert';
import { layoutPdf, renderPdf } from '../lib/pdf';
import type { InvoiceDoc } from '../lib/types';

/** Where a signature goes: fractions of the page, top-left origin, the CENTRE of the signature. */
export interface Spot {
  /** 0-based. */
  page: number;
  xPct: number;
  yPct: number;
  /** The signature's width as a percentage of the page's (5 to 60, as Universal Signatures accepts). */
  widthPct: number;
}

/** A page with no box (an invoice): bottom right, where Universal Signatures puts one by default. */
const FALLBACK: Omit<Spot, 'page'> = { xPct: 0.75, yPct: 0.88, widthPct: 25 };

/** Signing means the box is printed. */
export const signable = (doc: InvoiceDoc): InvoiceDoc => (doc.signature ? doc : { ...doc, signature: true });

/** The kinds a signature belongs on: an offer is accepted, a delivery is received. An invoice is paid, not signed. */
export const canBeSigned = (doc: InvoiceDoc) => doc.kind !== 'invoice' && doc.kind !== 'credit-note';

/**
 * The room the page leaves for a signature, in points from the top left: the
 * layout gives the box as its label and, lower down, the rule to sign on.
 */
function roomOn(doc: InvoiceDoc): { page: number; pages: number; x: number; top: number; width: number; height: number } | null {
  const pages = layoutPdf(signable(doc));
  const parts = businessSections(pages).filter((b) => b.section === 'signature');
  if (!parts.length) return null;
  const page = Math.max(...parts.map((b) => b.page));
  const here = parts.filter((b) => b.page === page);
  const rule = here.reduce((a, b) => (b.top > a.top ? b : a));
  const label = here.reduce((a, b) => (b.top < a.top ? b : a));
  const top = label === rule ? rule.top - 48 : label.top + label.height + 2;
  const height = Math.max(18, rule.top - 2 - top);
  const width = Math.min(rule.width * 0.7, 190);
  return { page, pages: pages.length, x: rule.x + (rule.width - width) / 2, top, width, height };
}

export function signatureSpot(doc: InvoiceDoc): Spot {
  const room = roomOn(doc);
  if (!room) return { page: Math.max(0, layoutPdf(signable(doc)).length - 1), ...FALLBACK };
  return {
    page: room.page,
    xPct: (room.x + room.width / 2) / BUSINESS_PAGE.width,
    yPct: (room.top + room.height / 2) / BUSINESS_PAGE.height,
    widthPct: Math.min(60, Math.max(5, (room.width / BUSINESS_PAGE.width) * 100)),
  };
}

/** The size a signature may take, in points. */
function roomAt(doc: InvoiceDoc): { width: number; height: number } {
  const room = roomOn(doc);
  return room ? { width: room.width, height: room.height } : { width: 150, height: 50 };
}

export function dataUrlBytes(dataUrl: string): Uint8Array {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesDataUrl(bytes: Uint8Array, type = 'application/pdf'): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${type};base64,${btoa(bin)}`;
}

/** Only what the PDF's built-in font can print; anything else is dropped from the caption. */
const latin = (text: string) => [...text].filter((ch) => ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) <= 255).join('');

/**
 * The document's PDF with the drawn signature in its box, and under it who
 * signed and when. Returns the bytes.
 */
export async function stampSignature(doc: InvoiceDoc, png: string, caption: string): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const printed = signable(doc);
  const pdf = await PDFDocument.load(await renderPdf(printed).blob.arrayBuffer());
  const spot = signatureSpot(printed);
  const page = pdf.getPage(Math.min(spot.page, pdf.getPageCount() - 1));
  const { width: pw, height: ph } = page.getSize();
  const image = await pdf.embedPng(dataUrlBytes(png));
  const room = roomAt(printed);
  const scale = Math.min(room.width / image.width, room.height / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  const cx = spot.xPct * pw;
  const cy = ph - spot.yPct * ph;
  page.drawImage(image, { x: cx - w / 2, y: cy - h / 2, width: w, height: h });
  const words = latin(caption).trim();
  if (words) {
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const size = 6.5;
    const tw = font.widthOfTextAtSize(words, size);
    page.drawText(words, { x: cx - tw / 2, y: cy - room.height / 2 - 11, size, font, color: rgb(0.36, 0.39, 0.47) });
  }
  return pdf.save();
}

const SIGN_FIELD_KEY = 'UnisimSignField';
const SIGN_FIELDS_KEY = 'UnisimSignFields';

/**
 * The document's PDF saying where its signer signs, the way Universal
 * Signatures reads it (its src/lib/pdf.ts: the same two keys in the PDF's
 * Info, a top-left origin and the signature's centre).
 */
export async function pdfToBeSigned(doc: InvoiceDoc): Promise<Uint8Array> {
  const { PDFDocument, PDFName, PDFString } = await import('pdf-lib');
  const printed = signable(doc);
  const pdf = await PDFDocument.load(await renderPdf(printed).blob.arrayBuffer());
  const spot = signatureSpot(printed);
  const field = { page: spot.page, xPct: spot.xPct, yPct: spot.yPct, widthPct: spot.widthPct };
  // pdf-lib keeps the Info dictionary private; this is how Signatures reaches it too.
  const info = (pdf as unknown as { getInfoDict(): { set(key: unknown, value: unknown): void } }).getInfoDict();
  info.set(PDFName.of(SIGN_FIELD_KEY), PDFString.of(JSON.stringify(field)));
  info.set(PDFName.of(SIGN_FIELDS_KEY), PDFString.of(JSON.stringify([field])));
  return pdf.save();
}

/** The document once signed: the signed copy kept with it, the box printed, and the offer accepted. */
export function withSignedCopy(doc: InvoiceDoc, bytes: Uint8Array, name: string, extra: { by?: string; verifyUrl?: string } = {}, now = Date.now()): InvoiceDoc {
  const printed = signable(doc);
  return {
    ...printed,
    status: doc.status === 'paid' || doc.status === 'cancelled' ? doc.status : 'accepted',
    signed: { file: { name, type: 'application/pdf', size: bytes.byteLength, dataUrl: bytesDataUrl(bytes) }, fingerprint: pdfFingerprint(printed), at: now, ...extra },
  };
}

/** The signed copy, while it is still of this document as it stands. */
export function signedBlob(doc: InvoiceDoc): Blob | undefined {
  if (!doc.signed || doc.signed.fingerprint !== pdfFingerprint(doc)) return undefined;
  return new Blob([dataUrlBytes(doc.signed.file.dataUrl) as BlobPart], { type: 'application/pdf' });
}
