// @vitest-environment jsdom
import { expect, test } from 'vitest';
import {
  brasiliaToday,
  centsInput,
  fileToBase64,
  formatCents,
  formatCnpj,
  formatCompetence,
  formatDate,
  formatDateTime,
  formatServiceCode,
  formatWorkSite,
  parseCents,
  parsePercent,
  percentInput,
  previousMonthEnd,
} from './format';

test('formatCents writes BRL with comma decimals', () => {
  expect(formatCents(150000).replace(/\s/g, ' ')).toBe('R$ 1.500,00');
  expect(formatCents(5).replace(/\s/g, ' ')).toBe('R$ 0,05');
});

test('formatDate shows the Brasília day of a UTC timestamp', () => {
  expect(formatDate('2026-10-02T01:30:00.000Z')).toBe('01/10/2026');
  expect(formatDate('2026-10-02T03:30:00.000Z')).toBe('02/10/2026');
});

test('formatDate and formatCompetence use the Brazilian order', () => {
  expect(formatDate('2026-10-01T13:00:00.000Z')).toBe('01/10/2026');
  expect(formatDate(null)).toBe('');
  expect(formatCompetence('2026-09-30')).toBe('09/2026');
});

test('fileToBase64 reads a file without the data URL prefix', async () => {
  const file = new Blob([new Uint8Array([1, 2, 3, 250])]);
  expect(await fileToBase64(file)).toBe(Buffer.from([1, 2, 3, 250]).toString('base64'));
});

test('previousMonthEnd, parseCents, and centsInput', () => {
  expect(previousMonthEnd('2026-10-09')).toBe('2026-09-30');
  expect(previousMonthEnd('2026-03-01')).toBe('2026-02-28');
  expect(previousMonthEnd('2026-01-15')).toBe('2025-12-31');
  expect(parseCents('1.234,56')).toBe(123456);
  expect(parseCents('1234.56')).toBe(123456);
  expect(parseCents('12,5')).toBe(1250);
  expect(parseCents(' 10 ')).toBe(1000);
  expect(parseCents('abc')).toBeNull();
  expect(parseCents('1.2.3')).toBeNull();
  expect(centsInput(1086420)).toBe('10.864,20');
});

test('brasiliaToday is the Brasília date', () => {
  expect(brasiliaToday(new Date('2026-10-10T02:00:00Z'))).toBe('2026-10-09');
});

test('formatDateTime shows the Brasília date and time', () => {
  expect(formatDateTime('2026-10-10T14:11:24Z')).toBe('10/10/2026 11:11');
  expect(formatDateTime(null)).toBe('');
});

test('percents are hundredths shown with a comma', () => {
  expect(percentInput(600)).toBe('6,00');
  expect(percentInput(1120)).toBe('11,20');
  expect(parsePercent('2,00')).toBe(200);
  expect(parsePercent('2')).toBe(200);
  expect(parsePercent('11,2')).toBe(1120);
  expect(parsePercent('abc')).toBeNull();
  expect(parsePercent('100,01')).toBeNull();
});

test('a national service code is shown with dots', () => {
  expect(formatServiceCode('010701')).toBe('01.07.01');
});

test('formatCnpj punctuates 14 characters and leaves anything else as it is', () => {
  expect(formatCnpj('12345678000195')).toBe('12.345.678/0001-95');
  expect(formatCnpj('12ABC34501DE35')).toBe('12.ABC.345/01DE-35');
  expect(formatCnpj('123')).toBe('123');
});

test('formatWorkSite writes one line for each kind of obra', () => {
  expect(formatWorkSite({ kind: 'cno', code: 'CNO-1' })).toBe('CNO/CEI CNO-1');
  expect(formatWorkSite({ kind: 'cib', code: 'AB12CD34' })).toBe('CIB AB12CD34');
  expect(
    formatWorkSite({
      kind: 'address',
      zip: '86010000',
      street: 'Rua A',
      number: '10',
      district: 'Centro',
      propertyRegistration: '123',
    }),
  ).toBe('Rua A, 10, Centro, CEP 86010-000, inscrição imobiliária 123');
});
