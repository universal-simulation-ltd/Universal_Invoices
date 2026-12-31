// Fill a French company in from its SIREN, its SIRET or its name (James,
// 2026-12-31). The French government's open company search answers the browser
// directly: no key, no server of ours in between. Only the number or the name
// is sent, and only when Look up is pressed.
//
// Someone who asked for their details to be kept off the public register is
// "non-diffusible": nothing about them is read or shown.
//
// Pure (the fetcher is passed in), so the tests run it in Node. The filling
// rules are companiesHouse.ts's `planFill`.

import type { AddressParts } from './address';

const SEARCH_URL = 'https://recherche-entreprises.api.gouv.fr/search';
/** How many names a search offers. */
export const NAME_CHOICES = 5;
/** The search refuses fewer letters than this. */
export const NAME_MIN = 3;
const LA_POSTE = '356000000';

const digits = (raw: string) => raw.replace(/[\s.\u00a0-]/g, '');

/** The Luhn check both numbers carry. */
export function luhn(number: string): boolean {
  if (!/^\d+$/.test(number)) return false;
  let sum = 0;
  for (let i = 0; i < number.length; i++) {
    let d = Number(number[number.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/** "552 032 534" → "552032534"; null when it is not a SIREN. */
export function sirenNumber(raw: string): string | null {
  const n = digits(raw);
  return /^\d{9}$/.test(n) && luhn(n) ? n : null;
}

/**
 * "552 032 534 00703" → "55203253400703"; null when it is not a SIRET. La
 * Poste's own establishments are the one exception to Luhn: theirs are right
 * when the digits add up to a multiple of 5.
 */
export function siretNumber(raw: string): string | null {
  const n = digits(raw);
  if (!/^\d{14}$/.test(n)) return null;
  if (luhn(n)) return n;
  const sum = [...n].reduce((a, d) => a + Number(d), 0);
  return n.startsWith(LA_POSTE) && sum % 5 === 0 ? n : null;
}

/**
 * The intra-community VAT number a SIREN gives: FR, a two-digit key, the
 * SIREN. Worked out, not looked up: a firm that is not registered for VAT has
 * no VAT number, whatever this says.
 */
export function frenchVatNumber(siren: string): string | null {
  if (!/^\d{9}$/.test(siren)) return null;
  const key = (12 + 3 * (Number(siren) % 97)) % 97;
  return `FR${String(key).padStart(2, '0')}${siren}`;
}

/** "55203253400703" → "552 032 534 00703", as the SIRET box shows one. */
export const showSiret = (siret: string) => siret.replace(/^(\d{3})(\d{3})(\d{3})(\d{5})$/, '$1 $2 $3 $4');

export type FranceQuery = { kind: 'siren' | 'siret'; number: string } | { kind: 'name'; text: string };
export type FranceProblem = 'invalid' | 'short' | 'not_found' | 'no_name' | 'unpublished' | 'unavailable';

/**
 * What Look up asks: the number when one is typed, else the name. A typed
 * number that is not a SIREN or a SIRET is a mistake to point out, never a
 * reason to search for something else.
 */
export function franceQuery(number: string, name: string): FranceQuery | { problem: 'invalid' | 'short' } {
  if (number.trim()) {
    const siret = siretNumber(number);
    if (siret) return { kind: 'siret', number: siret };
    const siren = sirenNumber(number);
    return siren ? { kind: 'siren', number: siren } : { problem: 'invalid' };
  }
  const text = name.trim().replace(/\s+/g, ' ');
  return text.replace(/[^\p{L}\p{N}]/gu, '').length >= NAME_MIN ? { kind: 'name', text } : { problem: 'short' };
}

export interface FrenchCompany {
  siren: string;
  /** The establishment the address is for: the one asked for, else the head office. */
  siret: string;
  name: string;
  /** False when the register lists it as closed. */
  active: boolean;
  /** Null when the address is not in France, or there is none. */
  parts: AddressParts | null;
  /** Worked out from the SIREN (`frenchVatNumber`). */
  vat: string;
}

export type FranceResult = { ok: true; companies: FrenchCompany[]; total: number } | { ok: false; reason: FranceProblem };

type Json = Record<string, unknown>;
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const published = (v: unknown) => v === 'O';

function addressOf(e: Json): AddressParts | null {
  if (text(e.code_pays_etranger) || text(e.libelle_pays_etranger) || text(e.libelle_commune_etranger)) return null;
  const postcode = text(e.code_postal);
  const town = text(e.libelle_commune);
  const number = [text(e.numero_voie), text(e.dernier_numero_voie)].filter(Boolean).join('-');
  let line1 = [number, text(e.indice_repetition), text(e.type_voie), text(e.libelle_voie)].filter(Boolean).join(' ');
  // An establishment that is not the head office comes as one line only.
  if (!line1 && text(e.adresse)) {
    const whole = text(e.adresse);
    const tail = `${postcode} ${town}`.trim();
    line1 = tail && whole.toUpperCase().endsWith(tail.toUpperCase()) ? whole.slice(0, whole.length - tail.length).trim() : '';
  }
  if (!line1 || !postcode || !town) return null;
  const line2 = [text(e.complement_adresse), text(e.distribution_speciale)].filter(Boolean).join(', ');
  return { line1, ...(line2 ? { line2 } : {}), postcode, town };
}

/**
 * One of the search's results → a company. 'unpublished' when it, or the
 * establishment read, is not fully public; null when it is not a company at
 * all. `siret` picks one establishment; without it, the head office.
 */
export function readFrenchCompany(data: unknown, siret?: string): FrenchCompany | 'unpublished' | null {
  const d = (data ?? {}) as Json;
  const siren = text(d.siren);
  if (!/^\d{9}$/.test(siren)) return null;
  // Fail closed: anything but a plain "O" (published) is treated as private.
  if (!published(d.statut_diffusion)) return 'unpublished';
  const seat = (d.siege ?? {}) as Json;
  const matches = Array.isArray(d.matching_etablissements) ? (d.matching_etablissements as Json[]) : [];
  const place = siret && text(seat.siret) !== siret ? matches.find((m) => text(m?.siret) === siret) : seat;
  if (!place || !/^\d{14}$/.test(text(place.siret))) return null;
  if (!published(place.statut_diffusion_etablissement)) return 'unpublished';
  const name = text(d.nom_raison_sociale) || text(d.nom_complet);
  if (!name || /non[- ]diffusible/i.test(name)) return 'unpublished';
  return { siren, siret: text(place.siret), name, active: text(d.etat_administratif) !== 'C' && text(place.etat_administratif) !== 'F', parts: addressOf(place), vat: frenchVatNumber(siren)! };
}

/**
 * Asks the register. A number answers with its one company or a reason; a name
 * answers with the first few that are public, to choose from.
 */
export async function lookUpFrance(query: FranceQuery, fetcher: typeof fetch = fetch): Promise<FranceResult> {
  // minimal + include: the people who run the company are never asked for.
  const params = new URLSearchParams({ q: query.kind === 'name' ? query.text : query.number, page: '1', per_page: String(query.kind === 'name' ? NAME_CHOICES : 1), minimal: 'true', include: 'siege,matching_etablissements' });
  try {
    const res = await fetcher(`${SEARCH_URL}?${params}`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (res.status === 400) return { ok: false, reason: query.kind === 'name' ? 'short' : 'invalid' };
    if (!res.ok) return { ok: false, reason: 'unavailable' };
    const body = (await res.json()) as Json;
    const results = Array.isArray(body.results) ? body.results : [];
    if (query.kind === 'name') {
      const companies = results.map((r) => readFrenchCompany(r)).filter((c): c is FrenchCompany => !!c && c !== 'unpublished');
      const total = typeof body.total_results === 'number' ? body.total_results : companies.length;
      return companies.length ? { ok: true, companies, total } : { ok: false, reason: 'no_name' };
    }
    // The search is full text: only the company with this very SIREN is an answer.
    const siren = query.number.slice(0, 9);
    const hit = results.find((r) => text((r as Json)?.siren) === siren);
    if (!hit) return { ok: false, reason: 'not_found' };
    const company = readFrenchCompany(hit, query.kind === 'siret' ? query.number : undefined);
    if (company === 'unpublished') return { ok: false, reason: 'unpublished' };
    return company ? { ok: true, companies: [company], total: 1 } : { ok: false, reason: 'not_found' };
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
}

/**
 * Spaces requests out: a press sooner than `gap` after the last waits for the
 * rest of it. Typing never sends anything; this is for a button pressed twice.
 */
export function spacer(gap: number, now: () => number = Date.now) {
  let next = 0;
  return async () => {
    const wait = next - now();
    next = Math.max(now(), next) + gap;
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  };
}
