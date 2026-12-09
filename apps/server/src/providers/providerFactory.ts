import type {
  CertificateMaterial,
  Environment,
  InvoiceIssuer,
  InvoiceProvider,
  SefinApi,
} from '@notaflow/core';
import {
  createMtlsDispatcher,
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
