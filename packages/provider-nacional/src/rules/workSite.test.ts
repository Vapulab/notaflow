import { expect, test } from 'vitest';
import { needsWorkSite } from './workSite';

test('the 13 subitems of E0370 need the obra group', () => {
  const codes = [
    '070201',
    '070202',
    '070401',
    '070501',
    '070502',
    '070601',
    '070602',
    '070701',
    '070801',
    '071701',
    '071901',
    '141403',
    '141404',
  ];
  for (const code of codes) expect(needsWorkSite(code)).toBe(true);
});

test('other codes do not take the obra group', () => {
  expect(needsWorkSite('071002')).toBe(false);
  expect(needsWorkSite('010101')).toBe(false);
  expect(needsWorkSite('')).toBe(false);
});
