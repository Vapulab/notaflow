import type { NotificationView } from '../api';
import { formatDate } from '../format';
import { Badge, Link } from '../ui';

// Title and body are React text, never HTML: the body is plain text that keeps its line breaks.
export function NotificationBody(props: {
  notification: NotificationView;
  fresh?: boolean;
  hideTitle?: boolean;
}) {
  const { title, body, link, createdAt } = props.notification;
  // Only the app roots stay in the app; a site page such as /guia is outside the router.
  const inApp = link ? /^\/(app|admin)(\/|\?|#|$)/.test(link.url) : false;
  return (
    <article className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {!props.hideTitle && <h2 className="break-words font-medium text-fg">{title}</h2>}
        {props.fresh && (
          <Badge variant="primary" size="sm">
            Nova
          </Badge>
        )}
        <time dateTime={createdAt} className="text-xs text-muted">
          {formatDate(createdAt)}
        </time>
      </div>
      <p className="whitespace-pre-line break-words text-sm text-fg">{body}</p>
      {link && (
        <Link href={link.url} {...(inApp ? {} : { target: '_blank', rel: 'noopener' })}>
          {link.label ?? 'Saiba mais'}
        </Link>
      )}
    </article>
  );
}
