import type { FastifyInstance } from 'fastify';
import { identityOf } from '../auth/guards';
import type { Database } from '../db/openDatabase';
import { NotificationRepository } from '../repos/NotificationRepository';

export function notificationRoutes(app: FastifyInstance, db: Database): void {
  const notifications = new NotificationRepository(db);

  app.get('/api/me/notifications', async (request) => ({
    items: notifications.listFor(identityOf(request).userId),
  }));

  app.post<{ Body: { ids: string[] } }>(
    '/api/me/notifications/read',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['ids'],
          properties: {
            ids: {
              type: 'array',
              minItems: 1,
              maxItems: 100,
              items: { type: 'string', maxLength: 64 },
            },
          },
        },
      },
    },
    async (request) => {
      const { userId } = identityOf(request);
      notifications.markRead(userId, request.body.ids);
      return { unreadNotifications: notifications.unreadCount(userId) };
    },
  );
}
