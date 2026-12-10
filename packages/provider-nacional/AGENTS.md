# Provider Nacional: AI Context

The national NFS-e system (Sefin Nacional and ADN): builds the DPS and the event XML, and calls the APIs over mTLS.

## Quick Reference

- Browser entry: `@notaflow/provider-nacional/simples` (`src/simples.ts`): the Simples month calculation, `annexRule`, and `ibsCbsDefaults`, with no HTTP or signer code
- Entry points: `NacionalProvider` (the `InvoiceProvider`), `parseNfseXml`, `parseEventXml`, `buildDpsXml`, `buildCancelEventXml`, `NacionalClient`, `createMtlsDispatcher` (`src/index.ts`)
- Local fake for development and tests: `packages/fake-nacional` (pass its `urls` to `NacionalClient`)
- Schemas: `schemas/` (official XSD, see `schemas/SOURCE.md`)
- Depends on: `@notaflow/core`, `undici`. Tests need Python with `lxml` (`tools/xsd/requirements.txt`).

## Documentation Index

- [RFC: NotaFlow NFS-e Emitter](../../docs/ENGINEERING/RFCS/2026/10/RFC_NFSE_EMITTER.md) - flows and API facts
- [Architecture Overview](../../docs/ENGINEERING/ARCHITECTURE/OVERVIEW.md) - where the provider sits

## Key Rules

1. Every XML builder has a test that validates against the vendored XSD.
2. `src/rules/ibsCbsDefaults.ts` maps an LC 116 item to its IBS/CBS defaults. It reads `src/rules/anexo8.json`, made from the Anexo VIII v1.02.00. To regenerate: `python scripts/anexo8.py <anexo8.xlsx>` (needs `openpyxl`, not run in CI).
3. `dpsLayout(environment, sefinApi)` in `src/dps/layout.ts` picks the DPS layout: the v1 API gives `nt004` in production and `nt009v101` in produção restrita (`schemas/nt009v101/`); the v2 API gives `nt009v102` (`schemas/nt009v102/`, `versao="1.02"`). The `nt009` value (release 1) stays only for tests: `buildDpsXmlForLayout` builds it.
4. `NacionalClient` takes `sefinApi`: `v1` calls `https://sefin.nfse.gov.br/SefinNacional` and `v2` calls `https://sefin.nfse.gov.br/v2`. The ADN sync stays on `https://adn.nfse.gov.br` (`/contribuintes`) for both. The server stores the choice per invoice (`invoices.sefin_api`), so retry, recovery, and cancel use the API of the first send.
5. Update `schemas/` only from the official gov.br zip, and record the URL and date in `schemas/SOURCE.md`.
