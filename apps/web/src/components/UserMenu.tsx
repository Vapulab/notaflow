import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { resetAnalytics } from '../analytics/analytics';
import { signOut } from '../auth/authApi';
import { navigate, routeHref } from '../router';
import { Avatar, Badge, BellIcon, initialsOf, LogoutIcon, UserIcon } from '../ui';
import { useMe } from './MeContext';

const ITEM =
  'flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-fg hover:bg-muted/10 focus:bg-muted/10 focus:outline-none';

export function countText(count: number): string {
  return count > 9 ? '9+' : String(count);
}

function buttonLabel(unread: number): string {
  if (unread === 0) return 'Menu da conta';
  return unread === 1
    ? 'Menu da conta, 1 notificação não lida'
    : `Menu da conta, ${unread} notificações não lidas`;
}

// WAI-ARIA menu button: focus goes into the menu on open and back to the button on Escape.
export function UserMenu() {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);

  const items = () =>
    Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    return () => document.removeEventListener('mousedown', onPointer);
  }, [open]);

  if (!me) return null;
  const unread = me.unreadNotifications ?? 0;

  const onMenuKey = (event: KeyboardEvent) => {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLElement);
    const move = (to: number) => {
      event.preventDefault();
      list[(to + list.length) % list.length]?.focus();
    };
    if (event.key === 'ArrowDown') move(at + 1);
    else if (event.key === 'ArrowUp') move(at - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(list.length - 1);
    else if (event.key === 'Tab') setOpen(false);
    else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={buttonLabel(unread)}
        onClick={() => setOpen((value) => !value)}
        className="relative flex rounded-full focus:outline-none focus:ring-2 focus:ring-primary/50"
      >
        <Avatar initials={initialsOf(me.name)} label={`${me.name} (${me.email})`} />
        {unread > 0 && (
          <Badge
            variant="danger"
            size="sm"
            aria-hidden="true"
            className="absolute -right-2 -top-1 px-1.5"
          >
            {countText(unread)}
          </Badge>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-64 rounded border border-border bg-surface shadow-lg">
          <div className="border-b border-border px-3 py-2">
            <p className="truncate text-sm font-medium text-fg">{me.name}</p>
            <p className="truncate text-xs text-muted">{me.email}</p>
          </div>
          <ul
            ref={menuRef}
            role="menu"
            aria-label="Menu da conta"
            onKeyDown={onMenuKey}
            className="py-1"
          >
            <li role="none">
              <a
                role="menuitem"
                tabIndex={-1}
                href={routeHref({ name: 'notifications' })}
                onClick={() => setOpen(false)}
                className={ITEM}
              >
                <BellIcon />
                <span className="flex-1">Notificações</span>
                {unread > 0 && (
                  <Badge variant="danger" size="sm">
                    {countText(unread)}
                  </Badge>
                )}
              </a>
            </li>
            <li role="none">
              <a
                role="menuitem"
                tabIndex={-1}
                href={routeHref({ name: 'profile' })}
                onClick={() => setOpen(false)}
                className={ITEM}
              >
                <UserIcon />
                Minha conta
              </a>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  setOpen(false);
                  resetAnalytics();
                  void signOut().finally(() => navigate('/entrar', { replace: true }));
                }}
                className={ITEM}
              >
                <LogoutIcon />
                Sair
              </button>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}
