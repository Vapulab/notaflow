# RFC: Sefin v2 Endpoint and Layout 1.02

**Status:** Implemented on feat/sefin-v2 (2026-12-09).
**Date:** 2026-12-09
**Owner:** Lincoln Santos (Vapulab)

**References:**

- CGNFS-e news [Releases 1, 2 e 3 em produção](https://www.gov.br/nfse/pt-br/noticias/releases-1-2-e-3-em-producao) (2026-12-08) and [Releases 1, 2 e 3 da NT 009 entram em produção em 07 de dezembro](https://www.gov.br/nfse/pt-br/noticias/releases-1-2-e-3-da-nota-tecnica-009-entram-em-producao-em-07-de-dezembro) (2026-12-04)
- Sefin v2 OpenAPI: `https://sefin.nfse.gov.br/v2/swagger/docs/v1` (page `https://sefin.nfse.gov.br/v2/docs/index`; both need a client certificate)
- XSD `esquemas-xsd-v1.02-20261208.zip` (documentação atual) and `esquemas-xsd-producao-restrita-20261208.zip` (the same files)
- NT 009 v1.02 (`nt-009-se-cgnfse-v1-02.pdf`), items 2.17 to 2.20
- [NFS-e Emitter RFC](../10/RFC_NFSE_EMITTER.md), [Data](../../../CONVENTIONS/DATA.md), [Logging](../../../CONVENTIONS/LOGGING.md), [Writing Style](../../../CONVENTIONS/WRITING_STYLE.md)

## Overview

The app issues and cancels NFS-e through the Sefin v1 endpoint (`/SefinNacional`). This RFC adds the Sefin v2 endpoint (`/v2`, layout 1.02) next to v1. A PostHog feature flag selects the endpoint per account, so the owner can turn v2 on for the Vapulab account first, then for a percentage of accounts, then for all of them before the end of 2026. Each invoice keeps the endpoint of its first send. A retry, a status recovery, or a cancel of that invoice uses the same endpoint.

- **Why now:** the CGNFS-e put NT 009 (layout 1.02) only on the new v2 endpoints on 2026-12-08. The v1 endpoints keep layout 1.01 (NT 004 + NT 007) until a future NT sets their end date. The CGNFS-e asks systems to adapt by 2027-01-01.
- **What went wrong before:** on 2026-12-07 the app switched to the NT 009 layout by date and sent it to v1. The Sefin refused 4 invoices with E1235. Today the VPS holds `NFSE_NT009_FROM=2099-01-01T00:00:00-03:00`, which keeps NT 004 on v1. This RFC replaces that date switch.

## Goals, Non-Goals, and Anti-Goals

**Goals**

1. v1 and v2 work at the same time. Each account uses one of them for new invoices, as the flag says.
2. The owner changes the rollout in the PostHog UI (a list of accounts, a percentage), with no deploy and no restart.
3. Each invoice stores its endpoint. Retry, recovery (`findIssued`), and cancel use the stored endpoint, also after the flag changes.
4. An invoice sent to v2 uses layout 1.02 and passes the v1.02 XSD. An invoice sent to v1 in production uses NT 004, as today.
5. Metrics and logs show the endpoint of each issue and cancel, so the owner can compare the refusal rate of v1 and v2 at each rollout step.

**Non-goals (this RFC)**

- No change to the ADN sync. Our sync reads `https://adn.nfse.gov.br/contribuintes`, which has no v2 and already delivers 1.02 documents (6 on 2026-12-09, from the Emissor Web). `https://adn.nfse.gov.br/v2` is the municipal reception API (`POST /DFe`), not for us.
- No removal of the v1 path. That waits for the NT that sets the v1 end date.
- No support for the new fields of 1.02 that the app does not send today: `emitRepres` (the Sefin generates it), `condominios`, and `tpOper`.
- No other server-side feature flags. The PostHog client in the server serves this flag only, until a later RFC.

**Anti-goals**

- An issue that fails, or waits on the network, because PostHog is down. A flag that is not loaded means v1.
- A cancel of a v1 invoice sent to v2, or the reverse.
- A DPS sent to v1 and then to v2 (or the reverse) on a retry. That can make two NFS-e for one DPS, or an E0014 that the app cannot resolve.
- A secret, an e-mail, a CNPJ, or a company name sent to PostHog. The flag call carries the account id only.

## Decisions

| Decision | Choice | Who | Why |
| --- | --- | --- | --- |
| Rollout control | PostHog feature flag, evaluated on the server | Lincoln, 2026-12-09 | Change the rollout in the UI, with no SSH. Env variables (`NFSE_V2_ACCOUNTS`, `NFSE_V2_PERCENT`) were the other option |
| Flag unit | The account | Lincoln, 2026-12-09 | Canary by account or by percentage of accounts |
| Final switch | Near the end of 2026; v1 and v2 live together until then | Lincoln, 2026-12-09 | v1 works today; the deadline is 2027-01-01 |
| Flag key | `nfse-sefin-v2` | Builder's call | |
| PostHog distinct id | The account id (UUID). The account id also goes in `personProperties` of the local evaluation, so the flag can target a list of accounts; local evaluation sends nothing to PostHog | Builder's call | The flag is per account. PostHog groups would need the group analytics add-on |
| Endpoint memory | New column `invoices.sefin_api` (`v1`, `v2`; null means `v1`) | Builder's call | The same pattern as `invoices.environment`, which recovery already uses |
| Failure default | `v1` | Builder's call | v1 is the known path until the switch |
| Proof before 10% | Vapulab issues and cancels one real invoice of each kind it can issue (domestic CNPJ customer, CPF customer, export in foreign currency, ISS retention, INSS retention). An obra invoice (DPS with the obra group) stays on v1 until one obra invoice passes on v2 | Lincoln, 2026-12-09 | The v1.02 business rules are not tested with real invoices, and the produção restrita may have no v2. Vapulab cannot issue obra |
| Import by access key | Read v1 first; on "not found", read v2 | Builder's call | Import has no stored row. v1 is the path that works today; the spike confirms whether v1 serves 1.02 documents |

## Design

### What changes between v1 and v2

The two OpenAPI files (downloaded 2026-12-09) list the same 8 routes: `POST /nfse`, `GET /nfse/{chaveAcesso}`, `GET|HEAD /dps/{id}`, `POST /nfse/{chaveAcesso}/eventos`, `GET /nfse/{chaveAcesso}/eventos/{tipoEvento}/{numSeqEvento}`, `GET /DANFSe`, `GET /ParametrosMunicipais`, and `POST /decisao-judicial/nfse`. Only the base path changes: `/SefinNacional/` to `/v2/`.

The v1.02 XSD differs from our vendored `schemas/nt009v101` (release 2) in these places only:

| Change | Effect on the app |
| --- | --- |
| `versao` must be `1.02` (DPS, NFS-e, pedRegEvento, evento) | The DPS and the cancel event of a v2 invoice carry `versao="1.02"` |
| Access key: series (5) + 4 random alphanumeric characters + DV, still 50 characters (NT 009 item 2.17) | None. The app accepts `[0-9A-Z]{50}` and reads the CNPJ at `slice(9, 23)`, which does not move |
| Event and pedRegEvento id patterns follow the new key | None. The app builds them from the key |
| New group `emitRepres` in `infNFSe` and in the event | `parseNfseXml` must ignore it (it is in Sefin output only) |
| `condominios/gDesconto` field order; `gAjusteBCLocImoveis` max 10; `trib` optional in one group | None. The app does not send these groups |

So layout 1.02 is the `nt009v101` layout with `versao="1.02"`.

### Production restrita

No Sefin v2 answered in produção restrita on 2026-12-09 (404 on `/v2`, `/API/v2`, and `/SefinNacional/v2`). The news says release 3 is in produção restrita since 2026-12-07, but it gives no test URL for v2. The builder starts with a spike (see Roadmap) that sends one DPS with `versao="1.02"` to the produção restrita v1 URL and checks the portal again. The result sets the produção restrita row of the endpoint table:

| Environment | v1 | v2 |
| --- | --- | --- |
| producao | `https://sefin.nfse.gov.br/SefinNacional`, layout `nt004` | `https://sefin.nfse.gov.br/v2`, layout `nt009v102` |
| producao_restrita | `https://sefin.producaorestrita.nfse.gov.br/SefinNacional`, layout `nt009v101` (as today) | From the spike. If there is no v2 test URL, `v2` in produção restrita uses the v1 URL with the layout that the spike shows the Sefin accepts |

Until the spike fills the v2 URL of produção restrita, the server sends every produção restrita invoice to v1 and does not read the flag (`hasSefinV2` in `providers/providerFactory.ts`).

### Request flow

1. A user issues an invoice (new or copy). `IssueService` reads the flag for the account of the emitter: `v1` or `v2`.
2. The service writes the pending row with `sefin_api` set to that value, in the same transaction that writes the row today.
3. The service asks the issuer factory for an issuer of `(environment, sefinApi, certificate)`. The issuer picks the base URL and the layout from that pair.
4. A retry of the same idempotency key, a recovery of an `unknown` or `pending` row, and a cancel read `sefin_api` from the row, never from the flag.
5. Obra gate: when the built DPS carries the obra group, the service uses `v1` whatever the flag says, until the gate opens. The gate is a second PostHog flag, `nfse-sefin-v2-obra`, per account like the main flag and off by default. An obra invoice goes to v2 only when both flags are on for its account. Builder's call: the gate can also be a constant that a later PR removes.
6. Import by access key (`routes/invoices.ts`, `NacionalProvider.getInvoice`) has no stored row. A key with a letter in its random code (positions 46 to 49) exists only in v2, so the import reads it from v2. Any other key reads `GET /nfse/{key}` on v1 first and on v2 when v1 answers not found. A v1 error other than not found does not fall back to v2. `ProviderFactory` takes the API as an input.

The flag never changes the endpoint of an invoice after its first send. A flag change affects only the next new invoice.

### The flag reader

A new module in the server, `apps/server/src/flags/`, wraps `posthog-node`:

- It uses local evaluation: the SDK downloads the flag rules at startup and every 30 seconds, and decides with no network call per invoice. Local evaluation needs a PostHog feature flags secure API key (new env `POSTHOG_FEATURE_FLAGS_KEY`, VPS only). It uses the existing `POSTHOG_TOKEN` and `POSTHOG_HOST` as the project key and host.
- `sefinApiFor(accountId): 'v1' | 'v2'` returns `v2` only when the flag is loaded and on for that account. In every other case (no key, rules not loaded yet, SDK error, a flag that needs a server call) it returns `v1` and counts the fallback in a metric.
- It sends no events: no capture, no `$feature_flag_called`, no person properties. The distinct id is the account id.
- Tests and local dev without the key always get `v1`. A test double lets a test force `v2`.

### Data model

`invoices.sefin_api` text, nullable, enum `v1` | `v2`. Null on every row before this RFC, read as `v1`. A Drizzle migration adds it; no backfill. Synced invoices (`origin = 'synced'`) keep null: the app did not send them, and a cancel of a synced invoice uses `v1` as today, unless the stored XML has `versao="1.02"`, which means `v2` (builder: confirm with the spike that v1 refuses a cancel of a 1.02 invoice, and that v2 refuses a cancel of a 1.01 invoice).

### Provider changes

- `ENDPOINTS` gains the v2 base per environment. `NacionalClient` takes the base URLs as today; the factory passes the pair for the chosen API.
- `dpsLayout` takes the API instead of a date: `v2` gives `nt009v102`; `v1` gives `nt004` in production and `nt009v101` in produção restrita. `NT009_FROM`, `NFSE_NT009_FROM`, and `NFSE_NT009_V101` go away (config, `.env.example`, VPS `.env`).
- New layout `nt009v102`: the `nt009v101` builder with `versao="1.02"`, validated against the v1.02 XSD vendored in `schemas/nt009v102/`.
- `buildCancelEventXml` takes the API: `versao="1.02"` and the v1.02 XSD for `v2`.
- `parseNfseXml` and `parseEventXml` accept 1.01 and 1.02 and ignore `emitRepres`.

### Metrics, logs, and alerts

- The issue and cancel counters gain a label `api` (`v1`, `v2`). The Grafana business panel shows refusals per API.
- A counter `notaflow_flag_fallback_total` counts the times the flag reader returned `v1` because the flag was not ready. An alert fires when it grows for 10 minutes while `POSTHOG_FEATURE_FLAGS_KEY` is set.
- Logs of issue and cancel carry `sefinApi`. `redact.ts` gets a rule for the new key name, and the SDK logger stays off.

### Rollout

1. Deploy with the flag at 0%. Every account stays on v1. Check that the fallback counter stays at 0.
2. Add the Vapulab account id to the flag. Issue and cancel one real invoice of each kind in the Decisions table (domestic CNPJ customer, CPF customer, export in foreign currency, ISS retention, INSS retention). Check `versao="1.02"` in the stored XML and the new key format. Any refusal stops the rollout until a fix ships.
3. Obra: add one account that issues obra (and is already on v2) to `nfse-sefin-v2-obra`. When its first obra invoice passes on v2, set the obra flag to 100%. Until then obra stays on v1 at every step.
4. 10% of accounts for 2 days, then 50% for 2 days, then 100%, no later than 2026-12-28. At each step, compare refusals per API in Grafana.
5. Rollback at any step: set the flag to 0%. Invoices already issued in v2 keep `sefin_api = 'v2'` and cancel through v2. After the first v2 invoice, roll back with the flag, not with the image. If the image must go back anyway, do not reconcile or recover rows with `sefin_api = 'v2'` and status `pending` or `unknown` until the code rolls forward: older code does not read the column and sends them to v1.
6. When the NT with the v1 end date comes out, a later PR removes the v1 path, the flag, and (if no other flag uses it) `posthog-node`.

## Testing

- `fake-nacional` serves the Sefin routes under `/SefinNacional` and under `/v2`. Under `/v2` it refuses a DPS or event with `versao` other than `1.02` (E1235), and under `/SefinNacional` it refuses `1.02`.
- XSD tests: a DPS of each existing fixture in `nt009v102` passes `DPS_v1.02.xsd`; a cancel event passes `pedRegEvento_v1.02.xsd`.
- `parseNfseXml` reads a 1.02 NFS-e with `emitRepres` and the new key format.
- Server tests: an obra invoice goes to v1 with the main flag on and the obra gate off; import reads a key with a letter in its random code from v2 only, and any other key from v1, then v2 on not found; a new invoice stores the flag value; a retry and a recovery after a flag change use the stored API; a cancel uses the stored API; the flag reader returns `v1` with no key, before load, and on error.
- Manual, before step 2 of the rollout: the produção restrita spike.

## C4

The server now calls PostHog (feature flag rules). Update the server container diagram (`.mmd` and PNG in `docs/ENGINEERING/ARCHITECTURE/diagrams/`) with the arrow from the server to PostHog.

## Roadmap

1. Spike in produção restrita (throwaway, not merged): find the v2 test URL, send one 1.02 DPS, cancel it, and try the cancel cross-API cases. In production, with GET only: check that v1 `GET /nfse/{key}` returns a 1.02 NFS-e (one synced on 2026-12-09) and that v2 returns a 1.01 NFS-e. Fill the produção restrita row of the endpoint table.
2. PR 1, provider: layout `nt009v102`, v1.02 XSD, API-based `dpsLayout`, v2 endpoints, cancel event 1.02, parsers, `fake-nacional /v2`.
3. PR 2, server: `sefin_api` column, flag reader, `IssueService` wiring, metrics, logs, redaction, C4, removal of `NFSE_NT009_FROM` and `NFSE_NT009_V101` from the code. VPS: add `POSTHOG_FEATURE_FLAGS_KEY` before the deploy. Keep the two old variables in the VPS `.env` until no deploy in `/opt/notaflow/deploys.log` predates PR 1: the new code ignores them, but a rollback to an older image without them sends NT 009 to v1 again (the E1235 incident of 2026-12-07).
4. Create the flag in PostHog at 0%, then the rollout steps above.

## Left to the Builder

- The exact names of the flag module, the issuer factory signature, and the metric labels.
- Whether PR 1 and PR 2 merge as one PR.
- The poll interval of the flag rules (30 seconds is the proposal).
- The produção restrita row of the endpoint table, from the spike.
