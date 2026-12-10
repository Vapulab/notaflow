import type { AccountContext } from '@notaflow/core';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import type { Dispatcher } from 'undici';
import { type ExchangeRateSource, ptaxSource } from './exchange/ptax';
import { registerAuth } from './auth/authHook';
import { registerAuthRoutes } from './auth/authRoutes';
import { BugReports } from './bugs/BugReports';
import { bugChannelClients } from './bugs/channels';
import { registerGithubWebhook } from './bugs/githubWebhook';
import { type R2Client, r2Client } from '@notaflow/r2';
import { type Auth, createAuth } from './auth/betterAuth';
import { consoleMailer, type Mailer, resendMailer } from './mail/mailer';
import { DanfseDispatcher } from './danfse/DanfseDispatcher';
import type { DanfseQueue } from './danfse/queue';
import { InvoiceMailer } from './mail/InvoiceMailer';
import { registerInvoiceUnsubscribe } from './mail/invoiceUnsubscribe';
import { MailOutbox } from './mail/outbox';
import { resendUnsuppress, type Unsuppress } from './mail/resendSuppressions';
import { registerResendWebhook } from './mail/resendWebhook';
import { MailSuppressionRepository } from './repos/MailSuppressionRepository';
import type { Config } from './config';
import type { Database } from './db/openDatabase';
import { handleError } from './httpError';
import { IssueService } from './issue/IssueService';
import {
  fixedSefinApiFlags,
  posthogSefinApiFlags,
  type SefinApiFlags,
} from './flags/sefinApiFlags';
import {
  hasSefinV2,
  type IssuerFactory,
  nacionalIssuerFactory,
  nacionalProviderFactory,
  type ProviderFactory,
} from './providers/providerFactory';
import { CertificateRepository } from './repos/CertificateRepository';
import { IdentityRepository } from './repos/IdentityRepository';
import { adminRoutes } from './routes/admin';
import { auditRoutes } from './routes/audit';
import { bugReportRoutes } from './routes/bugReports';
import { customerRoutes } from './routes/customers';
import { clientIp, isPrivate, requestContext } from './requestContext';
import { cepRoutes } from './routes/cep';
import { fiscalRoutes } from './routes/fiscal';
import { serviceRoutes } from './routes/services';
import { serviceSuggestionRoutes } from './routes/serviceSuggestions';
import { emitterRoutes } from './routes/emitters';
import { invoiceRoutes } from './routes/invoices';
import { loggerOptions } from './observability/logger';
import { invoiceLinkRoutes } from './routes/invoiceLinks';
import { reportRoutes } from './routes/reports';
import { ReportRunner } from './reports/ReportRunner';
import { ReportJobRepository } from './repos/ReportJobRepository';
import { issueRoutes } from './routes/issue';
import { LIFECYCLE_LEGAL_VERSION, POLICY_NOTICE, type PolicyNotice } from './legal';
import { LifecycleService } from './lifecycle/LifecycleService';
import { registerUnsubscribe, unsubscribeUrl } from './lifecycle/unsubscribe';
import { AuditLog } from './repos/AuditLog';
import { lifecycleEmail } from './mail/templates';
import { LifecycleRepository } from './repos/LifecycleRepository';
import { meRoutes } from './routes/me';
import { notificationRoutes } from './routes/notifications';
import { guideRoutes } from './routes/guide';
import { publicConfigRoutes } from './routes/publicConfig';
import { adminDanfseRoutes } from './routes/adminDanfse';
import { adminMailRoutes } from './routes/adminMail';
import { memberRoutes } from './routes/members';
import { onboardingRoutes } from './routes/onboarding';
import { EmitterOnboarding } from './emitters/EmitterOnboarding';
import { syncRoutes } from './routes/sync';
import { SyncService } from './sync/SyncService';
import { VaultCertificateStore } from './vault/VaultCertificateStore';
import { Metrics, moduleOf } from './metrics/metrics';
import {
  type ErrorReporter,
  noErrorReporter,
  sentryReporter,
  statusOf,
} from './observability/errors';
import { DanfseRepository } from './repos/DanfseRepository';
import { MetricsRepository } from './repos/MetricsRepository';
import { registerSecurityHeaders } from './securityHeaders';
import { trustedPeer } from './trustedPeer';
import { isApiPath, registerWeb } from './web';

declare module 'fastify' {
  interface FastifyInstance {
    routeList: { method: string; url: string }[];
    syncService: SyncService;
    metrics: Metrics;
    lifecycle: LifecycleService;
    mailOutbox: MailOutbox;
    bugReports: BugReports;
    auth: Auth;
    danfse: { dispatcher: DanfseDispatcher; queue: DanfseQueue } | null;
    reportRunner: ReportRunner | null;
  }
}

export interface AppDeps {
  // Tests inject a notice; production uses POLICY_NOTICE.
  policyNotice?: PolicyNotice | null;
  config: Config;
  db: Database;
  logStream?: { write(line: string): void };
  providerFactory?: ProviderFactory;
  issuerFactory?: IssuerFactory;
  // Tests force an API; production reads the PostHog flag when POSTHOG_FEATURE_FLAGS_KEY is set.
  sefinApiFlags?: SefinApiFlags;
  exchangeRate?: ExchangeRateSource;
  cepDispatcher?: Dispatcher;
  // GitHub, Discord, Notion, and the R2 screenshot bucket for bug reports; tests pass a MockAgent.
  bugDispatcher?: Dispatcher;
  cnpjDispatcher?: Dispatcher;
  ptaxDispatcher?: Dispatcher;
  syncService?: SyncService;
  syncRetryDelaysMs?: number[];
  onEmitterCreated?: (ctx: AccountContext, emitterId: string) => void;
  webRoot?: string;
  mailer?: Mailer;
  // Tests inject one; production calls Resend when RESEND_API_KEY is set.
  unsuppress?: Unsuppress;
  auth?: Auth;
  errorReporter?: ErrorReporter;
  // Set only when the DANFSe queue is configured; tests pass a memory queue.
  danfseQueue?: DanfseQueue;
  // Tests inject a fake DANFSe bucket; production builds it from config.danfse.
  danfseR2?: Pick<R2Client, 'get'>;
  // Tests inject a fake report bucket; production reuses the DANFSe bucket settings.
  reportsR2?: Pick<R2Client, 'put' | 'get' | 'delete'>;
  // Tests lower the cap; the default is 20,000.
  reportsMaxInvoices?: number;
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const { config, db } = deps;
  const app = Fastify({
    logger: deps.logStream
      ? { stream: deps.logStream, ...loggerOptions }
      : config.nodeEnv === 'test'
        ? false
        : loggerOptions,
  });
  const routeList: { method: string; url: string }[] = [];
  app.decorate('routeList', routeList);
  app.addHook('onRoute', (route) => {
    for (const method of [route.method].flat()) {
      if (method !== 'HEAD') routeList.push({ method, url: route.url });
    }
  });
  const tunnel = config.trustedProxyHost ? trustedPeer(config.trustedProxyHost) : null;
  app.addHook('onClose', () => tunnel?.close());
  const fromTunnel = (remote: string) =>
    config.trustCloudflareIp && (tunnel ? tunnel.has(remote) : isPrivate(remote));
  app.addHook('onRequest', (request, _reply, done) => {
    const cf = request.headers['cf-connecting-ip'];
    const start = () => {
      const info = {
        ip: clientIp(
          request.socket.remoteAddress ?? request.ip,
          typeof cf === 'string' ? cf : undefined,
          fromTunnel,
        ),
        userAgent: request.headers['user-agent'] ?? null,
        requestId: request.id,
      };
      // run, not enterWith: the data must not outlive the request in the caller's context.
      requestContext.run(info, done);
    };
    if (tunnel) void tunnel.ready.then(start);
    else start();
  });
  app.setErrorHandler(handleError);
  const reporter =
    deps.errorReporter ??
    (config.sentry.serverDsn
      ? sentryReporter({
          dsn: config.sentry.serverDsn,
          release: config.sentry.release ?? undefined,
          environment: config.nodeEnv,
        })
      : noErrorReporter);
  if (config.danfseWarnings.length > 0) {
    // A bad DANFSe line turns only the queue off; the invoices must keep working.
    const detail = config.danfseWarnings.join('; ');
    app.log.error(
      { module: 'danfse', problems: config.danfseWarnings },
      `DANFSe queue is off: ${detail}`,
    );
    reporter.capture(new Error(`DANFSe queue is off: ${detail}`), { module: 'danfse' });
  }
  // Only server faults: a 4xx is the client's mistake and would bury the real errors.
  app.addHook('onError', async (request, _reply, error) => {
    if (statusOf(error) >= 500) {
      reporter.capture(error, { module: routeModule(request), requestId: request.id });
    }
  });

  const transport =
    deps.mailer ??
    (config.mail.resendApiKey
      ? resendMailer({
          apiKey: config.mail.resendApiKey,
          from: config.mail.from,
          invoiceFrom: config.mail.invoiceFrom,
        })
      : consoleMailer((line) => app.log.info(line)));
  // Every e-mail goes through the outbox: a failed send is retried, and the last failure is kept.
  const outbox = new MailOutbox(db, transport, (line) => app.log.error(line));
  const unsuppress =
    deps.unsuppress ??
    (config.mail.resendApiKey
      ? resendUnsuppress({ apiKey: config.mail.resendApiKey })
      : async () => 'removed' as const);
  app.decorate('mailOutbox', outbox);
  const lifecycleRepo = new LifecycleRepository(db, LIFECYCLE_LEGAL_VERSION);
  app.decorate(
    'lifecycle',
    new LifecycleService({
      repo: lifecycleRepo,
      outbox,
      startAt: config.lifecycleStartAt,
      render: lifecycleEmail,
      unsubscribeUrl: (userId) => unsubscribeUrl(config.appOrigin, userId, config.authSecret),
    }),
  );
  registerUnsubscribe(app, {
    repo: lifecycleRepo,
    outbox,
    audit: new AuditLog(db),
    secret: config.authSecret,
  });
  registerInvoiceUnsubscribe(app, {
    suppressions: new MailSuppressionRepository(db),
    outbox,
    secret: config.authSecret,
  });
  const bugs = new BugReports({
    db,
    clients: bugChannelClients(config.bugs, deps.bugDispatcher),
    on: {
      github: config.bugs.github !== null,
      discord: config.bugs.discordWebhookUrl !== null,
      notion: config.bugs.notion !== null,
    },
    r2: config.bugs.r2 ? r2Client(config.bugs.r2, deps.bugDispatcher) : null,
    appOrigin: config.appOrigin,
    logError: (line) => app.log.error(line),
  });
  app.decorate('bugReports', bugs);
  // A delivery started by a request must not outlive the database.
  app.addHook('onClose', () => bugs.idle());
  registerGithubWebhook(app, {
    secret: config.bugs.githubWebhookSecret,
    repo: config.bugs.github?.repo ?? null,
    bugs,
    audit: new AuditLog(db),
  });
  const mailer = outbox.mailer();
  const auth =
    deps.auth ??
    createAuth({
      config,
      db,
      mailer,
      log: (line) => app.log.warn(line),
      libraryLog: (level, line) => app.log[level](line),
    });
  app.decorate('auth', auth);
  registerAuth(app, { config, identities: new IdentityRepository(db), auth });
  registerAuthRoutes(app, auth, config.appOrigin);

  const metrics = new Metrics(new MetricsRepository(db, config.databasePath));
  app.decorate('metrics', metrics);
  registerResendWebhook(app, {
    secret: config.mail.resendWebhookSecret,
    outbox,
    suppressions: new MailSuppressionRepository(db),
    metrics,
  });
  app.addHook('onRequest', async (request, reply) => {
    // Fastify writes "request completed" through reply.log, a separate reference.
    request.log = request.log.child({ module: routeModule(request) });
    reply.log = request.log;
  });
  app.addHook('onResponse', async (request, reply) => {
    metrics.request(
      routeModule(request),
      request.method,
      reply.statusCode,
      reply.elapsedTime / 1000,
    );
  });

  const providerFactory = deps.providerFactory ?? nacionalProviderFactory(config.nacionalUrls);
  const certificates = new VaultCertificateStore(new CertificateRepository(db), config.masterKey);
  const syncService =
    deps.syncService ??
    new SyncService({
      db,
      certificates,
      providerFactory,
      onRun: (emitterId, error, at) => metrics.syncRun(emitterId, error, at),
      ...(deps.syncRetryDelaysMs ? { retryDelaysMs: deps.syncRetryDelaysMs } : {}),
    });
  app.decorate('syncService', syncService);
  const onEmitterCreated =
    deps.onEmitterCreated ??
    ((ctx: AccountContext, emitterId: string) => {
      syncService
        .syncEmitter(ctx, emitterId)
        .then((result) => app.log.info({ emitterId, ...result }, 'first sync finished'))
        .catch((error: unknown) => app.log.warn({ emitterId, err: error }, 'first sync failed'));
    });

  app.get('/api/health', async () => ({ status: 'ok' }));
  publicConfigRoutes(app, config);
  guideRoutes(app, {
    db,
    config,
    ...(deps.cnpjDispatcher ? { cnpjDispatcher: deps.cnpjDispatcher } : {}),
  });
  meRoutes(app, db, deps.policyNotice === undefined ? POLICY_NOTICE : deps.policyNotice);
  notificationRoutes(app, db);
  adminRoutes(app, db);
  memberRoutes(app, { db, outbox, appOrigin: config.appOrigin });
  adminMailRoutes(app, { db, outbox });
  adminDanfseRoutes(app, { db });
  onboardingRoutes(app, {
    db,
    emitterOnboarding: new EmitterOnboarding({
      db,
      masterKey: config.masterKey,
      providerFactory,
      onEmitterCreated,
    }),
    ...(deps.cnpjDispatcher ? { cnpjDispatcher: deps.cnpjDispatcher } : {}),
  });
  emitterRoutes(app, { db, masterKey: config.masterKey, providerFactory, onEmitterCreated });
  syncRoutes(app, { db, sync: syncService });
  invoiceRoutes(app, {
    db,
    masterKey: config.masterKey,
    providerFactory,
    outbox,
    danfseR2: deps.danfseR2 ?? (config.danfse ? r2Client(config.danfse.r2) : null),
    metrics,
  });
  invoiceLinkRoutes(app, {
    db,
    appOrigin: config.appOrigin,
    secret: config.authSecret,
    outbox,
    unsuppress,
    danfseR2: deps.danfseR2 ?? (config.danfse ? r2Client(config.danfse.r2) : null),
    metrics,
  });
  const reportsR2 = deps.reportsR2 ?? (config.danfse ? r2Client(config.danfse.r2) : null);
  reportRoutes(app, {
    db,
    r2: reportsR2,
    ...(deps.reportsMaxInvoices !== undefined ? { maxInvoices: deps.reportsMaxInvoices } : {}),
  });
  app.decorate(
    'reportRunner',
    reportsR2
      ? new ReportRunner({
          jobs: new ReportJobRepository(db),
          r2: reportsR2,
          log: app.log,
          errors: reporter,
          metrics,
        })
      : null,
  );
  const sefinApiFlags = deps.sefinApiFlags ?? bootSefinApiFlags();
  function bootSefinApiFlags(): SefinApiFlags {
    const featureFlagsKey = config.posthog?.featureFlagsKey;
    if (!config.posthog || !featureFlagsKey) {
      app.log.info({ module: 'flags', reader: 'fixed-v1' }, 'Sefin API flag reader');
      return fixedSefinApiFlags('v1');
    }
    app.log.info({ module: 'flags', reader: 'posthog' }, 'Sefin API flag reader');
    return posthogSefinApiFlags(
      { ...config.posthog, featureFlagsKey },
      () => metrics.flagFallback(),
      undefined,
      // A null status means a poll failed without an HTTP answer.
      (status) => app.log.warn({ module: 'flags', status }, 'flag rules poll failed'),
    );
  }
  app.addHook('onClose', () => sefinApiFlags.close());
  const issue = new IssueService({
    db,
    customerMail: new InvoiceMailer({
      db,
      outbox,
      appOrigin: config.appOrigin,
      secret: config.authSecret,
      unsuppress,
    }),
    certificates,
    issuerFactory: deps.issuerFactory ?? nacionalIssuerFactory(config.nacionalUrls),
    flags: sefinApiFlags,
    hasSefinV2: (environment) => hasSefinV2(config.nacionalUrls, environment),
    exchangeRate: deps.exchangeRate ?? ptaxSource(deps.ptaxDispatcher),
  });
  issueRoutes(app, {
    issue,
    ...(deps.ptaxDispatcher ? { ptaxDispatcher: deps.ptaxDispatcher } : {}),
  });
  customerRoutes(app, db);
  fiscalRoutes(app, db);
  cepRoutes(app, deps.cepDispatcher ? { cepDispatcher: deps.cepDispatcher } : {});
  serviceRoutes(app, db);
  serviceSuggestionRoutes(app, {
    db,
    ...(deps.cnpjDispatcher ? { cnpjDispatcher: deps.cnpjDispatcher } : {}),
  });
  auditRoutes(app, db);
  bugReportRoutes(app, { db, bugs });
  registerSecurityHeaders(app, {
    appOrigin: config.appOrigin,
    posthogHost: config.posthog?.host ?? null,
    sentryDsn: config.sentry.webDsn,
    webRoot: deps.webRoot,
  });
  if (deps.webRoot) registerWeb(app, deps.webRoot, config.appOrigin);
  if (deps.danfseQueue) {
    const queue = deps.danfseQueue;
    metrics.watchDanfseQueue(queue);
    const dispatcher = new DanfseDispatcher({
      repo: new DanfseRepository(db),
      queue,
      metrics: {
        job: (result) => metrics.danfseJob(result),
        render: (seconds) => metrics.danfseRender(seconds),
      },
      log: (msg, data) => app.log.info({ module: 'danfse', ...data }, msg),
    });
    queue.listen(dispatcher.events());
    app.decorate('danfse', { dispatcher, queue });
    app.addHook('onClose', () => queue.close());
  } else {
    app.decorate('danfse', null);
  }
  return app;
}

// The route pattern keeps the label set small; a request with no route (a 404) is the web app or the API by path.
function routeModule(request: FastifyRequest) {
  return moduleOf(request.routeOptions.url ?? (isApiPath(request.url) ? '/api/' : '/'));
}
