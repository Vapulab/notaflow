export type NotificationInput = {
  title: string;
  body: string;
  link?: { url: string; label?: string };
  audience: 'all' | 'accounts';
  accountIds?: string[];
  popup: boolean;
};

export type NotificationView = {
  id: string;
  title: string;
  body: string;
  link: { url: string; label: string | null } | null;
  popup: boolean;
  createdAt: string;
  read: boolean;
};

const MAX_ACCOUNTS = 200;

// A backslash after the slash counts as "//" in browsers, so an app path refuses it too.
function safeLink(url: string): boolean {
  if (/\s|\\/.test(url)) return false;
  if (url.startsWith('/')) return !url.startsWith('//');
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

// Throws RangeError('invalid_notification') or RangeError('notification_accounts_required').
export function validateNotificationInput(input: NotificationInput): NotificationInput {
  const invalid = () => new RangeError('invalid_notification');
  const title = input.title.trim();
  const body = input.body.trim();
  if (title.length < 1 || title.length > 120) throw invalid();
  if (body.length < 1 || body.length > 2000) throw invalid();
  if (input.audience !== 'all' && input.audience !== 'accounts') throw invalid();

  let link: NotificationInput['link'];
  if (input.link) {
    const url = input.link.url.trim();
    const label = input.link.label?.trim() ?? '';
    if (!safeLink(url) || label.length > 40) throw invalid();
    link = label ? { url, label } : { url };
  }

  const required = () => new RangeError('notification_accounts_required');
  let accountIds: string[] | undefined;
  if (input.audience === 'all') {
    if (input.accountIds !== undefined) throw required();
  } else {
    accountIds = [...new Set(input.accountIds ?? [])];
    if (accountIds.length < 1 || accountIds.length > MAX_ACCOUNTS) throw required();
  }

  return {
    title,
    body,
    ...(link ? { link } : {}),
    audience: input.audience,
    ...(accountIds ? { accountIds } : {}),
    popup: input.popup === true,
  };
}
