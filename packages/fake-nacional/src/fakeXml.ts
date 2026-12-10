import { DOMParser, type Element } from '@xmldom/xmldom';
import { NFSE_NAMESPACE } from '@notaflow/provider-nacional';

export interface DpsFacts {
  id: string;
  municipality: string;
  cnpj: string;
  serviceAmount: string;
  nationalTaxCode: string;
  hasWorkSite: boolean;
  // The layout version of the DPS root; the NFS-e and its key follow it.
  version: string;
  series: string;
}

function first(scope: Element, name: string): Element | undefined {
  return scope.getElementsByTagNameNS(NFSE_NAMESPACE, name).item(0) ?? undefined;
}

export function readDps(xml: string): DpsFacts {
  const root = new DOMParser().parseFromString(xml, 'text/xml').documentElement;
  const info = root ? first(root, 'infDPS') : undefined;
  const prest = info ? first(info, 'prest') : undefined;
  const cnpj = prest ? first(prest, 'CNPJ')?.textContent : undefined;
  const municipality = info ? first(info, 'cLocEmi')?.textContent : undefined;
  const serviceAmount = info ? first(info, 'vServ')?.textContent : undefined;
  const id = info?.getAttribute('Id');
  if (!info || !id || !cnpj || !municipality || !serviceAmount) {
    throw new Error('Not a DPS the fake can read.');
  }
  return {
    id,
    municipality,
    cnpj,
    serviceAmount,
    nationalTaxCode: first(info, 'cTribNac')?.textContent ?? '',
    hasWorkSite: first(info, 'obra') !== undefined,
    version: root?.getAttribute('versao') ?? '',
    series: first(info, 'serie')?.textContent ?? '',
  };
}

export function stripDeclarationAndSignature(xml: string): string {
  return xml.replace(/^<\?xml[^>]*\?>/, '').replace(/<Signature[\s\S]*<\/Signature>/, '');
}

export function buildAccessKey(dps: DpsFacts, nfseNumber: number, at: Date): string {
  const yymm = at.toISOString().slice(2, 7).replace('-', '');
  const sequence = String(nfseNumber);
  const prefix = `${dps.municipality}22${dps.cnpj}${sequence.padStart(13, '0')}${yymm}`;
  // Layout 1.02 (NT 009 item 2.17): the series and 4 letters or digits (random at the Sefin) replace the 9-digit code.
  if (dps.version === '1.02') {
    const code = nfseNumber.toString(36).toUpperCase().padStart(4, 'K').slice(-4);
    return `${prefix}${dps.series.padStart(5, '0')}${code}0`;
  }
  return `${prefix}${sequence.padStart(9, '0')}0`;
}

export function buildNfseXml(input: {
  accessKey: string;
  nfseNumber: number;
  processedAt: string;
  emitterName: string;
  dps: DpsFacts;
  dpsXml: string;
}): string {
  return (
    `<?xml version="1.0" encoding="utf-8"?><NFSe versao="${input.dps.version || '1.01'}" xmlns="${NFSE_NAMESPACE}">` +
    `<infNFSe Id="NFS${input.accessKey}"><xLocEmi>Fake</xLocEmi>` +
    `<nNFSe>${input.nfseNumber}</nNFSe><cStat>100</cStat><dhProc>${input.processedAt}</dhProc>` +
    `<emit><CNPJ>${input.dps.cnpj}</CNPJ><xNome>${input.emitterName}</xNome></emit>` +
    `<valores><vLiq>${input.dps.serviceAmount}</vLiq></valores>` +
    stripDeclarationAndSignature(input.dpsXml) +
    `</infNFSe></NFSe>`
  );
}

export function buildEventXml(input: {
  accessKey: string;
  code: string;
  processedAt: string;
  requestXml: string;
}): string {
  const version = /<pedRegEvento\b[^>]*\sversao="([^"]*)"/.exec(input.requestXml)?.[1] ?? '1.01';
  return (
    `<?xml version="1.0" encoding="utf-8"?><evento versao="${version}" xmlns="${NFSE_NAMESPACE}">` +
    `<infEvento Id="EVT${input.accessKey}${input.code}001"><verAplic>fake-nacional</verAplic>` +
    `<ambGer>2</ambGer><nSeqEvento>1</nSeqEvento><dhProc>${input.processedAt}</dhProc><nDFSe>0</nDFSe>` +
    stripDeclarationAndSignature(input.requestXml) +
    `</infEvento></evento>`
  );
}
