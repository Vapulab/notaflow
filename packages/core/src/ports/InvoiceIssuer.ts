import type { InvoiceParty, ProviderEvent, ProviderInvoice } from '../domain/ProviderInvoice';

// stored: an NFS-e the new invoice copies; built: the opaque template from buildTemplate.
export type IssueSource = { kind: 'stored'; xml: string } | { kind: 'built'; template: string };

export interface IssueRequest {
  source: IssueSource;
  series: string;
  number: number;
  issuedAt: Date;
  competence: string; // YYYY-MM-DD
  serviceCents: number;
  foreignAmountCents?: number; // export invoices only
  description?: string;
  customer?: InvoiceParty; // replaces the template's customer
  simplesPercent?: number; // hundredths; replaces the template's pTotTribSN
  nbsCode?: string; // 9 digits; replaces the template's cNBS
}

// The obra group of the DPS (TCInfoObra); propertyRegistration is inscImobFisc.
export type WorkSite = { propertyRegistration?: string } & (
  | { kind: 'cno'; code: string } // cObra: CNO or CEI
  | { kind: 'cib'; code: string } // cCIB
  | {
      kind: 'address';
      zip: string;
      street: string;
      number: string;
      complement?: string;
      district: string;
    }
);

// A new invoice built from the emitter, the service, and the customer, with no stored template.
export interface NewInvoiceInput {
  competence: string; // YYYY-MM-DD
  emitter: {
    cnpj: string;
    municipality: string;
    municipalRegistration?: string;
    phone?: string;
    email?: string;
    simplesNacional: '1' | '2' | '3';
    simplesRegime?: '1' | '2' | '3';
    specialRegime: '0' | '1' | '2' | '3' | '4' | '5' | '6' | '9';
  };
  service: {
    nationalTaxCode: string;
    municipalTaxCode?: string;
    nbsCode?: string;
    description: string;
    pisCofinsCst?: string;
    ibsCbs?: { operationCode: string; cst: string; classCode: string };
    export?: {
      mode: '0' | '1' | '2' | '3' | '4';
      providerLink: '0' | '1' | '2' | '3' | '4' | '5' | '6';
      providerSupport: string;
      customerSupport: string;
      temporaryGoods: '0' | '1' | '2' | '3';
      mdic: '0' | '1';
    };
    workSite?: WorkSite;
  };
  customer: InvoiceParty;
  serviceCents: number;
  foreign?: { currencyCode: string; amountCents: number }; // BACEN code, e.g. 220
  simplesPercent: number; // hundredths
  issRate?: number; // hundredths; only written when the ISS is retained
  issRetained?: boolean;
  inssRetainedCents?: number; // the INSS a CNPJ customer retains (vRetCP)
}

export type IssueOutcome =
  // recovered: found by DPS id after E0014, so it may belong to another system.
  | { kind: 'issued'; invoice: ProviderInvoice; recovered?: true }
  | { kind: 'rejected'; errors: { code: string; message: string }[] }
  | { kind: 'uncertain'; reason: string };

export type CancelOutcome =
  | { kind: 'cancelled'; event: ProviderEvent | null }
  | { kind: 'rejected'; error: { code: string; message: string } };

export interface InvoiceIssuer {
  buildTemplate(input: NewInvoiceInput): string;
  dpsId(series: string, number: number, source: IssueSource): string;
  issue(request: IssueRequest): Promise<IssueOutcome>;
  findIssued(dpsId: string): Promise<ProviderInvoice | null>;
  cancel(accessKey: string, reason: '1' | '2' | '9', justification: string): Promise<CancelOutcome>;
}
