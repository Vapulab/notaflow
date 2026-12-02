// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Me, NotificationView } from '../api';
import { meFor, PatchableMe } from '../test/renderWithMe';
import { stubApi } from '../test/stubApi';
import { NotificationsPage } from './NotificationsPage';

beforeEach(() => window.history.replaceState(null, '', '/app/notificacoes'));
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
    popup: false,
    createdAt: '2026-12-02T15:00:00.000Z',
    read: false,
    ...change,
  };
}

function renderPage(items: NotificationView[], me: Partial<Me> = {}) {
  const calls = stubApi({
    '/api/me/notifications/read': { unreadNotifications: 0 },
    '/api/me/notifications': { items },
  });
  render(
    <PatchableMe me={{ ...meFor('user'), ...me }}>
      <NotificationsPage />
    </PatchableMe>,
  );
  const reads = () => calls.filter((c) => c.url === '/api/me/notifications/read');
  return { reads };
}

test('the page lists newest first and marks the unread ones as read once, then patches unreadNotifications', async () => {
  const popup = note('n3', { popup: true });
  const { reads } = renderPage(
    [note('n3', { popup: true }), note('n2', { read: true }), note('n1')],
    {
      unreadNotifications: 2,
      popupNotifications: [popup],
    },
  );
  const titles = await screen.findAllByRole('heading', { level: 2 });
  expect(titles.map((t) => t.textContent)).toEqual(['Título n3', 'Título n2', 'Título n1']);
  expect(
    screen.getByRole('button', { name: 'Menu da conta, 2 notificações não lidas' }),
  ).toBeTruthy();

  await waitFor(() => expect(screen.getByRole('button', { name: 'Menu da conta' })).toBeTruthy());
  expect(reads()).toHaveLength(1);
  expect(JSON.parse(String(reads()[0]?.init?.body))).toEqual({ ids: ['n3', 'n1'] });
});

test('items that were unread on open keep the Nova badge', async () => {
  const { reads } = renderPage([note('n2'), note('n1', { read: true })]);
  const items = await screen.findAllByRole('article');
  await waitFor(() => expect(reads()).toHaveLength(1));
  expect(within(items[0] as HTMLElement).getByText('Nova')).toBeTruthy();
  expect(within(items[1] as HTMLElement).queryByText('Nova')).toBeNull();
});

test('a page with nothing unread sends no read call', async () => {
  const { reads } = renderPage([note('n1', { read: true })]);
  await screen.findByText('Título n1');
  expect(reads()).toHaveLength(0);
});

test('empty list shows "Nenhuma notificação por enquanto."', async () => {
  renderPage([]);
  expect(await screen.findByText('Nenhuma notificação por enquanto.')).toBeTruthy();
});

test('a body with line breaks keeps them, and a 2,000-character body wraps', async () => {
  renderPage([note('n1', { body: 'Linha 1\nLinha 2' }), note('n2', { body: 'x'.repeat(2000) })]);
  const first = await screen.findByText(/Linha 1/);
  expect(first.textContent).toBe('Linha 1\nLinha 2');
  for (const body of [first, screen.getByText('x'.repeat(2000))]) {
    expect(body.className).toContain('whitespace-pre-line');
    expect(body.className).toContain('break-words');
  }
});

test('the link renders as text, never as HTML', async () => {
  renderPage([note('n1', { title: '<i>t</i>', body: '<b>x</b>' })]);
  expect(await screen.findByText('<b>x</b>')).toBeTruthy();
  expect(screen.getByText('<i>t</i>')).toBeTruthy();
  expect(document.querySelector('article b, article i')).toBeNull();
});

test('an external link opens in a new tab; an app path stays in the app', async () => {
  renderPage([
    note('n2', { link: { url: 'https://notaflow.vapulab.com/guia', label: null } }),
    note('n1', { link: { url: '/app/conta', label: 'Ver conta' } }),
  ]);
  const external = await screen.findByRole('link', { name: 'Saiba mais' });
  expect(external.getAttribute('href')).toBe('https://notaflow.vapulab.com/guia');
  expect(external.getAttribute('target')).toBe('_blank');
  expect(external.getAttribute('rel')).toBe('noopener');
  const internal = screen.getByRole('link', { name: 'Ver conta' });
  expect(internal.getAttribute('href')).toBe('/app/conta');
  expect(internal.getAttribute('target')).toBeNull();
});

test('a site page outside the app, such as the guide, opens in a new tab', async () => {
  renderPage([note('n1', { link: { url: '/guia/simples-nacional', label: 'Ver o guia' } })]);
  const guide = await screen.findByRole('link', { name: 'Ver o guia' });
  expect(guide.getAttribute('target')).toBe('_blank');
  expect(guide.getAttribute('rel')).toBe('noopener');
});
