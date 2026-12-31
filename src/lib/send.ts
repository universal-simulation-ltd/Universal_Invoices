// Sending a document, and reminding about an unpaid invoice. There is no
// server here and none is added: the app writes the message, in the
// document's own language, and your own mail app sends it. Pure.

import { businessLabels, computeTotals, formatDate, formatMoney, isUnpriced } from '@unisim/doc';
import { balanceOf } from './owed';
import type { InvoiceDoc } from './types';

export interface Mail {
  to: string;
  subject: string;
  body: string;
}

interface Words {
  hello: (name: string) => string;
  /** "{kind} {number}, {company}" */
  subject: (what: string, company: string) => string;
  reminderSubject: (what: string, company: string) => string;
  attached: (what: string, date: string) => string;
  /** Joined straight onto `attached`, before the full stop. */
  amount: (total: string) => string;
  due: (date: string) => string;
  link: (url: string) => string;
  owed: (balance: string, what: string, date: string, due: string) => string;
  ignore: string;
  bye: string;
}

const WORDS: Record<InvoiceDoc['language'], Words> = {
  en: {
    hello: (n) => (n ? `Hello ${n},` : 'Hello,'),
    subject: (w, c) => `${w} from ${c}`,
    reminderSubject: (w, c) => `Reminder: ${w} from ${c}`,
    attached: (w, d) => `Please find attached: ${w} of ${d}`,
    amount: (t) => `, for ${t}`,
    due: (d) => `It is due on ${d}.`,
    link: (u) => `You can also open it here: ${u}`,
    owed: (b, w, d, due) => `Our records show ${b} still to pay for: ${w} of ${d}, due on ${due}.`,
    ignore: 'If you have already paid, please ignore this message.',
    bye: 'Kind regards,',
  },
  fr: {
    hello: (n) => (n ? `Bonjour ${n},` : 'Bonjour,'),
    subject: (w, c) => `${w}, ${c}`,
    reminderSubject: (w, c) => `Rappel : ${w}, ${c}`,
    attached: (w, d) => `Veuillez trouver ci-joint : ${w} du ${d}`,
    amount: (t) => `, d’un montant de ${t}`,
    due: (d) => `Échéance : ${d}.`,
    link: (u) => `Vous pouvez aussi l’ouvrir ici : ${u}`,
    owed: (b, w, d, due) => `Sauf erreur de notre part, il reste ${b} à régler pour : ${w} du ${d}, échéance le ${due}.`,
    ignore: 'Si votre paiement a déjà été envoyé, merci de ne pas tenir compte de ce message.',
    bye: 'Cordialement,',
  },
  es: {
    hello: (n) => (n ? `Hola, ${n}:` : 'Hola:'),
    subject: (w, c) => `${w}, ${c}`,
    reminderSubject: (w, c) => `Recordatorio: ${w}, ${c}`,
    attached: (w, d) => `Adjuntamos: ${w} del ${d}`,
    amount: (t) => `, por un importe de ${t}`,
    due: (d) => `Vence el ${d}.`,
    link: (u) => `También puede abrirlo aquí: ${u}`,
    owed: (b, w, d, due) => `Según nuestros registros, quedan ${b} por pagar de: ${w} del ${d}, con vencimiento el ${due}.`,
    ignore: 'Si ya ha realizado el pago, no tenga en cuenta este mensaje.',
    bye: 'Un saludo,',
  },
  it: {
    hello: (n) => (n ? `Buongiorno ${n},` : 'Buongiorno,'),
    subject: (w, c) => `${w}, ${c}`,
    reminderSubject: (w, c) => `Sollecito: ${w}, ${c}`,
    attached: (w, d) => `In allegato: ${w} del ${d}`,
    amount: (t) => `, per un importo di ${t}`,
    due: (d) => `Scadenza: ${d}.`,
    link: (u) => `Può aprirlo anche qui: ${u}`,
    owed: (b, w, d, due) => `Dai nostri registri risultano ancora ${b} da pagare per: ${w} del ${d}, con scadenza il ${due}.`,
    ignore: 'Se ha già provveduto al pagamento, La preghiamo di ignorare questo messaggio.',
    bye: 'Cordiali saluti,',
  },
  de: {
    hello: (n) => (n ? `Guten Tag ${n},` : 'Guten Tag,'),
    subject: (w, c) => `${w}, ${c}`,
    reminderSubject: (w, c) => `Zahlungserinnerung: ${w}, ${c}`,
    attached: (w, d) => `anbei erhalten Sie: ${w} vom ${d}`,
    amount: (t) => ` über ${t}`,
    due: (d) => `Fällig am ${d}.`,
    link: (u) => `Sie können das Dokument auch hier öffnen: ${u}`,
    owed: (b, w, d, due) => `nach unseren Unterlagen sind noch ${b} offen für: ${w} vom ${d}, fällig am ${due}.`,
    ignore: 'Sollten Sie bereits gezahlt haben, betrachten Sie diese Nachricht bitte als gegenstandslos.',
    bye: 'Mit freundlichen Grüßen',
  },
  pt: {
    hello: (n) => (n ? `Olá ${n},` : 'Olá,'),
    subject: (w, c) => `${w}, ${c}`,
    reminderSubject: (w, c) => `Lembrete: ${w}, ${c}`,
    attached: (w, d) => `Em anexo: ${w} de ${d}`,
    amount: (t) => `, no valor de ${t}`,
    due: (d) => `Vencimento: ${d}.`,
    link: (u) => `Também pode abrir aqui: ${u}`,
    owed: (b, w, d, due) => `Segundo as nossas informações, faltam ${b} por pagar de: ${w} de ${d}, com vencimento em ${due}.`,
    ignore: 'Se já efetuou o pagamento, ignore esta mensagem.',
    bye: 'Com os melhores cumprimentos,',
  },
};

const wordsOf = (doc: InvoiceDoc) => WORDS[doc.language] ?? WORDS.en;
const whatOf = (doc: InvoiceDoc) => `${businessLabels(doc.language).kind[doc.kind]} ${doc.number}`.trim();
const money = (doc: InvoiceDoc, minor: number) => formatMoney(minor, doc.currency, doc.numberStyle, true);
const signOff = (doc: InvoiceDoc, w: Words) => [w.bye, doc.issuer.contact.name.trim(), doc.issuer.name.trim()].filter(Boolean).join('\n');
const toOf = (doc: InvoiceDoc) => doc.client.contact?.email?.trim() ?? '';

/** The message that goes with a document. `link` is its share link, when it has a public one. */
export function sendMail(doc: InvoiceDoc, opts: { link?: string } = {}): Mail {
  const w = wordsOf(doc);
  const what = whatOf(doc);
  const total = isUnpriced(doc.kind) ? '' : w.amount(money(doc, computeTotals(doc).gross));
  const lines = [
    w.hello(doc.client.contact?.name?.trim() ?? ''),
    '',
    `${w.attached(what, formatDate(doc.date))}${total}.`,
    doc.kind === 'invoice' && doc.dueDate && !doc.paid ? w.due(formatDate(doc.dueDate)) : null,
    opts.link ? w.link(opts.link) : null,
    '',
    signOff(doc, w),
  ];
  return { to: toOf(doc), subject: w.subject(what, doc.issuer.name.trim()), body: tidy(lines) };
}

/** A reminder about an invoice with something left to pay. Says how much is left, not the whole total. */
export function reminderMail(invoice: InvoiceDoc, documents: InvoiceDoc[], opts: { link?: string } = {}): Mail {
  const w = wordsOf(invoice);
  const what = whatOf(invoice);
  const lines = [
    w.hello(invoice.client.contact?.name?.trim() ?? ''),
    '',
    w.owed(money(invoice, balanceOf(invoice, documents)), what, formatDate(invoice.date), invoice.dueDate ? formatDate(invoice.dueDate) : formatDate(invoice.date)),
    opts.link ? w.link(opts.link) : null,
    '',
    w.ignore,
    '',
    signOff(invoice, w),
  ];
  return { to: toOf(invoice), subject: w.reminderSubject(what, invoice.issuer.name.trim()), body: tidy(lines) };
}

/** The lines that are there (an optional one left out is `null`), with no two blank lines running and none at either end. */
function tidy(lines: (string | null)[]): string {
  const out: string[] = [];
  for (const l of lines) {
    if (l === null) continue;
    if (l === '' && (out.length === 0 || out[out.length - 1] === '')) continue;
    out.push(l);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n');
}

/** A `mailto:` address your mail app opens with the message written. It cannot carry the PDF: that is attached by hand. */
export function mailtoHref(mail: Mail): string {
  const q = `subject=${encodeURIComponent(mail.subject)}&body=${encodeURIComponent(mail.body.replace(/\n/g, '\r\n'))}`;
  return `mailto:${encodeURIComponent(mail.to).replace(/%40/g, '@')}?${q}`;
}

/** The newest reminder's time, if any went. */
export const lastReminder = (doc: InvoiceDoc): number | undefined => (doc.reminders?.length ? Math.max(...doc.reminders) : undefined);
