import { describe, expect, it, vi } from 'vitest';
import { planFill } from './companiesHouse';
import { franceQuery, frenchVatNumber, lookUpFrance, luhn, readFrenchCompany, showSiret, sirenNumber, siretNumber, spacer } from './franceLookup';
import { checkVat, readVies, vatNumberFor, viesAvailable, VIES_URL } from './vies';

// A large listed company, as the register published it on 2026-12-31 (trimmed).
const seat = {
  siret: '55203253400703',
  numero_voie: '59',
  dernier_numero_voie: '61',
  indice_repetition: null,
  type_voie: 'RUE',
  libelle_voie: 'LA FAYETTE',
  complement_adresse: null,
  code_postal: '75009',
  libelle_commune: 'PARIS',
  commune: '75109',
  code_pays_etranger: null,
  etat_administratif: 'A',
  statut_diffusion_etablissement: 'O',
  adresse: '59-61 RUE LA FAYETTE 75009 PARIS',
};
const result = { siren: '552032534', nom_complet: 'DANONE', nom_raison_sociale: 'DANONE', etat_administratif: 'A', statut_diffusion: 'O', siege: seat, matching_etablissements: [] as unknown[] };
const body = (results: unknown[], total = results.length) => ({ results, total_results: total, page: 1, per_page: 5 });
const respond = (status: number, data: unknown) => vi.fn(async () => new Response(JSON.stringify(data), { status })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;

describe('French company numbers', () => {
  it('checks a SIREN: 9 digits that pass Luhn', () => {
    expect(['552032534', '552 032 534', ' 552.032.534 ', '356000000', '732829320'].map(sirenNumber)).toEqual(['552032534', '552032534', '552032534', '356000000', '732829320']);
    for (const bad of ['', '552032535', '55203253', '5520325340', 'FR27552032534', 'abcdefghi']) expect(sirenNumber(bad)).toBeNull();
    expect(luhn('552032534')).toBe(true);
    expect(luhn('552032543')).toBe(false);
  });
  it('checks a SIRET: 14 digits that pass Luhn, or La Poste’s own rule', () => {
    expect(siretNumber('552 032 534 00703')).toBe('55203253400703');
    expect(siretNumber('35600000000048')).toBe('35600000000048');
    expect(siretNumber('55203253400704')).toBeNull();
    expect(siretNumber('552032534')).toBeNull();
    // La Poste: fails Luhn, but its digits add up to a multiple of 5 (3+5+6+1 = 15).
    expect(luhn('35600000000001')).toBe(false);
    expect(siretNumber('35600000000001')).toBe('35600000000001');
    // The same digits for anyone else, and a La Poste one that adds up to 16.
    expect(siretNumber('55203253400001')).toBeNull();
    expect(siretNumber('35600000000002')).toBeNull();
  });
  it('works the VAT number out from the SIREN', () => {
    // FR27552032534 is the number the register itself publishes for this SIREN.
    expect(frenchVatNumber('552032534')).toBe('FR27552032534');
    // 404833048 mod 97 = 56; (12 + 3 × 56) mod 97 = 83.
    expect(frenchVatNumber('404833048')).toBe('FR83404833048');
    // A key under 10 keeps its zero: 000000097 mod 97 = 0, so the key is 12; 000000030 gives (12 + 90) mod 97 = 05.
    expect(frenchVatNumber('000000030')).toBe('FR05000000030');
    expect(frenchVatNumber('5520325')).toBeNull();
    expect(showSiret('55203253400703')).toBe('552 032 534 00703');
  });
  it('asks by the number when one is typed, else by the name', () => {
    expect(franceQuery('552 032 534', 'Anything')).toEqual({ kind: 'siren', number: '552032534' });
    expect(franceQuery('55203253400703', '')).toEqual({ kind: 'siret', number: '55203253400703' });
    expect(franceQuery('', '  Danone   SA ')).toEqual({ kind: 'name', text: 'Danone SA' });
    // A wrong number is said so: the name is not searched instead.
    expect(franceQuery('552032535', 'Danone')).toEqual({ problem: 'invalid' });
    expect(franceQuery('', 'ab')).toEqual({ problem: 'short' });
    expect(franceQuery('', '& - .')).toEqual({ problem: 'short' });
  });
});

describe('Look up, from the French register', () => {
  it('reads a company: name, head office address, SIRET and worked-out VAT number', () => {
    expect(readFrenchCompany(result)).toEqual({ siren: '552032534', siret: '55203253400703', name: 'DANONE', active: true, parts: { line1: '59-61 RUE LA FAYETTE', postcode: '75009', town: 'PARIS' }, vat: 'FR27552032534' });
    expect(readFrenchCompany({ ...result, nom_raison_sociale: null, nom_complet: 'ATELIER EXEMPLE (AE)' })).toMatchObject({ name: 'ATELIER EXEMPLE (AE)' });
    expect(readFrenchCompany({ ...result, etat_administratif: 'C' })).toMatchObject({ active: false });
    expect(readFrenchCompany({ ...result, siege: { ...seat, complement_adresse: 'BATIMENT B', distribution_speciale: 'BP 12' } })).toMatchObject({ parts: { line2: 'BATIMENT B, BP 12' } });
    // A head office abroad: the numbers and the name, no address.
    expect(readFrenchCompany({ ...result, siege: { ...seat, code_pays_etranger: '99109', libelle_pays_etranger: 'ALLEMAGNE' } })).toMatchObject({ parts: null });
    expect(readFrenchCompany({})).toBeNull();
  });
  it('reads the establishment a SIRET names, from its one-line address', () => {
    const shop = { siret: '55203253400802', adresse: '17 BOULEVARD HAUSSMANN 75009 PARIS', code_postal: '75009', libelle_commune: 'PARIS', etat_administratif: 'A', statut_diffusion_etablissement: 'O' };
    expect(readFrenchCompany({ ...result, matching_etablissements: [shop] }, '55203253400802')).toMatchObject({ siret: '55203253400802', parts: { line1: '17 BOULEVARD HAUSSMANN', postcode: '75009', town: 'PARIS' } });
    expect(readFrenchCompany(result, '55203253400802')).toBeNull();
  });
  it('shows nothing of an entry that is not published', async () => {
    const person = { ...result, siren: '732829320', nom_complet: 'JEANNE EXEMPLE', nom_raison_sociale: null, statut_diffusion: 'P' };
    expect(readFrenchCompany(person)).toBe('unpublished');
    expect(readFrenchCompany({ ...result, statut_diffusion: undefined })).toBe('unpublished');
    expect(readFrenchCompany({ ...result, siege: { ...seat, statut_diffusion_etablissement: 'P' } })).toBe('unpublished');
    expect(readFrenchCompany({ ...result, nom_raison_sociale: '[NON-DIFFUSIBLE]' })).toBe('unpublished');
    expect(await lookUpFrance({ kind: 'siren', number: '732829320' }, respond(200, body([person])))).toEqual({ ok: false, reason: 'unpublished' });
    // In a search by name it is simply not among the choices.
    expect(await lookUpFrance({ kind: 'name', text: 'exemple' }, respond(200, body([person, result], 2)))).toMatchObject({ ok: true, companies: [{ name: 'DANONE' }] });
    expect(await lookUpFrance({ kind: 'name', text: 'exemple' }, respond(200, body([person])))).toEqual({ ok: false, reason: 'no_name' });
  });
  it('sends the number or the name, and nothing else', async () => {
    const sent = respond(200, body([result]));
    expect(await lookUpFrance({ kind: 'siren', number: '552032534' }, sent)).toMatchObject({ ok: true, total: 1, companies: [{ siret: '55203253400703' }] });
    const [url, init] = sent.mock.calls[0] as [string, RequestInit];
    const asked = new URL(url);
    expect(asked.origin + asked.pathname).toBe('https://recherche-entreprises.api.gouv.fr/search');
    expect(Object.fromEntries(asked.searchParams)).toEqual({ q: '552032534', page: '1', per_page: '1', minimal: 'true', include: 'siege,matching_etablissements' });
    expect(init).toEqual({ credentials: 'omit', referrerPolicy: 'no-referrer' });
    const byName = respond(200, body([result], 449));
    expect(await lookUpFrance({ kind: 'name', text: 'Danone SA' }, byName)).toMatchObject({ ok: true, total: 449 });
    expect(new URL((byName.mock.calls[0] as [string])[0]).searchParams.get('q')).toBe('Danone SA');
  });
  it('answers not found, refused and down', async () => {
    expect(await lookUpFrance({ kind: 'siren', number: '732829320' }, respond(200, body([])))).toEqual({ ok: false, reason: 'not_found' });
    // The search is full text: another company that mentions the number is no answer.
    expect(await lookUpFrance({ kind: 'siren', number: '732829320' }, respond(200, body([result])))).toEqual({ ok: false, reason: 'not_found' });
    expect(await lookUpFrance({ kind: 'name', text: 'abc' }, respond(400, {}))).toEqual({ ok: false, reason: 'short' });
    expect(await lookUpFrance({ kind: 'siren', number: '552032534' }, respond(429, {}))).toEqual({ ok: false, reason: 'unavailable' });
    expect(await lookUpFrance({ kind: 'siren', number: '552032534' }, (async () => Promise.reject(new Error('offline'))) as typeof fetch)).toEqual({ ok: false, reason: 'unavailable' });
  });
  it('fills by the same rules as the UK look up', () => {
    const c = readFrenchCompany(result);
    if (!c || c === 'unpublished') throw new Error('no company');
    const register = { number: c.siret, name: c.name, status: '', parts: c.parts };
    expect(planFill({ name: '', parts: {} }, register).fill).toEqual({ name: 'DANONE', parts: c.parts });
    expect(planFill({ name: 'Danone', parts: { line1: '59-61 rue La Fayette', postcode: '75009', town: 'Paris' } }, register)).toEqual({ fill: {}, differs: {} });
    expect(planFill({ name: 'Autre', parts: { line1: '1 rue de la Paix' } }, register).differs).toEqual({ name: 'DANONE', parts: c.parts });
  });
  it('spaces out a button pressed twice', async () => {
    vi.useFakeTimers();
    try {
      const pace = spacer(1000);
      const done: number[] = [];
      void pace().then(() => done.push(1));
      void pace().then(() => done.push(2));
      await vi.advanceTimersByTimeAsync(0);
      expect(done).toEqual([1]);
      await vi.advanceTimersByTimeAsync(1000);
      expect(done).toEqual([1, 2]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('EU VAT numbers, for VIES', () => {
  it('asks the suite\'s own route, and is off without one', async () => {
    expect(VIES_URL).toBe('https://opensource.unisim.co.uk/api/vies');
    expect(viesAvailable('DE')).toBe(true);
    expect(viesAvailable('DE', null)).toBe(false);
    expect(viesAvailable('DE', 'https://example.test/api/vies')).toBe(true);
    expect(viesAvailable('GR', 'https://example.test/api/vies')).toBe(true);
    expect(viesAvailable('GB', 'https://example.test/api/vies')).toBe(false);
    expect(viesAvailable(undefined, 'https://example.test/api/vies')).toBe(false);
    const sent = vi.fn();
    expect(await checkVat('DE', 'DE123456789', sent, null)).toEqual({ ok: false, reason: 'unavailable' });
    expect(sent).not.toHaveBeenCalled();
  });
  it('takes a number as people type it, per country', () => {
    expect(vatNumberFor('DE', 'de 123 456 789')).toEqual({ countryCode: 'DE', vatNumber: '123456789' });
    expect(vatNumberFor('FR', 'FR27 552032534')).toEqual({ countryCode: 'FR', vatNumber: '27552032534' });
    expect(vatNumberFor('GR', 'EL123456789')).toEqual({ countryCode: 'EL', vatNumber: '123456789' });
    expect(vatNumberFor('NL', 'NL123456789B01')).toEqual({ countryCode: 'NL', vatNumber: '123456789B01' });
    expect(vatNumberFor('AT', 'ATU12345678')).toEqual({ countryCode: 'AT', vatNumber: 'U12345678' });
    expect(vatNumberFor('IE', '1234567T')).toEqual({ countryCode: 'IE', vatNumber: '1234567T' });
    expect(vatNumberFor('ES', 'ESB12345678')).toEqual({ countryCode: 'ES', vatNumber: 'B12345678' });
    expect(vatNumberFor('BE', 'BE 0123.456.789')).toEqual({ countryCode: 'BE', vatNumber: '0123456789' });
    for (const [country, bad] of [['DE', '12345678'], ['DE', 'FR27552032534'], ['NL', '123456789'], ['GB', 'GB123456789'], ['IT', ''], ['SE', '123456789012']]) expect(vatNumberFor(country, bad)).toBeNull();
  });
  it('reads VIES: valid with a name, valid with none, not valid', () => {
    expect(readVies({ valid: true, name: 'DANONE', address: '.\n59 RUE LA FAYETTE\n75009 PARIS' })).toEqual({ valid: true, name: 'DANONE', address: '59 RUE LA FAYETTE, 75009 PARIS' });
    // Germany and Spain: dashes for a name.
    expect(readVies({ valid: true, name: '---', address: '---' })).toEqual({ valid: true, name: '', address: '' });
    expect(readVies({ valid: false, name: '---', address: '---' })).toEqual({ valid: false, name: '', address: '' });
    expect(readVies({ error: 'unavailable' })).toBeNull();
  });
  it('posts only the country and the number, and nothing that cannot be one', async () => {
    const url = 'https://example.test/api/vies';
    const sent = respond(200, { valid: true, name: '---', address: '---' });
    expect(await checkVat('DE', 'DE 123456789', sent, url)).toEqual({ ok: true, valid: true, name: '', address: '' });
    const [to, init] = sent.mock.calls[0] as [string, RequestInit];
    expect(to).toBe(url);
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', body: JSON.stringify({ countryCode: 'DE', vatNumber: '123456789' }) });
    const none = vi.fn();
    expect(await checkVat('DE', 'nope', none, url)).toEqual({ ok: false, reason: 'invalid' });
    expect(none).not.toHaveBeenCalled();
    expect(await checkVat('DE', '123456789', respond(503, {}), url)).toEqual({ ok: false, reason: 'unavailable' });
    expect(await checkVat('DE', '123456789', respond(400, {}), url)).toEqual({ ok: false, reason: 'invalid' });
  });
});
