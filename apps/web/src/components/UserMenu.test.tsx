// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Me } from '../api';
import * as authApi from '../auth/authApi';
import { useRoute } from '../router';
import { meFor, renderWithMe } from '../test/renderWithMe';
import { UserMenu } from './UserMenu';

vi.mock('../auth/authApi');

beforeEach(() => window.history.replaceState(null, '', '/app'));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const meWith = (unread: number): Me => ({
  ...meFor('user'),
  name: 'Lincoln Santos',
  email: 'pessoa@example.com',
  unreadNotifications: unread,
});

const menuButton = () => screen.getByRole('button', { name: /^Menu da conta/ });

test('the avatar shows a badge with the unread count, "9+" over 9, and none at 0', () => {
  const { unmount } = renderWithMe(<UserMenu />, meWith(3));
  expect(within(menuButton()).getByText('3')).toBeTruthy();
  unmount();

  const many = renderWithMe(<UserMenu />, meWith(12));
  expect(within(menuButton()).getByText('9+')).toBeTruthy();
  many.unmount();

  renderWithMe(<UserMenu />, meWith(0));
  expect(within(menuButton()).queryByText('0')).toBeNull();
  expect(menuButton().textContent).toBe('LS' + 'Lincoln Santos (pessoa@example.com)');
});

test('the button label says the unread count', () => {
  const { unmount } = renderWithMe(<UserMenu />, meWith(3));
  expect(menuButton().getAttribute('aria-label')).toBe('Menu da conta, 3 notificações não lidas');
  unmount();
  const one = renderWithMe(<UserMenu />, meWith(1));
  expect(menuButton().getAttribute('aria-label')).toBe('Menu da conta, 1 notificação não lida');
  one.unmount();
  renderWithMe(<UserMenu />, meWith(0));
  expect(menuButton().getAttribute('aria-label')).toBe('Menu da conta');
});

test('without me, nothing renders', () => {
  const { container } = renderWithMe(<UserMenu />, null);
  expect(container.innerHTML).toBe('');
});

test('opening the menu shows the name, the e-mail, Notificações with the count, Minha conta, and Sair', async () => {
  const user = userEvent.setup();
  renderWithMe(<UserMenu />, meWith(3));
  expect(menuButton().getAttribute('aria-haspopup')).toBe('menu');
  expect(menuButton().getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('menu')).toBeNull();

  await user.click(menuButton());
  expect(menuButton().getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByText('Lincoln Santos')).toBeTruthy();
  expect(screen.getByText('pessoa@example.com')).toBeTruthy();
  const items = within(screen.getByRole('menu')).getAllByRole('menuitem');
  expect(items.map((item) => item.textContent)).toEqual(['Notificações3', 'Minha conta', 'Sair']);
  expect(items[0]?.getAttribute('href')).toBe('/app/notificacoes');
  expect(items[1]?.getAttribute('href')).toBe('/app/conta');
});

test('Escape and a click outside close the menu; arrow keys move between the items', async () => {
  const user = userEvent.setup();
  renderWithMe(
    <>
      <p>fora</p>
      <UserMenu />
    </>,
    meWith(0),
  );
  await user.click(menuButton());
  const items = screen.getAllByRole('menuitem');
  expect(document.activeElement).toBe(items[0]);
  await user.keyboard('{ArrowDown}');
  expect(document.activeElement).toBe(items[1]);
  await user.keyboard('{ArrowDown}{ArrowDown}');
  expect(document.activeElement).toBe(items[0]);
  await user.keyboard('{ArrowUp}');
  expect(document.activeElement).toBe(items[2]);

  await user.keyboard('{Escape}');
  expect(screen.queryByRole('menu')).toBeNull();
  expect(document.activeElement).toBe(menuButton());

  await user.click(menuButton());
  expect(screen.getByRole('menu')).toBeTruthy();
  await user.click(screen.getByText('fora'));
  expect(screen.queryByRole('menu')).toBeNull();
});

// useRoute keeps a link click in the app, as the pages do.
function Routed() {
  useRoute();
  return <UserMenu />;
}

test('a choice closes the menu', async () => {
  const user = userEvent.setup();
  renderWithMe(<Routed />, meWith(0));
  await user.click(menuButton());
  await user.click(screen.getByRole('menuitem', { name: /Minha conta/ }));
  expect(screen.queryByRole('menu')).toBeNull();
  expect(window.location.pathname).toBe('/app/conta');
});

test('Sair signs out and goes to /entrar', async () => {
  vi.mocked(authApi.signOut).mockResolvedValue(undefined);
  const user = userEvent.setup();
  renderWithMe(<UserMenu />, meWith(0));
  await user.click(menuButton());
  await user.click(screen.getByRole('menuitem', { name: /Sair/ }));
  expect(authApi.signOut).toHaveBeenCalled();
  await waitFor(() => expect(window.location.pathname).toBe('/entrar'));
});
