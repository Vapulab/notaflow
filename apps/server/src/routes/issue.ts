import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Dispatcher } from 'undici';
import { accountContext, identityOf } from '../auth/guards';
import { BACEN_CURRENCY, fetchPtaxSell } from '../exchange/ptax';
import { HttpError } from '../httpError';
import type {
  IssueInput,
  IssueResult,
  IssueService,
  NewInvoiceRequest,
} from '../issue/IssueService';
import { serviceProperties } from './serviceSchema';

const DATE = '^\\d{4}-\\d{2}-\\d{2}$';
// vServ is TSDec15V2; this keeps every amount a safe integer far below it.
const MAX_CENTS = 9_999_999_999_999;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9-]{8,100}$/;

const text = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength }) as const;
// TCInfoObra: inscImobFisc, then cObra, cCIB, or a domestic end.
const WORK_SITE_SCHEMA = {
  oneOf: [
    {
      type: 'object',
      required: ['kind', 'code'],
      additionalProperties: false,
      properties: {
        kind: { enum: ['cno', 'cib'] },
        code: text(30),
        propertyRegistration: text(30),
      },
    },
    {
      type: 'object',
      required: ['kind', 'zip', 'street', 'number', 'district'],
      additionalProperties: false,
      properties: {
        kind: { const: 'address' },
        zip: { type: 'string', pattern: '^\\d{8}$' },
        street: text(255),
        number: text(60),
        complement: text(156),
        district: text(60),
        propertyRegistration: text(30),
      },
    },
  ],
} as const;

const issueSchema = {
  body: {
    type: 'object',
    required: ['templateInvoiceId', 'competence', 'serviceCents'],
    additionalProperties: false,
    properties: {
      templateInvoiceId: { type: 'string', maxLength: 64 },
      competence: { type: 'string', pattern: DATE },
      serviceCents: { type: 'integer', minimum: 0, maximum: MAX_CENTS },
      foreignAmountCents: { type: 'integer', minimum: 0, maximum: MAX_CENTS },
      description: { type: 'string', minLength: 1, maxLength: 2000 },
      customerId: { type: 'string', maxLength: 64 },
      nbsCode: serviceProperties.nbsCode,
    },
  },
} as const;

const newInvoiceSchema = {
  body: {
    type: 'object',
    required: ['emitterId', 'customerId', 'serviceId', 'competence', 'serviceCents'],
    additionalProperties: false,
    properties: {
      emitterId: { type: 'string', maxLength: 64 },
      customerId: { type: 'string', maxLength: 64 },
      serviceId: { type: 'string', maxLength: 64 },
      competence: { type: 'string', pattern: DATE },
      serviceCents: { type: 'integer', minimum: 0, maximum: MAX_CENTS },
      foreignCurrency: { type: 'string', pattern: '^\\d{3}$' },
      foreignAmountCents: { type: 'integer', minimum: 0, maximum: MAX_CENTS },
      // pTotTribSN is TSDec2V2: at most 99.99.
      simplesPercent: { type: 'integer', minimum: 1, maximum: 9_999 },
      // LC 116/2003 caps the ISS at 5%.
      issRate: { type: 'integer', minimum: 0, maximum: 500 },
      issRetained: { type: 'boolean' },
      inssRetainedCents: { type: 'integer', minimum: 1, maximum: MAX_CENTS },
      description: { type: 'string', minLength: 1, maxLength: 2000 },
      workSite: WORK_SITE_SCHEMA,
      overrides: {
        type: 'object',
        additionalProperties: false,
        properties: {
          nationalTaxCode: serviceProperties.nationalTaxCode,
          municipalTaxCode: serviceProperties.municipalTaxCode,
          nbsCode: serviceProperties.nbsCode,
          pisCofinsCst: serviceProperties.pisCofinsCst,
          ibsCbs: serviceProperties.ibsCbs,
          export: serviceProperties.export,
        },
      },
    },
  },
} as const;

function idempotencyKeyOf(headers: Record<string, unknown>): string | undefined {
  const key = headers['idempotency-key'];
  if (key !== undefined && (typeof key !== 'string' || !IDEMPOTENCY_KEY.test(key))) {
    throw new HttpError(400, 'invalid_idempotency_key');
  }
  return key;
}

const rateSchema = {
  querystring: {
    type: 'object',
    required: ['currency', 'date'],
    additionalProperties: false,
    properties: {
      currency: { type: 'string', pattern: '^\\d{3}$' },
      date: { type: 'string', pattern: DATE },
    },
  },
} as const;

const cancelSchema = {
  body: {
    type: 'object',
    required: ['reason', 'justification'],
    additionalProperties: false,
    properties: {
      reason: { enum: ['1', '2', '9'] },
      justification: { type: 'string', minLength: 15, maxLength: 255 },
    },
  },
} as const;

export function issueRoutes(
  app: FastifyInstance,
  deps: { issue: IssueService; ptaxDispatcher?: Dispatcher },
): void {
  // A repeat sent nothing: it is neither counted nor logged.
  const countIssue = (request: FastifyRequest, result: IssueResult) => {
    if (result.repeat) return;
    const { view, sefinApi } = result;
    app.metrics.invoice(view.status, sefinApi);
    request.log.info({ invoiceId: view.id, status: view.status, sefinApi }, 'invoice issue');
  };

  app.get<{ Params: { accountId: string; invoiceId: string } }>(
    '/api/accounts/:accountId/invoices/:invoiceId/draft',
    async (request) => {
      const ctx = accountContext(request, request.params.accountId);
      return deps.issue.draft(ctx, request.params.invoiceId);
    },
  );

  app.get<{ Params: { accountId: string }; Querystring: { currency: string; date: string } }>(
    '/api/accounts/:accountId/exchange-rate',
    { schema: rateSchema },
    async (request) => {
      accountContext(request, request.params.accountId);
      const currency = BACEN_CURRENCY[request.query.currency];
      if (!currency) throw new HttpError(400, 'unsupported_currency');
      try {
        const rate = await fetchPtaxSell({
          currency,
          date: request.query.date,
          ...(deps.ptaxDispatcher ? { dispatcher: deps.ptaxDispatcher } : {}),
        });
        return { ...rate, rate: (rate.rateE4 / 10_000).toFixed(4) };
      } catch (error) {
        request.log.warn({ err: error }, 'PTAX lookup failed');
        throw new HttpError(502, 'ptax_unavailable');
      }
    },
  );

  app.post<{ Params: { accountId: string }; Body: IssueInput }>(
    '/api/accounts/:accountId/invoices/issue',
    { schema: issueSchema },
    async (request, reply) => {
      const ctx = accountContext(request, request.params.accountId, { write: true });
      const result = await deps.issue.issue(
        ctx,
        identityOf(request).email,
        request.body,
        idempotencyKeyOf(request.headers),
      );
      countIssue(request, result);
      return reply.status(result.repeat ? 200 : 201).send(result.view);
    },
  );

  app.post<{ Params: { accountId: string }; Body: NewInvoiceRequest }>(
    '/api/accounts/:accountId/invoices/new',
    { schema: newInvoiceSchema },
    async (request, reply) => {
      const ctx = accountContext(request, request.params.accountId, { write: true });
      const result = await deps.issue.issueNew(
        ctx,
        identityOf(request).email,
        request.body,
        idempotencyKeyOf(request.headers),
      );
      countIssue(request, result);
      return reply.status(result.repeat ? 200 : 201).send(result.view);
    },
  );

  app.post<{
    Params: { accountId: string; invoiceId: string };
    Body: { reason: '1' | '2' | '9'; justification: string };
  }>(
    '/api/accounts/:accountId/invoices/:invoiceId/cancel',
    { schema: cancelSchema },
    async (request) => {
      const ctx = accountContext(request, request.params.accountId, { write: true });
      const { reason, justification } = request.body;
      const { result, sefinApi } = await deps.issue.cancel(
        ctx,
        identityOf(request).email,
        request.params.invoiceId,
        reason,
        justification,
      );
      if (!result.alreadyCancelled) app.metrics.cancel(result.status, sefinApi);
      request.log.info({ invoiceId: result.id, status: result.status, sefinApi }, 'invoice cancel');
      return result;
    },
  );

  app.post<{ Params: { accountId: string; invoiceId: string } }>(
    '/api/accounts/:accountId/invoices/:invoiceId/reconcile',
    async (request) => {
      const ctx = accountContext(request, request.params.accountId, { write: true });
      const { view, sefinApi } = await deps.issue.reconcile(
        ctx,
        identityOf(request).email,
        request.params.invoiceId,
      );
      app.metrics.invoice(`reconcile_${view.status}`, sefinApi);
      request.log.info({ invoiceId: view.id, status: view.status, sefinApi }, 'invoice reconcile');
      return view;
    },
  );
}
