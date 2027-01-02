// Where a company is registered, the numbers it is known by there, and the
// legal footer and tax wording made from them (James, 2026-11-30: "under
// company name ask for registered country (and then set text to appropriate
// e.g. CRN or SIRET etc, company registration number, VAT registration
// number, then a more button showing EORI (if applicable) and anything else
// relevant to the country"; "legal footer can be auto with a customise
// button"; "make sure the 'No VAT - export' only shows French if country is
// marked as France"). Pure.

import { EU } from './countries';
import type { BusinessDocLanguage, TaxMode } from './types';
import { msg } from '../i18n/tr';

/** The keys a company's `legalIds` can hold. */
export type LegalIdKey =
  | 'registration'
  | 'vat'
  | 'eori'
  | 'jurisdiction'
  | 'legalForm'
  | 'capital'
  | 'rcs'
  | 'ape'
  | 'court'
  | 'taxNumber'
  | 'directors'
  | 'pan'
  | 'iec'
  | 'state'
  | 'acn';
export type LegalIds = Partial<Record<LegalIdKey, string>>;

export interface LegalIdField {
  key: LegalIdKey;
  label: string;
  placeholder?: string;
  hint?: string;
  /** Behind "More": the ones fewer companies need. */
  more?: boolean;
}

const eori: LegalIdField = { key: 'eori', label: msg('EORI number'), hint: msg('For customs, if you send goods abroad.'), more: true };

/** The fields for a registered country. */
export function legalIdFields(country: string | undefined): LegalIdField[] {
  switch (country) {
    case 'GB':
      return [
        { key: 'registration', label: msg('Company number (CRN)'), placeholder: '12345678' },
        { key: 'vat', label: msg('VAT registration number'), placeholder: 'GB123456789' },
        { ...eori, placeholder: 'GB123456789000' },
        { key: 'jurisdiction', label: msg('Registered in'), placeholder: 'England and Wales', hint: msg('Worked out from the company number when empty (SC Scotland, NI Northern Ireland).'), more: true },
      ];
    case 'FR':
      return [
        { key: 'registration', label: 'SIRET', placeholder: '123 456 789 00012' },
        { key: 'vat', label: 'Numéro de TVA intracommunautaire', placeholder: 'FR12 123456789' },
        { key: 'rcs', label: 'RCS (city)', placeholder: 'RCS Paris', more: true },
        { key: 'legalForm', label: msg('Legal form'), placeholder: 'SAS, SARL…', more: true },
        { key: 'capital', label: msg('Share capital (capital social)'), placeholder: '10 000 €', more: true },
        { key: 'ape', label: msg('APE / NAF code'), placeholder: '6201Z', more: true },
        { ...eori, placeholder: 'FR12345678900012' },
      ];
    case 'IE':
      return [
        { key: 'registration', label: msg('CRO number'), placeholder: '123456' },
        { key: 'vat', label: msg('VAT number'), placeholder: 'IE1234567T' },
        eori,
      ];
    case 'DE':
      return [
        { key: 'registration', label: msg('Handelsregister number'), placeholder: 'HRB 12345' },
        { key: 'vat', label: msg('USt-IdNr. (VAT ID)'), placeholder: 'DE123456789' },
        { key: 'court', label: msg('Registergericht (court)'), placeholder: 'Amtsgericht München', more: true },
        { key: 'taxNumber', label: msg('Steuernummer (tax number)'), more: true },
        { key: 'directors', label: msg('Geschäftsführer (managing directors)'), more: true },
        eori,
      ];
    case 'US':
      return [
        { key: 'registration', label: 'EIN', placeholder: '12-3456789' },
        { key: 'vat', label: msg('Sales tax permit number'), hint: msg('If your state gives you one.') },
        { key: 'state', label: msg('State of incorporation'), placeholder: 'Delaware', more: true },
        eori,
      ];
    case 'IN':
      return [
        { key: 'registration', label: msg('CIN (Corporate Identity Number)'), placeholder: 'U72900MH2020PTC123456' },
        { key: 'vat', label: 'GSTIN', placeholder: '27AAAAA0000A1Z5' },
        { key: 'pan', label: 'PAN', placeholder: 'AAAAA0000A', more: true },
        { key: 'iec', label: msg('IEC (Import Export Code)'), more: true },
      ];
    case 'ES':
      return [{ key: 'registration', label: 'CIF / NIF' }, { key: 'vat', label: msg('NIF-IVA (VAT number)'), placeholder: 'ESB12345678' }, eori];
    case 'IT':
      return [{ key: 'registration', label: msg('REA number') }, { key: 'vat', label: 'Partita IVA', placeholder: 'IT12345678901' }, eori];
    case 'NL':
      return [{ key: 'registration', label: msg('KvK number') }, { key: 'vat', label: msg('BTW-id (VAT number)'), placeholder: 'NL123456789B01' }, eori];
    case 'BE':
      return [{ key: 'registration', label: msg('Enterprise number (KBO / BCE)') }, { key: 'vat', label: msg('VAT number'), placeholder: 'BE0123456789' }, eori];
    case 'CH':
      return [{ key: 'registration', label: 'UID', placeholder: 'CHE-123.456.789' }, { key: 'vat', label: msg('VAT number (MWST / TVA)'), placeholder: 'CHE-123.456.789 MWST' }, eori];
    case 'CA':
      return [{ key: 'registration', label: msg('Business Number (BN)') }, { key: 'vat', label: msg('GST/HST number') }];
    case 'AU':
      return [{ key: 'registration', label: 'ABN' }, { key: 'vat', label: msg('GST registration'), hint: msg('Usually your ABN.') }, { key: 'acn', label: 'ACN', more: true }];
    default:
      return [
        { key: 'registration', label: msg('Company registration number') },
        { key: 'vat', label: country && EU.has(country) ? 'VAT number' : 'VAT / tax number' },
        ...(country && EU.has(country) ? [eori] : [{ ...eori, hint: msg('If you trade with the EU or the UK.') }]),
      ];
  }
}

/** Where a UK company is registered, from its number's prefix (Companies House). */
export function ukJurisdiction(number: string | undefined, override?: string): string {
  if (override?.trim()) return override.trim();
  const n = (number ?? '').trim().toUpperCase();
  if (/^(SC|SO|SL|SZ|SA|SF|SP|SR|SE|SG|SI)/.test(n)) return 'Scotland';
  if (/^(NI|NC|NF|NL|NO|NP|NR|NZ|R0)/.test(n)) return 'Northern Ireland';
  return 'England and Wales';
}

/** Where a UK company is registered, in each language. French and Portuguese carry the second country's preposition. */
const UK_JURISDICTIONS: Record<string, Record<Exclude<BusinessDocLanguage, 'en'>, string>> = {
  'England and Wales': { fr: 'Angleterre et au pays de Galles', es: 'Inglaterra y Gales', it: 'Inghilterra e Galles', de: 'England und Wales', pt: 'Inglaterra e no País de Gales' },
  Scotland: { fr: 'Écosse', es: 'Escocia', it: 'Scozia', de: 'Schottland', pt: 'na Escócia' },
  'Northern Ireland': { fr: 'Irlande du Nord', es: 'Irlanda del Norte', it: 'Irlanda del Nord', de: 'Nordirland', pt: 'na Irlanda do Norte' },
};

/**
 * The footer's words in each document language. The language changes the
 * words only: the numbers stay those of the country the company is registered
 * in, and a name that country gives a number (SIRET, EIN, "Sales tax permit")
 * is not translated.
 */
interface FooterWords {
  /** "Registered in … No. …"; `where` is already in this language when it is one we know. */
  registered: (where: string, no: string) => string;
  ireland: string;
  vat: string;
  /** The VAT number on a French company's own footer. */
  vatFr: string;
  /** …and on a German one's. */
  vatDe: string;
  companyNo: string;
  office: string;
  capital: (amount: string) => string;
  taxNo: string;
  director: string;
  usState: (state: string) => string;
  salesTax: string;
  /** The label above the sender's number: registrationLine. */
  senderNo: string;
  /** What goes between a label and its value. */
  colon: string;
}
const FOOTER_WORDS: Record<BusinessDocLanguage, FooterWords> = {
  en: {
    registered: (where, no) => `Registered in ${where} No. ${no}`,
    ireland: 'Ireland',
    vat: 'VAT No.',
    vatFr: 'VAT No.',
    vatDe: 'VAT ID',
    companyNo: 'Company No.',
    office: 'Registered office',
    capital: (x) => `share capital ${x}`,
    taxNo: 'Tax No.',
    director: 'Managing director',
    usState: (x) => `A ${x} corporation`,
    salesTax: 'Sales tax permit',
    senderNo: 'Company no.',
    colon: ': ',
  },
  fr: {
    registered: (where, no) => `Société immatriculée en ${where} sous le n° ${no}`,
    ireland: 'Irlande',
    vat: 'TVA',
    vatFr: 'TVA intracommunautaire',
    vatDe: 'TVA',
    companyNo: 'N° d’immatriculation',
    office: 'Siège social',
    capital: (x) => `au capital de ${x}`,
    taxNo: 'N° fiscal',
    director: 'Gérant',
    usState: (x) => `Société de l’État de ${x}`,
    salesTax: 'N° de taxe',
    senderNo: 'N° d’immatriculation',
    colon: ' : ',
  },
  es: {
    registered: (where, no) => `Sociedad inscrita en ${where} con el n.º ${no}`,
    ireland: 'Irlanda',
    vat: 'NIF-IVA',
    vatFr: 'NIF-IVA',
    vatDe: 'NIF-IVA',
    companyNo: 'N.º de registro',
    office: 'Domicilio social',
    capital: (x) => `capital social: ${x}`,
    taxNo: 'N.º fiscal',
    director: 'Administrador',
    usState: (x) => `Sociedad constituida en ${x}`,
    salesTax: 'Sales tax permit',
    senderNo: 'N.º de registro',
    colon: ': ',
  },
  it: {
    registered: (where, no) => `Società registrata in ${where} al n. ${no}`,
    ireland: 'Irlanda',
    vat: 'P. IVA',
    vatFr: 'P. IVA',
    vatDe: 'P. IVA',
    companyNo: 'N. di registrazione',
    office: 'Sede legale',
    capital: (x) => `capitale sociale: ${x}`,
    taxNo: 'N. fiscale',
    director: 'Amministratore',
    usState: (x) => `Società costituita in ${x}`,
    salesTax: 'Sales tax permit',
    senderNo: 'N. di registrazione',
    colon: ': ',
  },
  de: {
    registered: (where, no) => `Eingetragen in ${where} unter Nr. ${no}`,
    ireland: 'Irland',
    vat: 'USt-IdNr.',
    vatFr: 'USt-IdNr.',
    vatDe: 'USt-IdNr.',
    companyNo: 'Registernummer',
    office: 'Sitz der Gesellschaft',
    capital: (x) => `Gesellschaftskapital: ${x}`,
    taxNo: 'Steuernummer',
    director: 'Geschäftsführer',
    usState: (x) => `Gesellschaft nach dem Recht von ${x}`,
    salesTax: 'Sales tax permit',
    senderNo: 'Registernummer',
    colon: ': ',
  },
  pt: {
    registered: (where, no) => `Sociedade registada ${/^(?:na|no|em) /.test(where) ? '' : 'em '}${where} com o n.º ${no}`,
    ireland: 'na Irlanda',
    vat: 'N.º de IVA',
    vatFr: 'N.º de IVA',
    vatDe: 'N.º de IVA',
    companyNo: 'N.º de registo',
    office: 'Sede social',
    capital: (x) => `capital social: ${x}`,
    taxNo: 'N.º fiscal',
    director: 'Gerente',
    usState: (x) => `Sociedade constituída em ${x}`,
    salesTax: 'Sales tax permit',
    senderNo: 'N.º de registo',
    colon: ': ',
  },
};

/** What each country calls its company number; anywhere else it is "Company no.". */
const REGISTRATION_NAME: Record<string, string> = {
  FR: 'SIRET',
  IE: 'CRO no.',
  US: 'EIN',
  IN: 'CIN',
  ES: 'CIF / NIF',
  IT: 'REA',
  NL: 'KvK',
  CH: 'UID',
  CA: 'BN',
  AU: 'ABN',
};

/**
 * The company number for the sender's column, with its label: "SIRET: 123…",
 * "Company no.: 12345678" (James, 2026-12-21: the company number and VAT in
 * the left column by default). A number typed with its own label
 * ("SIRET 123…") does not get a second one.
 */
export function registrationLine(ids: LegalIds | undefined, country: string | undefined, language: BusinessDocLanguage = 'en'): string | undefined {
  const reg = id(ids, 'registration');
  if (!reg) return undefined;
  if (country === 'DE' && /^HR[AB]\b/i.test(reg)) return reg;
  const label = (country && REGISTRATION_NAME[country]) || FOOTER_WORDS[language].senderNo;
  const number = reg.toLowerCase().startsWith(label.toLowerCase()) ? reg.slice(label.length).replace(/^[\s:]+/, '') : reg;
  return `${label}${FOOTER_WORDS[language].colon}${number}`;
}

/** The sender's own number lines in a printed column, to tell them from its address. */
export const SENDER_NUMBER_LINE = new RegExp(
  `^(?:vat no\\.?|n° tva|nif-iva|p\\. iva|ust-idnr\\.?|n\\.º de iva|company no\\.?|n° d[’']immatriculation|n\\.º de registr?o|n\\. di registrazione|registernummer|${Object.values(REGISTRATION_NAME).map((l) => l.replace(/[.]/g, '\\.')).join('|')})\\s*:|^HR[AB]\\s*\\d`,
  'i',
);

/** What the legal footer is made from. */
export interface FooterSource {
  name: string;
  registeredCountry?: string;
  legalIds?: LegalIds;
  /** The printed address lines (the registered office). */
  address: string[];
}

const id = (ids: LegalIds | undefined, k: LegalIdKey) => ids?.[k]?.trim() ?? '';
const dot = (...xs: string[]) => xs.filter(Boolean).join(' · ');

/**
 * The automatic legal footer (the first line prints bold — the registered
 * name). UK: "Registered in England and Wales No. 12345678 · VAT No.
 * GB123456789"; France: "SAS au capital de 10 000 € · SIRET … · RCS Paris ·
 * TVA FR…"; then the registered office on one line.
 */
export function autoFooter(src: FooterSource, language: BusinessDocLanguage = 'en'): string[] {
  const w = FOOTER_WORDS[language];
  const ids = src.legalIds;
  const c = src.registeredCountry;
  const reg = id(ids, 'registration');
  const vat = id(ids, 'vat');
  const eoriNo = id(ids, 'eori');
  const office = src.address.map((l) => l.trim()).filter(Boolean).join(', ');
  const eoriPart = eoriNo && `EORI ${eoriNo}`;
  let numbers: string;
  let name = src.name.trim();
  switch (c) {
    case 'GB': {
      const where = ukJurisdiction(reg, id(ids, 'jurisdiction'));
      numbers = dot(
        reg && w.registered((language !== 'en' && UK_JURISDICTIONS[where]?.[language]) || where, reg),
        vat && `${w.vat} ${vat}`,
        eoriPart,
      );
      break;
    }
    case 'FR': {
      const form = id(ids, 'legalForm');
      const capital = id(ids, 'capital');
      if (form || capital) name = dot(name, [form, capital && w.capital(capital)].filter(Boolean).join(' '));
      numbers = dot(reg && `SIRET ${reg}`, id(ids, 'rcs'), id(ids, 'ape') && `APE ${id(ids, 'ape')}`, vat && `${w.vatFr} ${vat}`, eoriPart);
      break;
    }
    case 'DE': {
      const court = id(ids, 'court');
      numbers = dot(
        [court, reg].filter(Boolean).join(', '),
        vat && `${w.vatDe} ${vat}`,
        id(ids, 'taxNumber') && `${w.taxNo} ${id(ids, 'taxNumber')}`,
        id(ids, 'directors') && `${w.director}: ${id(ids, 'directors')}`,
        eoriPart,
      );
      break;
    }
    case 'IE':
      numbers = dot(reg && (language === 'fr' ? `Immatriculée en Irlande sous le n° ${reg}` : w.registered(w.ireland, reg)), vat && `${w.vat} ${vat}`, eoriPart);
      break;
    case 'US':
      numbers = dot(id(ids, 'state') && w.usState(id(ids, 'state')), reg && `EIN ${reg}`, vat && `${w.salesTax} ${vat}`, eoriPart);
      break;
    case 'IN':
      numbers = dot(reg && `CIN ${reg}`, vat && `GSTIN ${vat}`, id(ids, 'pan') && `PAN ${id(ids, 'pan')}`, id(ids, 'iec') && `IEC ${id(ids, 'iec')}`);
      break;
    case 'AU':
      numbers = dot(reg && `ABN ${reg}`, id(ids, 'acn') && `ACN ${id(ids, 'acn')}`);
      break;
    default:
      numbers = dot(reg && `${w.companyNo} ${reg}`, vat && `${w.vat} ${vat}`, eoriPart);
  }
  const officeLine = office && `${w.office}${w.colon}${office}`;
  return [name, numbers, officeLine].filter(Boolean);
}

// ── Tax wording ──────────────────────────────────────────────────────────────

/** The French mention for an export — printed only for a company registered in France. */
export const EXPORT_NOTE_FR = 'Exonération de TVA, art. 262 I du CGI';
/** Goods between mainland France and its overseas departments: an export (lib/overseas.ts). */
export const OVERSEAS_GOODS_NOTE_FR = 'Exonération de TVA, art. 262, I et 294, 2 du CGI';
/** A service to a business in French Guiana or Mayotte. */
export const OVERSEAS_SERVICE_NOTE_FR = 'TVA non applicable, art. 259, 1° et 294, 1 du CGI';
/** A company in French Guiana or Mayotte, selling there. */
export const NOT_APPLICABLE_NOTE_FR = 'TVA non applicable, art. 294, 1 du CGI';
const REVERSE_NOTE_FR = 'Autoliquidation — TVA due par le preneur, art. 283-2 du CGI';

/**
 * The same wording in the other document languages. `reverse` is the usual
 * mention for an invoice under the VAT Directive (Art. 226, point 11a) in that
 * language. Written from general knowledge, not read on EUR-Lex.
 */
const NOTE_WORDS: Record<Exclude<BusinessDocLanguage, 'en'>, { reverse: string; euExport: string; ukExport: string; noTax: (name: string) => string; vat: string; article: (n: number) => string }> = {
  // For a company registered outside France. A French one has its own mentions, above.
  fr: {
    reverse: 'Autoliquidation',
    euExport: 'Exonération de TVA : exportation hors de l’UE',
    ukExport: 'TVA au taux zéro : exportation de biens hors du Royaume-Uni',
    noTax: (name) => `Sans ${name} : exportation`,
    vat: 'TVA',
    article: (n) => `art. ${n} de la directive 2006/112/CE`,
  },
  es: {
    reverse: 'Inversión del sujeto pasivo',
    euExport: 'Exento de IVA: exportación fuera de la UE',
    ukExport: 'IVA a tipo cero: exportación de bienes fuera del Reino Unido',
    noTax: (name) => `Sin ${name}: exportación`,
    vat: 'IVA',
    article: (n) => `art. ${n} de la Directiva 2006/112/CE`,
  },
  it: {
    reverse: 'Inversione contabile',
    euExport: 'Esente da IVA: esportazione fuori dall’UE',
    ukExport: 'IVA ad aliquota zero: esportazione di beni fuori dal Regno Unito',
    noTax: (name) => `Senza ${name}: esportazione`,
    vat: 'IVA',
    article: (n) => `art. ${n} della direttiva 2006/112/CE`,
  },
  de: {
    reverse: 'Steuerschuldnerschaft des Leistungsempfängers',
    euExport: 'Steuerfreie Ausfuhrlieferung',
    ukExport: 'Umsatzsteuer zum Nullsatz: Ausfuhr von Waren aus dem Vereinigten Königreich',
    noTax: (name) => `Ohne ${name}: Ausfuhr`,
    vat: 'MwSt.',
    article: (n) => `Art. ${n} der Richtlinie 2006/112/EG`,
  },
  pt: {
    reverse: 'Autoliquidação',
    euExport: 'Isento de IVA: exportação para fora da UE',
    ukExport: 'IVA à taxa zero: exportação de bens para fora do Reino Unido',
    noTax: (name) => `Sem ${name}: exportação`,
    vat: 'IVA',
    article: (n) => `artigo ${n}.º da Diretiva 2006/112/CE`,
  },
};
const NOTE_LANGUAGES: BusinessDocLanguage[] = ['en', 'fr', 'es', 'it', 'de', 'pt'];

/**
 * What a document prints under its totals when it charges no tax, for the
 * company's registered country. The French tax code is cited only for France
 * (James, 2026-11-30); elsewhere the wording is in the document's own language
 * (French too: James, 2027-01-02). The language never brings in a law:
 * the article named is the one the company's own country goes by.
 */
export function defaultTaxNote(mode: TaxMode, country: string | undefined, taxName = 'VAT', language: BusinessDocLanguage = 'en'): string {
  if (mode === 'standard') return '';
  // The overseas departments print the French wording; VAT does not apply in the last two.
  if ((country === 'GF' || country === 'YT') && mode === 'export-exempt') return NOT_APPLICABLE_NOTE_FR;
  if (country && ['FR', 'GP', 'MQ', 'RE', 'GF', 'YT'].includes(country)) return mode === 'export-exempt' ? EXPORT_NOTE_FR : REVERSE_NOTE_FR;
  const words = language === 'en' ? undefined : NOTE_WORDS[language];
  if (words) {
    const eu = country && EU.has(country);
    if (mode === 'reverse-charge') return `${words.reverse} (${eu ? words.article(196) : 'reverse charge'})`;
    if (eu) return `${words.euExport} (${words.article(146)})`;
    return country === 'GB' ? words.ukExport : words.noTax(taxName === 'VAT' ? words.vat : taxName);
  }
  if (country === 'GB') return mode === 'export-exempt' ? 'Zero-rated for VAT: export of goods outside the UK' : 'Reverse charge: customer to account for VAT to HMRC';
  if (country && EU.has(country)) {
    return mode === 'export-exempt'
      ? 'VAT exempt: export outside the EU (Art. 146, Directive 2006/112/EC)'
      : 'Reverse charge: VAT to be accounted for by the customer (Art. 196, Directive 2006/112/EC)';
  }
  return mode === 'export-exempt' ? `No ${taxName}: export` : `Reverse charge: ${taxName} to be accounted for by the customer`;
}

const KNOWN_NOTES = new Set<string>([EXPORT_NOTE_FR, REVERSE_NOTE_FR, OVERSEAS_GOODS_NOTE_FR, OVERSEAS_SERVICE_NOTE_FR, NOT_APPLICABLE_NOTE_FR]);
for (const c of [undefined, 'GB', 'DE', 'US']) for (const m of ['export-exempt', 'reverse-charge'] as const) for (const t of ['VAT', 'GST', 'Sales tax']) for (const l of NOTE_LANGUAGES) KNOWN_NOTES.add(defaultTaxNote(m, c, t, l));

/**
 * The wording once the document's language changed. Only the plain wording for
 * this mode and country follows, from whichever language it was in: your own
 * words, and the ones an overseas answer wrote, stay as they are.
 */
export function taxNoteInLanguage(note: string, mode: TaxMode, country: string | undefined, taxName: string | undefined, language: BusinessDocLanguage): string {
  const name = taxName?.trim() || 'VAT';
  return mode !== 'standard' && NOTE_LANGUAGES.some((l) => defaultTaxNote(mode, country, name, l) === note.trim()) ? defaultTaxNote(mode, country, name, language) : note;
}

// ── French late-payment wording ──────────────────────────────────────────────
// An invoice from a French company must state its late-payment penalty rate
// and its early-payment discount terms, and, to a business client, the fixed
// 40 € recovery charge. The rate is the one the Code de commerce recommends
// (the ECB's rate plus 10 points), which is above the legal floor of three
// times the legal interest rate; the sender can type another. Read on the
// government's pages on 2026-12-31 (checked there 2026-08-11 and 2026-08-07).
export const FR_INVOICE_RULES_URL = 'https://entreprendre.service-public.gouv.fr/vosdroits/F31808';
export const FR_LATE_PAYMENT_URL = 'https://entreprendre.service-public.gouv.fr/vosdroits/F23211';
const FR_LATE_PENALTY = 'Pénalités de retard : taux directeur de la BCE majoré de 10 points, exigibles sans rappel (art. L441-10 du Code de commerce).';
const FR_LATE_INDEMNITY = 'Indemnité forfaitaire pour frais de recouvrement : 40 € (art. D441-5 du Code de commerce).';
const FR_NO_DISCOUNT = 'Escompte pour paiement anticipé : néant.';

/** The wording for a French invoice. The 40 € charge can only be asked of a business client. */
export function frenchLateWording(business: boolean): string {
  return [FR_LATE_PENALTY, business ? FR_LATE_INDEMNITY : '', FR_NO_DISCOUNT].filter(Boolean).join(' ');
}

/** Whether the payment terms already carry it (either form, or the sender's own penalty wording). */
export const hasLateWording = (terms: string) => /p[ée]nalit[ée]s? de retard/i.test(terms);

/** The terms with the wording added after what is there. */
export function withLateWording(terms: string, business: boolean): string {
  if (hasLateWording(terms)) return terms;
  const own = terms.trim();
  // The terms end as a sentence before the wording starts.
  return [own && !/[.!?:;]$/.test(own) ? `${own}.` : own, frenchLateWording(business)].filter(Boolean).join(' ');
}

/** Where the company is registered is France or one of its overseas departments. */
export const isFrenchCompany = (country: string | undefined) => !!country && ['FR', 'GP', 'MQ', 'RE', 'GF', 'YT'].includes(country);

/** Whether the wording is one this app wrote (or none), so changing the mode or country may replace it. */
export const isDefaultTaxNote = (note: string | undefined) => !note?.trim() || KNOWN_NOTES.has(note.trim());
