import { expect, test } from 'vitest';
import { validateAgainstXsd } from '../../test/xsd';
import { buildCancelEventXml, type CancelEventInput } from './buildCancelEventXml';

const accessKey = '35503082212345678000195000000000000126100000000001';

const base: CancelEventInput = {
  environment: 'producao_restrita',
  requestedAt: new Date('2026-10-08T18:00:00Z'),
  appVersion: 'notaflow-0.0.0',
  authorCnpj: '12345678000195',
  accessKey,
  reason: '1',
  justification: 'Valor informado com erro na emissão',
  sefinApi: 'v1',
};

test('builds a pedRegEvento that validates against the XSD', () => {
  expect(
    validateAgainstXsd(buildCancelEventXml(base).xml, 'pedRegEvento_v1.01.xsd', 'nt004').errors,
  ).toEqual([]);
});

test('uses the PRE + key + 101101 id', () => {
  const { id, xml } = buildCancelEventXml(base);
  expect(id).toBe(`PRE${accessKey}101101`);
  expect(id).toHaveLength(59);
  expect(xml).toContain('<xDesc>Cancelamento de NFS-e</xDesc>');
});

test('accepts an access key with an alphanumeric CNPJ', () => {
  const key = `35503081` + `2AB345678000195` + '0'.repeat(27);
  expect(
    validateAgainstXsd(
      buildCancelEventXml({ ...base, accessKey: key }).xml,
      'pedRegEvento_v1.01.xsd',
      'nt004',
    ).errors,
  ).toEqual([]);
});

// NT 009 v1.02: positions 41 to 44 are a random alphanumeric code.
function newFormatKey(): string {
  return '411370022' + '12345678000195' + '0'.repeat(22) + 'A1B2' + '7';
}

test('accepts a 1.02 access key with letters in the random code', () => {
  expect(newFormatKey()).toHaveLength(50);
  expect(buildCancelEventXml({ ...base, accessKey: newFormatKey() }).id).toBe(
    `PRE${newFormatKey()}101101`,
  );
});

test.each([
  ['a short justification', { justification: 'curto demais' }],
  ['a long justification', { justification: 'x'.repeat(256) }],
  ['a bad access key', { accessKey: '123' }],
  [
    'an access key with letters outside the CNPJ',
    { accessKey: `355030AB345678000195${'0'.repeat(30)}` },
  ],
])('rejects %s', (_label, override) => {
  expect(() => buildCancelEventXml({ ...base, ...override })).toThrow(RangeError);
});

test.each([
  ['an old-format key', accessKey],
  ['a new-format key', newFormatKey()],
])('builds a 1.02 cancel event for v2 with %s', (_label, key) => {
  const { xml } = buildCancelEventXml({ ...base, accessKey: key, sefinApi: 'v2' });
  expect(xml).toContain('versao="1.02"');
  expect(validateAgainstXsd(xml, 'pedRegEvento_v1.02.xsd', 'nt009v102').errors).toEqual([]);
});

test('keeps versao 1.01 for v1', () => {
  expect(buildCancelEventXml(base).xml).toContain('versao="1.01"');
});
