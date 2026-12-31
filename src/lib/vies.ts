// Check an EU VAT number with the European Commission's VIES service (James,
// 2026-12-31). VIES does not answer a browser directly, so the question goes
// through a small route of the suite's own, as the UK look up does.
//
// ⚠️ SWITCHED OFF: that route does not exist yet. `VIES_URL` is null, so
// `viesAvailable()` is false and the app shows no VAT check. To switch it on,
// build the route and put its address here.
//
// The route this file expects (beside /api/companies-house on the open-source
// portal's Worker, e.g. https://opensource.unisim.co.uk/api/vies):
//   POST, JSON body { "countryCode": "DE", "vatNumber": "123456789" }
//   200  { "valid": true|false, "name": "…" | "", "address": "…" | "" }
//   400  the number cannot be one of that country's
//   429 / 502 / 503  VIES or the route is busy or down
// It keeps no copy and no log of the number, and answers `no-store`.
//
// Only the country and the VAT number are sent, and only when the button is
// pressed. Pure (the fetcher is passed in), so the tests run it in Node.

export const VIES_URL: string | null = null;

/** VAT number shapes, without the country prefix, as VIES takes them. Greece is EL. */
const SHAPES: Record<string, RegExp> = {
  AT: /^U\d{8}$/,
  BE: /^[01]\d{9}$/,
  BG: /^\d{9,10}$/,
  CY: /^\d{8}[A-Z]$/,
  CZ: /^\d{8,10}$/,
  DE: /^\d{9}$/,
  DK: /^\d{8}$/,
  EE: /^\d{9}$/,
  EL: /^\d{9}$/,
  ES: /^[A-Z0-9]\d{7}[A-Z0-9]$/,
  FI: /^\d{8}$/,
  FR: /^[A-HJ-NP-Z0-9]{2}\d{9}$/,
  HR: /^\d{11}$/,
  HU: /^\d{8}$/,
  IE: /^(\d{7}[A-Z]{1,2}|\d[A-Z+*]\d{5}[A-Z])$/,
  IT: /^\d{11}$/,
  LT: /^(\d{9}|\d{12})$/,
  LU: /^\d{8}$/,
  LV: /^\d{11}$/,
  MT: /^\d{8}$/,
  NL: /^\d{9}B\d{2}$/,
  PL: /^\d{10}$/,
  PT: /^\d{9}$/,
  RO: /^\d{2,10}$/,
  SE: /^\d{10}01$/,
  SI: /^\d{8}$/,
  SK: /^\d{10}$/,
};

/** The prefix VIES knows a country by: its code, but EL for Greece. */
const viesCode = (country: string) => (country === 'GR' ? 'EL' : country);

/** Whether the app can check a VAT number for this country now. */
export const viesAvailable = (country: string | undefined, url: string | null = VIES_URL): boolean => !!url && !!country && viesCode(country) in SHAPES;

export interface VatNumber {
  /** As VIES names the country: "DE", "EL". */
  countryCode: string;
  /** Without the prefix. */
  vatNumber: string;
}

/**
 * "de 123 456 789" → { DE, 123456789 }; null when it cannot be a VAT number of
 * that country, so nothing is sent. The prefix may be left out; another
 * country's prefix is a mistake.
 */
export function vatNumberFor(country: string, raw: string): VatNumber | null {
  const countryCode = viesCode(country.toUpperCase());
  const shape = SHAPES[countryCode];
  if (!shape) return null;
  let n = raw.replace(/[\s.\u00a0-]/g, '').toUpperCase();
  if (n.startsWith(countryCode) && shape.test(n.slice(2))) n = n.slice(2);
  return shape.test(n) ? { countryCode, vatNumber: n } : null;
}

export type ViesResult =
  /** `name` and `address` are empty where the country gives none (Germany, Spain). */
  { ok: true; valid: boolean; name: string; address: string } | { ok: false; reason: 'invalid' | 'unavailable' };

const given = (v: unknown) => {
  const t = typeof v === 'string' ? v.trim() : '';
  return /^-+$/.test(t) ? '' : t;
};

/** The route's answer → valid or not, with the name when VIES gives one; null when it is no answer. */
export function readVies(data: unknown): { valid: boolean; name: string; address: string } | null {
  const d = (data ?? {}) as Record<string, unknown>;
  if (typeof d.valid !== 'boolean') return null;
  // VIES writes an address over several lines, and starts some with a lone dot.
  const address = given(d.address).split(/\n+/).map((l) => l.trim()).filter((l) => l && l !== '.').join(', ');
  return { valid: d.valid, name: d.valid ? given(d.name) : '', address: d.valid ? address : '' };
}

export async function checkVat(country: string, raw: string, fetcher: typeof fetch = fetch, url: string | null = VIES_URL): Promise<ViesResult> {
  const number = vatNumberFor(country, raw);
  if (!number) return { ok: false, reason: 'invalid' };
  if (!url) return { ok: false, reason: 'unavailable' };
  try {
    const res = await fetcher(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(number), credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (res.status === 400) return { ok: false, reason: 'invalid' };
    if (!res.ok) return { ok: false, reason: 'unavailable' };
    const answer = readVies(await res.json());
    return answer ? { ok: true, ...answer } : { ok: false, reason: 'unavailable' };
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
}
