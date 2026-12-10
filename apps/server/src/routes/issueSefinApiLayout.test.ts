import { afterEach, describe, expect, test } from 'vitest';
import { validateAgainstXsd } from '../../../../packages/provider-nacional/test/xsd';
import { withTemplate } from '../../test/issueSetup';
import { COMPETENCE, withNewInvoiceSetup, xmlOf } from '../../test/newInvoiceSetup';
import { createTestApp, type TestApp } from '../../test/testApp';
import { fixedSefinApiFlags } from '../flags/sefinApiFlags';

// The whole path from the Sefin API of the flag to the stored DPS, for a production emitter.
let t: TestApp;
afterEach(() => t.close());

const dpsOf = (nfse: string) => nfse.match(/<DPS [\s\S]*<\/DPS>/)?.[0] ?? '';

function expectLayout102(nfse: string) {
  const dps = dpsOf(nfse);
  expect(dps).toMatch(/^<DPS [^>]*versao="1\.02"/);
  expect(validateAgainstXsd(dps, 'DPS_v1.02.xsd', 'nt009v102').errors).toEqual([]);
  expect(dps).toMatch(/<\/toma><indDest>0<\/indDest><serv>/);
  expect(dps.match(/<indDest>/g)).toHaveLength(1);
}

describe('with the flag at v2', () => {
  const start = async () => {
    // v2 for obra too: the obra gate is the flag reader's job, not the layout's.
    t = await createTestApp({ sefinApiFlags: fixedSefinApiFlags('v2') });
  };

  test('a new Brazil invoice is issued in layout 1.02', async () => {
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
    expectLayout102(xmlOf(t, s.a, response.json<{ id: string }>().id));
  });

  test('a new export invoice is issued in layout 1.02, without vServMoeda', async () => {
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
    expectLayout102(nfse);
    expect(nfse).not.toContain('vServMoeda');
  });

  test('the copy draft of a 1.02 export keeps its foreign amount', async () => {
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
    expectLayout102(nfse);
    expect(nfse).toContain('<obra>');
  });

  test('a copy of a 1.01 invoice is issued in layout 1.02, then cancelled', async () => {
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
    expect(validateAgainstXsd(dpsOf(nfse), 'DPS_v1.02.xsd', 'nt009v102').errors).toEqual([]);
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

test('with the flag at v1, a production emitter sends NT 004', async () => {
  t = await createTestApp({ sefinApiFlags: fixedSefinApiFlags('v1') });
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
