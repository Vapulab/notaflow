// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import type { Me, NotificationView } from '../api';
import { useRoute } from '../router';
import { installDialogPolyfill } from '../test/dialog';
import { meFor, PatchableMe, renderWithMe } from '../test/renderWithMe';
import { stubApi } from '../test/stubApi';
import { Layout } from './Layout';
import { NotificationPopup } from './NotificationPopup';
import { UserMenu } from './UserMenu';

beforeAll(installDialogPolyfill);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function note(id: string, change: Partial<NotificationView> = {}): NotificationView {
  return {
    id,
    title: `Título ${id}`,
    body: `Corpo ${id}`,
    link: null,
    popup: true,
    createdAt: '2026-12-02T15:00:00.000Z',
    read: false,
    ...change,
  };
}

const meWith = (popups: NotificationView[], unread = popups.length): Me => ({
  ...meFor('user'),
  unreadNotifications: unread,
  popupNotifications: popups,
});

function renderPatchable(me: Me) {
  const calls = stubApi({ '/api/me/notifications/read': { unreadNotifications: 1 } });
  render(
    <PatchableMe me={me}>
      <UserMenu />
      <NotificationPopup />
    </PatchableMe>,
  );
  return () => calls.filter((c) => c.url === '/api/me/notifications/read');
}

test('no popup notification, nothing renders', () => {
  const { container } = renderWithMe(<NotificationPopup />, meWith([]));
  expect(container.innerHTML).toBe('');
});

test('one popup notification puts its title on the dialog', () => {
  renderWithMe(<NotificationPopup />, meWith([note('one-a')]));
  const dialog = screen.getByRole('dialog', { name: 'Título one-a' });
  expect(within(dialog).getByText('Corpo one-a')).toBeTruthy();
  expect(within(dialog).queryByRole('heading', { level: 2, name: 'Título one-a' })).toBeTruthy();
  expect(within(dialog).getAllByText('Título one-a')).toHaveLength(1);
});

test('two popup notifications show in one dialog, oldest first, under the title Avisos', () => {
  renderWithMe(<NotificationPopup />, meWith([note('two-a'), note('two-b')]));
  const dialog = screen.getByRole('dialog', { name: 'Avisos' });
  const bodies = within(dialog)
    .getAllByText(/^Corpo two-/)
    .map((p) => p.textContent);
  expect(bodies).toEqual(['Corpo two-a', 'Corpo two-b']);
  expect(within(dialog).getByText('Título two-a')).toBeTruthy();
});

test('Entendi marks both as read, closes, and patches the count and popupNotifications', async () => {
  const reads = renderPatchable(meWith([note('ok-a'), note('ok-b')], 3));
  await userEvent.setup().click(screen.getByRole('button', { name: 'Entendi' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(reads()).toHaveLength(1);
  expect(JSON.parse(String(reads()[0]?.init?.body))).toEqual({ ids: ['ok-a', 'ok-b'] });
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Menu da conta, 1 notificação não lida' }),
    ).toBeTruthy(),
  );
});

test('closing with the X or Escape also marks them as read', async () => {
  const xReads = renderPatchable(meWith([note('x-a')]));
  await userEvent.setup().click(screen.getByRole('button', { name: 'Fechar' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(xReads()).toHaveLength(1);
  cleanup();

  const escReads = renderPatchable(meWith([note('esc-a')]));
  // The browser closes a modal dialog on Escape and fires "close"; jsdom does not, so close it here.
  (screen.getByRole('dialog') as HTMLDialogElement).close();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(escReads()).toHaveLength(1);
  expect(JSON.parse(String(escReads()[0]?.init?.body))).toEqual({ ids: ['esc-a'] });
});

test('after Entendi, a new render with the same stale me does not open it again', async () => {
  stubApi({ '/api/me/notifications/read': { unreadNotifications: 0 } });
  const me = meWith([note('stale-a')]);
  const first = renderWithMe(<NotificationPopup />, me);
  await userEvent.setup().click(screen.getByRole('button', { name: 'Entendi' }));
  first.unmount();
  const next = renderWithMe(<NotificationPopup />, me);
  expect(next.container.innerHTML).toBe('');
});

test('a long body scrolls inside the dialog', () => {
  renderWithMe(<NotificationPopup />, meWith([note('long-a', { body: 'x'.repeat(2000) })]));
  const body = screen.getByText('x'.repeat(2000));
  expect(body.className).toContain('break-words');
  expect(body.closest('[data-popup-list]')?.className).toContain('overflow-y-auto');
});

test('the notifications page shows no popup, since it reads them all', async () => {
  window.history.replaceState(null, '', '/app/notificacoes');
  stubApi({ '/api/me/notifications/read': { unreadNotifications: 0 } });
  renderWithMe(<Layout title="Notificações">x</Layout>, meWith([note('page-a')]));
  expect(screen.queryByRole('dialog')).toBeNull();
  cleanup();
  window.history.replaceState(null, '', '/app');
  renderWithMe(<Layout title="Painel">x</Layout>, meWith([note('page-a')]));
  expect(screen.getByRole('dialog', { name: 'Título page-a' })).toBeTruthy();
});

// A new page mounts a new Layout, so the popup remounts as it does in the app.
function Screens() {
  const route = useRoute();
  return <NotificationPopup key={route.name} />;
}

test('a click on an app link in the popup reads it, and the next page does not open it again', async () => {
  window.history.replaceState(null, '', '/app');
  const calls = stubApi({ '/api/me/notifications/read': { unreadNotifications: 0 } });
  render(
    <PatchableMe me={meWith([note('link-a', { link: { url: '/app/conta', label: 'Ver conta' } })])}>
      <Screens />
    </PatchableMe>,
  );
  await userEvent.setup().click(screen.getByRole('link', { name: 'Ver conta' }));
  expect(window.location.pathname).toBe('/app/conta');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(calls.filter((c) => c.url === '/api/me/notifications/read')).toHaveLength(1);
});
