import { useEffect, useRef } from 'react';
import { api, type NotificationView } from '../api';
import { errorText, Layout } from '../components/Layout';
import { useMe, usePatchMe } from '../components/MeContext';
import { NotificationBody } from '../components/NotificationBody';
import { useAsync } from '../components/useAsync';
import { Alert, Card, Spinner } from '../ui';

// Opening the page reads every listed notification; the ones unread on open keep "Nova" until it closes.
export function NotificationsPage() {
  const me = useMe();
  const patchMe = usePatchMe();
  const list = useAsync(() => api.get<{ items: NotificationView[] }>('/api/me/notifications'), []);
  const items = list.data?.items;
  const sent = useRef(false);

  useEffect(() => {
    if (!items || sent.current) return;
    sent.current = true;
    const unread = items.filter((n) => !n.read).map((n) => n.id);
    if (unread.length === 0) return;
    const popups = me?.popupNotifications ?? [];
    api
      .post<{ unreadNotifications: number }>('/api/me/notifications/read', { ids: unread })
      .then((answer) =>
        patchMe({
          unreadNotifications: answer.unreadNotifications,
          popupNotifications: popups.filter((n) => !unread.includes(n.id)),
        }),
      )
      .catch(() => {});
  }, [items, me, patchMe]);

  return (
    <Layout title="Notificações">
      {list.loading && !items && <Spinner />}
      {list.error && <Alert variant="error">{errorText(list.error)}</Alert>}
      {items && items.length === 0 && (
        <p className="text-sm text-muted">Nenhuma notificação por enquanto.</p>
      )}
      {items?.map((n) => (
        <Card key={n.id}>
          <NotificationBody notification={n} fresh={!n.read} />
        </Card>
      ))}
    </Layout>
  );
}
