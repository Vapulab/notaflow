# XSD Source

Official schemas of the Sistema Nacional NFS-e, version 1.01 with the alphanumeric CNPJ.

- URL: https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita/esquemas-nfse-rtc-v1-01-20260727.zip
- Downloaded: 2026-10-08
- Files are copied unchanged. Update them only from the official zip, and update this file in the same commit.

## nt009/

The produção restrita schemas of NT 009 release 1 (still version 1.01, new layout). `src/dps/layout.ts` picks them for produção restrita from 2026-10-20 and for production from 2026-12-01.

- URL: https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita/esquemas_prod_restrita_20261020.zip
- SHA-256 of the zip: `25fdcecc651a67a216496ab10d7566631e6ed10f721e37d62c7845dadb0ea267`
- Downloaded: 2026-10-21
- Comunicado: https://www.gov.br/nfse/pt-br/noticias/cgnfs-e-informa-disponibilizadas-no-ambiente-de-testes-o-release-1-das-evolucoes-da-nota-tecnica-009
- Files are copied unchanged. When NT 009 is in production for good, these become the only set.

## nt009v101/

The produção restrita schemas of NT 009 v1.01 (release 2, still version 1.01): `indDest` (required) and `dest` sit in `infDPS` after `toma`, not in IBSCBS. `src/dps/layout.ts` picks them for produção restrita with the v1 API.

- URL: https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita/esquemas-xsd-producao-restrita-20261124.zip
- SHA-256 of the zip: `1ca83c1a7929f6d5684c9a17700fe3d3a375e4ea12b7ccb832bfc369768902c0`
- Downloaded: 2026-11-30
- Layout annex: https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc/anexovi-leiautesrn_rtc_ibscbs-v1-04-01-nt009.xlsx
- Files are copied unchanged.

## nt009v102/

The layout 1.02 schemas (`versao="1.02"`) of the Sefin v2 API: the `nt009v101` element structure with a new version pattern and access key pattern. `src/dps/layout.ts` picks them when the invoice goes to the v2 API.

- URL: https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual/esquemas-xsd-v1.02-20261208.zip (folder `1.02/`; `esquemas-xsd-producao-restrita-20261208.zip` has the same files)
- SHA-256 of the zip: `1674752917cda3f7d7ba318c4550e2dd9a1c5af93009680f24f42616db4529e3`
- Downloaded: 2026-12-08
- Files are copied unchanged.

## Anexo VIII

The table that maps each LC 116 item to `cIndOp` and `cClassTrib`, version 1.02.00 of 2026-10-26. `scripts/anexo8.py` turns sheet "tabela geral" into `src/rules/anexo8.json`. An item with an INDOP but no cClassTrib gets class `000001`. An item without an INDOP is left out, and `ibsCbsDefaults` uses the fallback for it.

- URL: https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc/anexo_viii-tabela-correlacao-v01-02-00-20261026.xlsx
- Downloaded: 2026-10-28

