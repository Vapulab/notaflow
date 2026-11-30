import { gzipSync } from 'node:zlib';
import { eq } from 'drizzle-orm';
import type { WorkSite } from '@notaflow/core';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { COMPETENCE, withNewInvoiceSetup, xmlOf } from '../../test/newInvoiceSetup';
import { seedTenant } from '../../test/fixtures';
import { invoices } from '../db/schema';
import { createTestApp, type TestApp } from '../../test/testApp';

let t: TestApp;
beforeEach(async () => {
  t = await createTestApp();
});
afterEach(() => t.close());

const CONSTRUCTION = { nationalTaxCode: '070201' };

async function issueNew(
  s: Awaited<ReturnType<typeof withNewInvoiceSetup>>,
  extra: { workSite?: object; overrides?: object },
) {
  return s.call('POST', '/invoices/new', {
    emitterId: s.emitterId,
    customerId: s.brazilId,
    serviceId: s.serviceId,
    competence: COMPETENCE,
    serviceCents: 150000,
    ...extra,
  });
}

describe('a new invoice of a construction service', () => {
  test('is issued with the CNO in the obra group', async () => {
    const s = await withNewInvoiceSetup(t);
    const response = await issueNew(s, {
      overrides: CONSTRUCTION,
      workSite: { kind: 'cno', code: ' 51.234.56789/01 ', propertyRegistration: '123' },
    });
    expect(response.statusCode).toBe(201);
    expect(xmlOf(t, s.a, response.json<{ id: string }>().id)).toContain(
      '<obra><inscImobFisc>123</inscImobFisc><cObra>51.234.56789/01</cObra></obra>',
    );
  });

  test('without the work data is work_site_required', async () => {
    const s = await withNewInvoiceSetup(t);
    const response = await issueNew(s, { overrides: CONSTRUCTION });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: 'work_site_required' });
  });

  test('a service outside the list with the work data is work_site_not_allowed', async () => {
    const s = await withNewInvoiceSetup(t);
    const response = await issueNew(s, { workSite: { kind: 'cno', code: 'CNO-1' } });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: 'work_site_not_allowed' });
  });

  test('a CIB is upper-cased, and a bad CIB or text is invalid_work_site', async () => {
    const s = await withNewInvoiceSetup(t);
    const ok = await issueNew(s, {
      overrides: CONSTRUCTION,
      workSite: { kind: 'cib', code: 'ab12cd34' },
    });
    expect(ok.statusCode).toBe(201);
    expect(xmlOf(t, s.a, ok.json<{ id: string }>().id)).toContain('<cCIB>AB12CD34</cCIB>');
    const bad: object[] = [
      { kind: 'cib', code: 'AB12' },
      { kind: 'cno', code: '   ' },
      { kind: 'cno', code: 'A\u0007B' },
      { kind: 'address', zip: '86010000', street: 'Rua A', number: '1', district: ' ' },
    ];
    for (const workSite of bad) {
      const response = await issueNew(s, { overrides: CONSTRUCTION, workSite });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: 'invalid_work_site' });
    }
  });

  test('an address of the work is issued', async () => {
    const s = await withNewInvoiceSetup(t);
    const response = await issueNew(s, {
      overrides: CONSTRUCTION,
      workSite: {
        kind: 'address',
        zip: '86010000',
        street: 'Rua A',
        number: '10',
        district: 'Centro',
      },
    });
    expect(response.statusCode).toBe(201);
    expect(xmlOf(t, s.a, response.json<{ id: string }>().id)).toContain(
      '<obra><end><CEP>86010000</CEP><xLgr>Rua A</xLgr><nro>10</nro><xBairro>Centro</xBairro></end></obra>',
    );
  });
});

describe('a copy of an invoice with the obra group', () => {
  test('shows the work site in the draft and keeps it in the new DPS', async () => {
    const s = await withNewInvoiceSetup(t);
    const site: WorkSite = { kind: 'cno', code: 'CNO-1' };
    const first = await issueNew(s, { overrides: CONSTRUCTION, workSite: site });
    const firstId = first.json<{ id: string }>().id;
    const draft = await s.call('GET', `/invoices/${firstId}/draft`);
    expect(draft.json()).toMatchObject({ workSite: site });
    const copy = await s.call('POST', '/invoices/issue', {
      templateInvoiceId: firstId,
      competence: COMPETENCE,
      serviceCents: 99000,
    });
    expect(copy.statusCode).toBe(201);
    expect(xmlOf(t, s.a, copy.json<{ id: string }>().id)).toContain(
      '<obra><cObra>CNO-1</cObra></obra>',
    );
  });

  test('a draft without the group has a null work site', async () => {
    const s = await withNewInvoiceSetup(t);
    const first = await issueNew(s, {});
    const draft = await s.call('GET', `/invoices/${first.json<{ id: string }>().id}/draft`);
    expect(draft.json()).toMatchObject({ workSite: null });
  });
});

describe('GET work-site', () => {
  test('gives the work site of the last issued invoice to the customer, or null', async () => {
    const s = await withNewInvoiceSetup(t);
    const url = `/customers/${s.brazilId}/work-site`;
    expect((await s.call('GET', url)).json()).toBeNull();
    const site = { kind: 'cib', code: 'AB12CD34', propertyRegistration: '9' };
    await issueNew(s, { overrides: CONSTRUCTION, workSite: site });
    expect((await s.call('GET', url)).json()).toEqual(site);
    await issueNew(s, {});
    expect((await s.call('GET', url)).json()).toBeNull();
  });

  test('an XML the parser cannot read gives null', async () => {
    const s = await withNewInvoiceSetup(t);
    const first = await issueNew(s, {
      overrides: CONSTRUCTION,
      workSite: { kind: 'cno', code: 'X' },
    });
    t.db
      .update(invoices)
      .set({ xmlGzip: gzipSync('<NFSe>synthetic</NFSe>') })
      .where(eq(invoices.id, first.json<{ id: string }>().id))
      .run();
    expect((await s.call('GET', `/customers/${s.brazilId}/work-site`)).json()).toBeNull();
  });

  test('a customer of another account is not found', async () => {
    const s = await withNewInvoiceSetup(t);
    seedTenant(t.db, { accountName: 'B', email: 'b@example.com' });
    const response = await t.app.inject({
      method: 'GET',
      url: `${s.base}/customers/${s.brazilId}/work-site`,
      headers: await t.as('b@example.com'),
    });
    expect(response.statusCode).toBe(404);
  });
});
