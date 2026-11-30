// The subitems of E0370: the Sefin refuses their DPS without the obra group.
export const WORK_SITE_CODES: ReadonlySet<string> = new Set([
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
]);

export function needsWorkSite(nationalTaxCode: string): boolean {
  return WORK_SITE_CODES.has(nationalTaxCode);
}
