// What a paper can have done to it, each one Universal PDF's engine
// (./pdfkit): compared with another, blacked out, locked with a password.
// The heavy parts (pdf.js, pdf-lib) load when first asked for.

import { openPdf, readPdfText } from '../lib/pdfText';
import { diffWords, toHunks, tokenize, type TextHunk } from './pdfkit/compare';
import type { PagePicture } from './pdfkit/pdfRedacted';

/** A box on a page, as parts of its width and height from the top left. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export async function pageCount(bytes: Uint8Array): Promise<number> {
  const { PDFDocument } = await import('pdf-lib');
  return (await PDFDocument.load(bytes, { updateMetadata: false })).getPageCount();
}

/** Is it a PDF at all, and one a password opens? */
export function sniff(bytes: Uint8Array): 'pdf' | 'locked' | 'not-pdf' {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  if (!head.includes('%PDF-')) return 'not-pdf';
  // The trailer names /Encrypt; a locked file is small enough to look through.
  const tail = new TextDecoder('latin1').decode(bytes.subarray(Math.max(0, bytes.length - 4096)));
  return /\/Encrypt\b/.test(tail) || /\/Encrypt\b/.test(head) ? 'locked' : 'pdf';
}

/** Each page's words as one string, in reading order as the file gives them. */
export async function pageTexts(bytes: Uint8Array): Promise<string[]> {
  const pages = await readPdfText(bytes.slice().buffer);
  return pages.map((p) => {
    let out = '';
    let lastY: number | null = null;
    for (const item of p.items) {
      if (lastY !== null && Math.abs(item.y - lastY) > 2) out += '\n';
      else if (out) out += ' ';
      out += item.str;
      lastY = item.y;
    }
    return out;
  });
}

export type Comparison =
  | { result: 'changes'; hunks: TextHunk[]; added: number; removed: number }
  | { result: 'same' }
  /** One of them has no words to read: a scan, a photo. */
  | { result: 'no-text'; which: 'a' | 'b' | 'both' }
  /** Nothing in common worth lining up. */
  | { result: 'unrelated' };

export function compareTexts(a: string[], b: string[]): Comparison {
  const wa = tokenize(a);
  const wb = tokenize(b);
  if (!wa.length || !wb.length) return { result: 'no-text', which: !wa.length && !wb.length ? 'both' : !wa.length ? 'a' : 'b' };
  const runs = diffWords(wa, wb);
  if (!runs) return { result: 'unrelated' };
  const { hunks } = toHunks(runs);
  if (!hunks.length) return { result: 'same' };
  let added = 0;
  let removed = 0;
  for (const r of runs) {
    if (r.kind === 'insert') added += r.items.length;
    else if (r.kind === 'delete') removed += r.items.length;
  }
  return { result: 'changes', hunks, added, removed };
}

export async function compare(a: Uint8Array, b: Uint8Array): Promise<Comparison> {
  return compareTexts(await pageTexts(a), await pageTexts(b));
}

type OpenPdf = Awaited<ReturnType<typeof openPdf>>;

/** One page drawn to a canvas `width` CSS pixels wide (sharper on a dense screen). */
export async function drawPage(pdf: OpenPdf, index: number, width: number, canvas = document.createElement('canvas')): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(index + 1);
  const base = page.getViewport({ scale: 1 });
  const density = Math.min(3, window.devicePixelRatio || 1);
  const viewport = page.getViewport({ scale: (width / base.width) * density });
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  canvas.style.aspectRatio = `${base.width} / ${base.height}`;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas;
}

// A blacked-out page leaves as a picture. 150 to the inch reads well and keeps
// a page to a few hundred KB; the longest edge is capped for a huge page.
const PICTURE_SCALE = 150 / 72;
const PICTURE_MAX_EDGE = 2600;

/**
 * The paper with every boxed page turned into a picture that has the boxes
 * painted in: the words under them are not in the file any more, and nor is
 * anything else that page carried (Universal PDF's rebuildRedacted).
 */
export async function blackOut(bytes: Uint8Array, boxes: ReadonlyMap<number, Box[]>): Promise<Uint8Array> {
  const pages = new Set([...boxes].filter(([, list]) => list.length).map(([i]) => i));
  if (!pages.size) return bytes;
  const { rebuildRedacted } = await import('./pdfkit/pdfRedacted');
  const pdf = await openPdf(bytes);
  try {
    const picture = async (index: number): Promise<PagePicture> => {
      const page = await pdf.getPage(index + 1);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(PICTURE_SCALE, PICTURE_MAX_EDGE / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      ctx.fillStyle = '#000';
      for (const b of boxes.get(index) ?? []) {
        ctx.fillRect(Math.floor(b.x * canvas.width), Math.floor(b.y * canvas.height), Math.ceil(b.w * canvas.width), Math.ceil(b.h * canvas.height));
      }
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
      if (!blob) throw new Error('picture');
      return { jpeg: new Uint8Array(await blob.arrayBuffer()), width: base.width, height: base.height };
    };
    const out = await rebuildRedacted(bytes, pages, picture);
    return await out.save();
  } finally {
    void pdf.destroy();
  }
}

export const MIN_PASSWORD = 6;

/** What is wrong with a password, if anything. PDF readers agree only on Latin letters, digits and signs. */
export function passwordProblem(password: string, again: string): 'short' | 'letters' | 'differ' | null {
  if (password.length < MIN_PASSWORD) return 'short';
  if ([...password].some((ch) => ch.codePointAt(0)! > 0xff)) return 'letters';
  if (password !== again) return 'differ';
  return null;
}

/** A copy no reader opens without the password (AES-256, Universal PDF's encryptPdf). */
export async function lock(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  const { encryptPdf } = await import('./pdfkit/pdfEncrypt');
  return (await encryptPdf(bytes, password)).bytes;
}
