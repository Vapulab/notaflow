import type { AccountContext } from '@notaflow/core';
import type { DanfseMark } from '@notaflow/danfse-pdf';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { seedTenant } from '../../test/fixtures';
import { KEY, providerEvent, providerInvoice } from '../../test/providerData';
import { type Database, openDatabase } from '../db/openDatabase';
import { invoices } from '../db/schema';
import { DanfseRepository } from './DanfseRepository';
import { EmitterRepository } from './EmitterRepository';
import { InvoiceRepository } from './InvoiceRepository';

let db: Database;
let close: () => void;
let a: AccountContext;
let emitterId: string;
let repo: DanfseRepository;
let invoiceRepo: InvoiceRepository;

const NOW = new Date('2026-10-26T12:00:00Z');
const minutesBefore = (n: number) => new Date(NOW.getTime() - n * 60_000);

beforeEach(() => {
  ({ db, close } = openDatabase(':memory:'));
  a = seedTenant(db, { accountName: 'A', email: 'a@example.com' });
  emitterId = new EmitterRepository(db).create(a, {
    cnpj: '12345678000195',
    companyName: 'EMPRESA TESTE LTDA',
    municipality: '3550308',
    simplesNacional: '1',
    specialRegime: '0',
    dpsSeries: '900',
  }).id;
  repo = new DanfseRepository(db);
  invoiceRepo = new InvoiceRepository(db);
});
afterEach(() => close());

const row = (id: string) => db.select().from(invoices).where(eq(invoices.id, id)).get();
const enqueue = (id: string, mark: DanfseMark, at: Date) =>
  repo.markEnqueued(id, mark, at, row(id)?.pdfPendingSince ?? null);
const syncEventKey = () => invoiceRepo.upsertSynced(a, emitterId, providerInvoice(), null).id;
const sync = (n: number) =>
  invoiceRepo.upsertSynced(
    a,
    emitterId,
    providerInvoice({
      accessKey: KEY.replace('0042', String(1000 + n).slice(-4)),
      number: String(n),
    }),
    null,
  ).id;

describe('the invoice writers', () => {
  test('an issued invoice is pending until rendered', () => {
    const id = invoiceRepo.createPending(a, {
      emitterId,
      dpsId: 'D1',
      dpsSeries: '900',
      dpsNumber: 1,
      competence: '2026-09-30',
      serviceCents: 100,
      description: 'x',
      customerId: null,
      customerDocument: null,
      customerName: null,
      serviceCode: '010101',
      environment: 'producao_restrita',
      templateOf: null,
      sefinApi: 'v1' as const,
    });
    expect(row(id)?.pdfStatus).toBeNull();
    invoiceRepo.markIssued(a, id, providerInvoice());
    expect(row(id)).toMatchObject({ pdfStatus: 'pending', pdfEnqueuedAt: null });
    expect(invoiceRepo.get(a, id)?.pdfStatus).toBe('pending');
  });

  test('a synced invoice with XML is pending', () => {
    expect(row(sync(1))?.pdfStatus).toBe('pending');
  });

  test('a cancellation sets the invoice back to pending', () => {
    const id = syncEventKey();
    enqueue(id, 'none', NOW);
    repo.markRendered(id, 'none', NOW);
    expect(row(id)?.pdfStatus).toBe('ready');
    invoiceRepo.recordEvent(a, emitterId, providerEvent());
    expect(row(id)).toMatchObject({
      status: 'cancelled',
      pdfStatus: 'pending',
      pdfEnqueuedAt: null,
    });
    enqueue(id, 'cancelada', NOW);
    repo.markRendered(id, 'cancelada', NOW);
    expect(row(id)?.pdfStatus).toBe('ready');
    invoiceRepo.markCancelled(a, id);
    expect(row(id)?.pdfStatus).toBe('pending');
  });
});

describe('DanfseRepository', () => {
  test('due returns pending rows, never-enqueued first, at most `limit`', () => {
    const [x, y, z] = [sync(1), sync(2), sync(3)];
    enqueue(x, 'none', minutesBefore(30));
    enqueue(y, 'none', minutesBefore(60));
    const due = repo.due(NOW, 10);
    expect(due.map((d) => d.id)).toEqual([z, y, x]);
    expect(due[0]).toMatchObject({ status: 'issued', eventCodes: [] });
    expect(due[0]?.xmlGzip).toBeInstanceOf(Buffer);
    expect(repo.due(NOW, 2)).toHaveLength(2);
  });

  test('due skips rows enqueued less than 10 minutes ago and ready rows', () => {
    const fresh = sync(1);
    const done = sync(2);
    enqueue(fresh, 'none', minutesBefore(5));
    enqueue(done, 'none', minutesBefore(60));
    repo.markRendered(done, 'none', NOW);
    expect(repo.due(NOW, 10)).toEqual([]);
  });

  test('due lists the event codes of the invoice', () => {
    const id = syncEventKey();
    invoiceRepo.recordEvent(a, emitterId, providerEvent());
    expect(repo.due(NOW, 10).find((d) => d.id === id)?.eventCodes).toEqual(['101101']);
  });

  test('markRendered with an old mark keeps the row pending', () => {
    const id = sync(1);
    enqueue(id, 'none', NOW);
    invoiceRepo.markCancelled(a, id);
    expect(repo.markRendered(id, 'none', NOW)).toBe(false);
    expect(row(id)?.pdfStatus).toBe('pending');
  });

  test('markRendered with the current mark makes the row ready', () => {
    const id = sync(1);
    enqueue(id, 'none', NOW);
    expect(repo.markRendered(id, 'none', NOW)).toBe(true);
    expect(row(id)).toMatchObject({ pdfStatus: 'ready', pdfRenderedAt: NOW });
  });

  test('retry moves a failed row back to pending', () => {
    const id = sync(1);
    enqueue(id, 'none', NOW);
    expect(repo.markFailed(id, 'cancelada')).toBe(false);
    expect(repo.markFailed(id, 'none')).toBe(true);
    expect(row(id)?.pdfStatus).toBe('failed');
    expect(repo.due(NOW, 10)).toEqual([]);
    expect(repo.retry(id)).toBe(true);
    expect(row(id)).toMatchObject({ pdfStatus: 'pending', pdfEnqueuedAt: null });
    expect(repo.retry(id)).toBe(false);
  });

  test('oldestPendingAt counts a never enqueued row, and a re-enqueue does not reset the age', () => {
    expect(repo.oldestPendingAt()).toBeNull();
    const x = sync(1);
    const y = sync(2);
    db.update(invoices)
      .set({ pdfPendingSince: minutesBefore(50) })
      .where(eq(invoices.id, x))
      .run();
    db.update(invoices)
      .set({ pdfPendingSince: minutesBefore(5) })
      .where(eq(invoices.id, y))
      .run();
    expect(repo.oldestPendingAt()).toEqual(minutesBefore(50));
    enqueue(x, 'none', NOW);
    expect(repo.oldestPendingAt()).toEqual(minutesBefore(50));
    repo.markRendered(x, 'none', NOW);
    expect(repo.oldestPendingAt()).toEqual(minutesBefore(5));
  });

  test('markEnqueued misses when the invoice changed after due read it', () => {
    const id = syncEventKey();
    const [due] = repo.due(NOW, 10);
    invoiceRepo.markCancelled(a, id);
    expect(repo.markEnqueued(id, 'none', NOW, due?.pendingSince ?? null)).toBe(false);
    expect(row(id)).toMatchObject({ pdfStatus: 'pending', pdfEnqueuedAt: null });
    const [again] = repo.due(NOW, 10);
    expect(repo.markEnqueued(id, 'cancelada', NOW, again?.pendingSince ?? null)).toBe(true);
  });

  test('retry stamps a new pending time', () => {
    const id = sync(1);
    enqueue(id, 'none', NOW);
    repo.markFailed(id, 'none');
    db.update(invoices)
      .set({ pdfPendingSince: minutesBefore(99) })
      .where(eq(invoices.id, id))
      .run();
    repo.retry(id);
    expect(row(id)?.pdfPendingSince?.getTime()).toBeGreaterThan(minutesBefore(99).getTime());
  });
});

describe('failed rows', () => {
  const fail = (id: string, at: Date) => {
    enqueue(id, 'none', at);
    repo.markFailed(id, 'none');
    db.update(invoices).set({ updatedAt: at }).where(eq(invoices.id, id)).run();
  };

  test('failedRows lists not-deleted failed rows, newest failure first, with the limit', () => {
    const [x, y, z, other] = [sync(1), sync(2), sync(3), sync(4)] as [
      string,
      string,
      string,
      string,
    ];
    fail(x, minutesBefore(30));
    fail(y, minutesBefore(10));
    fail(z, minutesBefore(20));
    expect(repo.failedRows(10).map((r) => r.invoiceId)).toEqual([y, z, x]);
    expect(repo.failedRows(2).map((r) => r.invoiceId)).toEqual([y, z]);
    expect(repo.failedRows(10)[0]).toEqual({
      invoiceId: y,
      accessKey: KEY.replace('0042', '1002'),
      accountName: 'A',
      failedAt: minutesBefore(10),
    });
    expect(repo.failedRows(10).map((r) => r.invoiceId)).not.toContain(other);
  });

  test('a row that moved on or was soft-deleted is not counted or listed', () => {
    const [x, y, z] = [sync(1), sync(2), sync(3)] as [string, string, string];
    for (const id of [x, y, z]) fail(id, NOW);
    expect(repo.failedCount()).toBe(3);
    repo.retry(x);
    db.update(invoices).set({ deletedAt: NOW }).where(eq(invoices.id, y)).run();
    expect(repo.failedCount()).toBe(1);
    expect(repo.failedRows(10).map((r) => r.invoiceId)).toEqual([z]);
  });

  test('retryAllFailed puts every not-deleted failed row back to pending and returns the count', () => {
    const [x, y, z] = [sync(1), sync(2), sync(3)] as [string, string, string];
    fail(x, NOW);
    fail(y, NOW);
    db.update(invoices).set({ deletedAt: NOW }).where(eq(invoices.id, y)).run();
    expect(repo.retryAllFailed()).toBe(1);
    expect(row(x)).toMatchObject({ pdfStatus: 'pending', pdfEnqueuedAt: null });
    expect(row(y)?.pdfStatus).toBe('failed');
    expect(row(z)?.pdfStatus).toBe('pending');
    expect(repo.retryAllFailed()).toBe(0);
  });
});

describe('a re-sync', () => {
  test('keeps a ready invoice ready when the XML and status did not change', () => {
    const id = syncEventKey();
    enqueue(id, 'none', NOW);
    repo.markRendered(id, 'none', NOW);
    syncEventKey();
    expect(row(id)?.pdfStatus).toBe('ready');
  });

  test('makes a ready invoice pending when the XML changed', () => {
    const id = syncEventKey();
    enqueue(id, 'none', NOW);
    repo.markRendered(id, 'none', NOW);
    invoiceRepo.upsertSynced(a, emitterId, providerInvoice({ xml: '<NFSe>other</NFSe>' }), null);
    expect(row(id)?.pdfStatus).toBe('pending');
  });

  test('makes a ready invoice pending when a cancelling event arrived first', () => {
    const id = syncEventKey();
    enqueue(id, 'none', NOW);
    repo.markRendered(id, 'none', NOW);
    db.update(invoices).set({ status: 'issued' }).where(eq(invoices.id, id)).run();
    invoiceRepo.recordEvent(a, emitterId, providerEvent());
    db.update(invoices)
      .set({ status: 'issued', pdfStatus: 'ready' })
      .where(eq(invoices.id, id))
      .run();
    syncEventKey();
    expect(row(id)).toMatchObject({ status: 'cancelled', pdfStatus: 'pending' });
  });
});
