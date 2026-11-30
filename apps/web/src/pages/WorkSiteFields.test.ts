import { expect, test } from 'vitest';
import { emptyWorkSite, workSiteDraft, workSiteOf } from './WorkSiteFields';

test('a CIB is upper-cased and must have 8 letters or digits', () => {
  const draft = { ...emptyWorkSite(), kind: 'cib' as const, code: ' ab12cd34 ' };
  expect(workSiteOf(draft)).toEqual({ site: { kind: 'cib', code: 'AB12CD34' } });
  expect(workSiteOf({ ...draft, code: 'AB12' })).toEqual({
    missing: 'Informe o CIB da obra: 8 letras ou números.',
  });
});

test('an address needs the CEP, the street, the number, and the district', () => {
  const draft = {
    ...emptyWorkSite(),
    kind: 'address' as const,
    zip: '86010000',
    street: ' Rua A ',
    number: '10',
    district: 'Centro',
    propertyRegistration: ' 9 ',
  };
  expect(workSiteOf(draft)).toEqual({
    site: {
      kind: 'address',
      zip: '86010000',
      street: 'Rua A',
      number: '10',
      district: 'Centro',
      propertyRegistration: '9',
    },
  });
  expect(workSiteOf({ ...draft, district: ' ' })).toEqual({
    missing: 'Informe o CEP, o logradouro, o número e o bairro da obra.',
  });
});

test('a saved work site becomes a draft and back', () => {
  const site = { kind: 'cno' as const, code: 'CNO-1', propertyRegistration: '123' };
  expect(workSiteOf(workSiteDraft(site))).toEqual({ site });
});
