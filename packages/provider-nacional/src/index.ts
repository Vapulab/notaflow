export { buildDpsId } from './dps/buildDpsId';
export { buildDpsXml, buildDpsXmlForLayout, NFSE_NAMESPACE } from './dps/buildDpsXml';
export { schemaVersion } from './dps/layout';
export type { Address, DpsInput, Environment, ForeignAddress, ForeignTrade } from './dps/types';
export { escapeXml } from './xml/escapeXml';
export {
  centsToDecimal,
  decimalToCents,
  formatBrasiliaDate,
  formatBrasiliaDateTime,
} from './xml/formatters';
export { parseEventXml } from './parse/parseEventXml';
export { parseNfseXml } from './parse/parseNfseXml';
export {
  issRetained,
  pisCofinsRetained,
  readReportFields,
  type ReportCents,
  type ReportFields,
} from './parse/readReportFields';
export {
  child,
  childElements,
  NfseParseError,
  parseXmlRoot,
  requiredChild,
  requiredText,
  text,
} from './xml/readXml';
export { buildCancelEventXml } from './events/buildCancelEventXml';
export type { CancelEventInput, CancelReason } from './events/buildCancelEventXml';
export { createMtlsDispatcher } from './http/createMtlsDispatcher';
export { ENDPOINTS } from './http/endpoints';
export type { NacionalUrls } from './http/endpoints';
export { gunzipBase64, gzipBase64 } from './http/gzipBase64';
export { isDuplicateDps, NacionalClient, NacionalHttpError } from './http/NacionalClient';
export { NacionalIssuer } from './NacionalIssuer';
export { NacionalProvider } from './NacionalProvider';
export { applyTemplate } from './template/applyTemplate';
export { readTemplate, readWorkSite, TemplateUnsupportedError } from './template/readTemplate';
export type { DpsTemplate } from './template/readTemplate';
export type {
  DfeBatch,
  DfeDocument,
  DpsLookup,
  EventResult,
  IssueResult,
  SefinError,
} from './http/NacionalClient';
export { buildTemplate } from './template/buildTemplate';
export { annexRule, type AnnexRule } from './rules/annexRule';
export { percentText } from './rules/simplesBands';
export {
  BAND6_ISS,
  type Band6Iss,
  SIMPLES_ANNEXES,
  type SimplesAnnex,
  simplesBand,
  simplesBreakdown,
  simplesIssRate,
  simplesRate,
} from './rules/simplesRates';
export { minimumIssRate, taxRules } from './rules/taxRules';
export type { CustomerRules, RuleSet } from './rules/taxRules';
export { ibsCbsDefaults, type IbsCbsDefaults } from './rules/ibsCbsDefaults';
export { needsWorkSite, WORK_SITE_CODES } from './rules/workSite';
