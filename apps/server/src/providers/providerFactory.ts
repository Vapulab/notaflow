import type {
  CertificateMaterial,
  Environment,
  InvoiceIssuer,
  InvoiceProvider,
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
  certificate: CertificateMaterial;
}) => InvoiceProvider;

export type IssuerFactory = (input: {
  environment: Environment;
  certificate: CertificateMaterial;
}) => InvoiceIssuer;

export function nacionalProviderFactory(urls?: NacionalUrls): ProviderFactory {
  return ({ environment, certificate }) =>
    new NacionalProvider(
      new NacionalClient({
        environment,
        dispatcher: createMtlsDispatcher(certificate),
        ...(urls ? { urls } : {}),
      }),
      certificate.cnpj,
    );
}

export function nacionalIssuerFactory(urls?: NacionalUrls, timeoutMs?: number): IssuerFactory {
  return ({ environment, certificate }) =>
    new NacionalIssuer({
      client: new NacionalClient({
        environment,
        dispatcher: createMtlsDispatcher(certificate),
        sefinApi: 'v1',
        ...(urls ? { urls } : {}),
        ...(timeoutMs ? { timeoutMs } : {}),
      }),
      certificate,
      environment,
      sefinApi: 'v1',
      appVersion: 'notaflow-1b',
    });
}
