import { expect, test } from 'vitest';
import { dpsLayout, isV101Shape, schemaVersion } from './layout';

test.each([
  ['producao', 'v1', 'nt004'],
  ['producao', 'v2', 'nt009v102'],
  ['producao_restrita', 'v1', 'nt009v101'],
  ['producao_restrita', 'v2', 'nt009v102'],
] as const)('%s with the %s API builds %s', (environment, api, layout) => {
  expect(dpsLayout(environment, api)).toBe(layout);
});

test('only layout 1.02 writes versao 1.02', () => {
  expect(schemaVersion('nt009v102')).toBe('1.02');
  for (const layout of ['nt004', 'nt009', 'nt009v101'] as const) {
    expect(schemaVersion(layout)).toBe('1.01');
  }
});

test('the two NT 009 v1.01 and 1.02 layouts share one shape', () => {
  expect(isV101Shape('nt009v101')).toBe(true);
  expect(isV101Shape('nt009v102')).toBe(true);
  expect(isV101Shape('nt009')).toBe(false);
  expect(isV101Shape('nt004')).toBe(false);
});
