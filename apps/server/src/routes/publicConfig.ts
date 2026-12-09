import type { FastifyInstance } from 'fastify';
import type { Config } from '../config';

// What the login pages need before a session exists; only public values.
export function publicConfigRoutes(app: FastifyInstance, config: Config): void {
  app.get('/api/public/config', async () => ({
    googleEnabled: config.google !== null,
    turnstileSiteKey: config.turnstile?.siteKey ?? null,
    signupOpen: config.signup.open,
    // The bug dialog offers screenshots only when the bucket is configured.
    bugScreenshots: config.bugs.r2 !== null,
    // Never the flags key: it is a secret.
    posthog: config.posthog ? { token: config.posthog.token, host: config.posthog.host } : null,
    sentry: config.sentry.webDsn
      ? { dsn: config.sentry.webDsn, release: config.sentry.release, environment: config.nodeEnv }
      : null,
  }));
}
