import type { ReportPeriod } from '@notaflow/invoice-report/period';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    // The whole error body, for answers that carry more than a code (Sefin code and message).
    readonly body: Record<string, unknown> = {},
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    ...(body === undefined
      ? {}
      : {
          headers: { 'content-type': 'application/json', ...headers },
          body: JSON.stringify(body),
        }),
  });
  if (response.status === 204) return undefined as T;
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code =
      typeof data === 'object' && data !== null && 'error' in data
        ? String(data.error)
        : `http_${response.status}`;
    throw new ApiError(
      response.status,
      code,
      typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {},
    );
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body: unknown, headers?: Record<string, string>) =>
    request<T>('POST', path, body, headers),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  // Fastify refuses a JSON request without a body, so a DELETE sends an empty object.
  delete: <T>(path: string) => request<T>('DELETE', path, {}),
};

export type Environment = 'producao' | 'producao_restrita';

export interface Me {
  userId: string;
  email: string;
  name: string;
  platformRole: 'admin' | 'user';
  tourSeenAt?: string | null;
  legalVersion?: string;
  legalAccepted?: boolean;
  policyNotice?: { id: string; date: string; text: string; href: string } | null;
  passwordRemoved?: boolean;
  lifecycleEmails?: boolean;
  unreadNotifications?: number;
  popupNotifications?: NotificationView[];
  accounts: {
    id: string;
    name: string;
    role: 'owner' | 'member';
    status: 'active' | 'suspended';
    onboardingStep: OnboardingStep;
    needsFiscalConfig?: boolean;
  }[];
}

// A notice from NotaFlow; the body is plain text with line breaks.
export interface NotificationView {
  id: string;
  title: string;
  body: string;
  link: { url: string; label: string | null } | null;
  popup: boolean;
  createdAt: string;
  read: boolean;
}

export type OnboardingStep = 'company' | 'card' | 'certificate' | 'fiscal' | 'sync' | 'done';

export interface CnpjDraft {
  cnpj: string;
  legalName: string;
  tradeName: string | null;
  municipality: string;
  uf: string;
  cnae: string | null;
  cnaeDescription: string | null;
  simplesNacional: '1' | '2' | '3';
  source: 'brasilapi' | 'cnpja';
}

export interface OnboardingState {
  step: OnboardingStep;
  draft: CnpjDraft | null;
  municipalityName: string | null;
}

export interface Emitter {
  id: string;
  cnpj: string;
  companyName: string;
  environment: Environment;
  municipality: string;
  dpsSeries: string;
  autoEmailCustomer: boolean;
  certificate: { validTo: string; expiresSoon: boolean } | null;
}

export interface InvoiceSummary {
  id: string;
  emitterId: string;
  accessKey: string | null;
  number: string | null;
  status: 'pending' | 'issued' | 'rejected' | 'unknown' | 'cancelled';
  environment: Environment;
  issuedAt: string | null;
  competence: string;
  customerDocument: string | null;
  customerName: string | null;
  serviceCode: string;
  description: string;
  serviceCents: number;
  issCents: number | null;
  netCents: number;
  origin: 'synced' | 'app';
  pdfStatus: 'pending' | 'ready' | 'failed' | null;
}

export interface InvoiceDetail extends InvoiceSummary {
  sefinMessages: { code: string; message: string }[] | null;
  templateOf: string | null;
  // The address the NotaFlow e-mail would go to, and when one last went out.
  customerEmail: string | null;
  customerEmailedAt: string | null;
  // The last e-mail bounced: the address is invalid.
  customerEmailProblem: { kind: 'invalid_address'; to: string } | null;
  autoEmailCustomer: boolean;
  // A public link exists, so it can be revoked.
  hasLink: boolean;
  events: {
    code: string;
    reasonCode: string | null;
    justification: string | null;
    registeredAt: string;
  }[];
}

export type ReportStatus = 'pending' | 'running' | 'ready' | 'failed' | 'expired';

export interface ReportView {
  id: string;
  emitterId: string;
  emitterName: string;
  period: ReportPeriod;
  status: ReportStatus;
  invoiceCount: number | null;
  errorCode: string | null;
  createdByName: string | null;
  createdAt: string;
  readyAt: string | null;
  expiresAt: string | null;
}

export interface InvoicePage {
  items: InvoiceSummary[];
  total: number;
}

export interface SyncState {
  environment: Environment;
  lastNsu: number;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  running: boolean;
}

export interface SyncResult {
  invoices: number;
  events: number;
  skipped: number;
  lastNsu: number;
  error: string | null;
}

export interface Member {
  userId: string;
  email: string;
  name: string;
  role: 'owner' | 'member';
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  platformRole: 'admin' | 'user';
  lastLoginAt: string | null;
}

export interface AdminAccount {
  id: string;
  name: string;
  status: 'active' | 'suspended';
  plan: string;
  members: number;
}

export interface AuditEntry {
  id: number;
  userEmail: string;
  accountId: string | null;
  action: string;
  entity: string;
  result: 'ok' | 'refused' | 'error';
  detail: string | null;
  at: string;
}

export interface PartyAddress {
  kind: 'domestic' | 'foreign';
  municipality?: string;
  zip?: string;
  country?: string;
  postalCode?: string;
  city?: string;
  region?: string;
  street: string;
  number: string;
  complement?: string;
  district: string;
}

export interface Party {
  document: { type: 'CNPJ' | 'CPF' | 'NIF'; value: string } | null;
  name: string;
}

export interface Draft {
  templateInvoiceId: string;
  emitterId: string;
  competence: string;
  serviceCents: number;
  description: string;
  customer: Party | null;
  foreign: { currency: string; currencyCode: string; amountCents: number } | null;
  workSite?: WorkSite | null;
  // Outside the Simples and without an NBS: the Sefin v2 refuses the copy until one is typed.
  nbsMissing?: boolean;
}

// The obra group of the DPS; propertyRegistration is inscImobFisc.
export type WorkSite = { propertyRegistration?: string } & (
  | { kind: 'cno' | 'cib'; code: string }
  | {
      kind: 'address';
      zip: string;
      street: string;
      number: string;
      complement?: string;
      district: string;
    }
);

export interface ExchangeRate {
  currency: string;
  date: string;
  rate: string;
  rateE4: number;
  source: string;
}

export interface IssueResult {
  id: string;
  status: InvoiceSummary['status'];
  number?: string;
  accessKey?: string;
  errors?: { code: string; message: string }[];
}

export interface Customer {
  id: string;
  emitterId: string;
  documentType: 'CNPJ' | 'CPF' | 'NIF' | 'NONE';
  document: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  municipalRegistration: string | null;
  address: PartyAddress | null;
  origin: 'manual' | 'imported';
  archived: boolean;
}

export interface Municipality {
  code: string;
  name: string;
  uf: string;
}

export interface Country {
  code: string;
  name: string;
}

export interface CepAnswer {
  zip: string;
  street: string;
  district: string;
  municipality: Municipality;
}

export type SimplesAnnex = 'I' | 'II' | 'III' | 'IV' | 'V';
// Band 6 only: whether this year's revenue passed R$ 3.6 million and the ISS left the DAS.
export type Band6Iss = 'under_sublimit' | 'over_sublimit' | 'outside';

// The ISS retention of the last issued invoice to a customer; issRate in hundredths.
export type IssRetention = { retained: false } | { retained: true; issRate: number | null };

export interface FiscalConfig {
  simplesAnnex: SimplesAnnex | null;
  simplesBand: number | null;
  simplesPercent: number | null; // hundredths; the domestic rate
  simplesRbt12Cents: number | null;
  simplesRbt12At: string | null;
  simplesBand6Iss: Band6Iss | null;
  // The rates of pTotTribSN for the saved revenue; an export leaves out ISS, PIS, and COFINS.
  // iss: the retained ISS, the ISS share of the band; null where the ISS is outside the DAS.
  rates: { domestic: number; export: number; iss: number | null } | null;
  issRate: number | null; // hundredths
  ibscbsRegime: 'inside_das' | 'regular';
  ibscbsRegimeFrom: string | null;
  // The annex the main CNAE suggests; fator_r moves between Anexos III and V. Null without a CNAE.
  annexRule: 'III' | 'IV' | 'fator_r' | null;
}

export interface ServiceExport {
  mode: '0' | '1' | '2' | '3' | '4';
  providerLink: '0' | '1' | '2' | '3' | '4' | '5' | '6';
  providerSupport: string;
  customerSupport: string;
  temporaryGoods: '0' | '1' | '2' | '3';
  mdic: '0' | '1';
}

export interface ServiceInput {
  name: string;
  nationalTaxCode: string;
  municipalTaxCode?: string;
  nbsCode?: string;
  description: string;
  pisCofinsCst?: string;
  ibsCbs?: { operationCode: string; cst: string; classCode: string };
  export?: ServiceExport;
}

export interface Service extends ServiceInput {
  id: string;
  emitterId: string;
  origin: 'manual' | 'imported';
  archived: boolean;
}

export interface ServiceCode {
  code: string;
  description: string;
}
