import { afterEach, expect, test } from 'vitest';
import { seedTenant } from '../../test/fixtures';
import { createTestApp, type TestApp } from '../../test/testApp';
import type { NotificationInput, NotificationView } from '../notifications/notificationInput';
import { NotificationRepository } from '../repos/NotificationRepository';

let t: TestApp | undefined;
afterEach(() => t?.close());

type Me = { unreadNotifications: number; popupNotifications: NotificationView[] };

async function setup(logStream?: { write(line: string): void }) {
  t = await createTestApp(logStream ? { logStream } : {});
  const app = t.app;
  const repo = new NotificationRepository(t.db);
  const a = seedTenant(t.db, { accountName: 'A', email: 'a@example.com' });
  const b = seedTenant(t.db, { accountName: 'B', email: 'b@example.com' });
  const headersA = await t.as('a@example.com');
  const headersB = await t.as('b@example.com');
  const send = (input: Partial<NotificationInput>) =>
    repo.create(null, { title: 'Aviso', body: 'Texto', audience: 'all', popup: false, ...input });
  const as = (headers: Record<string, string>) => ({
    me: async () => (await app.inject({ method: 'GET', url: '/api/me', headers })).json<Me>(),
    list: () => app.inject({ method: 'GET', url: '/api/me/notifications', headers }),
    read: (ids: string[]) =>
      app.inject({
        method: 'POST',
        url: '/api/me/notifications/read',
        headers,
        payload: { ids },
      }),
  });
  return { a, b, send, userA: as(headersA), userB: as(headersB) };
}

// Users are created after "all" notifications would be, so tests target accounts unless they need "all".
test('signed out, both routes answer 401', async () => {
  t = await createTestApp();
  const list = await t.app.inject({ method: 'GET', url: '/api/me/notifications' });
  const read = await t.app.inject({
    method: 'POST',
    url: '/api/me/notifications/read',
    payload: { ids: ['x'] },
  });
  expect(list.statusCode).toBe(401);
  expect(read.statusCode).toBe(401);
});

test('/api/me carries the unread count and the unread popups', async () => {
  const s = await setup();
  expect(await s.userA.me()).toMatchObject({ unreadNotifications: 0, popupNotifications: [] });
  const popup = s.send({ audience: 'accounts', accountIds: [s.a.accountId], popup: true });
  s.send({ audience: 'accounts', accountIds: [s.a.accountId], title: 'Só na lista' });
  const me = await s.userA.me();
  expect(me.unreadNotifications).toBe(2);
  expect(me.popupNotifications.map((n) => n.id)).toEqual([popup]);
  expect(me.popupNotifications[0]).toMatchObject({ title: 'Aviso', popup: true, read: false });
});

test('the list has read flags, and read answers the new count', async () => {
  const s = await setup();
  const first = s.send({ audience: 'accounts', accountIds: [s.a.accountId] });
  const second = s.send({ audience: 'accounts', accountIds: [s.a.accountId] });
  const read = await s.userA.read([first]);
  expect(read.statusCode).toBe(200);
  expect(read.json()).toEqual({ unreadNotifications: 1 });
  const list = await s.userA.list();
  expect(list.statusCode).toBe(200);
  const items = list.json<{ items: NotificationView[] }>().items;
  expect(Object.fromEntries(items.map((n) => [n.id, n.read]))).toEqual({
    [first]: true,
    [second]: false,
  });
});

test('read with 0 or 101 ids answers 400', async () => {
  const s = await setup();
  expect((await s.userA.read([])).statusCode).toBe(400);
  const many = Array.from({ length: 101 }, (_, i) => `id-${i}`);
  expect((await s.userA.read(many)).statusCode).toBe(400);
});

test('a member of account A does not see, and cannot mark, a notification of account B', async () => {
  const s = await setup();
  const forB = s.send({ audience: 'accounts', accountIds: [s.b.accountId], popup: true });
  expect((await s.userA.list()).json()).toEqual({ items: [] });
  expect(await s.userA.me()).toMatchObject({ unreadNotifications: 0, popupNotifications: [] });
  const read = await s.userA.read([forB]);
  expect(read.statusCode).toBe(200);
  expect(read.json()).toEqual({ unreadNotifications: 0 });
  expect((await s.userB.me()).unreadNotifications).toBe(1);
});

test('no log line holds the title or the body', async () => {
  const lines: string[] = [];
  const s = await setup({ write: (line) => lines.push(line) });
  const id = s.send({
    audience: 'accounts',
    accountIds: [s.a.accountId],
    title: 'TITULO-MARCADOR',
    body: 'CORPO-MARCADOR',
    popup: true,
  });
  await s.userA.me();
  await s.userA.list();
  await s.userA.read([id]);
  expect(lines.length).toBeGreaterThan(2);
  const log = lines.join('\n');
  expect(log).not.toContain('TITULO-MARCADOR');
  expect(log).not.toContain('CORPO-MARCADOR');
});
