// What lib/facturx.ts finds, in the app's own words and in each language.
// The issue's `code` picks the sentence; a code with no sentence here shows
// its English message, so a new check is never silent.

import { msg, tr } from '../i18n/tr';
import type { FacturXIssue } from './facturx';

/** What stops a file being made, each with what to do about it. */
const PROBLEMS: Record<string, string> = {
  kind: msg('Only an invoice or a credit note can be a Factur-X file.'),
  number: msg('The document has no number. Give it one in its details.'),
  date: msg('The document has no date. Give it one in its details.'),
  'line-name': msg('Line {n} has no description. Say what is sold, or remove the line.'),
  'line-rate': msg('Line {n} has a tax rate below zero. Change it to zero or more.'),
  lines: msg('The document has no lines. Add at least one.'),
  'seller-country': msg('The country of your company is not known. Choose it in Your companies.'),
  'seller-name': msg('Your company has no name. Add it in Your companies.'),
  'seller-vat': msg('Your company has no VAT number, and this VAT treatment needs one. Add it in Your companies.'),
  'seller-id': msg('Your company has neither a registration number (SIRET) nor a VAT number. Add one in Your companies.'),
  'buyer-name': msg('The client has no name. Add it to the client.'),
  'buyer-country': msg('The country of the client is not known. Add it as the last line of their address.'),
  'buyer-vat': msg('A reverse charge invoice needs the VAT number of the client. Add it to the client.'),
  'payment-terms': msg('The invoice has neither a due date nor payment terms. Add one of them.'),
};

/** What was left out of, or changed in, a file that still passed. */
const WARNINGS: Record<string, string> = {
  'tax-name': msg('The tax is called {name} on the document. The file can only call it VAT.'),
  'seller-siret': msg('The SIRET of your company is not 14 digits (or a 9 digit SIREN), so it is written as typed.'),
  'seller-siren': msg('Your company has no SIRET. French e-invoicing needs the SIREN of the seller.'),
  'seller-vat-format': msg('Your VAT number does not start with a country code, so it is written as a tax number, not a VAT number.'),
  'buyer-vat-format': msg('The VAT number of the client does not start with a country code, so it is left out.'),
  'vat-left-out': msg('VAT does not apply to this document, so the VAT numbers are left out of the file.'),
  'deliver-to': msg('The delivery address does not end with its country, so it is left out.'),
  bank: msg('The bank details hold no IBAN, so they are left out of the file.'),
  'end-user': msg('Who the document is for ("For:") has no place in this format and is left out.'),
};

const say = (map: Record<string, string>, issue: FacturXIssue) => (issue.code in map ? tr(map[issue.code], issue.vars) : issue.message);

export const facturXProblemText = (issue: FacturXIssue) => say(PROBLEMS, issue);
export const facturXWarningText = (issue: FacturXIssue) => say(WARNINGS, issue);
/** The codes that have a sentence, for the test that keeps this file and lib/facturx.ts together. */
export const FACTURX_WORDED = { problems: Object.keys(PROBLEMS), warnings: Object.keys(WARNINGS) };
