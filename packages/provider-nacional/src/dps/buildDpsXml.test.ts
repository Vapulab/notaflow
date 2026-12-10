import { loadCertificate, NodeSigner } from '@notaflow/signer-node';
import { makeTestCertificate } from '@notaflow/test-kit';
import { describe, expect, test } from 'vitest';
import { validateAgainstXsd } from '../../test/xsd';
import { buildDpsId } from './buildDpsId';
import { buildDpsXml, buildDpsXmlForLayout } from './buildDpsXml';
import { dpsLayout } from './layout';
import type { DpsInput } from './types';

const base: DpsInput = {
  environment: 'producao_restrita',
  sefinApi: 'v1',
  issuedAt: new Date('2026-10-08T18:00:00Z'),
  appVersion: 'notaflow-0.0.0',
  series: '900',
  number: 1,
  competence: '2026-10-01',
  emitterMunicipality: '3550308',
  provider: {
    cnpj: '12345678000195',
    municipalRegistration: '1234567',
    simplesNacional: '1',
    specialRegime: '0',
  },
  customer: {
    document: { type: 'CNPJ', value: '98765432000110' },
    name: 'Cliente Exemplo Ltda',
    email: 'financeiro@example.com',
    address: {
      municipality: '3550308',
      zip: '01310100',
      street: 'Av. Paulista',
      number: '1000',
      district: 'Bela Vista',
    },
  },
  service: {
    municipality: '3550308',
    nationalTaxCode: '010101',
    description: 'Consultoria em análise & ção <teste>',
    nbsCode: '115022000',
  },
  amounts: { serviceCents: 150000 },
  tax: { issqnTaxation: '1', issRetention: '1' },
};

// The early tests check the NT 004 layout, which only the production environment with the v1 API builds.
const buildNt004 = (input: DpsInput) => buildDpsXmlForLayout(input, 'nt004');

describe('buildDpsId', () => {
  test('builds the 45-character id', () => {
    const id = buildDpsId({
      municipality: '3550308',
      cnpj: '12345678000195',
      series: '900',
      number: 1,
    });
    expect(id).toBe('DPS355030821234567800019500900000000000000001');
    expect(id).toHaveLength(45);
  });

  test('accepts an alphanumeric CNPJ', () => {
    expect(
      buildDpsId({ municipality: '3550308', cnpj: 'AB345678000195', series: '1', number: 7 }),
    ).toHaveLength(45);
  });

  test('rejects a municipality that is not 7 digits', () => {
    expect(() =>
      buildDpsId({ municipality: '355', cnpj: '12345678000195', series: '1', number: 1 }),
    ).toThrow(RangeError);
  });
});

describe('buildDpsXml', () => {
  test('produces a DPS that validates against DPS_v1.01.xsd', () => {
    const result = validateAgainstXsd(buildNt004(base).xml, 'DPS_v1.01.xsd', 'nt004');
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  test('validates without the optional customer, address, and NBS', () => {
    const { customer: _customer, ...noCustomer } = base;
    const input: DpsInput = {
      ...noCustomer,
      service: { municipality: '3550308', nationalTaxCode: '010101', description: 'Serviço' },
    };
    expect(validateAgainstXsd(buildNt004(input).xml, 'DPS_v1.01.xsd', 'nt004').errors).toEqual([]);
  });

  test('writes the fields the Sefin reads first', () => {
    const { id, xml } = buildNt004(base);
    expect(id).toBe(
      buildDpsId({ municipality: '3550308', cnpj: '12345678000195', series: '900', number: 1 }),
    );
    expect(xml).toContain(`<infDPS Id="${id}">`);
    expect(xml).toContain('<tpAmb>2</tpAmb>');
    expect(xml).toContain('<dhEmi>2026-10-08T15:00:00-03:00</dhEmi>');
    expect(xml).toContain('<vServ>1500.00</vServ>');
    expect(xml).toContain('Consultoria em análise &amp; ção &lt;teste&gt;');
  });

  test('writes the retained INSS after PIS and COFINS, valid against the XSD', () => {
    const { xml } = buildNt004({
      ...base,
      tax: { ...base.tax, pisCofins: { cst: '00', retention: '0' }, cpRetainedCents: 16500 },
    });
    expect(xml).toContain('<tpRetPisCofins>0</tpRetPisCofins></piscofins><vRetCP>165.00</vRetCP>');
    expect(validateAgainstXsd(xml, 'DPS_v1.01.xsd', 'nt004').errors).toEqual([]);
  });

  test('writes tribFed for a retained INSS without PIS and COFINS', () => {
    const { xml } = buildNt004({ ...base, tax: { ...base.tax, cpRetainedCents: 100 } });
    expect(xml).toContain('<tribFed><vRetCP>1.00</vRetCP></tribFed>');
    expect(validateAgainstXsd(xml, 'DPS_v1.01.xsd', 'nt004').errors).toEqual([]);
  });

  test('uses tpAmb 1 in production', () => {
    expect(buildNt004({ ...base, environment: 'producao' }).xml).toContain('<tpAmb>1</tpAmb>');
  });

  test('a signed DPS validates against the XSD', async () => {
    const testCert = makeTestCertificate();
    const certificate = loadCertificate(testCert.pfx, testCert.password);
    const signed = await new NodeSigner().sign({
      xml: buildNt004(base).xml,
      elementName: 'infDPS',
      certificate,
      profile: 'rsa-sha1-c14n',
    });
    expect(validateAgainstXsd(signed, 'DPS_v1.01.xsd', 'nt004').errors).toEqual([]);
  });
});

describe('buildDpsXml for a service exported to a foreign customer', () => {
  const exportInput: DpsInput = {
    ...base,
    emitterMunicipality: '4113700',
    provider: {
      cnpj: '12345678000195',
      simplesNacional: '3',
      simplesRegime: '1',
      specialRegime: '0',
    },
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
      municipality: '4113700',
      nationalTaxCode: '010701',
      description: 'Serviços de tecnologia da informação para tomador no exterior',
      nbsCode: '115080000',
      foreignTrade: {
        mode: '1',
        providerLink: '0',
        currency: '220',
        amountInCurrencyCents: 20000,
        providerSupport: '02',
        customerSupport: '02',
        temporaryGoods: '1',
        mdic: '0',
      },
    },
    amounts: { serviceCents: 100000 },
    tax: {
      issqnTaxation: '3',
      resultCountry: 'US',
      issRetention: '1',
      pisCofins: { cst: '00', retention: '0' },
      simplesTotalPercent: '6.00',
    },
    ibsCbs: {
      purpose: '0',
      finalConsumer: '0',
      operationCode: '100302',
      destination: '0',
      cst: '410',
      classCode: '410027',
    },
  };

  test('validates against DPS_v1.01.xsd', () => {
    expect(
      validateAgainstXsd(buildNt004(exportInput).xml, 'DPS_v1.01.xsd', 'nt004').errors,
    ).toEqual([]);
  });

  test('writes the foreign customer, the export group, and the IBS/CBS group', () => {
    const { xml } = buildNt004(exportInput);
    expect(xml).toContain('<toma><NIF>00-0000000</NIF><xNome>Foreign Customer Inc</xNome>');
    expect(xml).toContain(
      '<endExt><cPais>US</cPais><cEndPost>99999</cEndPost><xCidade>Testville</xCidade><xEstProvReg>NY</xEstProvReg></endExt>',
    );
    expect(xml).toContain('<comExt><mdPrestacao>1</mdPrestacao>');
    expect(xml).toContain('<vServMoeda>200.00</vServMoeda>');
    expect(xml).toContain('<tribISSQN>3</tribISSQN><cPaisResult>US</cPaisResult>');
    expect(xml).toContain(
      '<tribFed><piscofins><CST>00</CST><tpRetPisCofins>0</tpRetPisCofins></piscofins></tribFed>',
    );
    expect(xml).toContain('<totTrib><pTotTribSN>6.00</pTotTribSN></totTrib>');
    expect(xml).toContain(
      '<IBSCBS><finNFSe>0</finNFSe><indFinal>0</indFinal><cIndOp>100302</cIndOp><indDest>0</indDest><valores><trib><gIBSCBS><CST>410</CST><cClassTrib>410027</cClassTrib></gIBSCBS></trib></valores></IBSCBS>',
    );
  });

  // The v1 API keeps NT 004 in production and NT 009 v1.01 in produção restrita; NT 009 release 1 is built by layout only.
  describe('in each layout', () => {
    const production = {
      environment: 'producao' as const,
      issuedAt: new Date('2026-11-30T12:00:00Z'),
    };
    const restrictedNow = { issuedAt: new Date('2026-10-21T12:00:00Z') };
    const release1 = (input: DpsInput) => buildDpsXmlForLayout(input, 'nt009');

    test.each([
      ['a domestic DPS', base],
      ['an export DPS', exportInput],
    ])('%s validates against the schema of its layout, in every layout', (_name, input) => {
      for (const variant of [
        { ...input, ...restrictedNow },
        { ...input, ...production },
      ]) {
        const layout = dpsLayout(variant.environment, variant.sefinApi);
        const { errors } = validateAgainstXsd(buildDpsXml(variant).xml, 'DPS_v1.01.xsd', layout);
        expect(errors, layout).toEqual([]);
      }
      const { errors } = validateAgainstXsd(release1(input).xml, 'DPS_v1.01.xsd', 'nt009');
      expect(errors).toEqual([]);
    });

    test('NT 009 writes finNFSe after tpEmit, and xDescServ after cNBS', () => {
      const { xml } = release1({ ...base, ...restrictedNow });
      expect(xml).toContain('<tpEmit>1</tpEmit><finNFSe>0</finNFSe><cLocEmi>');
      expect(xml).toMatch(/<cNBS>115022000<\/cNBS><xDescServ>/);
    });

    test('NT 009 leaves out cIndOp and gIBSCBS for an export (CST 410)', () => {
      const { xml } = release1({ ...exportInput, ...restrictedNow });
      expect(xml).toContain(
        '<IBSCBS><indFinal>0</indFinal><indDest>0</indDest><valores><trib><CST>410</CST><cClassTrib>410027</cClassTrib></trib></valores></IBSCBS>',
      );
    });

    test('NT 009 writes cIndOp and an empty gIBSCBS for a taxed domestic DPS (CST 000)', () => {
      const domestic = {
        ...base,
        ...restrictedNow,
        ibsCbs: {
          purpose: '0',
          finalConsumer: '0' as const,
          operationCode: '100301',
          destination: '0',
          cst: '000',
          classCode: '000001',
        },
      };
      const { xml } = release1(domestic);
      expect(xml).toContain(
        '<IBSCBS><indFinal>0</indFinal><cIndOp>100301</cIndOp><indDest>0</indDest><valores><trib><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS/></trib></valores></IBSCBS>',
      );
      expect(validateAgainstXsd(xml, 'DPS_v1.01.xsd', 'nt009').errors).toEqual([]);
    });

    test('NT 004 writes no IBSCBS for a domestic DPS, and NT 009 does', () => {
      const group = {
        purpose: '0',
        finalConsumer: '0' as const,
        operationCode: '100301',
        destination: '0',
        cst: '000',
        classCode: '000001',
      };
      const domestic = { ...base, ibsCbs: group };
      expect(buildDpsXml({ ...domestic, ...production }).xml).not.toContain('IBSCBS');
      const { xml } = release1({ ...domestic, ...restrictedNow });
      expect(xml).toContain('<IBSCBS>');
      expect(validateAgainstXsd(xml, 'DPS_v1.01.xsd', 'nt009').errors).toEqual([]);
    });

    test('NT 009 leaves out cIndOp and gIBSCBS for a domestic CST 410', () => {
      const domestic = {
        ...base,
        ...restrictedNow,
        ibsCbs: {
          purpose: '0',
          finalConsumer: '0' as const,
          destination: '0',
          cst: '410',
          classCode: '410999',
        },
      };
      const { xml } = release1(domestic);
      expect(xml).toContain(
        '<IBSCBS><indFinal>0</indFinal><indDest>0</indDest><valores><trib><CST>410</CST><cClassTrib>410999</cClassTrib></trib></valores></IBSCBS>',
      );
      expect(validateAgainstXsd(xml, 'DPS_v1.01.xsd', 'nt009').errors).toEqual([]);
    });

    test('NT 004 keeps finNFSe and the classification inside IBSCBS, and xDescServ before cNBS', () => {
      const { xml } = buildDpsXml({ ...exportInput, ...production });
      expect(xml).toContain('<tpEmit>1</tpEmit><cLocEmi>');
      expect(xml).toMatch(/<\/xDescServ><cNBS>/);
      expect(xml).toContain(
        '<IBSCBS><finNFSe>0</finNFSe><indFinal>0</indFinal><cIndOp>100302</cIndOp><indDest>0</indDest><valores><trib><gIBSCBS><CST>410</CST><cClassTrib>410027</cClassTrib></gIBSCBS></trib></valores></IBSCBS>',
      );
    });

    describe('in produção restrita with the v1 API (NT 009 v1.01)', () => {
      const group = {
        purpose: '0',
        finalConsumer: '0' as const,
        operationCode: '100301',
        destination: '0',
        cst: '000',
        classCode: '000001',
      };

      test('writes indDest after toma, before serv, and not in IBSCBS', () => {
        const { xml } = buildDpsXml({ ...base, ...restrictedNow, ibsCbs: group });
        expect(xml).toMatch(/<\/toma><indDest>0<\/indDest><serv>/);
        expect(xml).toContain(
          '<IBSCBS><indFinal>0</indFinal><cIndOp>100301</cIndOp><valores><trib><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS/></trib></valores></IBSCBS>',
        );
        expect(xml.match(/<indDest>/g)).toHaveLength(1);
        expect(validateAgainstXsd(xml, 'DPS_v1.01.xsd', 'nt009v101').errors).toEqual([]);
      });

      test('writes indDest after prest when there is no customer', () => {
        const { customer: _customer, ...noCustomer } = base;
        const { xml } = buildDpsXml({
          ...noCustomer,
          ...restrictedNow,
          ibsCbs: group,
        });
        expect(xml).toMatch(/<\/prest><indDest>0<\/indDest><serv>/);
        expect(validateAgainstXsd(xml, 'DPS_v1.01.xsd', 'nt009v101').errors).toEqual([]);
      });

      test('leaves out vServMoeda of an export and keeps the rest of release 1', () => {
        const input = { ...exportInput, ...restrictedNow };
        const release1Xml = release1(input).xml;
        const v101 = buildDpsXml(input).xml;
        expect(v101).not.toContain('vServMoeda');
        expect(v101).toContain('<tpMoeda>220</tpMoeda><mecAFComexP>');
        const changed = (xml: string) =>
          xml.replaceAll('<indDest>0</indDest>', '').replace(/<vServMoeda>[^<]*<\/vServMoeda>/, '');
        expect(changed(v101)).toBe(changed(release1Xml));
        expect(validateAgainstXsd(v101, 'DPS_v1.01.xsd', 'nt009v101').errors).toEqual([]);
      });

      test.each([
        { kind: 'cno' as const, code: '900012345678', propertyRegistration: '123' },
        { kind: 'cib' as const, code: '12345678' },
        {
          kind: 'address' as const,
          zip: '86010000',
          street: 'Rua Teste',
          number: '1',
          district: 'Centro',
        },
      ])('a construction DPS with a $kind obra validates', (site) => {
        const service = { ...base.service, nationalTaxCode: '070201', workSite: site };
        const { xml } = buildDpsXml({
          ...base,
          ...restrictedNow,
          service,
          ibsCbs: group,
        });
        expect(xml).toContain('<obra>');
        expect(validateAgainstXsd(xml, 'DPS_v1.01.xsd', 'nt009v101').errors).toEqual([]);
      });

      test('production with the v1 API keeps NT 004, with no IBSCBS for a domestic DPS', () => {
        expect(buildDpsXml({ ...base, ...production, ibsCbs: group }).xml).not.toContain('IBSCBS');
      });
    });
  });
});

test('the XSD check rejects a DPS with elements out of order', () => {
  const { xml } = buildDpsXml(base);
  const swapped = xml.replace(/(<tpAmb>.*?<\/tpAmb>)(<dhEmi>.*?<\/dhEmi>)/, '$2$1');
  const result = validateAgainstXsd(swapped, 'DPS_v1.01.xsd', 'nt004');
  expect(result.valid).toBe(false);
  expect(result.errors.join(' ')).toContain('dhEmi');
});
