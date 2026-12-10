import { afterEach, beforeEach, expect, test } from 'vitest';
import { seedTenant } from '../test/fixtures';
import { type Database, openDatabase } from './db/openDatabase';
import { notificationAccounts, notifications } from './db/schema';
import { sendNotifications } from './notify';
import { AuditLog } from './repos/AuditLog';

let db: Database;
let close: () => void;

beforeEach(() => {
  ({ db, close } = openDatabase(':memory:'));
});
afterEach(() => close());

test('creates every notification and one audit row each, without title or body in the detail', () => {
  const a = seedTenant(db, { accountName: 'A', email: 'a@example.com' });
  const b = seedTenant(db, { accountName: 'B', email: 'b@example.com' });
  const ids = sendNotifications(db, [
    {
      title: 'TITULO-A',
      body: 'CORPO-A',
      audience: 'accounts',
      accountIds: [a.accountId],
      popup: true,
    },
    {
      title: 'TITULO-B',
      body: 'CORPO-B',
      audience: 'accounts',
      accountIds: [a.accountId, b.accountId],
      popup: false,
    },
    { title: 'TITULO-C', body: 'CORPO-C', audience: 'all', popup: false },
  ]);
  expect(ids).toHaveLength(3);
  expect(
    db
      .select()
      .from(notifications)
      .all()
      .map((n) => n.id),
  ).toEqual(expect.arrayContaining(ids));
  expect(db.select().from(notificationAccounts).all()).toHaveLength(3);
  const rows = new AuditLog(db).list();
  expect(
    rows.map((r) => [r.userEmail, r.action, r.entity, r.accountId, r.result, r.detail]),
  ).toEqual([
    ['system', 'notification.create', ids[0], null, 'ok', 'accounts, 1 accounts'],
    ['system', 'notification.create', ids[1], null, 'ok', 'accounts, 2 accounts'],
    ['system', 'notification.create', ids[2], null, 'ok', 'all, 0 accounts'],
  ]);
  const log = JSON.stringify(rows);
  for (const text of ['TITULO', 'CORPO']) expect(log).not.toContain(text);
});

test('one invalid input creates nothing', () => {
  const a = seedTenant(db, { accountName: 'A', email: 'a@example.com' });
  expect(() =>
    sendNotifications(db, [
      {
        title: 'Aviso',
        body: 'Texto',
        audience: 'accounts',
        accountIds: [a.accountId],
        popup: true,
      },
      { title: 'Aviso', body: 'Texto', audience: 'accounts', accountIds: ['nope'], popup: true },
    ]),
  ).toThrow(new RangeError('unknown_account'));
  expect(db.select().from(notifications).all()).toEqual([]);
  expect(db.select().from(notificationAccounts).all()).toEqual([]);
  expect(new AuditLog(db).list()).toEqual([]);
});
