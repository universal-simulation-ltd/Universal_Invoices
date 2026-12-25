import { describe, expect, it, vi } from 'vitest';
import { lookUpCompany, planFill, readCompany, ukCompanyNumber } from './companiesHouse';
import { orderRows, rowKeys } from './rowKeys';

const answer = {
  company_number: '01234567',
  company_name: 'EXAMPLE TRADING LTD',
  company_status: 'active',
  registered_office_address: { address_line_1: '12 Station Road', address_line_2: null, locality: 'Newtown', region: 'Powys', postal_code: 'AB1 2CD', country: 'England' },
};
const company = readCompany(answer)!;
const respond = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

describe('Look up, from Companies House', () => {
  it('takes numbers as people type them', () => {
    expect(['  01234567 ', '232', 'sc 123456', 'IP12345R'].map(ukCompanyNumber)).toEqual(['01234567', '00000232', 'SC123456', 'IP12345R']);
    for (const bad of ['', '123456789', 'GB123456789', 'S1234567']) expect(ukCompanyNumber(bad)).toBeNull();
  });
  it('answers found, not found and down, and sends nothing that cannot be a number', async () => {
    expect(await lookUpCompany('01234567', respond(200, answer))).toMatchObject({ ok: true, company: { name: 'EXAMPLE TRADING LTD' } });
    expect(await lookUpCompany('99999999', respond(404, {}))).toEqual({ ok: false, reason: 'not_found' });
    expect(await lookUpCompany('01234567', respond(503, {}))).toEqual({ ok: false, reason: 'unavailable' });
    const sent = vi.fn();
    expect(await lookUpCompany('nope', sent)).toEqual({ ok: false, reason: 'invalid' });
    expect(sent).not.toHaveBeenCalled();
  });
  it('fills empty boxes, leaves the same details alone, and only offers what differs', () => {
    expect(planFill({ name: '', parts: {} }, company).fill).toEqual({ name: 'EXAMPLE TRADING LTD', parts: { line1: '12 Station Road', town: 'Newtown', county: 'Powys', postcode: 'AB1 2CD' } });
    expect(planFill({ name: 'Example Trading Limited', parts: { line1: '12 Station Road', town: 'Newtown', postcode: 'ab12cd' } }, company)).toEqual({ fill: {}, differs: {} });
    const other = planFill({ name: 'Something else', parts: { line1: '1 High Street' } }, company);
    expect(other.fill).toEqual({});
    expect(other.differs).toMatchObject({ name: 'EXAMPLE TRADING LTD', parts: { line1: '12 Station Road' } });
  });
  it('does not put an office abroad in a UK address', () => {
    expect(readCompany({ ...answer, registered_office_address: { address_line_1: '1 Rue X', country: 'France' } })?.parts).toBeNull();
    expect(readCompany({ error: 'x' })).toBeNull();
  });
});

describe('bank rows keep their keys while they move', () => {
  it('holds keys, adds new ones above them, and orders the rows', () => {
    expect(rowKeys([], 3)).toEqual(['0', '1', '2']);
    expect(rowKeys(['2', '0'], 3)).toEqual(['2', '0', '3']);
    expect(orderRows(['a', 'b', 'c'], ['0', '1', '2'], ['2', '0', '9'])).toEqual(['c', 'a']);
  });
});
