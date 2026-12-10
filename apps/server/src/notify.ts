import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config';
import { type Database, openDatabase } from './db/openDatabase';
import type { NotificationInput } from './notifications/notificationInput';
import { AuditLog } from './repos/AuditLog';
import { NotificationRepository } from './repos/NotificationRepository';

// All or nothing: a bad input in a file of seven sends none of them.
export function sendNotifications(db: Database, inputs: NotificationInput[]): string[] {
  const repo = new NotificationRepository(db);
  const audit = new AuditLog(db);
  return db.transaction(() =>
    inputs.map((input) => {
      const id = repo.create(null, input);
      audit.record({
        userEmail: 'system',
        accountId: null,
        action: 'notification.create',
        entity: id,
        result: 'ok',
        // Never the title or the body: a body can name customers.
        detail: `${input.audience}, ${new Set(input.accountIds ?? []).size} accounts`,
      });
      return id;
    }),
  );
}

// On the VPS: docker exec -i notaflow-app-1 node --import tsx apps/server/src/notify.ts /tmp/notices.json
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = process.argv[2];
  if (!file) {
    console.error('Usage: notify.ts <JSON file with an array of notifications>');
    process.exit(1);
  }
  const inputs: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(inputs) || inputs.length === 0) {
    console.error('The file must hold a non-empty JSON array of notifications.');
    process.exit(1);
  }
  const { db } = openDatabase(loadConfig(process.env).databasePath);
  try {
    const ids = sendNotifications(db, inputs as NotificationInput[]);
    console.log(`Created ${ids.length} notifications`);
  } catch (error) {
    console.error(`Nothing created: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
