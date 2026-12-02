import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, type SQL, sql } from 'drizzle-orm';
import type { Database } from '../db/openDatabase';
import { accounts, notificationAccounts, notificationReads, notifications } from '../db/schema';
import { type Actor, created, notDeleted } from '../db/stamps';
import {
  type NotificationInput,
  type NotificationView,
  validateNotificationInput,
} from '../notifications/notificationInput';

// Reads take the person, not an account context: an "all" notification has no account,
// and the account filter is the membership check inside visibleTo (see TENANCY.md).
export class NotificationRepository {
  constructor(private readonly db: Database) {}

  listFor(userId: string, limit = 50): NotificationView[] {
    return this.select(userId)
      .where(this.visibleTo(userId))
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(limit)
      .all()
      .map(toView);
  }

  unreadCount(userId: string): number {
    const row = this.db
      .select({ n: sql<number>`count(*)` })
      .from(notifications)
      .where(and(this.visibleTo(userId), sql`NOT ${this.readBy(userId)}`))
      .get();
    return row?.n ?? 0;
  }

  unreadPopups(userId: string): NotificationView[] {
    return this.select(userId)
      .where(
        and(this.visibleTo(userId), eq(notifications.popup, true), sql`NOT ${this.readBy(userId)}`),
      )
      .orderBy(asc(notifications.createdAt), asc(notifications.id))
      .all()
      .map(toView);
  }

  // Returns the reads it inserted; ids the user cannot see, or already read, add nothing.
  markRead(userId: string, ids: string[], now = new Date()): number {
    if (ids.length === 0) return 0;
    return this.db.transaction((tx) => {
      const visible = tx
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(inArray(notifications.id, ids), this.visibleTo(userId)))
        .all();
      let inserted = 0;
      for (const { id } of visible) {
        inserted += tx
          .insert(notificationReads)
          .values({ notificationId: id, userId, readAt: now })
          .onConflictDoNothing()
          .run().changes;
      }
      return inserted;
    });
  }

  create(actor: Actor, input: NotificationInput): string {
    const valid = validateNotificationInput(input);
    const accountIds = valid.accountIds ?? [];
    const id = randomUUID();
    this.db.transaction((tx) => {
      if (accountIds.length > 0) {
        const found = tx
          .select({ id: accounts.id })
          .from(accounts)
          .where(and(inArray(accounts.id, accountIds), notDeleted(accounts)))
          .all();
        if (found.length !== accountIds.length) throw new RangeError('unknown_account');
      }
      tx.insert(notifications)
        .values({
          id,
          title: valid.title,
          body: valid.body,
          linkUrl: valid.link?.url ?? null,
          linkLabel: valid.link?.label ?? null,
          audience: valid.audience,
          popup: valid.popup,
          ...created(actor),
        })
        .run();
      for (const accountId of accountIds) {
        tx.insert(notificationAccounts).values({ notificationId: id, accountId }).run();
      }
    });
    return id;
  }

  private select(userId: string) {
    return this.db
      .select({
        id: notifications.id,
        title: notifications.title,
        body: notifications.body,
        linkUrl: notifications.linkUrl,
        linkLabel: notifications.linkLabel,
        popup: notifications.popup,
        createdAt: notifications.createdAt,
        read: sql<number>`${this.readBy(userId)}`,
      })
      .from(notifications);
  }

  private readBy(userId: string): SQL {
    return sql`EXISTS (SELECT 1 FROM notification_reads r
      WHERE r.notification_id = ${notifications.id} AND r.user_id = ${userId})`;
  }

  // EXISTS keeps one row for a user who is in two target accounts.
  private visibleTo(userId: string): SQL {
    return sql`(${notifications.deletedAt} IS NULL AND (
      (${notifications.audience} = 'all'
        AND ${notifications.createdAt} >= (SELECT u.created_at FROM users u WHERE u.id = ${userId}))
      OR (${notifications.audience} = 'accounts' AND EXISTS (
        SELECT 1 FROM notification_accounts na
        JOIN memberships m ON m.account_id = na.account_id AND m.deleted_at IS NULL
        JOIN accounts a ON a.id = na.account_id AND a.deleted_at IS NULL
        WHERE na.notification_id = ${notifications.id} AND m.user_id = ${userId}))))`;
  }
}

function toView(row: {
  id: string;
  title: string;
  body: string;
  linkUrl: string | null;
  linkLabel: string | null;
  popup: boolean;
  createdAt: Date;
  read: number;
}): NotificationView {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    link: row.linkUrl ? { url: row.linkUrl, label: row.linkLabel } : null,
    popup: row.popup,
    createdAt: row.createdAt.toISOString(),
    read: row.read === 1,
  };
}
