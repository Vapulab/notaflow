# Server: AI Context

The Fastify API: authentication, accounts and roles, the certificate vault, emitter onboarding, the audit log, the ADN sync, the read API, issue, reconcile, cancel, customers, and (Stage 2a) the fiscal configuration, services, and new invoices without a template.

## Quick Reference

- Entry: `src/main.ts` (`pnpm dev:server`); app wiring: `src/app.ts`; config: `src/config.ts`
- Database: `src/db/schema.ts`; migrations in `drizzle/` (`pnpm --filter @notaflow/server exec drizzle-kit generate --name <name>`)
- Onboarding: `src/routes/onboarding.ts`, `src/onboarding/` (card reader worker, CNPJ lookup), `src/emitters/EmitterOnboarding.ts`
- Login: Better Auth in `src/auth/betterAuth.ts`, mounted at `/api/auth/*` by `src/auth/authRoutes.ts`; `src/auth/authHook.ts` turns the session into an identity; e-mail in `src/mail/`
- Tests: `test/testApp.ts` builds the app on an in-memory database, logs in with `t.as(email)` (a real session cookie), collects sent e-mail in `t.mail`, and starts the fake national system
- Local run: copy `.env.example` to `.env.local`, then `pnpm fake:nacional`, `pnpm seed:admin <email> <name>`, and `pnpm dev:server`
- DANFSe download: `GET .../invoices/:invoiceId/danfse` in `src/routes/invoices.ts` streams the PDF from R2 (the object of the row's `pdf_mark`) when `pdfStatus` is `ready`, else draws it from the stored XML with `@notaflow/danfse-pdf` (counted by `danfse_on_demand_total`); it never calls the ADN
- DANFSe queue: `src/danfse/DanfseDispatcher.ts` sweeps `pending` rows every 10 s into the BullMQ queue `danfse` (`src/danfse/queue.ts`) and records the results. `REDIS_URL` is optional: unset, or set wrongly (the app logs the problem), the queue is off and downloads draw on demand, and the invoice API reports `pdfStatus: null`. The worker is `apps/danfse-worker`. Setup: [DANFSe Queue tutorial](../../docs/TUTORIALS/DANFSE_QUEUE.md)
- Public link: `src/routes/invoiceLinks.ts`. Members create and revoke it at `.../invoices/:invoiceId/link`; the public API is `GET /api/public/n/:token` and `/pdf` (60 per minute per IP, uniform 404, never log the token, always `cache-control: private, no-store`); `src/web.ts` serves `n.html` at `/n/:token`. Store: `src/repos/InvoiceLinkRepository.ts`
- Customer e-mail: `POST .../invoices/:invoiceId/email` and the automatic send after issue, both in `src/mail/InvoiceMailer.ts` through the mail outbox (`MailKind` `invoice`). Caps come from `mail_outbox` rows: 50 per hour per account, 5 per invoice per day. No automatic e-mail for produção restrita. The owner sets `autoEmailCustomer` per emitter. Every invoice e-mail has a signed unsubscribe link (`src/mail/invoiceUnsubscribe.ts`, table `mail_suppressions`); `MAIL_FROM_INVOICE` is its optional From. Resend reports bounces and complaints to `POST /webhooks/resend` (`src/mail/resendWebhook.ts`, `RESEND_WEBHOOK_SECRET`); a bounce shows as `customerEmailProblem` and the emitter can unblock it once in 30 days.
- Invoice reports: `src/routes/reports.ts` (create, list, download, retry; 10 creates per hour per account, 20,000 invoices cap). `ReportRunner` (`src/reports/`) renders pending rows in a worker thread every 5 s, stores the PDF in R2 under `reports/<accountId>/<reportId>.pdf`, and expires it after 365 days. R2 settings are the DANFSe ones; without them the routes answer 503.
- In-app notifications: tables `notifications`, `notification_accounts`, `notification_reads`; `src/repos/NotificationRepository.ts` (reads by user id, see [Tenancy](../../docs/ENGINEERING/ARCHITECTURE/TENANCY.md)) and the input rules in `src/notifications/notificationInput.ts`. Users read them at `GET /api/me/notifications` and `POST /api/me/notifications/read` (`src/routes/notifications.ts`); `GET /api/me` carries `unreadNotifications` and `popupNotifications`. Until the admin screen exists, `src/notify.ts` sends them from a JSON file. Never log a title or a body.
- Sefin API flag: `src/flags/sefinApiFlags.ts` reads two PostHog flags per account, `nfse-sefin-v2` and `nfse-sefin-v2-obra` (an obra invoice needs both on), with local evaluation on the person property `account_id`. `POSTHOG_FEATURE_FLAGS_KEY` is a PostHog feature flags secure API key (not a `phc_` project token); set it on the VPS only. Missing key, rules not loaded, or an SDK error gives `v1` and counts `feature_flag_fallback_total`. PostHog receives only the account id: no capture, no flag-called event. Each invoice keeps its API in `invoices.sefin_api` from the first send; the flag never moves it. Rollout: [RFC Sefin v2](../../docs/ENGINEERING/RFCS/2026/12/RFC_SEFIN_V2.md)

## Documentation Index

- [Tenancy](../../docs/ENGINEERING/ARCHITECTURE/TENANCY.md) - accounts, roles, guards, and the route sweep
- [Onboarding](../../docs/ENGINEERING/ARCHITECTURE/ONBOARDING.md) - steps, the CNPJ card reader, the public lookup, and the ownership check
- [ADN Sync](../../docs/ENGINEERING/ARCHITECTURE/SYNC.md) - cursor, retries, and document rules
- [Invoice Lifecycle](../../docs/ENGINEERING/ARCHITECTURE/INVOICE_LIFECYCLE.md) - issue, E0014, reconcile, cancel, and the PTAX rule
- [New Invoice RFC](../../docs/ENGINEERING/RFCS/2026/10/RFC_NEW_INVOICE.md) - fiscal configuration, services, customers by hand, `POST invoices/new`, and the tax reform
- [Certificate Vault](../../docs/ENGINEERING/ARCHITECTURE/CERTIFICATE_VAULT.md) - envelope encryption and key rotation
- [RFC](../../docs/ENGINEERING/RFCS/2026/10/RFC_NFSE_EMITTER.md) - flows and the security model
- [Logging](../../docs/ENGINEERING/CONVENTIONS/LOGGING.md) - the redaction rules for logs, audit details, and Sentry

## Key Rules

1. Every account query goes through a repository method that takes an `AccountContext`, built only by `accountContext()` in `src/auth/guards.ts`.
2. A new route with a new path parameter must be added to the route sweep (`src/routes/routeSweep.test.ts`).
3. Never log or return a certificate, a password, or the master key. Every log, audit detail, and Sentry report goes through `src/observability/redact.ts`; a route with a secret in its path adds a rule there. See [Logging](../../docs/ENGINEERING/CONVENTIONS/LOGGING.md).
4. A schema change needs a new migration in the same commit.
5. Never resend a DPS without a lookup by DPS id first, and never with a new number (`IssueService.reconcile`).
6. A new invoice without a template resends its stored `issue_template`; never rebuild it from the current customer or service records.
7. The national service code list is `src/data/serviceCodes.json`, converted from the official Anexo B; the loader names its source and date.
8. Never delete a business row (a trigger refuses it): writes spread `created`/`touched` from `src/db/stamps.ts`, reads use `notDeleted`, removal is `softDelete`. A migration that rebuilds a table recreates its `<table>_no_delete` trigger. See [Data](../../docs/ENGINEERING/CONVENTIONS/DATA.md).
9. Better Auth keeps its rate-limit counters per process: a test that calls `/api/auth/*` more than twice uses its own `remoteAddress`.
