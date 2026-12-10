import { describe, expect, test } from 'vitest';
import { validateAgainstXsd } from '../../test/xsd';
import { buildDpsXml } from './buildDpsXml';
import type { DpsInput } from './types';

const group: NonNullable<DpsInput['ibsCbs']> = {
  purpose: '0',
  finalConsumer: '0',
  operationCode: '100301',
  destination: '0',
  cst: '000',
  classCode: '000001',
};

const domestic: DpsInput = {
  environment: 'producao_restrita',
  sefinApi: 'v1',
  issuedAt: new Date('2026-12-09T15:00:00Z'),
  appVersion: 'notaflow-test',
  series: '900',
  number: 1,
  competence: '2026-12-09',
  emitterMunicipality: '4113700',
  provider: {
    cnpj: '12345678000195',
    simplesNacional: '3',
    simplesRegime: '1',
    specialRegime: '0',
  },
  customer: {
    document: { type: 'CNPJ', value: '11222333000181' },
    name: 'Cliente Teste Ltda',
    address: {
      municipality: '4113700',
      zip: '86010000',
      street: 'Rua Teste',
      number: '1',
      district: 'Centro',
    },
  },
  service: {
    municipality: '4113700',
    nationalTaxCode: '010101',
    description: 'Desenvolvimento de software',
    nbsCode: '115022000',
  },
  amounts: { serviceCents: 150000 },
  tax: {
    issqnTaxation: '1',
    issRetention: '1',
    pisCofins: { cst: '00', retention: '0' },
    simplesTotalPercent: '6.00',
  },
  ibsCbs: group,
};

const cases: [string, DpsInput][] = [
  ['a domestic CNPJ customer', domestic],
  [
    'a CPF customer as final consumer',
    {
      ...domestic,
      customer: { ...domestic.customer, document: { type: 'CPF', value: '52998224725' } },
      ibsCbs: { ...group, finalConsumer: '1' },
    } as DpsInput,
  ],
  [
    'an export in USD',
    {
      ...domestic,
      customer: {
        document: { type: 'NIF', value: '00-0000000' },
        name: 'Foreign Customer Inc',
        address: {
          country: 'US',
          postalCode: '99999',
          city: 'Testville',
          region: 'NY',
          street: '1 Example Street',
          number: '1',
          district: 'Downtown',
        },
      },
      service: {
        ...domestic.service,
        nationalTaxCode: '010701',
        foreignTrade: {
          mode: '1',
          providerLink: '0',
          currency: '220',
          amountInCurrencyCents: 200000,
          providerSupport: '02',
          customerSupport: '02',
          temporaryGoods: '1',
          mdic: '0',
        },
      },
      tax: { ...domestic.tax, issqnTaxation: '3', resultCountry: 'US' },
      ibsCbs: { ...group, operationCode: '100302', cst: '410', classCode: '410027' },
    } as DpsInput,
  ],
  [
    'ISS retention with a rate',
    { ...domestic, tax: { ...domestic.tax, issRetention: '2', issRatePercent: '2.00' } },
  ],
  ['INSS retention', { ...domestic, tax: { ...domestic.tax, cpRetainedCents: 16500 } }],
  [
    'an obra with a CNO',
    {
      ...domestic,
      service: {
        ...domestic.service,
        nationalTaxCode: '070201',
        workSite: { kind: 'cno', code: '900012345678', propertyRegistration: '123' },
      },
    },
  ],
];

describe('layout 1.02 for the Sefin v2', () => {
  test.each(cases)('%s validates against the 1.02 XSD', (_name, input) => {
    const { xml } = buildDpsXml({ ...input, sefinApi: 'v2' });
    expect(xml.startsWith('<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02">')).toBe(
      true,
    );
    expect(validateAgainstXsd(xml, 'DPS_v1.02.xsd', 'nt009v102').errors).toEqual([]);
  });

  test.each(cases)('%s differs from the v1.01 XML only in versao', (_name, input) => {
    const v102 = buildDpsXml({ ...input, sefinApi: 'v2' }).xml;
    const v101 = buildDpsXml({ ...input, sefinApi: 'v1' }).xml;
    expect(v102.replace('versao="1.02"', 'versao="1.01"')).toBe(v101);
  });

  test('a Simples invoice with no NBS has no IBSCBS group, as the Sefin v2 refuses IBS/CBS without NBS (E0322)', () => {
    const { nbsCode: _nbs, ...service } = domestic.service;
    const { xml } = buildDpsXml({ ...domestic, service, sefinApi: 'v2' });
    expect(xml).not.toContain('<IBSCBS>');
    expect(xml).toContain('<finNFSe>0</finNFSe>');
    expect(validateAgainstXsd(xml, 'DPS_v1.02.xsd', 'nt009v102').errors).toEqual([]);
  });

  test('a Simples invoice with an NBS keeps its IBSCBS group', () => {
    expect(buildDpsXml({ ...domestic, sefinApi: 'v2' }).xml).toContain('<IBSCBS>');
  });

  test('an invoice outside the Simples keeps its IBSCBS group without an NBS', () => {
    const { nbsCode: _nbs, ...service } = domestic.service;
    const input: DpsInput = {
      ...domestic,
      service,
      provider: { ...domestic.provider, simplesNacional: '1' },
      sefinApi: 'v2',
    };
    expect(buildDpsXml(input).xml).toContain('<IBSCBS>');
  });
});
