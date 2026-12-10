import type { SefinApi } from '@notaflow/core';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, test } from 'vitest';
import { issueOnFake } from '../../test/fakeInvoices';
import { withTemplate } from '../../test/issueSetup';
import { xmlOf } from '../../test/newInvoiceSetup';
import { createTestApp, type TestApp } from '../../test/testApp';
import { invoices } from '../db/schema';
import { nbsMissing } from './IssueService';

let t: TestApp;

const flagsOf = (api: SefinApi) => ({
  forAccount: async () => api,
  close: async () => undefined,
});

// The synced export of withTemplate, plus a domestic invoice of an emitter outside the Simples, without an NBS.
async function setup(api: SefinApi) {
  t = await createTestApp({ sefinApiFlags: flagsOf(api) });
  const s = await withTemplate(t);
  const [key] = await issueOnFake(t.fake, 1, 2, 'nt009');
  await t.app.inject({
    method: 'POST',
    url: `/api/accounts/${s.a.accountId}/emitters/${s.emitterId}/sync`,
    headers: s.headers,
    payload: {},
  });
  const templateId = t.db
    .select()
    .from(invoices)
    .where(eq(invoices.accessKey, key ?? ''))
    .get()?.id;
  if (!templateId) throw new Error('the domestic invoice was not synced');
  const call = (method: 'GET' | 'POST', path: string, payload?: object) =>
    t.app.inject({
      method,
      url: `/api/accounts/${s.a.accountId}${path}`,
      headers: s.headers,
      ...(payload ? { payload } : {}),
    });
  return { ...s, templateId, call };
}

const copyOf = (templateInvoiceId: string, extra: object = {}) => ({
  templateInvoiceId,
  competence: '2026-12-01',
  serviceCents: 150000,
  ...extra,
});

const count = () => t.db.select().from(invoices).all().length;

describe('nbsMissing', () => {
  const template = (simplesNacional: string, service: object = {}) => ({
    provider: { simplesNacional },
    service,
  });

  test('is true only outside the Simples, without an NBS, for a domestic service', () => {
    expect(nbsMissing(template('1'))).toBe(true);
    expect(nbsMissing(template('1', { nbsCode: '115022000' }))).toBe(false);
    expect(nbsMissing(template('1', { foreignTrade: {} }))).toBe(false);
    expect(nbsMissing(template('2'))).toBe(false);
    expect(nbsMissing(template('3'))).toBe(false);
  });
});

describe('a copy outside the Simples without an NBS', () => {
  afterEach(() => t.close());

  test('the draft says the NBS is missing', async () => {
    const s = await setup('v1');
    const draft = await s.call('GET', `/invoices/${s.templateId}/draft`);
    expect(draft.json()).toMatchObject({ nbsMissing: true });
    const exportDraft = await s.call('GET', `/invoices/${s.templateInvoiceId}/draft`);
    expect(exportDraft.json()).toMatchObject({ nbsMissing: false });
  });

  test('on v2 without an NBS, the app refuses before it takes a DPS number', async () => {
    const s = await setup('v2');
    const before = count();
    const response = await s.call('POST', '/invoices/issue', copyOf(s.templateId));
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ error: 'nbs_required' });
    expect(count()).toBe(before);
  });

  test('on v2 with an NBS, the invoice carries it and the row keeps it', async () => {
    const s = await setup('v2');
    const response = await s.call(
      'POST',
      '/invoices/issue',
      copyOf(s.templateId, { nbsCode: '115022000' }),
    );
    expect(response.json()).toMatchObject({ status: 'issued' });
    const { id } = response.json<{ id: string }>();
    expect(t.db.select().from(invoices).where(eq(invoices.id, id)).get()?.nbsCode).toBe(
      '115022000',
    );
    expect(xmlOf(t, s.a, id)).toContain('<cNBS>115022000</cNBS>');
  });

  test('a resend of an unknown copy sends the same NBS', async () => {
    const s = await setup('v2');
    t.fake.next('issue', { kind: 'reply', status: 503, body: 'down' });
    const first = await s.call(
      'POST',
      '/invoices/issue',
      copyOf(s.templateId, { nbsCode: '115022000' }),
    );
    expect(first.json()).toMatchObject({ status: 'unknown' });
    const { id } = first.json<{ id: string }>();
    const reconciled = await s.call('POST', `/invoices/${id}/reconcile`, {});
    expect(reconciled.json()).toMatchObject({ status: 'issued' });
    expect(xmlOf(t, s.a, id)).toContain('<cNBS>115022000</cNBS>');
  });

  test('on v1, the copy goes without an NBS as before', async () => {
    const s = await setup('v1');
    const response = await s.call('POST', '/invoices/issue', copyOf(s.templateId));
    expect(response.json()).toMatchObject({ status: 'issued' });
  });

  test('an NBS that is not 9 digits is refused', async () => {
    const s = await setup('v2');
    const response = await s.call(
      'POST',
      '/invoices/issue',
      copyOf(s.templateId, { nbsCode: '1150' }),
    );
    expect(response.statusCode).toBe(400);
  });
});
