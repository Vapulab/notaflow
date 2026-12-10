import { gunzipSync } from 'node:zlib';
import type { SefinApi } from '@notaflow/core';
import { buildDpsXmlForLayout, NacionalClient } from '@notaflow/provider-nacional';
import { eq } from 'drizzle-orm';
import { Agent } from 'undici';
import { afterEach, describe, expect, test } from 'vitest';
import { exportInput } from '../../test/fakeInvoices';
import { withTemplate } from '../../test/issueSetup';
import { COMPETENCE, withNewInvoiceSetup, xmlOf } from '../../test/newInvoiceSetup';
import { createTestApp, type TestApp } from '../../test/testApp';
import { invoiceEvents, invoices } from '../db/schema';
import type { SefinApiFlags } from '../flags/sefinApiFlags';
import { hasSefinV2 } from '../providers/providerFactory';
import { sefinApiFor, storedSefinApi } from './IssueService';

// A flag double: `api` for every invoice, and v1 for an obra invoice while the obra flag is off.
function stubFlags(start: SefinApi) {
  const state = { api: start, obraOn: false, reads: [] as { accountId: string; obra: boolean }[] };
  const flags: SefinApiFlags = {
    forAccount: async (accountId, { obra }) => {
      state.reads.push({ accountId, obra });
      return obra && !state.obraOn ? 'v1' : state.api;
    },
    close: async () => undefined,
  };
  return { state, flags };
}

let t: TestApp;

const rowOf = (id: string) => t.db.select().from(invoices).where(eq(invoices.id, id)).get();
const dpsVersion = (nfse: string) => /<DPS\b[^>]*\sversao="([^"]*)"/.exec(nfse)?.[1];
const eventVersions = (invoiceId: string) =>
  t.db
    .select()
    .from(invoiceEvents)
    .where(eq(invoiceEvents.invoiceId, invoiceId))
    .all()
    .map(
      (e) => /<pedRegEvento\b[^>]*\sversao="([^"]*)"/.exec(gunzipSync(e.xmlGzip).toString())?.[1],
    );

describe('storedSefinApi', () => {
  test('keeps the stored value', () => {
    expect(storedSefinApi({ sefinApi: 'v2' }, null)).toBe('v2');
    expect(storedSefinApi({ sefinApi: 'v1' }, '<NFSe versao="1.02">')).toBe('v1');
  });

  test('without a stored value, reads the root of the stored XML', () => {
    expect(
      storedSefinApi({ sefinApi: null }, '<?xml version="1.0"?><NFSe versao="1.02" xmlns="x">'),
    ).toBe('v2');
    expect(storedSefinApi({ sefinApi: null }, '<NFSe versao="1.01"><DPS versao="1.02">')).toBe(
      'v1',
    );
    expect(storedSefinApi({ sefinApi: null }, null)).toBe('v1');
  });
});

describe('sefinApiFor', () => {
  test('produção restrita has no v2 URL yet, so it gets v1 and reads no flag', async () => {
    expect(hasSefinV2(undefined, 'producao_restrita')).toBe(false);
    const { state, flags } = stubFlags('v2');
    const api = await sefinApiFor(flags, hasSefinV2(undefined, 'producao_restrita'), 'acc-1', {
      obra: false,
    });
    expect(api).toBe('v1');
    expect(state.reads).toEqual([]);
  });

  test('produção has a v2 URL, so the flag decides', async () => {
    expect(hasSefinV2(undefined, 'producao')).toBe(true);
    const { state, flags } = stubFlags('v2');
    const api = await sefinApiFor(flags, hasSefinV2(undefined, 'producao'), 'acc-1', {
      obra: false,
    });
    expect(api).toBe('v2');
    expect(state.reads).toEqual([{ accountId: 'acc-1', obra: false }]);
  });

  test('a fake with its own v2 URL lets the flag decide in produção restrita', () => {
    const urls = {
      sefin: { v1: 'http://f/SefinNacional', v2: 'http://f/v2' },
      adn: 'http://f/adn',
    };
    expect(hasSefinV2(urls, 'producao_restrita')).toBe(true);
  });
});

describe('through the app', () => {
  afterEach(() => t.close());

  test('a new invoice goes to the API of the account flag, and the row keeps it', async () => {
    const { state, flags } = stubFlags('v2');
    t = await createTestApp({ sefinApiFlags: flags });
    const s = await withNewInvoiceSetup(t);
    const response = await s.call('POST', '/invoices/new', {
      emitterId: s.emitterId,
      customerId: s.brazilId,
      serviceId: s.serviceId,
      competence: COMPETENCE,
      serviceCents: 123400,
    });
    expect(response.json()).toMatchObject({ status: 'issued' });
    const { id } = response.json<{ id: string }>();
    expect(rowOf(id)?.sefinApi).toBe('v2');
    // The fake takes a 1.02 DPS only on /v2.
    expect(dpsVersion(xmlOf(t, s.a, id))).toBe('1.02');
    expect(state.reads).toEqual([{ accountId: s.a.accountId, obra: false }]);
  });

  test('a copy of an obra invoice stays on v1 while the obra flag is off', async () => {
    const { state, flags } = stubFlags('v1');
    t = await createTestApp({ sefinApiFlags: flags });
    const s = await withNewInvoiceSetup(t);
    const original = await s.call('POST', '/invoices/new', {
      emitterId: s.emitterId,
      customerId: s.brazilId,
      serviceId: s.serviceId,
      competence: COMPETENCE,
      serviceCents: 150000,
      overrides: { nationalTaxCode: '070201' },
      workSite: { kind: 'cno', code: '51.234.56789/01' },
    });
    expect(original.json()).toMatchObject({ status: 'issued' });
    state.api = 'v2';
    const copy = await s.call('POST', '/invoices/issue', {
      templateInvoiceId: original.json<{ id: string }>().id,
      competence: COMPETENCE,
      serviceCents: 150000,
    });
    expect(copy.json()).toMatchObject({ status: 'issued' });
    const { id } = copy.json<{ id: string }>();
    expect(rowOf(id)?.sefinApi).toBe('v1');
    // The fake takes a 1.01 DPS only on /SefinNacional.
    expect(dpsVersion(xmlOf(t, s.a, id))).toBe('1.01');
    expect(state.reads.at(-1)).toEqual({ accountId: s.a.accountId, obra: true });
  });

  test('recovery of an unknown v2 invoice uses v2 after the flag turns to v1', async () => {
    const { state, flags } = stubFlags('v2');
    t = await createTestApp({ sefinApiFlags: flags });
    const s = await withNewInvoiceSetup(t);
    t.fake.next('issue', { kind: 'reply', status: 503, body: 'down' });
    const first = await s.call('POST', '/invoices/new', {
      emitterId: s.emitterId,
      customerId: s.brazilId,
      serviceId: s.serviceId,
      competence: COMPETENCE,
      serviceCents: 123400,
    });
    expect(first.json()).toMatchObject({ status: 'unknown' });
    const { id } = first.json<{ id: string }>();
    state.api = 'v1';
    const reads = state.reads.length;
    const reconciled = await s.call('POST', `/invoices/${id}/reconcile`, {});
    expect(reconciled.json()).toMatchObject({ status: 'issued' });
    expect(rowOf(id)?.sefinApi).toBe('v2');
    // The lookup and the resend went to /v2: the fake takes a 1.02 DPS nowhere else.
    expect(dpsVersion(xmlOf(t, s.a, id))).toBe('1.02');
    expect(state.reads).toHaveLength(reads);
  });

  test('cancel of a v1 invoice sends a 1.01 event to v1 while the flag says v2', async () => {
    const { state, flags } = stubFlags('v1');
    t = await createTestApp({ sefinApiFlags: flags });
    const s = await withNewInvoiceSetup(t);
    const issued = await s.call('POST', '/invoices/new', {
      emitterId: s.emitterId,
      customerId: s.brazilId,
      serviceId: s.serviceId,
      competence: COMPETENCE,
      serviceCents: 123400,
    });
    const { id } = issued.json<{ id: string }>();
    expect(rowOf(id)?.sefinApi).toBe('v1');
    state.api = 'v2';
    const cancelled = await s.call('POST', `/invoices/${id}/cancel`, {
      reason: '1',
      justification: 'Valor do serviço incorreto',
    });
    expect(cancelled.json()).toEqual({ id, status: 'cancelled' });
    expect(eventVersions(id)).toEqual(['1.01']);
  });

  test('cancel of a synced 1.02 invoice sends a 1.02 event to v2', async () => {
    const { flags } = stubFlags('v1');
    t = await createTestApp({ sefinApiFlags: flags });
    // The template helper syncs a 1.01 invoice first; this one comes from v2 with a new-format key.
    const { a, headers } = await withTemplate(t);
    const client = new NacionalClient({
      environment: 'producao_restrita',
      dispatcher: new Agent(),
      sefinApi: 'v2',
      urls: t.fake.urls,
    });
    const sent = await client.issue(
      buildDpsXmlForLayout({ ...exportInput, sefinApi: 'v2', number: 7 }, 'nt009v102').xml,
    );
    if (sent.kind !== 'issued') throw new Error(`fake did not issue: ${JSON.stringify(sent)}`);
    expect(sent.accessKey).toMatch(/[A-Z]/);
    const emitterId = t.db.select().from(invoices).get()?.emitterId ?? '';
    await t.app.inject({
      method: 'POST',
      url: `/api/accounts/${a.accountId}/emitters/${emitterId}/sync`,
      headers,
      payload: {},
    });
    const row = t.db.select().from(invoices).where(eq(invoices.accessKey, sent.accessKey)).get();
    expect(row).toMatchObject({ origin: 'synced', sefinApi: null });
    const id = row?.id ?? '';
    const cancelled = await t.app.inject({
      method: 'POST',
      url: `/api/accounts/${a.accountId}/invoices/${id}/cancel`,
      headers,
      payload: { reason: '1', justification: 'Valor do serviço incorreto' },
    });
    expect(cancelled.json()).toEqual({ id, status: 'cancelled' });
    // The fake takes a 1.02 event only on /v2.
    expect(eventVersions(id)).toEqual(['1.02']);
  });
});
