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

## nt009v101 (no schemas yet)

NT 009 v1.01 (release 2) has no published XSD (checked 2026-11-24). `buildDpsXml` follows sheet "LEIAUTE DPS_NFS-e - RT" of the Anexo VI v1.04.01: `indDest` (required) and `dest` sit in `infDPS` after `toma`, not in IBSCBS. When the zip appears, copy it to `nt009v101/`, add it to `test/xsd.ts`, and record it here.

- URL: https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc/anexovi-leiautesrn_rtc_ibscbs-v1-04-01-nt009.xlsx
- Downloaded: 2026-11-24

## Anexo VIII

The table that maps each LC 116 item to `cIndOp` and `cClassTrib`, version 1.02.00 of 2026-10-26. `scripts/anexo8.py` turns sheet "tabela geral" into `src/rules/anexo8.json`. An item with an INDOP but no cClassTrib gets class `000001`. An item without an INDOP is left out, and `ibsCbsDefaults` uses the fallback for it.

- URL: https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc/anexo_viii-tabela-correlacao-v01-02-00-20261026.xlsx
- Downloaded: 2026-10-28

