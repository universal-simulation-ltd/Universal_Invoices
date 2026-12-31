// Units to pick from (James, 2026-11-03: "have the unit choice as dropdown,
// make sure english is in english; unit(s), day(s)…"). A line keeps the
// English singular ("day"); the PDF prints it in the document's language, one
// or many by the quantity — 1 day, 3 jours. Anything typed that is not on the
// list (or a unit from before the list) prints as it was written, and one
// written in either language ("unité", "days") is recognised as its unit.

import type { BusinessDocLanguage } from './types';
import { locale } from '../i18n/tr';

interface Unit {
  key: string;
  en: [string, string];
  fr: [string, string];
  es: [string, string];
  it: [string, string];
  de: [string, string];
  pt: [string, string];
}

export const UNITS: Unit[] = [
  { key: 'unit', en: ['unit', 'units'], fr: ['unité', 'unités'], es: ['unidad', 'unidades'], it: ['unità', 'unità'], de: ['Einheit', 'Einheiten'], pt: ['unidade', 'unidades'] },
  { key: 'item', en: ['item', 'items'], fr: ['article', 'articles'], es: ['artículo', 'artículos'], it: ['articolo', 'articoli'], de: ['Artikel', 'Artikel'], pt: ['artigo', 'artigos'] },
  { key: 'set', en: ['set', 'sets'], fr: ['lot', 'lots'], es: ['lote', 'lotes'], it: ['set', 'set'], de: ['Set', 'Sets'], pt: ['conjunto', 'conjuntos'] },
  { key: 'licence', en: ['licence', 'licences'], fr: ['licence', 'licences'], es: ['licencia', 'licencias'], it: ['licenza', 'licenze'], de: ['Lizenz', 'Lizenzen'], pt: ['licença', 'licenças'] },
  { key: 'seat', en: ['seat', 'seats'], fr: ['poste', 'postes'], es: ['puesto', 'puestos'], it: ['postazione', 'postazioni'], de: ['Platz', 'Plätze'], pt: ['posto', 'postos'] },
  { key: 'package', en: ['package', 'packages'], fr: ['forfait', 'forfaits'], es: ['paquete', 'paquetes'], it: ['pacchetto', 'pacchetti'], de: ['Paket', 'Pakete'], pt: ['pacote', 'pacotes'] },
  { key: 'session', en: ['session', 'sessions'], fr: ['séance', 'séances'], es: ['sesión', 'sesiones'], it: ['sessione', 'sessioni'], de: ['Sitzung', 'Sitzungen'], pt: ['sessão', 'sessões'] },
  { key: 'person', en: ['person', 'people'], fr: ['personne', 'personnes'], es: ['persona', 'personas'], it: ['persona', 'persone'], de: ['Person', 'Personen'], pt: ['pessoa', 'pessoas'] },
  { key: 'hour', en: ['hour', 'hours'], fr: ['heure', 'heures'], es: ['hora', 'horas'], it: ['ora', 'ore'], de: ['Stunde', 'Stunden'], pt: ['hora', 'horas'] },
  { key: 'half day', en: ['half day', 'half days'], fr: ['demi-journée', 'demi-journées'], es: ['media jornada', 'medias jornadas'], it: ['mezza giornata', 'mezze giornate'], de: ['halber Tag', 'halbe Tage'], pt: ['meio dia', 'meios dias'] },
  { key: 'day', en: ['day', 'days'], fr: ['jour', 'jours'], es: ['día', 'días'], it: ['giorno', 'giorni'], de: ['Tag', 'Tage'], pt: ['dia', 'dias'] },
  { key: 'week', en: ['week', 'weeks'], fr: ['semaine', 'semaines'], es: ['semana', 'semanas'], it: ['settimana', 'settimane'], de: ['Woche', 'Wochen'], pt: ['semana', 'semanas'] },
  { key: 'month', en: ['month', 'months'], fr: ['mois', 'mois'], es: ['mes', 'meses'], it: ['mese', 'mesi'], de: ['Monat', 'Monate'], pt: ['mês', 'meses'] },
  { key: 'year', en: ['year', 'years'], fr: ['an', 'ans'], es: ['año', 'años'], it: ['anno', 'anni'], de: ['Jahr', 'Jahre'], pt: ['ano', 'anos'] },
];

const fold = (s: string) => s.trim().toLowerCase().replace(/\(s\)$/, '').trim();
const BY_NAME = new Map<string, Unit>();
for (const u of UNITS) {
  // English and French names first, so a word two languages share ("set", "persona") keeps the unit it had.
  for (const name of [u.key, ...u.en, ...u.fr, ...u.es, ...u.it, ...u.de, ...u.pt]) if (!BY_NAME.has(fold(name))) BY_NAME.set(fold(name), u);
}

/** The list's unit a written one is, if any: "Days", "unité" and "day(s)" are all found. */
export function unitOf(written: string): Unit | undefined {
  return written.trim() ? BY_NAME.get(fold(written)) : undefined;
}

/** How the list shows a unit: "day(s)", "person / people". French in French; a
 *  unit prints in English or French, so every other language shows the English. */
export function unitLabel(u: Unit): string {
  const [one, many] = locale() === 'fr' ? u.fr : u.en;
  if (one === many) return one;
  return many === `${one}s` ? `${one}(s)` : `${one} / ${many}`;
}

/** A written unit as the app shows it: the list's label when it is one, else as written. */
export function shownUnit(written: string): string {
  const u = unitOf(written);
  return u ? unitLabel(u) : written;
}

/** A line's unit as its PDF prints it: in the document's language, one or many by the quantity. */
export function printedUnit(written: string, quantity: number, language: BusinessDocLanguage): string | undefined {
  const raw = written.trim();
  if (!raw) return undefined;
  const u = unitOf(raw);
  if (!u) return raw;
  const [one, many] = u[language] ?? u.en;
  return Math.abs(quantity) === 1 ? one : many;
}
