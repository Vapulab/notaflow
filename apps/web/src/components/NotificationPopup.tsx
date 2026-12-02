import { useState } from 'react';
import { api } from '../api';
import { Button, Modal } from '../ui';
import { useMe, usePatchMe } from './MeContext';
import { NotificationBody } from './NotificationBody';

// Every screen mounts its own Layout, so the dismissal lives here until /api/me reloads.
const dismissed = new Set<string>();

// Entendi, the X, and Escape all count as read: a popup never comes back.
export function NotificationPopup() {
  const me = useMe();
  const patchMe = usePatchMe();
  const [, setDismissals] = useState(0);
  const all = me?.popupNotifications ?? [];
  const pending = all.filter((n) => !dismissed.has(n.id));
  const [only] = pending;
  if (!only) return null;

  const dismiss = () => {
    const ids = pending.map((n) => n.id).filter((id) => !dismissed.has(id));
    if (ids.length === 0) return;
    for (const id of ids) dismissed.add(id);
    setDismissals((n) => n + 1);
    api
      .post<{ unreadNotifications: number }>('/api/me/notifications/read', { ids })
      .then((answer) =>
        patchMe({
          unreadNotifications: answer.unreadNotifications,
          popupNotifications: all.filter((n) => !ids.includes(n.id)),
        }),
      )
      .catch(() => {});
  };

  const single = pending.length === 1;
  return (
    <Modal open title={single ? only.title : 'Avisos'} onClose={dismiss}>
      {/* A link click leaves the page without a "close" event, so it counts as read here. */}
      <div
        data-popup-list
        onClickCapture={(event) => {
          if ((event.target as Element).closest('a')) dismiss();
        }}
        className="flex max-h-[60vh] flex-col gap-6 overflow-y-auto"
      >
        {pending.map((n) => (
          <NotificationBody key={n.id} notification={n} hideTitle={single} />
        ))}
      </div>
      <div className="mt-6 flex justify-end">
        <Button onClick={dismiss}>Entendi</Button>
      </div>
    </Modal>
  );
}
