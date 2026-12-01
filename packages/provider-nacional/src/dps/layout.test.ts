import { expect, test } from 'vitest';
import { dpsLayout } from './layout';

test('produção restrita has the NT 009 layout from 2026-10-20', () => {
  expect(dpsLayout('producao_restrita', new Date('2026-10-19T23:59:59-03:00'))).toBe('nt004');
  expect(dpsLayout('producao_restrita', new Date('2026-10-20T00:00:00-03:00'))).toBe('nt009');
});

test('production keeps the NT 004 layout until 2026-12-06, Brasília time', () => {
  expect(dpsLayout('producao', new Date('2026-12-01T12:00:00-03:00'))).toBe('nt004');
  expect(dpsLayout('producao', new Date('2026-12-06T23:59:59-03:00'))).toBe('nt004');
  expect(dpsLayout('producao', new Date('2026-12-07T00:00:00-03:00'))).toBe('nt009');
});

test('the v1.01 switch picks nt009v101 only from the NT 009 date', () => {
  expect(dpsLayout('producao', new Date('2026-12-06T23:59:59-03:00'), true)).toBe('nt004');
  expect(dpsLayout('producao', new Date('2026-12-07T00:00:00-03:00'), true)).toBe('nt009v101');
  expect(dpsLayout('producao_restrita', new Date('2026-11-24T12:00:00-03:00'), true)).toBe(
    'nt009v101',
  );
});

test('a production date from the config replaces the default, and only for production', () => {
  const later = new Date('2026-12-14T00:00:00-03:00');
  expect(dpsLayout('producao', new Date('2026-12-10T12:00:00-03:00'), true, later)).toBe('nt004');
  expect(dpsLayout('producao', later, true, later)).toBe('nt009v101');
  const earlier = new Date('2026-11-01T00:00:00-03:00');
  expect(dpsLayout('producao', new Date('2026-12-01T12:00:00-03:00'), false, earlier)).toBe(
    'nt009',
  );
  expect(dpsLayout('producao_restrita', new Date('2026-10-21T12:00:00-03:00'), false, later)).toBe(
    'nt009',
  );
});
