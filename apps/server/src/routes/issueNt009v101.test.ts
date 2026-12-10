import { afterEach, describe, expect, test } from 'vitest';
import { validateAgainstXsd } from '../../../../packages/provider-nacional/test/xsd';
import { withTemplate } from '../../test/issueSetup';
import { COMPETENCE, withNewInvoiceSetup, xmlOf } from '../../test/newInvoiceSetup';
import { createTestApp, type TestApp } from '../../test/testApp';

// The whole path from NFSE_NT009_V101 to the stored DPS; NFSE_NT009_FROM fixes the switch, not the clock.
const PAST = '2026-10-01T00:00:00-03:00';
let t: TestApp;
afterEach(() => t.close());

const dpsOf = (nfse: string) => nfse.match(/<DPS [\s\S]*<\/DPS>/)?.[0] ?? '';

function expectRelease2(nfse: string) {
  const dps = dpsOf(nfse);
  expect(validateAgainstXsd(dps, 'DPS_v1.01.xsd', 'nt009v101').errors).toEqual([]);
  expect(dps).toMatch(/<\/toma><indDest>0<\/indDest><serv>/);
  expect(dps.match(/<indDest>/g)).toHaveLength(1);
}

// Skipped until Tasks 5 and 8 wire the API choice: the issuer picks its layout by API now, not by flag or date.
describe.skip('with NFSE_NT009_V101=true', () => {
  const start = async () => {
    t = await createTestApp({ env: { NFSE_NT009_V101: 'true', NFSE_NT009_FROM: PAST } });
  };

  test('a new Brazil invoice is issued in the v1.01 layout', async () => {
    await start();
    const s = await withNewInvoiceSetup(t);
    const response = await s.call('POST', '/invoices/new', {
      emitterId: s.emitterId,
      customerId: s.brazilId,
      serviceId: s.serviceId,
      competence: COMPETENCE,
      serviceCents: 123400,
    });
    expect(response.statusCode).toBe(201);
    expectRelease2(xmlOf(t, s.a, response.json<{ id: string }>().id));
  });

  test('a new export invoice is issued in the v1.01 layout, without vServMoeda', async () => {
    await start();
    const s = await withNewInvoiceSetup(t);
    const response = await s.call('POST', '/invoices/new', {
      emitterId: s.emitterId,
      customerId: s.abroadId,
      serviceId: s.serviceId,
      competence: COMPETENCE,
      serviceCents: 617000,
      foreignCurrency: '220',
      foreignAmountCents: 123400,
    });
    expect(response.statusCode).toBe(201);
    const nfse = xmlOf(t, s.a, response.json<{ id: string }>().id);
    expectRelease2(nfse);
    expect(nfse).not.toContain('vServMoeda');
  });

  test('the copy draft of a v1.01 export keeps its foreign amount', async () => {
    await start();
    const s = await withNewInvoiceSetup(t);
    const issued = await s.call('POST', '/invoices/new', {
      emitterId: s.emitterId,
      customerId: s.abroadId,
      serviceId: s.serviceId,
      competence: COMPETENCE,
      serviceCents: 617000,
      foreignCurrency: '220',
      foreignAmountCents: 123400,
    });
    const draft = await s.call('GET', `/invoices/${issued.json<{ id: string }>().id}/draft`);
    expect(draft.json()).toMatchObject({
      foreign: { currency: 'USD', currencyCode: '220', amountCents: 123400 },
    });
  });

  test('a new construction invoice carries the obra group and validates', async () => {
    await start();
    const s = await withNewInvoiceSetup(t);
    const response = await s.call('POST', '/invoices/new', {
      emitterId: s.emitterId,
      customerId: s.brazilId,
      serviceId: s.serviceId,
      competence: COMPETENCE,
      serviceCents: 150000,
      overrides: { nationalTaxCode: '070201' },
      workSite: { kind: 'cno', code: '51.234.56789/01', propertyRegistration: '123' },
    });
    expect(response.statusCode).toBe(201);
    const nfse = xmlOf(t, s.a, response.json<{ id: string }>().id);
    expectRelease2(nfse);
    expect(nfse).toContain('<obra>');
  });

  test('a copy of an invoice issued before the switch is issued in the v1.01 layout, then cancelled', async () => {
    await start();
    const { a, headers, templateInvoiceId } = await withTemplate(t);
    const issued = await t.app.inject({
      method: 'POST',
      url: `/api/accounts/${a.accountId}/invoices/issue`,
      headers,
      payload: {
        templateInvoiceId,
        competence: '2026-11-30',
        serviceCents: 617000,
        foreignAmountCents: 123400,
      },
    });
    expect(issued.json()).toMatchObject({ status: 'issued' });
    const { id } = issued.json<{ id: string }>();
    const nfse = xmlOf(t, a, id);
    expect(validateAgainstXsd(dpsOf(nfse), 'DPS_v1.01.xsd', 'nt009v101').errors).toEqual([]);
    expect(nfse).not.toContain('vServMoeda');

    const cancelled = await t.app.inject({
      method: 'POST',
      url: `/api/accounts/${a.accountId}/invoices/${id}/cancel`,
      headers,
      payload: { reason: '1', justification: 'Valor do serviço incorreto' },
    });
    expect(cancelled.json()).toEqual({ id, status: 'cancelled' });
  });
});

test.skip('without the flag the server keeps the release 1 layout', async () => {
  t = await createTestApp({ env: { NFSE_NT009_FROM: PAST } });
  const s = await withNewInvoiceSetup(t);
  const response = await s.call('POST', '/invoices/new', {
    emitterId: s.emitterId,
    customerId: s.brazilId,
    serviceId: s.serviceId,
    competence: COMPETENCE,
    serviceCents: 123400,
  });
  const dps = dpsOf(xmlOf(t, s.a, response.json<{ id: string }>().id));
  expect(dps).toMatch(/<IBSCBS><indFinal>0<\/indFinal><indDest>0<\/indDest>/);
  expect(validateAgainstXsd(dps, 'DPS_v1.01.xsd', 'nt009').errors).toEqual([]);
});

test('before the NT 009 date the server sends NT 004, flag or not', async () => {
  t = await createTestApp({
    env: { NFSE_NT009_V101: 'true', NFSE_NT009_FROM: '2099-01-01T00:00:00-03:00' },
  });
  const s = await withNewInvoiceSetup(t);
  const response = await s.call('POST', '/invoices/new', {
    emitterId: s.emitterId,
    customerId: s.brazilId,
    serviceId: s.serviceId,
    competence: COMPETENCE,
    serviceCents: 123400,
  });
  const dps = dpsOf(xmlOf(t, s.a, response.json<{ id: string }>().id));
  expect(dps).not.toContain('IBSCBS');
  expect(dps).not.toContain('indDest');
  expect(validateAgainstXsd(dps, 'DPS_v1.01.xsd', 'nt004').errors).toEqual([]);
});
