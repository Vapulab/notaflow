import { BAND6_ISS, SIMPLES_ANNEXES } from '@notaflow/provider-nacional';
import { sql } from 'drizzle-orm';
import {
  blob,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

// Business tables are never deleted from (a trigger refuses it): removal sets deleted_at.
// A migration that rebuilds a table must recreate its <table>_no_delete trigger; a test checks it.
const id = () => text('id').primaryKey();
const createdAt = () =>
  integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(unixepoch() * 1000)`);

const updatedAt = () =>
  integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(unixepoch() * 1000)`);

// Who and when for a business row; a null *_by means the system (the sync, the scheduler).
const changedAt = () =>
  integer('updated_at', { mode: 'timestamp_ms' }).$defaultFn(() => new Date());
const authors = () => ({ createdBy: text('created_by'), updatedBy: text('updated_by') });
const removal = () => ({
  deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
  deletedBy: text('deleted_by'),
});
const active = sql`deleted_at IS NULL`;

export const accounts = sqliteTable('accounts', {
  id: id(),
  name: text('name').notNull(),
  status: text('status', { enum: ['active', 'suspended'] })
    .notNull()
    .default('active'),
  plan: text('plan').notNull().default(''),
  // Where onboarding stands; an account with an emitter from before stage 3c is done.
  onboardingStep: text('onboarding_step', {
    enum: ['company', 'card', 'certificate', 'fiscal', 'sync', 'done'],
  })
    .notNull()
    .default('card'),
  // The confirmed card data (JSON) between the card step and the certificate step.
  cnpjDraft: text('cnpj_draft'),
  // When onboarding reached 'done'; the lifecycle e-mails count from it.
  onboardingDoneAt: integer('onboarding_done_at', { mode: 'timestamp_ms' }),
  // The card of the draft, gzipped; it becomes an account document only once the certificate proves the company.
  cnpjDraftCard: blob('cnpj_draft_card', { mode: 'buffer' }),
  cnpjDraftCardName: text('cnpj_draft_card_name'),
  createdAt: createdAt(),
  updatedAt: changedAt(),
  ...authors(),
  ...removal(),
});

export const users = sqliteTable(
  'users',
  {
    id: id(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    platformRole: text('platform_role', { enum: ['admin', 'user'] })
      .notNull()
      .default('user'),
    lastLoginAt: integer('last_login_at', { mode: 'timestamp_ms' }),
    // Set when the person refuses the lifecycle reminders; null means they get them.
    lifecycleOptOutAt: integer('lifecycle_opt_out_at', { mode: 'timestamp_ms' }),
    emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
    image: text('image'),
    tourSeenAt: integer('tour_seen_at', { mode: 'timestamp_ms' }),
    // A code login on an unconfirmed e-mail erased the password; the app warns until a new one or a dismissal.
    passwordRemovedAt: integer('password_removed_at', { mode: 'timestamp_ms' }),
    // The utm_* of the link that brought the person to signup; written once, at creation.
    signupSource: text('signup_source'),
    signupMedium: text('signup_medium'),
    signupCampaign: text('signup_campaign'),
    createdAt: createdAt(),
    updatedAt: changedAt(),
    ...authors(),
    ...removal(),
  },
  (table) => [uniqueIndex('users_email_active').on(table.email).where(active)],
);

export const memberships = sqliteTable(
  'memberships',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id),
    role: text('role', { enum: ['owner', 'member'] }).notNull(),
    createdAt: createdAt(),
    updatedAt: changedAt(),
    ...authors(),
    ...removal(),
  },
  (table) => [
    uniqueIndex('memberships_user_account').on(table.userId, table.accountId).where(active),
  ],
);

export const emitters = sqliteTable(
  'emitters',
  {
    id: id(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id),
    cnpj: text('cnpj').notNull(),
    companyName: text('company_name').notNull(),
    municipalRegistration: text('municipal_registration'),
    municipality: text('municipality').notNull(),
    simplesNacional: text('simples_nacional', { enum: ['1', '2', '3'] }).notNull(),
    simplesRegime: text('simples_regime', { enum: ['1', '2', '3'] }),
    specialRegime: text('special_regime').notNull(),
    provider: text('provider', { enum: ['nacional'] })
      .notNull()
      .default('nacional'),
    environment: text('environment', { enum: ['producao', 'producao_restrita'] })
      .notNull()
      .default('producao_restrita'),
    dpsSeries: text('dps_series').notNull(),
    nextDpsNumber: integer('next_dps_number').notNull().default(1),
    // Percents are integers in hundredths (6.00% = 600), like amounts in cents.
    simplesAnnex: text('simples_annex', { enum: SIMPLES_ANNEXES }),
    simplesBand: integer('simples_band'),
    simplesPercent: integer('simples_percent'),
    // Gross revenue of the last 12 months (RBT12): the band and the rate of each invoice come from it.
    simplesRbt12Cents: integer('simples_rbt12_cents'),
    simplesRbt12At: integer('simples_rbt12_at', { mode: 'timestamp_ms' }),
    // Band 6 only: whether the ISS is still in the DAS (CGSN 140, art. 21 III b); null elsewhere.
    simplesBand6Iss: text('simples_band6_iss', { enum: BAND6_ISS }),
    // The company's CNAEs (JSON list of 7-digit codes), main first; they suggest its services.
    cnaes: text('cnaes'),
    issRate: integer('iss_rate'),
    ibscbsRegime: text('ibscbs_regime', { enum: ['inside_das', 'regular'] })
      .notNull()
      .default('inside_das'),
    ibscbsRegimeFrom: text('ibscbs_regime_from'),
    // The migration set it off for the emitters that existed before the feature; a new one starts on.
    autoEmailCustomer: integer('auto_email_customer', { mode: 'boolean' }).notNull().default(true),
    createdAt: createdAt(),
    updatedAt: changedAt(),
    ...authors(),
    ...removal(),
  },
  (table) => [uniqueIndex('emitters_cnpj_active').on(table.cnpj).where(active)],
);

export const certificates = sqliteTable('certificates', {
  id: id(),
  emitterId: text('emitter_id')
    .notNull()
    .references(() => emitters.id),
  pfxCiphertext: blob('pfx_ciphertext', { mode: 'buffer' }).notNull(),
  passwordCiphertext: blob('password_ciphertext', { mode: 'buffer' }).notNull(),
  wrappedKey: blob('wrapped_key', { mode: 'buffer' }).notNull(),
  // 0: sealed before the AAD; 1: each part bound to its emitter (vault/envelope.ts).
  sealVersion: integer('seal_version').notNull().default(0),
  cnpj: text('cnpj').notNull(),
  subject: text('subject').notNull(),
  validFrom: integer('valid_from', { mode: 'timestamp_ms' }).notNull(),
  validTo: integer('valid_to', { mode: 'timestamp_ms' }).notNull(),
  fingerprintSha256: text('fingerprint_sha256').notNull(),
  active: integer('active', { mode: 'boolean' }).notNull(),
  uploadedBy: text('uploaded_by')
    .notNull()
    .references(() => users.id),
  uploadedAt: createdAt(),
  updatedAt: changedAt(),
  ...authors(),
  ...removal(),
});

export const auditLog = sqliteTable('audit_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userEmail: text('user_email').notNull(),
  accountId: text('account_id'),
  action: text('action').notNull(),
  entity: text('entity').notNull(),
  result: text('result', { enum: ['ok', 'refused', 'error'] }).notNull(),
  detail: text('detail'),
  at: createdAt(),
  // Null when the entry comes from the system (the scheduler), not from a request.
  ip: text('ip'),
  userAgent: text('user_agent'),
  requestId: text('request_id'),
});

// The acceptance of the terms and the privacy policy: append-only, one row per user and version.
export const legalAcceptances = sqliteTable(
  'legal_acceptances',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    version: text('version').notNull(),
    acceptedAt: integer('accepted_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    ip: text('ip'),
    userAgent: text('user_agent'),
  },
  (t) => [uniqueIndex('legal_acceptances_user_version').on(t.userId, t.version)],
);

// Every e-mail goes through here: sent at once, retried with backoff, and kept as failed (the dead letters).
export const mailOutbox = sqliteTable(
  'mail_outbox',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    kind: text('kind', {
      enum: ['code', 'invite', 'welcome', 'notice', 'lifecycle', 'invoice'],
    }).notNull(),
    to: text('to').notNull(),
    subject: text('subject').notNull(),
    // Emptied once sent or given up: a login code is not kept.
    html: text('html').notNull(),
    text: text('text').notNull(),
    status: text('status', {
      enum: ['pending', 'sending', 'sent', 'failed', 'cancelled'],
    }).notNull(),
    replyTo: text('reply_to'),
    // Set on invoice e-mail only: what the sending caps count.
    accountId: text('account_id'),
    invoiceId: text('invoice_id'),
    // The Resend e-mail id, kept to match a bounce webhook to the row.
    providerId: text('provider_id'),
    delivery: text('delivery', { enum: ['bounced', 'complained'] }),
    headers: text('headers', { mode: 'json' }).$type<Record<string, string>>(),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: integer('next_attempt_at', { mode: 'timestamp_ms' }).notNull(),
    lastError: text('last_error'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    sentAt: integer('sent_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    index('mail_outbox_account_invoice').on(table.accountId, table.invoiceId, table.createdAt),
    index('mail_outbox_provider_id').on(table.providerId),
  ],
);

// One row per lifecycle e-mail sent; the unique index is what stops a second send.
export const lifecycleEmails = sqliteTable(
  'lifecycle_emails',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id),
    phase: text('phase', { enum: ['activation', 'first_invoice', 'reactivation'] }).notNull(),
    step: integer('step').notNull(),
    variant: text('variant').notNull(),
    anchorAt: integer('anchor_at', { mode: 'timestamp_ms' }).notNull(),
    sentAt: integer('sent_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [
    uniqueIndex('lifecycle_emails_once').on(t.userId, t.accountId, t.phase, t.step, t.anchorAt),
  ],
);

// Who saw which policy notice: the proof that an update was shown.
export const policyNoticeViews = sqliteTable(
  'policy_notice_views',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    noticeId: text('notice_id').notNull(),
    seenAt: integer('seen_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [uniqueIndex('policy_notice_views_once').on(t.userId, t.noticeId)],
);

// A notice from NotaFlow to every user or to chosen accounts; archive is the soft delete.
export const notifications = sqliteTable('notifications', {
  id: id(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  linkUrl: text('link_url'),
  linkLabel: text('link_label'),
  audience: text('audience', { enum: ['all', 'accounts'] }).notNull(),
  popup: integer('popup', { mode: 'boolean' }).notNull().default(false),
  createdAt: createdAt(),
  updatedAt: changedAt(),
  ...authors(),
  ...removal(),
});

export const notificationAccounts = sqliteTable(
  'notification_accounts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    notificationId: text('notification_id')
      .notNull()
      .references(() => notifications.id),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id),
  },
  (t) => [uniqueIndex('notification_accounts_once').on(t.notificationId, t.accountId)],
);

export const notificationReads = sqliteTable(
  'notification_reads',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    notificationId: text('notification_id')
      .notNull()
      .references(() => notifications.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    readAt: integer('read_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [uniqueIndex('notification_reads_once').on(t.notificationId, t.userId)],
);

export const customers = sqliteTable(
  'customers',
  {
    id: id(),
    emitterId: text('emitter_id')
      .notNull()
      .references(() => emitters.id),
    documentType: text('document_type', { enum: ['CNPJ', 'CPF', 'NIF', 'NONE'] }).notNull(),
    document: text('document'),
    name: text('name').notNull(),
    municipalRegistration: text('municipal_registration'),
    address: text('address', { mode: 'json' }),
    email: text('email'),
    phone: text('phone'),
    origin: text('origin', { enum: ['manual', 'imported'] }).notNull(),
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
    manualFields: text('manual_fields', { mode: 'json' })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ...authors(),
    ...removal(),
  },
  (table) => [
    uniqueIndex('customers_emitter_document')
      .on(table.emitterId, table.documentType, table.document)
      .where(active),
  ],
);

export const services = sqliteTable(
  'services',
  {
    id: id(),
    emitterId: text('emitter_id')
      .notNull()
      .references(() => emitters.id),
    name: text('name').notNull(),
    nationalTaxCode: text('national_tax_code').notNull(),
    municipalTaxCode: text('municipal_tax_code'),
    nbsCode: text('nbs_code'),
    description: text('description').notNull(),
    pisCofinsCst: text('pis_cofins_cst'),
    ibscbsOperationCode: text('ibscbs_operation_code'),
    ibscbsCst: text('ibscbs_cst'),
    ibscbsClassCode: text('ibscbs_class_code'),
    exportMode: text('export_mode'),
    exportProviderLink: text('export_provider_link'),
    exportProviderSupport: text('export_provider_support'),
    exportCustomerSupport: text('export_customer_support'),
    exportTemporaryGoods: text('export_temporary_goods'),
    exportMdic: text('export_mdic'),
    origin: text('origin', { enum: ['manual', 'imported'] }).notNull(),
    // Code and description at import time; a hand edit keeps it, so the sync never re-imports.
    importKey: text('import_key'),
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ...authors(),
    ...removal(),
  },
  (table) => [
    uniqueIndex('services_emitter_import_key').on(table.emitterId, table.importKey).where(active),
  ],
);

export const invoices = sqliteTable(
  'invoices',
  {
    id: id(),
    emitterId: text('emitter_id')
      .notNull()
      .references(() => emitters.id),
    customerId: text('customer_id').references(() => customers.id),
    accessKey: text('access_key').unique(),
    number: text('number'),
    dpsId: text('dps_id'),
    dpsSeries: text('dps_series').notNull(),
    dpsNumber: integer('dps_number').notNull(),
    status: text('status', {
      enum: ['pending', 'issued', 'rejected', 'unknown', 'cancelled'],
    }).notNull(),
    environment: text('environment', { enum: ['producao', 'producao_restrita'] }).notNull(),
    issuedAt: integer('issued_at', { mode: 'timestamp_ms' }),
    competence: text('competence').notNull(),
    customerDocument: text('customer_document'),
    customerName: text('customer_name'),
    serviceCode: text('service_code').notNull(),
    description: text('description').notNull(),
    serviceCents: integer('service_cents').notNull(),
    // Export invoices issued by the app: a resend of the same DPS needs the same amount.
    foreignAmountCents: integer('foreign_amount_cents'),
    issCents: integer('iss_cents'),
    netCents: integer('net_cents').notNull(),
    origin: text('origin', { enum: ['synced', 'app'] }).notNull(),
    templateOf: text('template_of'),
    // The built DpsTemplate (JSON) of an invoice issued without a stored template.
    issueTemplate: text('issue_template'),
    // Sent by the issue form; a repeat of the same key answers the first row.
    idempotencyKey: text('idempotency_key'),
    // The Sefin API of the first send; retry, recovery and cancel reuse it. Null on synced rows.
    sefinApi: text('sefin_api', { enum: ['v1', 'v2'] }),
    // An NBS typed on a copy whose original had none; a resend sends it again.
    nbsCode: text('nbs_code'),
    xmlGzip: blob('xml_gzip', { mode: 'buffer' }),
    sefinMessages: text('sefin_messages', { mode: 'json' }),
    // DANFSe PDF state; null while the row has no XML.
    pdfStatus: text('pdf_status', { enum: ['pending', 'ready', 'failed'] }),
    // The mark of the last enqueued job: a render of an older mark does not make the row ready.
    pdfMark: text('pdf_mark', { enum: ['none', 'cancelada', 'substituida'] }),
    pdfEnqueuedAt: integer('pdf_enqueued_at', { mode: 'timestamp_ms' }),
    pdfRenderedAt: integer('pdf_rendered_at', { mode: 'timestamp_ms' }),
    // Set on every change that makes the PDF stale; the optimistic version of an enqueue and the age of the backlog.
    pdfPendingSince: integer('pdf_pending_since', { mode: 'timestamp_ms' }),
    // Set once, in the transaction that queues the NotaFlow e-mail to the customer.
    customerEmailedAt: integer('customer_emailed_at', { mode: 'timestamp_ms' }),
    createdBy: text('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    updatedBy: text('updated_by'),
    ...removal(),
  },
  (table) => [
    uniqueIndex('invoices_emitter_idempotency_key').on(table.emitterId, table.idempotencyKey),
    index('invoices_pdf_status').on(table.pdfStatus),
  ],
);

export const invoiceEvents = sqliteTable(
  'invoice_events',
  {
    id: id(),
    emitterId: text('emitter_id')
      .notNull()
      .references(() => emitters.id),
    invoiceId: text('invoice_id').references(() => invoices.id),
    accessKey: text('access_key').notNull(),
    code: text('code').notNull(),
    reasonCode: text('reason_code'),
    justification: text('justification'),
    registeredAt: integer('registered_at', { mode: 'timestamp_ms' }).notNull(),
    xmlGzip: blob('xml_gzip', { mode: 'buffer' }).notNull(),
    createdBy: text('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: changedAt(),
    updatedBy: text('updated_by'),
    ...removal(),
  },
  (table) => [uniqueIndex('invoice_events_key_code').on(table.accessKey, table.code)],
);

export const syncState = sqliteTable(
  'sync_state',
  {
    emitterId: text('emitter_id')
      .notNull()
      .references(() => emitters.id),
    environment: text('environment', { enum: ['producao', 'producao_restrita'] }).notNull(),
    lastNsu: integer('last_nsu').notNull().default(0),
    lastRunAt: integer('last_run_at', { mode: 'timestamp_ms' }),
    lastSuccessAt: integer('last_success_at', { mode: 'timestamp_ms' }),
    lastError: text('last_error'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(() => new Date()),
    updatedAt: changedAt(),
    ...authors(),
    ...removal(),
  },
  (table) => [primaryKey({ columns: [table.emitterId, table.environment] })],
);

// Documents of an account, such as the CNPJ card of onboarding, stored gzipped.
export const accountDocuments = sqliteTable('account_documents', {
  id: id(),
  accountId: text('account_id')
    .notNull()
    .references(() => accounts.id),
  kind: text('kind', { enum: ['cnpj_card'] }).notNull(),
  cnpj: text('cnpj').notNull(),
  fileName: text('file_name').notNull(),
  contentGzip: blob('content_gzip', { mode: 'buffer' }).notNull(),
  sha256: text('sha256').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  createdAt: createdAt(),
  updatedAt: changedAt(),
  ...authors(),
  ...removal(),
});

// A bug a customer reported in the app; the GitHub issue webhook closes and reopens it.
export const bugReports = sqliteTable(
  'bug_reports',
  {
    id: id(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id),
    title: text('title').notNull(),
    description: text('description').notNull(),
    // The route path only, never a query string.
    pagePath: text('page_path').notNull(),
    userAgent: text('user_agent'),
    status: text('status', { enum: ['open', 'closed'] })
      .notNull()
      .default('open'),
    closedAt: integer('closed_at', { mode: 'timestamp_ms' }),
    githubIssueNumber: integer('github_issue_number'),
    githubIssueUrl: text('github_issue_url'),
    notionPageId: text('notion_page_id'),
    notionPageUrl: text('notion_page_url'),
    createdAt: createdAt(),
    updatedAt: changedAt(),
    ...authors(),
    ...removal(),
  },
  (t) => [
    index('bug_reports_github_issue').on(t.githubIssueNumber),
    index('bug_reports_author_time').on(t.createdBy, t.createdAt),
  ],
);

// A screenshot of a bug report: the image lives in Cloudflare R2, never in SQLite; purged 30 days after the report closes.
export const bugReportImages = sqliteTable(
  'bug_report_images',
  {
    id: id(),
    bugReportId: text('bug_report_id')
      .notNull()
      .references(() => bugReports.id),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id),
    // 1 to 3, the order the person attached them.
    position: integer('position').notNull(),
    contentType: text('content_type', {
      enum: ['image/webp', 'image/png', 'image/jpeg'],
    }).notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    r2Key: text('r2_key').notNull(),
    purgedAt: integer('purged_at', { mode: 'timestamp_ms' }),
    createdAt: createdAt(),
    updatedAt: changedAt(),
    ...authors(),
    ...removal(),
  },
  (t) => [uniqueIndex('bug_report_images_position').on(t.bugReportId, t.position).where(active)],
);

// One row per message to GitHub, Discord, or Notion: retried with backoff like the mail outbox, and kept as failed.
export const bugReportDeliveries = sqliteTable(
  'bug_report_deliveries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    bugReportId: text('bug_report_id')
      .notNull()
      .references(() => bugReports.id),
    kind: text('kind', {
      enum: ['github_issue', 'notion_page', 'discord_report', 'notion_status', 'discord_status'],
    }).notNull(),
    // The report status a status delivery announces, as it was when the webhook arrived.
    reportStatus: text('report_status', { enum: ['open', 'closed'] }),
    status: text('status', { enum: ['pending', 'sending', 'sent', 'failed'] }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: integer('next_attempt_at', { mode: 'timestamp_ms' }).notNull(),
    lastError: text('last_error'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    sentAt: integer('sent_at', { mode: 'timestamp_ms' }),
  },
  (t) => [index('bug_report_deliveries_due').on(t.status, t.nextAttemptAt)],
);

// Better Auth credentials: it deletes these rows on expiry, sign-out, unlink, or removal, and the audit log keeps the event.
const authTime = (name: string) => integer(name, { mode: 'timestamp_ms' });
const authUser = () =>
  text('user_id')
    .notNull()
    .references(() => users.id);

export const authSessions = sqliteTable(
  'auth_sessions',
  {
    id: id(),
    userId: authUser(),
    token: text('token').notNull().unique(),
    expiresAt: authTime('expires_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: authTime('created_at').notNull(),
    updatedAt: authTime('updated_at').notNull(),
  },
  (table) => [index('auth_sessions_user').on(table.userId)],
);

export const authAccounts = sqliteTable(
  'auth_accounts',
  {
    id: id(),
    userId: authUser(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: authTime('access_token_expires_at'),
    refreshTokenExpiresAt: authTime('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: authTime('created_at').notNull(),
    updatedAt: authTime('updated_at').notNull(),
  },
  (table) => [index('auth_accounts_user').on(table.userId)],
);

export const authVerifications = sqliteTable(
  'auth_verifications',
  {
    id: id(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: authTime('expires_at').notNull(),
    createdAt: authTime('created_at'),
    updatedAt: authTime('updated_at'),
  },
  (table) => [index('auth_verifications_identifier').on(table.identifier)],
);

export const authPasskeys = sqliteTable(
  'auth_passkeys',
  {
    id: id(),
    name: text('name'),
    publicKey: text('public_key').notNull(),
    userId: authUser(),
    credentialID: text('credential_id').notNull(),
    counter: integer('counter').notNull(),
    deviceType: text('device_type').notNull(),
    backedUp: integer('backed_up', { mode: 'boolean' }).notNull(),
    transports: text('transports'),
    createdAt: authTime('created_at'),
    aaguid: text('aaguid'),
  },
  (table) => [
    index('auth_passkeys_user').on(table.userId),
    index('auth_passkeys_credential').on(table.credentialID),
  ],
);

// People who asked to be told when MEI, Lucro Presumido, or selling the certificate ships; the public writes it, so created_by is null.
export const waitlistSignups = sqliteTable(
  'waitlist_signups',
  {
    id: id(),
    email: text('email').notNull(),
    // JSON array of 'mei' | 'lucro_presumido' | 'certificate'.
    interests: text('interests').notNull(),
    sourcePage: text('source_page').notNull(),
    campaign: text('campaign'),
    createdAt: createdAt(),
    updatedAt: changedAt(),
    ...authors(),
    ...removal(),
  },
  (t) => [uniqueIndex('waitlist_signups_email').on(t.email).where(active)],
);

// The public link of an invoice (/n/<token>): one active link per invoice; revoking soft-deletes it.
export const invoiceLinks = sqliteTable(
  'invoice_links',
  {
    id: id(),
    invoiceId: text('invoice_id')
      .notNull()
      .references(() => invoices.id),
    token: text('token').notNull().unique(),
    views: integer('views').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: changedAt(),
    ...authors(),
    ...removal(),
  },
  (t) => [uniqueIndex('invoice_links_invoice').on(t.invoiceId).where(active)],
);

// A branded PDF report of one emitter's invoices for a period; the file lives in R2 until it expires.
export const invoiceReports = sqliteTable(
  'invoice_reports',
  {
    id: id(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id),
    emitterId: text('emitter_id')
      .notNull()
      .references(() => emitters.id),
    periodType: text('period_type', { enum: ['month', 'year', 'range'] }).notNull(),
    periodFrom: text('period_from').notNull(),
    periodTo: text('period_to').notNull(),
    status: text('status', { enum: ['pending', 'running', 'ready', 'failed', 'expired'] })
      .notNull()
      .default('pending'),
    attempts: integer('attempts').notNull().default(0),
    invoiceCount: integer('invoice_count'),
    pages: integer('pages'),
    bytes: integer('bytes'),
    errorCode: text('error_code'),
    r2Key: text('r2_key'),
    startedAt: integer('started_at', { mode: 'timestamp_ms' }),
    readyAt: integer('ready_at', { mode: 'timestamp_ms' }),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
    createdAt: createdAt(),
    updatedAt: changedAt(),
    ...authors(),
    ...removal(),
  },
  (t) => [
    index('invoice_reports_account_created').on(t.accountId, t.createdAt),
    index('invoice_reports_status').on(t.status),
  ],
);

// An address that asked to stop one kind of e-mail from NotaFlow; unsubscribing again adds nothing.
export const mailSuppressions = sqliteTable(
  'mail_suppressions',
  {
    id: id(),
    address: text('address').notNull(),
    kind: text('kind', { enum: ['invoice'] }).notNull(),
    reason: text('reason', { enum: ['unsubscribe', 'bounce', 'complaint'] })
      .notNull()
      .default('unsubscribe'),
    createdAt: createdAt(),
    updatedAt: changedAt(),
    ...authors(),
    ...removal(),
  },
  (t) => [uniqueIndex('mail_suppressions_address_kind').on(t.address, t.kind).where(active)],
);
