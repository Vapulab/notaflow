import type { SefinApi } from '@notaflow/core';
import type { Environment } from '../dps/types';

export interface NacionalUrls {
  sefin: Record<SefinApi, string>;
  adn: string;
}

export const ENDPOINTS: Record<Environment, NacionalUrls> = {
  producao: {
    sefin: { v1: 'https://sefin.nfse.gov.br/SefinNacional', v2: 'https://sefin.nfse.gov.br/v2' },
    adn: 'https://adn.nfse.gov.br',
  },
  producao_restrita: {
    sefin: {
      v1: 'https://sefin.producaorestrita.nfse.gov.br/SefinNacional',
      // No v2 test URL is known yet: a spike replaces this with the real one.
      v2: 'https://sefin.producaorestrita.nfse.gov.br/SefinNacional',
    },
    adn: 'https://adn.producaorestrita.nfse.gov.br',
  },
};
