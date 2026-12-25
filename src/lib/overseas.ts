// VAT between mainland France and its overseas departments. "France" is one
// country on an address and three VAT areas:
//
//   Mainland (and Monaco)            20%
//   Guadeloupe, Martinique, Réunion  8.5% (2.1% reduced), CGI art. 296
//   French Guiana, Mayotte           VAT does not apply, CGI art. 294, 1
//
// Between them (BOI-TVA-GEO-20-40, in force from 24 July 2024):
//   goods     an exempt export, both ways (§60). Guadeloupe and Martinique are
//             one market: goods between those two are not exports.
//   services  not an export. To a business: the rate of the place the client
//             is established in, and the supplier charges it, with no reverse
//             charge (§120 to 130, §230). To a private person: the supplier's
//             own rate (§180).
// Some services have a place rule of their own (work on a building, transport,
// events), and what a document sells is not something the app knows. So it asks
// (components/TaxQuestion.tsx) and never picks by itself; where the text leaves
// a case open, there is a warning and no answer to pick. Pure.
//
//   https://bofip.impots.gouv.fr/bofip/792-PGP.html  (BOI-TVA-GEO-20-40)
//   https://bofip.impots.gouv.fr/bofip/341-PGP.html  (BOI-TVA-GEO-20)
//   https://bofip.impots.gouv.fr/bofip/343-PGP.html  (BOI-TVA-GEO-20-10, rates)

import { OVERSEAS_GOODS_NOTE_FR, OVERSEAS_SERVICE_NOTE_FR } from './legal';
import type { TaxMode, TaxSupply } from './types';

export const OVERSEAS_RULE_URL = 'https://bofip.impots.gouv.fr/bofip/792-PGP.html';

/** The normal VAT rate in Guadeloupe, Martinique and Réunion. */
export const OVERSEAS_RATE = 8.5;

const TAXED = new Set(['GP', 'MQ', 'RE']);
const UNTAXED = new Set(['GF', 'YT']);
/** The five departments, whose VAT rules are in this file. */
export const isOverseasDepartment = (code: string | undefined) => !!code && (TAXED.has(code) || UNTAXED.has(code));

/** The overseas place a French postcode is in: 97110 is Guadeloupe. */
function placeOfPostcode(postcode: string): string | undefined {
  // Saint-Barthélemy and Saint-Martin still use Guadeloupe's old codes.
  if (postcode === '97133') return 'BL';
  if (postcode === '97150') return 'MF';
  const byPrefix: Record<string, string> = {
    971: 'GP', 972: 'MQ', 973: 'GF', 974: 'RE', 975: 'PM', 976: 'YT', 977: 'BL', 978: 'MF', 980: 'MC', 986: 'WF', 987: 'PF', 988: 'NC',
  };
  return byPrefix[postcode.slice(0, 3)];
}

/** An address known to be French, narrowed to its overseas place by its postcode; else FR. */
export function frenchPlace(address: string[]): string {
  for (const line of [...address].reverse()) {
    // "97110 Pointe-à-Pitre", "BP 12, 97200 Fort-de-France", "F-97400 Saint-Denis"
    const m = /(?:^|[,\s])(?:F-?)?(9[78]\d{3})\s+\p{L}/iu.exec(line.trim());
    const place = m && placeOfPostcode(m[1]);
    if (place) return place;
  }
  return 'FR';
}

/** Which country's VAT applies there: Monaco counts as France and the Isle of Man as the UK (Directive 2006/112/EC, art. 7). */
export const vatPlace = (code: string) => (code === 'MC' ? 'FR' : code === 'IM' ? 'GB' : code);

const isFrench = (code: string) => code === 'FR' || isOverseasDepartment(code);

export interface OverseasAnswer {
  supply: Exclude<TaxSupply, 'checked'>;
  mode: TaxMode;
  /** For `standard`: a rate, or the company's own. */
  rate?: number | 'own';
  /** For the others: the wording printed under the totals. */
  note?: string;
}

/**
 * What has to be asked before a document from `ours` to `theirs` (both from
 * `vatPlace`) can have its VAT. `answers` is empty when the rule is not
 * clear enough to offer one. Undefined when there is nothing to ask.
 */
export function overseasQuestion(ours: string, theirs: string): { answers: OverseasAnswer[] } | undefined {
  if (ours === theirs || !isFrench(ours) || !isFrench(theirs)) return undefined;
  if (TAXED.has(ours) && TAXED.has(theirs) && ours !== 'RE' && theirs !== 'RE') return undefined;
  // From French Guiana or Mayotte the liability depends on more than the place.
  if (UNTAXED.has(ours)) return { answers: [] };
  const goods: OverseasAnswer = { supply: 'goods', mode: 'export-exempt', note: OVERSEAS_GOODS_NOTE_FR };
  if (UNTAXED.has(theirs)) return { answers: [goods, { supply: 'service-business', mode: 'export-exempt', note: OVERSEAS_SERVICE_NOTE_FR }] };
  return {
    answers: [
      goods,
      { supply: 'service-business', mode: 'standard', rate: theirs === 'FR' ? 20 : OVERSEAS_RATE },
      { supply: 'service-consumer', mode: 'standard', rate: 'own' },
    ],
  };
}

/** The same place, or Guadeloupe and Martinique, which are one market for VAT. */
export const sameVatMarket = (a: string, b: string) => a === b || ((a === 'GP' || a === 'MQ') && (b === 'GP' || b === 'MQ'));

/** The rate a company charges at home. A mainland 20% left on a company in the three departments is their 8.5%. */
export const ownRate = (place: string | undefined, defaultRate: number | undefined): number =>
  place && TAXED.has(place) ? (!defaultRate || defaultRate === 20 ? OVERSEAS_RATE : defaultRate) : (defaultRate ?? 20);

/** A department where French VAT does not apply at all. */
export const isUntaxedPlace = (code: string | undefined) => !!code && UNTAXED.has(code);
