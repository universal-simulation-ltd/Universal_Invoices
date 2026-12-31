import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFRawStream, StandardFonts, decodePDFRawStream } from 'pdf-lib';
import { decryptPdf, encryptPdf } from './pdfEncrypt';
import { WrongPasswordError } from './pdfEncryptSniff';
import { rebuildRedacted } from './pdfRedacted';
import { compareTexts, passwordProblem, sniff } from '../paperTools';
import { copyName, paperFileName, papersOf, sizeText, type Paper } from '../paperStore';

// The smallest JPEG there is: one grey pixel.
const JPEG = Uint8Array.from(
  atob('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='),
  (c) => c.charCodeAt(0),
);

async function twoPages(first: string, second: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const words of [first, second]) pdf.addPage([300, 200]).drawText(words, { x: 20, y: 100, size: 14, font });
  pdf.setTitle(`${first} and ${second}`);
  return pdf.save();
}

/** Everything a reader could dig out of the file: each stream unpacked, plus the file as it stands. */
async function everything(bytes: Uint8Array): Promise<string> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  let out = new TextDecoder('latin1').decode(bytes);
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    try {
      out += '\n' + new TextDecoder('latin1').decode(decodePDFRawStream(obj).decode());
    } catch {
      /* a picture: nothing to read */
    }
  }
  return out;
}

const hex = (s: string) => [...s].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('').toUpperCase();
const holds = (all: string, word: string) => all.includes(word) || all.toUpperCase().includes(hex(word));

describe('lock', () => {
  it('opens with its password and no other', async () => {
    const plain = await twoPages('PRICELIST', 'TERMS');
    const { bytes } = await encryptPdf(plain, 'correct horse');
    expect(sniff(bytes)).toBe('locked');
    expect(holds(new TextDecoder('latin1').decode(bytes), 'PRICELIST')).toBe(false);
    await expect(decryptPdf(bytes, 'wrong horse')).rejects.toBeInstanceOf(WrongPasswordError);
    const back = await decryptPdf(bytes, 'correct horse');
    expect(holds(await everything(back), 'PRICELIST')).toBe(true);
  });

  it('says what is wrong with a password', () => {
    expect(passwordProblem('abc', 'abc')).toBe('short');
    expect(passwordProblem('пароль1', 'пароль1')).toBe('letters');
    expect(passwordProblem('abcdef', 'abcdeg')).toBe('differ');
    expect(passwordProblem('abcdef', 'abcdef')).toBeNull();
  });
});

describe('black out', () => {
  it('leaves none of a blacked-out page, and all of the others', async () => {
    const plain = await twoPages('SALARY', 'AGENDA');
    expect(holds(await everything(plain), 'SALARY')).toBe(true);
    const out = await rebuildRedacted(plain, new Set([0]), async () => ({ jpeg: JPEG, width: 300, height: 200 }));
    const bytes = await out.save();
    const all = await everything(bytes);
    expect(holds(all, 'SALARY')).toBe(false);
    expect(holds(all, 'AGENDA')).toBe(true);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
  });
});

describe('compare', () => {
  it('finds what changed', () => {
    const got = compareTexts(['Payment is due in 30 days from the invoice date.'], ['Payment is due in 14 days from the invoice date.']);
    expect(got.result).toBe('changes');
    if (got.result === 'changes') expect([got.added, got.removed]).toEqual([1, 1]);
  });
  it('says when they are the same, and when one has no words', () => {
    expect(compareTexts(['Same words here.'], ['Same words here.']).result).toBe('same');
    expect(compareTexts([''], ['Words'])).toEqual({ result: 'no-text', which: 'a' });
  });
});

describe('papers', () => {
  const paper = (id: string, doc: string, at: number): Paper => ({ id, doc, name: id, kind: 'file', locked: false, pages: 1, size: 1, at });
  it('are those of the job\'s documents, oldest first', () => {
    const all = [paper('b', 'd2', 2), paper('x', 'other', 1), paper('a', 'd1', 1)];
    expect(papersOf(all, [{ id: 'd1' }, { id: 'd2' }]).map((p) => p.id)).toEqual(['a', 'b']);
  });
  it('are named for a file', () => {
    expect(paperFileName('Lease: 2027')).toBe('Lease 2027.pdf');
    expect(paperFileName('scan.PDF')).toBe('scan.PDF');
    expect(copyName('Lease.pdf', 'locked')).toBe('Lease (locked).pdf');
    expect(copyName('Lease', 'locked')).toBe('Lease (locked)');
    expect(sizeText(2_500_000)).toBe('2.4 MB');
    expect(sizeText(300)).toBe('1 KB');
  });
});
