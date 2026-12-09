import type {
  CertificateMaterial,
  Environment,
  InvoiceIssuer,
  InvoiceProvider,
  SefinApi,
} from '@notaflow/core';
import {
  createMtlsDispatcher,
  ENDPOINTS,
  NacionalClient,
  type NacionalUrls,
  NacionalIssuer,
  NacionalProvider,
} from '@notaflow/provider-nacional';

export type ProviderFactory = (input: {
  environment: Environment;
  sefinApi: SefinApi;
  certificate: CertificateMaterial;
}) => InvoiceProvider;

export type IssuerFactory = (input: {
  environment: Environment;
  sefinApi: SefinApi;
  certificate: CertificateMaterial;
}) => InvoiceIssuer;

// Produção restrita has no v2 URL until the spike fills it, so its v2 entry points at the v1.
export function hasSefinV2(urls: NacionalUrls | undefined, environment: Environment): boolean {
  const sefin = (urls ?? ENDPOINTS[environment]).sefin;
  return sefin.v2 !== sefin.v1;
}

export function nacionalProviderFactory(urls?: NacionalUrls): ProviderFactory {
  return ({ environment, sefinApi, certificate }) =>
    new NacionalProvider(
      new NacionalClient({
        environment,
        dispatcher: createMtlsDispatcher(certificate),
        sefinApi,
        ...(urls ? { urls } : {}),
      }),
      certificate.cnpj,
    );
}

export function nacionalIssuerFactory(urls?: NacionalUrls, timeoutMs?: number): IssuerFactory {
  return ({ environment, sefinApi, certificate }) =>
    new NacionalIssuer({
      client: new NacionalClient({
        environment,
        dispatcher: createMtlsDispatcher(certificate),
        sefinApi,
        ...(urls ? { urls } : {}),
        ...(timeoutMs ? { timeoutMs } : {}),
      }),
      certificate,
      environment,
      sefinApi,
      appVersion: 'notaflow-1b',
    });
}
