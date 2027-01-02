// "Import PDF" (James, 2026-11-03: "have an import document e.g. one in my
// downloads"): a quote, estimate, invoice… made somewhere else, read back into
// a document you can edit. Pure — it works on the positioned text pdf.js
// gives (pdfText.ts), so the tests run it in Node on PDFs this app made.
//
// Tuned to the layout this app prints (the Sellsy one — sender top left, the
// title, date and client top right, a lines table, totals, then label/value
// rows), which is also what the PDFs it replaces look like; anything it can't
// find is left empty for you to fill in, never guessed.

import { BUSINESS_LABELS } from '@unisim/doc';
import { SENDER_NUMBER_LINE } from './legal';
import { parseDecimal, parseMoney } from './money';
import type { BusinessDocKind, BusinessDocLanguage, CurrencyCode, Discount, NumberStyle } from './types';

/** One run of text, as pdf.js gives it. `y` is from the TOP of the page, in points. */
export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface PdfTextPage {
  width: number;
  height: number;
  items: PdfTextItem[];
}

export interface ReadLine {
  code: string;
  description: string;
  quantity: number;
  unit: string;
  /** The catalogue price. Hundredths, like every amount read here, whatever the currency (lib/money.ts). */
  unitPrice: number;
  /** A struck-through price above the charged one: the difference, per unit. */
  discount?: Discount;
}

/** What was found. Anything missing is undefined or empty. */
export interface ReadDocument {
  kind?: BusinessDocKind;
  number?: string;
  date?: string;
  validUntil?: string;
  dueDate?: string;
  subject: string;
  /** "Your ref.": the client's own reference, usually their PO (2026-12-21). */
  reference?: string;
  /** "For:", who it is for when not the client. */
  endUser?: string;
  /** The lines under "Deliver to:". */
  deliverTo?: string[];
  issuer: { name: string; address: string[]; contact: { name: string; phone: string; email: string }; bank: string[]; footer: string[] };
  client: { name: string; address: string[]; reference: string; contact?: { name: string; role: string; email: string }; vatNumber?: string };
  lines: ReadLine[];
  notes: string;
  paymentTerms: string;
  language: BusinessDocLanguage;
  numberStyle: NumberStyle;
  currency?: CurrencyCode;
  /** "Discount 10%" / "Remise" with the totals. */
  discount?: Discount;
  /** The VAT rate printed with the totals, if any. */
  taxRate?: number;
  /** The total the PDF states — to check the lines against. Hundredths, in every currency. */
  statedTotal?: number;
}

// --- Rows and segments ------------------------------------------------------

/** Runs on one baseline, close enough to read as one phrase. */
interface Seg {
  text: string;
  x: number;
  x2: number;
  y: number;
  h: number;
}
interface Row {
  page: number;
  y: number;
  h: number;
  segs: Seg[];
}

/**
 * `gap` is how wide a space (in letter heights) still joins two runs into one
 * phrase. 1.5 suits our own PDFs' generous columns; a dense printed form (a
 * PO) needs less, or a quantity and the code beside it read as one.
 */
function rowsOf(pages: PdfTextPage[], gap = 1.5): Row[] {
  const out: Row[] = [];
  pages.forEach((page, p) => {
    const items = page.items.filter((i) => i.str.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
    const rows: { y: number; items: PdfTextItem[] }[] = [];
    for (const it of items) {
      const row = rows.find((r) => Math.abs(r.y - it.y) <= Math.max(2, it.height * 0.3));
      if (row) row.items.push(it);
      else rows.push({ y: it.y, items: [it] });
    }
    for (const r of rows.sort((a, b) => a.y - b.y)) {
      const segs: Seg[] = [];
      for (const it of r.items.sort((a, b) => a.x - b.x)) {
        const last = segs[segs.length - 1];
        const h = it.height || 10;
        // A gap of about two letters or less is the same phrase ("Air cargo" + bold "CIF");
        // wider is the next column.
        if (last && it.x - last.x2 < h * gap) {
          const glue = it.x - last.x2 > h * 0.15 && !/\s$/.test(last.text) && !/^\s/.test(it.str) ? ' ' : '';
          last.text += glue + it.str;
          last.x2 = Math.max(last.x2, it.x + it.width);
        } else segs.push({ text: it.str, x: it.x, x2: it.x + it.width, y: it.y, h });
      }
      for (const s of segs) s.text = s.text.replace(/\s+/g, ' ').trim();
      out.push({ page: p, y: r.y, h: Math.max(...segs.map((s) => s.h)), segs: segs.filter((s) => s.text) });
    }
  });
  return out.filter((r) => r.segs.length);
}

const rowText = (r: Row) => r.segs.map((s) => s.text).join(' ');

// --- Words ------------------------------------------------------------------

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A printed label without its colon, as a pattern that takes either apostrophe and any spacing. */
const label = (s: string) => esc(s.replace(/\s*:\s*$/, '')).replace(/[’']/g, "['’]").replace(/\s+/g, '\\s*');
const L = [BUSINESS_LABELS.en, BUSINESS_LABELS.fr];
const anyOf = (xs: string[]) => xs.map(label).join('|');

// Longest first, so "Facture pro forma" wins over "Facture" and "Devis estimatif" over "Devis".
const KIND_WORDS: [string, BusinessDocKind][] = (
  [
    ...L.flatMap((l) => (Object.entries(l.kind) as [BusinessDocKind, string][]).map(([k, w]) => [w, k] as [string, BusinessDocKind])),
    ['Quotation', 'quote'],
    ['Proforma invoice', 'proforma'],
    ['Pro forma', 'proforma'],
    ['Proforma', 'proforma'],
    ['Facture proforma', 'proforma'],
    ['Tax invoice', 'invoice'],
    ['Credit note', 'credit-note'],
    ['Facture d’avoir', 'credit-note'],
    ['Avoir', 'credit-note'],
    ['Packing list', 'delivery-note'],
    ['Delivery slip', 'delivery-note'],
  ] as [string, BusinessDocKind][]
).sort((a, b) => b[0].length - a[0].length);
const KIND_RE = new RegExp(`^(${KIND_WORDS.map(([w]) => label(w)).join('|')})\\b\\s*(?:n[o°º]\\.?|#|:)?\\s*([A-Za-z0-9][\\w\\-/.]*\\d[\\w\\-/.]*)?`, 'i');
const kindOf = (word: string) => KIND_WORDS.find(([w]) => new RegExp(`^${label(w)}$`, 'i').test(word))?.[1];

const RE = {
  date: new RegExp(`^(?:${anyOf(L.map((l) => l.date))}|issue date|invoice date|date d['’]émission)\\s*:?\\s*(.*)$`, 'i'),
  validUntil: new RegExp(`^(?:${anyOf(L.map((l) => l.validUntil))}|valid to|expiry date|expires|offer valid until|date de validité)\\s*:?\\s*(.*)$`, 'i'),
  dueDate: new RegExp(`^(?:${anyOf(L.map((l) => l.dueDate))}|payment due|date d['’]échéance)\\s*:?\\s*(.*)$`, 'i'),
  clientRef: new RegExp(`^(?:${anyOf(L.map((l) => l.clientRef))}|customer no\\.?|client ref\\.?|réf\\.? client)\\s*:?\\s*(.*)$`, 'i'),
  yourRef: new RegExp(`^(?:${anyOf(L.map((l) => l.yourRef))}|your ref(?:erence)?\\.?|po (?:no\\.?|number)|purchase order (?:no\\.?|number))\\s*:?\\s*(.*)$`, 'i'),
  subject: new RegExp(`^(?:${anyOf(L.map((l) => l.subject))})[\\s:]*(.*)$`, 'i'),
  contact: new RegExp(`^(?:${anyOf(L.map((l) => l.contact))}|contact)\\s*:\\s*(.*)$`, 'i'),
  phone: new RegExp(`^(?:${anyOf(L.map((l) => l.phone))}|tel\\.?|tél\\.?|téléphone|telephone)\\s*:\\s*(.*)$`, 'i'),
  email: new RegExp(`^(?:${anyOf(L.map((l) => l.email))}|e-?mail)\\s*:\\s*(.*)$`, 'i'),
  terms: new RegExp(`^(?:${anyOf(L.map((l) => l.paymentTerms))}|payment terms|conditions de règlement)\\s*:?\\s*(.*)$`, 'i'),
  bank: new RegExp(`^(?:${anyOf(L.map((l) => l.bank))}|bank details|coordonnées bancaires)\\s*:?\\s*(.*)$`, 'i'),
  notes: new RegExp(`^(?:${anyOf(L.map((l) => l.notes))}|remarques?)\\s*:?\\s*(.*)$`, 'i'),
  totalDue: new RegExp(`^(?:${anyOf(L.map((l) => l.totalDue))}|total ttc|amount due|balance due)\\s*:?$`, 'i'),
  total: /^(?:total|grand total)\s*:?$/i,
  totalNet: new RegExp(`^(?:${anyOf(L.map((l) => l.totalNet))}|sub-?total|total net)\\s*:?$`, 'i'),
  tax: /^(?:vat|tva|tax)\s*(\d+(?:[.,]\d+)?)\s*%/i,
  subtotal: new RegExp(`^(?:${anyOf(L.map((l) => l.subtotal))})\\s*:?$`, 'i'),
  discount: /^(?:discount|remise|rebate)\s*(?:(\d+(?:[.,]\d+)?)\s*%)?\s*:?$/i,
  signature: /signature/i,
};
/** A label that ends a block of free text, the lines table or the notes. */
const isLabel = (t: string) =>
  [RE.date, RE.validUntil, RE.dueDate, RE.terms, RE.bank, RE.notes, RE.subject, RE.totalDue, RE.total, RE.totalNet, RE.tax, RE.subtotal, RE.discount, RE.signature].some((r) => r.test(t));

// The lines table's columns, by their header words.
type Col = 'image' | 'code' | 'description' | 'qty' | 'unitPrice' | 'total' | 'tax';
const COLS: [Col, RegExp][] = [
  ['image', /^(image|photo|picture)$/i],
  ['qty', new RegExp(`^(${anyOf(L.map((l) => l.qty))}|qty|qte|quantity|quantité|quantite)\\.?$`, 'i')],
  ['unitPrice', new RegExp(`^(${anyOf(L.map((l) => l.unitPrice))}|price|prix|p\\.?\\s*u\\.?( ht)?|rate|tarif|unit cost)$`, 'i')],
  ['total', new RegExp(`^(${anyOf(L.map((l) => l.lineTotal))}|total|amount|montant( ht)?|total ht)$`, 'i')],
  ['tax', /^(vat|tva|tax)( ?%)?$/i],
  ['code', new RegExp(`^(${anyOf(L.map((l) => l.code))}|code|ref\\.?|réf\\.?|référence|reference|item|article|sku)$`, 'i')],
  ['description', /^(description|désignation|designation|libellé|details|détails)$/i],
];
const colOf = (t: string) => COLS.find(([, r]) => r.test(t.trim()))?.[0];

// --- Values -----------------------------------------------------------------

const MONTHS: Record<string, number> = {
  jan: 1, janv: 1, janvier: 1, january: 1, feb: 2, fév: 2, févr: 2, février: 2, february: 2, mar: 3, mars: 3, march: 3,
  apr: 4, avr: 4, avril: 4, april: 4, may: 5, mai: 5, jun: 6, juin: 6, june: 6, jul: 7, juil: 7, juillet: 7, july: 7,
  aug: 8, août: 8, august: 8, sep: 9, sept: 9, septembre: 9, september: 9, oct: 10, octobre: 10, october: 10,
  nov: 11, novembre: 11, november: 11, dec: 12, déc: 12, décembre: 12, december: 12,
};
const iso = (y: number, m: number, d: number) =>
  m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : undefined;

/** "27/09/2026", "27.09.26", "2026-09-27", "27 September 2026", "September 27, 2026" → ISO. Day first when it could be either. */
export function readDate(text: string): string | undefined {
  const t = text.trim().toLowerCase();
  let m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = t.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const [a, b] = [+m[1], +m[2]];
    return b > 12 ? iso(y, a, b) : iso(y, b, a);
  }
  m = t.match(/(\d{1,2})(?:er|st|nd|rd|th)?\s+([a-zéû]+)\.?,?\s+(\d{4})/);
  if (m && MONTHS[m[2]]) return iso(+m[3], MONTHS[m[2]], +m[1]);
  m = t.match(/([a-zéû]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/);
  if (m && MONTHS[m[1]]) return iso(+m[3], MONTHS[m[1]], +m[2]);
  return undefined;
}

const AMOUNT = /^[-(]?\s*[€£$¥]?\s*-?\d[\d\s\u00a0\u202f.,]*\s*(?:[€£$¥]|eur|gbp|usd|jpy)?\s*\)?$/i;
const isAmount = (t: string) => AMOUNT.test(t.trim()) && /\d/.test(t);

/** Spaces between thousands or a decimal comma → French; a thousands comma or decimal point → English. */
function numberStyleOf(amounts: string[]): NumberStyle {
  let fr = 0;
  let en = 0;
  for (const a of amounts) {
    if (/\d[\s\u00a0\u202f]\d{3}\b/.test(a) || /\d,\d{1,2}\b(?![\d,])/.test(a)) fr++;
    if (/\d,\d{3}\b/.test(a) || /\d\.\d{1,2}\b(?![\d.])/.test(a)) en++;
  }
  return fr > en ? 'fr' : 'en';
}

function currencyOf(text: string): CurrencyCode | undefined {
  const hit = text.match(/€|£|\$|₹|¥|\bEUR\b|\bGBP\b|\bUSD\b|\bINR\b|\bJPY\b/);
  if (!hit) return undefined;
  // The yuan's sign is the yen's.
  if (hit[0] === '¥' && /\bCNY\b|\bRMB\b|CN¥/.test(text)) return undefined;
  return ({ '€': 'EUR', '£': 'GBP', $: 'USD', '₹': 'INR', '¥': 'JPY', JPY: 'JPY', EUR: 'EUR', GBP: 'GBP', USD: 'USD', INR: 'INR' } as const)[hit[0] as '€'];
}

const FR_WORDS = /\b(devis|facture|bon de livraison|objet|désignation|qté|quantité|prix unitaire|total ht|net à payer|échéance|valable|votre contact|conditions de|banque)\b/gi;
const EN_WORDS = /\b(quote|estimate|invoice|delivery note|subject|description|qty|quantity|unit price|total due|due date|valid until|your contact|terms of payment|bank)\b/gi;

// --- The reader -------------------------------------------------------------

export function readBusinessPdf(pages: PdfTextPage[]): ReadDocument {
  const rows = rowsOf(pages);
  const all = rows.map(rowText).join('\n');
  const pageH = (p: number) => pages[p]?.height ?? 842;
  const used = new Set<Row>();
  const out: ReadDocument = {
    subject: '',
    issuer: { name: '', address: [], contact: { name: '', phone: '', email: '' }, bank: [], footer: [] },
    client: { name: '', address: [], reference: '' },
    lines: [],
    notes: '',
    paymentTerms: '',
    language: (all.match(FR_WORDS)?.length ?? 0) > (all.match(EN_WORDS)?.length ?? 0) ? 'fr' : 'en',
    numberStyle: 'en',
  };

  // Every page repeats a header ("Company - Estimate DEV-…") and a footer
  // (the legal lines); find them on page one and set them aside everywhere.
  const first = rows.filter((r) => r.page === 0);
  const isHeader = (r: Row) => r.y < 50 && (r.page === 0 || rows.some((o) => o.page === 0 && o.y < 50 && rowText(o) === rowText(r)));
  const isFooter = (r: Row) => r.y > pageH(r.page) - 70 || /^powered by\b/i.test(rowText(r)) || /^page\s+\d+\s*\/\s*\d+$/i.test(rowText(r));
  const body = rows.filter((r) => !isHeader(r) && !isFooter(r));
  out.issuer.footer = first.filter((r) => isFooter(r) && !/^powered by\b|^page\s+\d/i.test(rowText(r))).map(rowText);

  /** The value beside a label: what follows it in the same segment, else the next segment along. */
  const valueOf = (r: Row, re: RegExp): string | undefined => {
    for (let i = 0; i < r.segs.length; i++) {
      const m = r.segs[i].text.match(re);
      if (!m) continue;
      const own = (m[1] ?? '').replace(/^[\s:]+/, '').trim();
      return own || r.segs.slice(i + 1).map((s) => s.text).join(' ').trim();
    }
    return undefined;
  };
  const findValue = (re: RegExp, last = false): { value: string; row: Row } | undefined => {
    const list = last ? [...body].reverse() : body;
    for (const r of list) {
      const v = valueOf(r, re);
      if (v !== undefined) return { value: v, row: r };
    }
    return undefined;
  };
  /** Rows under a label's value, in the same column, until a gap or another label. */
  const below = (row: Row, x: number): Row[] => {
    const got: Row[] = [];
    let prev = row;
    for (const r of body.filter((b) => b.page === row.page && b.y > row.y)) {
      if (r.y - prev.y > prev.h * 2.2) break;
      // A row with nothing in this column is the other column's ("Total due" beside the notes).
      const seg = r.segs.find((s) => Math.abs(s.x - x) < 6);
      if (!seg) continue;
      if (isLabel(seg.text)) break;
      got.push({ ...r, segs: [seg] });
      prev = r;
    }
    return got;
  };

  // The title: "Estimate DEV-20260927-00411", "Facture FAC-…".
  let titleRow: Row | undefined;
  for (const r of body) {
    const m = r.segs[0].text.match(KIND_RE);
    if (m && kindOf(m[1])) {
      out.kind = kindOf(m[1]);
      out.number = m[2];
      titleRow = r;
      break;
    }
  }
  // Else the running header's: "Company - Invoice INV-…".
  for (const r of rows.filter((x) => x.page === 0 && x.y < 50)) {
    const t = rowText(r);
    const dash = t.lastIndexOf(' - ');
    if (dash < 0) continue;
    const m = t.slice(dash + 3).match(KIND_RE);
    if (m && kindOf(m[1])) {
      out.issuer.name = t.slice(0, dash).trim();
      out.kind ??= kindOf(m[1]);
      out.number ??= m[2];
    }
  }
  if (titleRow) used.add(titleRow);

  const date = findValue(RE.date);
  if (date) {
    out.date = readDate(date.value);
    used.add(date.row);
  }
  const valid = findValue(RE.validUntil);
  if (valid) {
    out.validUntil = readDate(valid.value);
    used.add(valid.row);
  }
  const due = findValue(RE.dueDate);
  if (due) {
    out.dueDate = readDate(due.value);
    used.add(due.row);
  }
  const ref = findValue(RE.clientRef);
  if (ref) {
    out.client.reference = ref.value;
    used.add(ref.row);
  }
  const yourRef = findValue(RE.yourRef);
  if (yourRef && yourRef.value) {
    out.reference = yourRef.value;
    used.add(yourRef.row);
  }
  const subject = findValue(RE.subject);
  if (subject) {
    out.subject = subject.value;
    used.add(subject.row);
  }
  // The LAST "Terms of payment": the label/value row at the end, not a sentence in the text above.
  const terms = findValue(RE.terms, true);
  if (terms) {
    out.paymentTerms = terms.value;
    used.add(terms.row);
  }
  const bank = findValue(RE.bank, true);
  if (bank) {
    const valueSeg = bank.row.segs.length > 1 ? bank.row.segs[1] : bank.row.segs[0];
    const more = below(bank.row, valueSeg.x);
    out.issuer.bank = [bank.value, ...more.map(rowText)].filter(Boolean);
    used.add(bank.row);
    for (const r of more) used.add(body.find((b) => b.page === r.page && b.y === r.y)!);
  }

  // The sender, top left: name, address, then "Your contact / Phone / Email".
  const top = titleRow ?? date?.row;
  const contact = body.find((r) => r.page === 0 && RE.contact.test(r.segs[0].text));
  if (contact) {
    out.issuer.contact.name = valueOf(contact, RE.contact) ?? '';
    const x = contact.segs[0].x;
    const left = body.filter((r) => r.page === 0 && r.segs[0].x < x + 6 && Math.abs(r.segs[0].x - x) < 6);
    for (const r of left.filter((r) => r.y > contact.y && r.y < contact.y + contact.h * 4)) {
      const phone = valueOf(r, RE.phone);
      const email = valueOf(r, RE.email);
      if (phone !== undefined) out.issuer.contact.phone = phone;
      if (email !== undefined) out.issuer.contact.email = email;
      if (phone !== undefined || email !== undefined) used.add(r);
    }
    // The address: the rows straight above, back to a gap.
    const above: Row[] = [];
    let prev = contact;
    for (const r of left.filter((r) => r.y < contact.y).reverse()) {
      if (prev.y - r.y > prev.h * 2.2) break;
      above.unshift(r);
      prev = r;
    }
    // The sender's own company and VAT numbers, under its address since @unisim/doc 0.23.0, are not address lines.
    const addr = above.map((r) => r.segs[0].text).filter((t) => !SENDER_NUMBER_LINE.test(t));
    // Its name heads the column, with a short name in brackets after it.
    if (addr.length && out.issuer.name && addr[0].toLowerCase().startsWith(out.issuer.name.toLowerCase())) addr.shift();
    else if (addr.length > 1 && !out.issuer.name) out.issuer.name = addr.shift()!;
    out.issuer.address = addr;
    for (const r of [contact, ...above]) used.add(r);
  }
  if (!out.issuer.name && out.issuer.footer.length) out.issuer.name = out.issuer.footer[0];

  // The client: the block in the title's column, under the date and client no.
  if (top) {
    const x = top.segs.find((s) => KIND_RE.test(s.text) || RE.date.test(s.text))?.x ?? top.segs[0].x;
    const col = body.filter((r) => r.page === 0 && r.y > top.y && r.segs.some((s) => Math.abs(s.x - x) < 6));
    let i = 0;
    let prev = top;
    // Skip the title's own rows (date, client no., valid until…).
    while (i < col.length && col[i].y - prev.y <= prev.h * 2.2) prev = col[i++];
    const block: string[] = [];
    for (; i < col.length; i++) {
      const r = col[i];
      if (block.length && r.y - prev.y > prev.h * 2.2) break;
      const seg = r.segs.find((s) => Math.abs(s.x - x) < 6)!;
      if (isLabel(seg.text) || RE.subject.test(r.segs[0].text)) break;
      block.push(seg.text);
      // A row that is only this column belongs to the client block; one that also has the left column's text is shared.
      if (r.segs.length === 1) used.add(r);
      prev = r;
    }
    out.client.name = block[0] ?? '';
    // "Attn: Name, Role" and "Email: …" under the address are the contact.
    const contact = { name: '', role: '', email: '' };
    const address: string[] = [];
    // After "Deliver to:", the lines are the delivery address.
    let delivering = false;
    const forRe = new RegExp(`^(?:${anyOf(L.map((l) => l.endUser))})\\s*:\\s*(.+)$`, 'i');
    const deliverRe = new RegExp(`^(?:${anyOf(L.map((l) => l.deliverTo))}|deliver to|delivery address)\\s*:?$`, 'i');
    const vatRe = new RegExp(`^(?:${anyOf(L.map((l) => l.vatNumber))}|vat (?:no\\.?|number|reg\\.? no\\.?))\\s*:?\\s*(.+)$`, 'i');
    for (const line of block.slice(1)) {
      if (delivering) {
        (out.deliverTo ??= []).push(line);
        continue;
      }
      const forM = line.match(forRe);
      const vatM = line.match(vatRe);
      if (deliverRe.test(line)) {
        delivering = true;
        continue;
      }
      if (forM) {
        out.endUser = forM[1].trim();
        continue;
      }
      if (vatM) {
        out.client.vatNumber = vatM[1].trim();
        continue;
      }
      const attn = line.match(new RegExp(`^(?:${anyOf(L.map((l) => l.attention))}|attention|for the attention of|fao)\\s*:?\\s*(.+)$`, 'i'));
      const mail = line.match(RE.email) ?? line.match(/^(\S+@\S+\.\S+)$/);
      if (attn) {
        const at = attn[1].lastIndexOf(', ');
        [contact.name, contact.role] = at < 0 ? [attn[1], ''] : [attn[1].slice(0, at), attn[1].slice(at + 2)];
      } else if (mail) contact.email = mail[1].trim();
      else address.push(line);
    }
    out.client.address = address;
    if (contact.name || contact.email) out.client.contact = contact;
  }

  // The lines table, on every page it is on.
  const amounts: string[] = [];
  let cols: { col: Col; x: number }[] | null = null;
  let tableEnd: Row | null = null;
  interface Part { code: string[]; desc: { text: string; y: number; h: number; w: number }[]; qty?: string; prices: string[]; unit: string[]; total?: string; percent?: string }
  let current: Part | null = null;
  const parts: Part[] = [];
  for (let i = 0; i < body.length; i++) {
    const r = body[i];
    const heads = r.segs.map((s) => colOf(s.text));
    // A header row: three or more column words, a quantity or a total among them.
    if (heads.filter(Boolean).length >= 3 && (heads.includes('qty') || heads.includes('total'))) {
      cols = r.segs.map((s, k) => ({ col: heads[k] ?? 'description', x: s.x })).sort((a, b) => a.x - b.x);
      used.add(r);
      tableEnd = r;
      continue;
    }
    if (!cols || !tableEnd) continue;
    const gap = r.page === tableEnd.page ? r.y - tableEnd.y : 0;
    if (isLabel(r.segs[0].text) || gap > 45) {
      cols = null;
      continue;
    }
    const cells = new Map<Col, Seg[]>();
    for (const s of r.segs) {
      const mid = (s.x + s.x2) / 2;
      let c = cols[0];
      for (const k of cols) if (mid >= k.x - 2) c = k;
      // A long description that starts in its column but ends past the next one's header is still the description.
      const startCol = [...cols].reverse().find((k) => s.x >= k.x - 2) ?? cols[0];
      const pick = startCol.col === 'description' || startCol.col === 'code' ? startCol : c;
      cells.set(pick.col, [...(cells.get(pick.col) ?? []), s]);
    }
    const num = (c: Col) => (cells.get(c) ?? []).map((s) => s.text).filter(isAmount);
    // A quantity and a price start a line — or a quantity alone where nothing is priced (a delivery note).
    const priced = cols.some((k) => k.col === 'unitPrice' || k.col === 'total');
    const startsLine = num('qty').length > 0 && (!priced || num('unitPrice').length > 0 || num('total').length > 0);
    if (startsLine) {
      current = { code: [], desc: [], prices: [], unit: [] };
      parts.push(current);
      current.qty = num('qty')[0];
      current.total = num('total')[0];
    }
    if (!current) continue;
    used.add(r);
    tableEnd = r;
    for (const s of cells.get('code') ?? []) current.code.push(s.text);
    for (const s of cells.get('description') ?? []) current.desc.push({ text: s.text, y: s.y, h: s.h, w: s.x2 - s.x });
    for (const s of cells.get('unitPrice') ?? []) {
      // "-10%" beside the struck price, and the price may share its segment.
      const pct = s.text.match(/^-\s*(\d+(?:[.,]\d+)?)\s*%\s*(.*)$/);
      if (pct) {
        current.percent = pct[1];
        if (pct[2] && isAmount(pct[2])) current.prices.push(pct[2]);
      } else (isAmount(s.text) ? current.prices : current.unit).push(s.text);
    }
    for (const s of cells.get('total') ?? []) if (!isAmount(s.text) || !startsLine) current.unit.push(s.text);
    amounts.push(...num('unitPrice'), ...num('total'));
  }

  // Totals and VAT.
  let statedTotal: string | undefined;
  let discountText: [string | undefined, string] | undefined;
  let statedIsDue = false;
  for (const r of body) {
    const t = r.segs[0].text;
    const value = r.segs.slice(1).map((s) => s.text).find(isAmount);
    if (value) amounts.push(value);
    const tax = t.match(RE.tax);
    if (tax && value) out.taxRate = parseDecimal(tax[1]) ?? undefined;
    // "Total due" / "Net à payer" over a plain "Total".
    if (value && RE.totalDue.test(t)) [statedTotal, statedIsDue] = [value, true];
    else if (value && RE.total.test(t) && !statedIsDue) statedTotal = value;
    const off = t.match(RE.discount);
    if (off && value) discountText = [off[1], value];
    if (RE.total.test(t) || RE.totalDue.test(t) || RE.totalNet.test(t) || RE.subtotal.test(t) || off || tax) used.add(r);
  }
  out.numberStyle = numberStyleOf(amounts);
  out.currency = currencyOf(amounts.join(' ')) ?? currencyOf(all);
  const money = (t: string | undefined) => (t === undefined ? undefined : parseMoney(t.replace(/eur|gbp|usd|jpy|[()]/gi, ''), out.numberStyle) ?? undefined);
  out.statedTotal = money(statedTotal);
  if (discountText) {
    const [percent, amount] = discountText;
    const minor = money(amount);
    if (percent) out.discount = { percent: parseDecimal(percent) ?? 0 };
    else if (minor) out.discount = { amount: Math.abs(minor) };
  }

  // The column width a description wraps at: from its header to the next one.
  const descWidth = (() => {
    const header = body.find((r) => r.segs.filter((s) => colOf(s.text)).length >= 3);
    if (!header) return 0;
    const xs = header.segs.map((s) => s.x).sort((a, b) => a - b);
    const d = header.segs.find((s) => colOf(s.text) === 'description');
    const next = d && xs.find((x) => x > d.x + 1);
    return d && next ? next - d.x : 0;
  })();
  for (const p of parts) {
    let description = '';
    p.desc.forEach((d, k) => {
      if (k === 0) description = d.text;
      else {
        const prev = p.desc[k - 1];
        // A blank line's worth of space is a paragraph; a full line ending is the PDF wrapping it.
        const sep = d.y - prev.y > prev.h * 1.9 ? '\n\n' : descWidth && prev.w > descWidth * 0.8 ? ' ' : '\n';
        description += sep + d.text;
      }
    });
    const prices = p.prices.map((x) => money(x)).filter((x): x is number => x !== undefined);
    const quantity = (p.qty && parseDecimal(p.qty)) || 1;
    const total = money(p.total);
    // Two prices in the column: the struck-through catalogue price above what is charged.
    let unitPrice = prices[0];
    const charged = prices[prices.length - 1];
    const discount: Discount | undefined =
      prices.length > 1 && prices[0] > charged ? (p.percent ? { percent: parseDecimal(p.percent) ?? 0 } : { amount: prices[0] - charged }) : undefined;
    if (unitPrice === undefined && total !== undefined) unitPrice = Math.round(total / quantity);
    out.lines.push({ code: p.code.join(' '), description, quantity, unit: p.unit.join(' '), unitPrice: unitPrice ?? 0, ...(discount ? { discount } : {}) });
  }

  // Notes: the "Notes:" box, and any free text between the subject and the table.
  const notes: string[] = [];
  if (subject) {
    const free: string[] = [];
    let prev = subject.row;
    for (const r of body.filter((b) => b.page === subject.row.page && b.y > subject.row.y)) {
      // Everything down to the lines table — "Payment terms: …" in a sentence here is text, not the label.
      if (used.has(r)) break;
      if (free.length && r.y - prev.y > prev.h * 1.9) free.push('');
      free.push(rowText(r));
      used.add(r);
      prev = r;
    }
    if (free.length) notes.push(free.join('\n'));
  }
  const noteRow = body.find((r) => RE.notes.test(r.segs[0].text));
  if (noteRow) {
    // Only what follows "Notes:" in its own segment: the totals often share its row.
    const own = (noteRow.segs[0].text.match(RE.notes)?.[1] ?? '').trim();
    const more = below(noteRow, noteRow.segs[0].x);
    const text = [own, ...more.map((r) => r.segs[0].text)].filter(Boolean).join('\n');
    if (text) notes.push(text);
  }
  out.notes = notes.join('\n\n');
  return out;
}

// --- A client's purchase order ----------------------------------------------
//
// James, 2026-12-21, after making two proformas by hand from a dealer's POs:
// "make a proforma from the client's PO PDF". A PO is THEIR form, so it is
// read by its shape, not by our labels or any one supplier's coordinates:
//   - the buyer (our client) is the block at the top left;
//   - a line is a row that starts with a quantity and ends with amounts, two
//     of which are the unit price and the net (quantity × price = net), with
//     the VAT after them when it is printed per line;
//   - a total is a row labelled "total", its value beside it or just below;
//   - the PO's number and date sit in the header, labelled or not.
// What it cannot place is returned in `unplaced`, to show, never guessed into
// a field. Amounts are checked against the PO's own total on import.

export interface ReadPurchaseOrder {
  /** The buyer: our client. */
  client: { name: string; address: string[]; vatNumber?: string; email?: string };
  /** Their PO number, which becomes the document's "Your ref.". */
  number?: string;
  date?: string;
  lines: ReadLine[];
  /** One rate when every line (or the totals) says so. */
  taxRate?: number;
  /** The order total, VAT included when the PO adds it. Hundredths, in every currency. */
  statedTotal?: number;
  currency?: CurrencyCode;
  numberStyle: NumberStyle;
  /** Header text the reader could not place (a name it is for, a delivery line). */
  unplaced: string[];
}

const PO_TITLE = /^(?:purchase\s*order|official\s*order|order\s*form|bon\s*de\s*commande)\b/i;
const PO_NUMBER = /^(?:(?:purchase\s*)?order\s*(?:no\.?|number|#|ref\.?)|po\s*(?:no\.?|number|#|ref\.?)?|our\s*order\s*(?:no\.?|ref\.?))\s*:?\s*(.*)$/i;
const DATE_LABEL = /^(?:(?:order\s*)?date|dated)\s*:?\s*(.*)$/i;
const TOTAL_LABEL = /\btotal\b|\bamount\s*due\b|\bbalance\s*due\b/i;
const VAT_LABEL = /\b(?:vat|tax|tva)\b/i;
const NET_LABEL = /\b(?:net|sub-?total|goods)\b/i;
const BUYER_VAT = /^vat\s*(?:reg(?:istration)?\.?\s*)?(?:no\.?|number|#)?\s*:?\s*([A-Z0-9].*)$/i;

/**
 * A client's purchase order, or null when the PDF is not one (no "Purchase
 * order" title near the top of page one, or no lines found).
 */
export function readPurchaseOrder(pages: PdfTextPage[]): ReadPurchaseOrder | null {
  const rows = rowsOf(pages, 0.6);
  const pageH = pages[0]?.height ?? 842;
  const pageW = pages[0]?.width ?? 595;
  const first = rows.filter((r) => r.page === 0);
  const titleSeg = first.filter((r) => r.y < pageH * 0.4).flatMap((r) => r.segs).find((s) => PO_TITLE.test(s.text));
  if (!titleSeg) return null;
  const all = rows.map(rowText).join('\n');
  const amountsText: string[] = [];
  // Their numbers' style first, so "1.500,00" and "1,500.00" both read right.
  const style = numberStyleOf(rows.flatMap((r) => r.segs.map((s) => s.text)).filter(isAmount));

  // ── The lines: a quantity first, amounts last ──────────────────────────────
  const lines: ReadLine[] = [];
  const lineRows = new Set<Row>();
  const rates: number[] = [];
  let descX: [number, number] | null = null;
  let current: ReadLine | null = null;
  let tableTop = Infinity;
  for (const r of rows) {
    // Right-aligned amounts can still touch ("102,000.00 20,400.00"): a piece
    // made only of amounts with pence is that many amounts. ("1 500,00" is
    // one: its "1" has no pence.)
    const segs = r.segs.flatMap((s) => {
      const parts = s.text.split(' ');
      if (parts.length < 2 || !parts.every((t) => /\d[.,]\d{2}$/.test(t) && isAmount(t))) return [s];
      const w = (s.x2 - s.x) / s.text.length;
      let x = s.x;
      return parts.map((t) => {
        const seg = { ...s, text: t, x, x2: x + t.length * w };
        x += (t.length + 1) * w;
        return seg;
      });
    });
    const qty = parseDecimal(segs[0].text);
    const tail: { seg: Seg; v: number }[] = [];
    for (let i = segs.length - 1; i > 0 && isAmount(segs[i].text); i--) tail.unshift({ seg: segs[i], v: parseMoney(segs[i].text, style) ?? NaN });
    const texts = segs.slice(1, segs.length - tail.length);
    if (qty !== null && qty > 0 && tail.length >= 2 && texts.length) {
      // The unit price and net: the first neighbours that multiply out.
      let k = -1;
      for (let i = 0; i + 1 < tail.length && k < 0; i++) if (Math.abs(Math.round(qty * tail[i].v) - tail[i + 1].v) <= 1) k = i;
      if (k < 0) continue;
      const vat = tail[k + 2]?.v;
      if (vat !== undefined && tail[k + 1].v) rates.push(Math.round((vat / tail[k + 1].v) * 1000) / 10);
      const codeLike = texts.length > 1 && !/\s/.test(texts[0].text);
      const code = codeLike && !/^non[-\s]?stock$/i.test(texts[0].text) ? texts[0].text : '';
      const desc = (codeLike ? texts.slice(1) : texts).map((s) => s.text).join(' ');
      const ds = codeLike ? texts[1] : texts[0];
      descX = [ds.x - 4, tail[0].seg.x - 2];
      current = { code, description: desc, quantity: qty, unit: '', unitPrice: tail[k].v };
      lines.push(current);
      lineRows.add(r);
      amountsText.push(...tail.map((t) => t.seg.text));
      tableTop = Math.min(tableTop, r.page * 10000 + r.y);
      continue;
    }
    // A description carried on to the next row: text only, inside the description column.
    if (current && descX && !segs.some((s) => isAmount(s.text)) && !TOTAL_LABEL.test(rowText(r))) {
      const inside = segs.filter((s) => s.x >= descX![0] && s.x2 <= descX![1] + 40);
      if (inside.length === segs.length && r.y - [...lineRows].at(-1)!.y < 40) {
        current.description += `\n${inside.map((s) => s.text).join(' ')}`;
        lineRows.add(r);
      }
    } else if (TOTAL_LABEL.test(rowText(r))) current = null;
  }
  if (!lines.length) return null;

  // ── Totals: a label, its value beside it or just below ────────────────────
  const totals: { label: string; value: number }[] = [];
  for (const r of rows) {
    const labelSeg = r.segs.find((s) => TOTAL_LABEL.test(s.text) || /^carriage|^delivery|^shipping/i.test(s.text));
    if (!labelSeg || lineRows.has(r)) continue;
    const beside = r.segs.find((s) => s.x > labelSeg.x2 && isAmount(s.text));
    const under = beside ?? rows.filter((o) => o.page === r.page && o.y > r.y && o.y - r.y <= r.h * 2).flatMap((o) => o.segs).find((s) => s.x > labelSeg.x2 && isAmount(s.text));
    const v = under && parseMoney(under.text, style);
    if (v !== null && v !== undefined) {
      totals.push({ label: labelSeg.text, value: v });
      amountsText.push(under!.text);
    }
  }
  const net = totals.find((t) => NET_LABEL.test(t.label) && !VAT_LABEL.test(t.label))?.value;
  const vatTotal = totals.find((t) => VAT_LABEL.test(t.label))?.value;
  const statedTotal = totals.length ? Math.max(...totals.map((t) => t.value)) : undefined;
  let taxRate: number | undefined;
  if (rates.length === lines.length && rates.every((x) => Math.abs(x - rates[0]) < 0.11)) taxRate = Math.round(rates[0] * 10) / 10;
  else if (net && vatTotal !== undefined) taxRate = Math.round((vatTotal / net) * 1000) / 10;

  // ── The buyer: the block at the top left ──────────────────────────────────
  const leftX = Math.min(...first.map((r) => r.segs[0].x));
  const buyerRows: Row[] = [];
  for (const r of first) {
    if (r.page * 10000 + r.y >= tableTop) break;
    const s = r.segs[0];
    if (Math.abs(s.x - leftX) > 6 || s.x > pageW / 2) continue;
    const prev = buyerRows.at(-1);
    if (prev && r.y - prev.y > prev.h * 2.4) break;
    buyerRows.push(r);
  }
  const client: ReadPurchaseOrder['client'] = { name: buyerRows[0]?.segs[0].text ?? '', address: [] };
  for (const r of buyerRows.slice(1)) {
    const t = r.segs.filter((s) => s.x < pageW / 2).map((s) => s.text).join(' ');
    const vat = t.match(BUYER_VAT);
    const mail = t.match(/([\w.+-]+@[\w-]+\.[\w.-]+)/);
    if (vat) client.vatNumber = vat[1].trim();
    else if (mail) client.email = mail[1];
    else if (/^(?:tel|phone|fax|t|f)\b\.?\s*:?/i.test(t)) continue;
    else client.address.push(t);
  }

  // ── The header: their number and date, labelled or not ────────────────────
  const used = new Set<Seg>([...buyerRows.map((r) => r.segs[0]), titleSeg]);
  // The table's own heading rows ("Qty", "Unit / Price"…) straight above the first line.
  const firstLine = first.find((r) => lineRows.has(r));
  const headingRows = new Set<Row>();
  if (firstLine) {
    let prev = firstLine;
    for (const r of first.filter((o) => o.y < firstLine.y).reverse()) {
      if (prev.y - r.y > Math.max(prev.h, r.h) * 2.4) break;
      headingRows.add(r);
      prev = r;
    }
  }
  const header = first.filter((r) => r.page * 10000 + r.y < tableTop && !lineRows.has(r) && !headingRows.has(r) && !r.segs.includes(titleSeg));
  const headSegs = header.flatMap((r) => r.segs).filter((s) => !used.has(s));
  let number: string | undefined;
  let date: string | undefined;
  for (const s of headSegs) {
    const n = s.text.match(PO_NUMBER);
    if (n && !number) {
      const v = n[1].trim() || headSegs.find((o) => o.y === s.y && o.x > s.x2)?.text;
      if (v) {
        number = v;
        used.add(s);
        const o = headSegs.find((x) => x.text === v);
        if (o) used.add(o);
      }
    }
    const d = s.text.match(DATE_LABEL);
    if (d && !date) {
      const v = d[1].trim() || headSegs.find((o) => o.y === s.y && o.x > s.x2)?.text;
      if (v && readDate(v)) {
        date = readDate(v);
        used.add(s);
        const o = headSegs.find((x) => x.text === v);
        if (o) used.add(o);
      }
    }
  }
  // Unlabelled (a printed form whose labels are in the artwork): the right
  // half's first reference-shaped value and first date.
  const right = headSegs.filter((s) => !used.has(s) && s.x >= pageW / 2 && s.y > titleSeg.y);
  if (!number) {
    const s = right.find((x) => /\d/.test(x.text) && x.text.length >= 3 && !readDate(x.text) && /^[A-Z0-9][\w\-/.]*$/i.test(x.text));
    if (s) {
      number = s.text;
      used.add(s);
    }
  }
  if (!date) {
    const s = right.find((x) => !used.has(x) && readDate(x.text));
    if (s) {
      date = readDate(s.text);
      used.add(s);
    }
  }
  const unplaced = headSegs
    .filter((s) => !used.has(s) && s.y > titleSeg.y - 2 && !/^page\b/i.test(s.text) && !/^\d+$/.test(s.text) && !PO_TITLE.test(s.text))
    .filter((s) => !buyerRows.some((r) => r.segs.includes(s)))
    .map((s) => s.text);

  return {
    client,
    number,
    date,
    lines,
    taxRate,
    statedTotal,
    currency: currencyOf(all),
    numberStyle: style,
    unplaced: [...new Set(unplaced)],
  };
}
