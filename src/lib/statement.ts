// A client's statement as a PDF: their invoices and credit notes, what came
// in on each, and what is left. Made on the device, like every document, in
// the language the company's documents are written in.

import { DEFAULT_PDF_SETTINGS, businessLabels, docToPdf, formatDate, formatMoney, type Block, type Run } from '@unisim/doc';
import type { Statement } from './reports';
import type { Company, InvoiceDoc } from './types';

interface Words {
  title: string;
  asOf: (date: string) => string;
  document: string;
  date: string;
  due: string;
  amount: string;
  paid: string;
  balance: string;
  balanceDue: string;
}

const WORDS: Record<InvoiceDoc['language'], Words> = {
  en: { title: 'Statement of account', asOf: (d) => `As of ${d}`, document: 'Document', date: 'Date', due: 'Due', amount: 'Amount', paid: 'Paid', balance: 'Balance', balanceDue: 'Balance due' },
  fr: { title: 'Relevé de compte', asOf: (d) => `Au ${d}`, document: 'Document', date: 'Date', due: 'Échéance', amount: 'Montant', paid: 'Payé', balance: 'Solde', balanceDue: 'Reste à payer' },
  es: { title: 'Estado de cuenta', asOf: (d) => `A fecha de ${d}`, document: 'Documento', date: 'Fecha', due: 'Vencimiento', amount: 'Importe', paid: 'Pagado', balance: 'Saldo', balanceDue: 'Pendiente de pago' },
  it: { title: 'Estratto conto', asOf: (d) => `Al ${d}`, document: 'Documento', date: 'Data', due: 'Scadenza', amount: 'Importo', paid: 'Pagato', balance: 'Saldo', balanceDue: 'Residuo da pagare' },
  de: { title: 'Kontoauszug', asOf: (d) => `Stand ${d}`, document: 'Beleg', date: 'Datum', due: 'Fällig', amount: 'Betrag', paid: 'Bezahlt', balance: 'Offen', balanceDue: 'Offener Betrag' },
  pt: { title: 'Extrato de conta', asOf: (d) => `Em ${d}`, document: 'Documento', date: 'Data', due: 'Vencimento', amount: 'Valor', paid: 'Pago', balance: 'Saldo', balanceDue: 'Saldo a pagar' },
};

const run = (text: string, bold = false): Run[] => [{ text, ...(bold ? { bold: true } : {}) }];

/** The statement as blocks: who it is from and to, the table, and the balance. */
export function statementBlocks(statement: Statement, company: Company, today: string): Block[] {
  const lang = company.defaults.language;
  const w = WORDS[lang] ?? WORDS.en;
  const kinds = businessLabels(lang).kind;
  const money = (v: number) => formatMoney(v, statement.currency, company.defaults.numberStyle, true);
  return [
    { kind: 'heading', level: 1, runs: run(w.title) },
    { kind: 'paragraph', runs: run(company.name, true) },
    { kind: 'paragraph', runs: run(`${statement.client} · ${w.asOf(formatDate(today))}`) },
    {
      kind: 'table',
      header: [w.date, w.document, w.due, w.amount, w.paid, w.balance].map((t) => run(t, true)),
      rows: statement.rows.map((r) => [
        run(formatDate(r.date)),
        run(`${kinds[r.kind]} ${r.number}`),
        run(r.dueDate ? formatDate(r.dueDate) : ''),
        run(money(r.amount)),
        run(r.kind === 'invoice' ? money(r.paid) : ''),
        run(r.kind === 'invoice' ? money(r.balance) : ''),
      ]),
    },
    { kind: 'paragraph', runs: run(`${w.balanceDue}: ${money(statement.balance)}`, true) },
  ];
}

export async function statementPdf(statement: Statement, company: Company, today: string): Promise<Blob> {
  const w = WORDS[company.defaults.language] ?? WORDS.en;
  const out = await docToPdf({ blocks: statementBlocks(statement, company, today), title: `${w.title}: ${statement.client}`, author: company.name, notices: [] }, { ...DEFAULT_PDF_SETTINGS, paper: 'A4' });
  return out.blob;
}

/** "Statement Acme Ltd 2026-12-31 GBP.pdf", safe for a file name. */
export const statementFileName = (statement: Statement, today: string) => `Statement ${statement.client} ${today} ${statement.currency}.pdf`.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ');
