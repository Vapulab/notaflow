import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { seedTenant, seedUser } from '../../test/fixtures';
import { type Database, openDatabase } from '../db/openDatabase';
import { accounts, memberships, notificationReads, notifications, users } from '../db/schema';
import type { NotificationInput } from '../notifications/notificationInput';
import { NotificationRepository } from './NotificationRepository';

let db: Database;
let close: () => void;
let repo: NotificationRepository;

beforeEach(() => {
  ({ db, close } = openDatabase(':memory:'));
  repo = new NotificationRepository(db);
});
afterEach(() => close());

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.parse('2026-12-01T12:00:00Z');

function userAt(email: string, at: number): string {
  const id = seedUser(db, email);
  db.update(users)
    .set({ createdAt: new Date(at) })
    .where(eq(users.id, id))
    .run();
  return id;
}

function send(input: Partial<NotificationInput>, at = T0): string {
  const id = repo.create(null, {
    title: 'Aviso',
    body: 'Texto',
    audience: 'all',
    popup: false,
    ...input,
  });
  db.update(notifications)
    .set({ createdAt: new Date(at) })
    .where(eq(notifications.id, id))
    .run();
  return id;
}

function join(userId: string, accountId: string): string {
  const id = randomUUID();
  db.insert(memberships).values({ id, userId, accountId, role: 'member' }).run();
  return id;
}

const ids = (userId: string) => repo.listFor(userId).map((n) => n.id);

describe('NotificationRepository', () => {
  test('an "all" notification shows to a user created before it, not to a user created after it', () => {
    const older = userAt('older@example.com', T0 - DAY);
    const newer = userAt('newer@example.com', T0 + DAY);
    const n = send({ audience: 'all' });
    expect(ids(older)).toEqual([n]);
    expect(ids(newer)).toEqual([]);
    expect(repo.unreadCount(newer)).toBe(0);
  });

  test('an account notification shows to every member of that account only, also to a member who joins later', () => {
    const a = seedTenant(db, { accountName: 'A', email: 'owner-a@example.com' });
    const b = seedTenant(db, { accountName: 'B', email: 'owner-b@example.com' });
    const n = send({ audience: 'accounts', accountIds: [a.accountId] });
    const later = userAt('later@example.com', T0 + 2 * DAY);
    join(later, a.accountId);
    expect(ids(a.userId)).toEqual([n]);
    expect(ids(later)).toEqual([n]);
    expect(ids(b.userId)).toEqual([]);
  });

  test('a user in two target accounts sees the notification once and counts it once', () => {
    const a = seedTenant(db, { accountName: 'A', email: 'both@example.com' });
    const b = seedTenant(db, { accountName: 'B', email: 'both@example.com' });
    expect(b.userId).toBe(a.userId);
    const n = send({ audience: 'accounts', accountIds: [a.accountId, b.accountId], popup: true });
    expect(ids(a.userId)).toEqual([n]);
    expect(repo.unreadCount(a.userId)).toBe(1);
    expect(repo.unreadPopups(a.userId).map((p) => p.id)).toEqual([n]);
  });

  test('a removed membership or a deleted account hides the account notification', () => {
    const a = seedTenant(db, { accountName: 'A', email: 'owner@example.com' });
    const member = userAt('member@example.com', T0 - DAY);
    const membership = join(member, a.accountId);
    send({ audience: 'accounts', accountIds: [a.accountId] });
    expect(repo.unreadCount(member)).toBe(1);

    db.update(memberships)
      .set({ deletedAt: new Date() })
      .where(eq(memberships.id, membership))
      .run();
    expect(ids(member)).toEqual([]);
    expect(repo.unreadCount(member)).toBe(0);
    expect(repo.unreadCount(a.userId)).toBe(1);

    db.update(accounts).set({ deletedAt: new Date() }).where(eq(accounts.id, a.accountId)).run();
    expect(ids(a.userId)).toEqual([]);
    expect(repo.unreadCount(a.userId)).toBe(0);
  });

  test('an archived notification shows to nobody', () => {
    const user = userAt('user@example.com', T0 - DAY);
    const n = send({ audience: 'all', popup: true });
    db.update(notifications).set({ deletedAt: new Date() }).where(eq(notifications.id, n)).run();
    expect(ids(user)).toEqual([]);
    expect(repo.unreadCount(user)).toBe(0);
    expect(repo.unreadPopups(user)).toEqual([]);
  });

  test('unreadCount and unreadPopups drop after markRead; markRead twice inserts once', () => {
    const user = userAt('user@example.com', T0 - DAY);
    const p = send({ popup: true, title: 'Popup' });
    const q = send({ popup: false, title: 'Lista' });
    expect(repo.unreadCount(user)).toBe(2);
    expect(repo.markRead(user, [p], new Date(T0 + DAY))).toBe(1);
    expect(repo.markRead(user, [p])).toBe(0);
    expect(repo.unreadCount(user)).toBe(1);
    expect(repo.unreadPopups(user)).toEqual([]);
    expect(repo.listFor(user).map((n) => [n.id, n.read])).toEqual(
      expect.arrayContaining([
        [p, true],
        [q, false],
      ]),
    );
    expect(db.select().from(notificationReads).all()).toHaveLength(1);
  });

  test('markRead ignores the id of a notification the user cannot see', () => {
    const a = seedTenant(db, { accountName: 'A', email: 'a@example.com' });
    const b = seedTenant(db, { accountName: 'B', email: 'b@example.com' });
    const forB = send({ audience: 'accounts', accountIds: [b.accountId] });
    expect(repo.markRead(a.userId, [forB, 'no-such-id'])).toBe(0);
    expect(db.select().from(notificationReads).all()).toEqual([]);
    expect(repo.unreadCount(b.userId)).toBe(1);
  });

  test('listFor is newest first and caps at the limit; unreadPopups is oldest first and only popup ones', () => {
    const user = userAt('user@example.com', T0 - DAY);
    const first = send({ popup: true, title: '1' }, T0);
    const second = send({ popup: false, title: '2' }, T0 + 1000);
    const third = send({ popup: true, title: '3' }, T0 + 2000);
    expect(ids(user)).toEqual([third, second, first]);
    expect(repo.listFor(user, 2).map((n) => n.id)).toEqual([third, second]);
    expect(repo.unreadPopups(user).map((n) => n.id)).toEqual([first, third]);
  });

  test('the view carries the link, the popup flag, and the ISO date', () => {
    const user = userAt('user@example.com', T0 - DAY);
    send({ link: { url: 'https://notaflow.vapulab.com/guia' }, popup: true });
    expect(repo.listFor(user)).toEqual([
      {
        id: expect.any(String),
        title: 'Aviso',
        body: 'Texto',
        link: { url: 'https://notaflow.vapulab.com/guia', label: null },
        popup: true,
        createdAt: new Date(T0).toISOString(),
        read: false,
      },
    ]);
  });

  test('create refuses an unknown or deleted account id with RangeError unknown_account', () => {
    const a = seedTenant(db, { accountName: 'A', email: 'a@example.com' });
    const gone = seedTenant(db, { accountName: 'Gone', email: 'g@example.com' });
    db.update(accounts).set({ deletedAt: new Date() }).where(eq(accounts.id, gone.accountId)).run();
    const input: NotificationInput = {
      title: 'Aviso',
      body: 'Texto',
      audience: 'accounts',
      popup: false,
    };
    expect(() => repo.create(null, { ...input, accountIds: [a.accountId, 'nope'] })).toThrow(
      new RangeError('unknown_account'),
    );
    expect(() => repo.create(null, { ...input, accountIds: [gone.accountId] })).toThrow(
      new RangeError('unknown_account'),
    );
    expect(db.select().from(notifications).all()).toEqual([]);
  });
});
