import type { WorkSite } from '@notaflow/core';
import { loadCertificate, NodeSigner } from '@notaflow/signer-node';
import { makeTestCertificate } from '@notaflow/test-kit';
import { describe, expect, test } from 'vitest';
import { readFixture } from '../../test/fixtures';
import { validateAgainstXsd } from '../../test/xsd';
import { buildCancelEventXml } from '../events/buildCancelEventXml';
import anexo8 from '../rules/anexo8.json';
import { ibsCbsDefaults } from '../rules/ibsCbsDefaults';
import { applyTemplate } from '../template/applyTemplate';
import { readTemplate } from '../template/readTemplate';
import { buildDpsXml } from './buildDpsXml';
import { dpsLayout } from './layout';
import type { DpsInput } from './types';

// The release 2 suite: what production sends from 2026-12-01 with NFSE_NT009_V101=true.
const switchDay = new Date('2026-12-01T15:00:00Z');

const group: NonNullable<DpsInput['ibsCbs']> = {
  purpose: '0',
  finalConsumer: '0',
  operationCode: '100301',
  destination: '0',
  cst: '000',
  classCode: '000001',
};

const domestic: DpsInput = {
  environment: 'producao',
  issuedAt: switchDay,
  appVersion: 'notaflow-test',
  nt009V101: true,
  series: '900',
  number: 1,
  competence: '2026-12-01',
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

const exported: DpsInput = {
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
};

const construction = (workSite: WorkSite): DpsInput => ({
  ...domestic,
  service: { ...domestic.service, nationalTaxCode: '070201', workSite },
});

function expectRelease2(xml: string) {
  expect(validateAgainstXsd(xml, 'DPS_v1.01.xsd', 'nt009v101').errors).toEqual([]);
  // indDest lives once, at the infDPS root, right before serv.
  expect(xml.match(/<indDest>/g)).toHaveLength(1);
  expect(xml).toMatch(/<\/(toma|prest)><indDest>[0-9]<\/indDest><serv>/);
  expect(xml).not.toContain('vServMoeda');
}

test('production on the switch day with the flag picks the v1.01 layout', () => {
  expect(dpsLayout('producao', switchDay, true)).toBe('nt009v101');
  expect(dpsLayout('producao', switchDay, false)).toBe('nt009');
});

test('the release 1 DPS that production refused on 2026-12-01 fails the release 2 XSD', () => {
  const { xml } = buildDpsXml({ ...domestic, nt009V101: false });
  const { valid, errors } = validateAgainstXsd(xml, 'DPS_v1.01.xsd', 'nt009v101');
  expect(valid).toBe(false);
  expect(errors.join('\n')).toContain('indDest');
});

describe('every DPS shape validates against the release 2 XSD', () => {
  const { customer: _customer, ...noCustomer } = domestic;
  const cases: [string, DpsInput][] = [
    ['a CNPJ customer, taxed (CST 000)', domestic],
    [
      'a CPF customer as final consumer',
      {
        ...domestic,
        customer: { ...domestic.customer, document: { type: 'CPF', value: '52998224725' } },
        ibsCbs: { ...group, finalConsumer: '1' },
      } as DpsInput,
    ],
    ['no customer', noCustomer],
    [
      'a customer without an address',
      {
        ...domestic,
        customer: { document: { type: 'CNPJ', value: '11222333000181' }, name: 'Sem Endereço' },
      },
    ],
    [
      'a customer with municipal registration, phone and e-mail',
      {
        ...domestic,
        customer: {
          ...domestic.customer,
          municipalRegistration: '12345',
          phone: '43999990000',
          email: 'cliente@example.com',
        },
      } as DpsInput,
    ],
    [
      'retained ISS with a rate',
      { ...domestic, tax: { ...domestic.tax, issRetention: '2', issRatePercent: '2.00' } },
    ],
    ['retained INSS', { ...domestic, tax: { ...domestic.tax, cpRetainedCents: 16500 } }],
    [
      'no Simples total (indTotTrib)',
      { ...domestic, tax: { issqnTaxation: '1', issRetention: '1' } },
    ],
    [
      'a provider outside the Simples',
      {
        ...domestic,
        provider: { cnpj: '12345678000195', simplesNacional: '1', specialRegime: '0' },
      },
    ],
    [
      'an alphanumeric CNPJ provider',
      { ...domestic, provider: { ...domestic.provider, cnpj: '12ABC34501DE35' } },
    ],
    ['a domestic CST 410', { ...domestic, ibsCbs: { ...group, cst: '410', classCode: '410999' } }],
    [
      'a CST 200 with a reduction',
      { ...domestic, ibsCbs: { ...group, cst: '200', classCode: '200029' } },
    ],
    ['an export', exported],
    [
      'an obra with a CNO',
      construction({ kind: 'cno', code: '900012345678', propertyRegistration: '123' }),
    ],
    ['an obra with a CIB', construction({ kind: 'cib', code: '12345678' })],
    [
      'an obra with an address',
      construction({
        kind: 'address',
        zip: '86010000',
        street: 'Rua Teste',
        number: '1',
        complement: 'Sala 2',
        district: 'Centro',
      }),
    ],
    ['produção restrita', { ...domestic, environment: 'producao_restrita' }],
  ];

  test.each(cases)('%s', (_name, input) => {
    expectRelease2(buildDpsXml(input).xml);
  });
});

// One Python run per distinct default: slow under a full parallel run.
test('every Anexo VIII default and the fallback validate', { timeout: 60_000 }, () => {
  const items = [...Object.keys(anexo8), '9999'];
  const seen = new Set<string>();
  for (const item of items) {
    const defaults = ibsCbsDefaults(`${item}01`);
    const key = `${defaults.operationCode}/${defaults.classCode}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const input = { ...domestic, ibsCbs: { ...group, ...defaults } };
    expect(
      validateAgainstXsd(buildDpsXml(input).xml, 'DPS_v1.01.xsd', 'nt009v101').errors,
      key,
    ).toEqual([]);
  }
  expect(seen.size).toBeGreaterThan(0);
});

describe('a copy of an invoice issued before the switch', () => {
  const request = {
    environment: 'producao' as const,
    appVersion: 'notaflow-test',
    series: '900',
    number: 77,
    issuedAt: switchDay,
    competence: '2026-12-01',
    serviceCents: 123400,
    foreignAmountCents: 20000,
  };

  test.each(['NFSE_DOMESTIC.xml', 'NFSE_EXPORT.xml', 'NFSE_EXPORT_FULL.xml'])('%s', (name) => {
    const xml = readFixture(name);
    const input = applyTemplate(readTemplate(xml), { ...request, source: { kind: 'stored', xml } });
    expectRelease2(buildDpsXml({ ...input, nt009V101: true }).xml);
  });
});

test('a v1.01 NFS-e reads back as a template that builds the same DPS', () => {
  const nfse = readFixture('NFSE_DOMESTIC.xml');
  const first = buildDpsXml(domestic).xml;
  const stored = nfse.replace(/<DPS [\s\S]*<\/DPS>/, first);
  const input = applyTemplate(readTemplate(stored), {
    environment: domestic.environment,
    appVersion: domestic.appVersion,
    series: domestic.series,
    number: domestic.number,
    issuedAt: domestic.issuedAt,
    competence: domestic.competence,
    serviceCents: domestic.amounts.serviceCents,
    source: { kind: 'stored', xml: stored },
  });
  expect(buildDpsXml({ ...input, nt009V101: true }).xml).toBe(first);
});

test('a signed v1.01 DPS validates', async () => {
  const testCert = makeTestCertificate();
  const signed = await new NodeSigner().sign({
    xml: buildDpsXml(domestic).xml,
    elementName: 'infDPS',
    certificate: loadCertificate(testCert.pfx, testCert.password),
    profile: 'rsa-sha1-c14n',
  });
  expect(validateAgainstXsd(signed, 'DPS_v1.01.xsd', 'nt009v101').errors).toEqual([]);
});

test('the cancel event validates against the release 2 XSD', () => {
  const { xml } = buildCancelEventXml({
    environment: 'producao',
    requestedAt: switchDay,
    appVersion: 'notaflow-test',
    authorCnpj: '12345678000195',
    accessKey: '41137002212345678000195000000000000126120000000010',
    reason: '1',
    justification: 'Valor informado com erro na emissão',
  });
  expect(validateAgainstXsd(xml, 'pedRegEvento_v1.01.xsd', 'nt009v101').errors).toEqual([]);
});
