# Sefin v2 Endpoint and Layout 1.02 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Issue and cancel NFS-e through Sefin v1 or v2, chosen per account by a PostHog flag, with each invoice pinned to the API of its first send.

**Architecture:** `@notaflow/core` gets a `SefinApi` type. `provider-nacional` picks the base URL, the DPS layout, and the event version from `(environment, sefinApi)`. The server reads the flag in a new `flags/` module (posthog-node, local evaluation, `v1` on any failure), stores `invoices.sefin_api`, and passes the stored value on retry, recovery, and cancel.

**Tech Stack:** TypeScript, Fastify, Drizzle (SQLite), Vitest, `posthog-node`, `fake-nacional`, Python `lxml` XSD checks (`tools/xsd/validate.py`).

**Spec:** [RFC: Sefin v2 Endpoint and Layout 1.02](../../../RFCS/2026/12/RFC_SEFIN_V2.md)

## Global Constraints

- No TypeScript non-null assertions (`value!`).
- Comments: one line, only the non-obvious why.
- Every English text follows the Writing Style: inverted pyramid, Simplified Technical English, no em dash.
- Scripts run on Windows and Linux; no `VAR=value cmd` prefixes.
- No secret or personal data in logs. The PostHog key gets a rule in `apps/server/src/observability/redact.ts`.
- Commits and PRs carry no AI attribution.
- PostHog receives the account id (UUID) only: no capture, no `$feature_flag_called`, no person properties sent.
- A flag that is not loaded, a missing key, or an SDK error means `v1`.
- The flag never changes the API of an invoice after its first send.
- Flag keys: `nfse-sefin-v2` and `nfse-sefin-v2-obra`. Env: `POSTHOG_FEATURE_FLAGS_KEY` (VPS only).
- Endpoints: v1 `https://sefin.nfse.gov.br/SefinNacional`, v2 `https://sefin.nfse.gov.br/v2`. ADN sync stays on `https://adn.nfse.gov.br` (`/contribuintes`).

## Review Focus

1. A cancel of a synced invoice whose stored XML has `versao="1.02"` and a new-format key (4 letters before the DV): it must go to v2 with a 1.02 event, not fail locally. Test in Task 1 and Task 8.
2. The flag flips between the first send and a retry or a recovery of the same invoice: the stored `sefin_api` wins. Test in Task 8.
3. PostHog unreachable or the key missing at boot: the server starts, every issue goes to v1 with no wait, and the fallback counter grows. Test in Task 7.
4. A copy of an obra invoice (template with `workSite`) with the main flag on and the obra flag off: v1. Test in Task 8.
5. Import by key: v1 404 then v2 found gives the invoice; v1 404 and v2 404 gives `invoice_not_found`; a v1 5xx is an error, not a fallback. Test in Task 9.

---

### Task 0: Spike in produção restrita (throwaway, not merged)

**Files:**
- Create: `spikes/2026-12-sefin-v2/run.ts` (local only; the branch is not pushed)

- [ ] **Step 1:** With the `.env.local` certificate, GET `https://sefin.producaorestrita.nfse.gov.br/` candidates for a v2 Swagger (`/v2/docs/index`, `/API/v2/docs/index`, `/v2/swagger/docs/v1`) and read the CGNFS-e API page again. Record the result.
- [ ] **Step 2:** Send one DPS built with layout `nt009v101` and `versao="1.02"` to the produção restrita v1 URL (and to the v2 URL if Step 1 found one). Record the cStat or error codes.
- [ ] **Step 3:** Cancel it on the same URL with a 1.02 event; then try a 1.01 event of a 1.01 invoice on v2 (if v2 exists). Record each answer.
- [ ] **Step 4:** In production, GET only: `GET /SefinNacional/nfse/{key}` of a synced 1.02 invoice (from 2026-12-09) and `GET /v2/nfse/{key}` of a 1.01 invoice. Record status codes.
- [ ] **Step 5:** Write the results into the RFC "Production restrita" table and into `ENDPOINTS.producao_restrita.sefin.v2` for Task 2 (the v1 URL if no v2 exists). Commit the RFC change only.

---

## PR 1: provider

### Task 1: Accept the 1.02 access key in the cancel event

**Files:**
- Modify: `packages/provider-nacional/src/events/buildCancelEventXml.ts:19-22`
- Test: `packages/provider-nacional/src/events/buildCancelEventXml.test.ts`

**Interfaces:**
- Produces: `buildCancelEventXml` accepts both key formats. No signature change in this task.

- [ ] **Step 1: Write the failing test** `accepts a 1.02 access key with letters in the random code`: a test helper `newFormatKey()` returns `'411370022'` + a test-kit CNPJ (14) + 22 digits + `'A1B2'` + `'7'` (50 characters). Assert `buildCancelEventXml({ ...base, accessKey: newFormatKey() }).id` equals `'PRE' + newFormatKey() + '101101'`. Keep the existing old-key test.
- [ ] **Step 2:** Run `pnpm --filter @notaflow/provider-nacional exec vitest run src/events/buildCancelEventXml.test.ts`. Expected: FAIL, `RangeError: Invalid access key.`
- [ ] **Step 3:** Replace `ACCESS_KEY` with two patterns: the current one, and `^[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9]$` (TSChaveNFSe of `tiposSimples_v1.02.xsd`). Accept a key that matches either.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `fix(nacional): accept the NT 009 v1.02 access key in the cancel event`. If the production check of 2026-12-09 finds new-format keys, ship this task alone as a hotfix PR first.

### Task 2: `SefinApi` and the v2 endpoints

**Files:**
- Modify: `packages/core/src/domain/ProviderInvoice.ts:1`, `packages/core/src/index.ts`
- Modify: `packages/provider-nacional/src/http/endpoints.ts`, `packages/provider-nacional/src/http/NacionalClient.ts:102-117`
- Test: `packages/provider-nacional/src/http/NacionalClient.test.ts`

**Interfaces:**
- Produces: `export type SefinApi = 'v1' | 'v2';` from `@notaflow/core`.
- Produces: `ENDPOINTS: Record<Environment, { sefin: Record<SefinApi, string>; adn: string }>`; `producao.sefin.v2 = 'https://sefin.nfse.gov.br/v2'`; `producao_restrita.sefin.v2` from Task 0.
- Produces: `NacionalClient` options `{ environment; dispatcher; sefinApi?: SefinApi /* default 'v1' */; timeoutMs?; urls?: { sefin: Record<SefinApi, string>; adn: string } }`.

- [ ] **Step 1: Write the failing test** `sends issue, DPS lookup, NFS-e read and event to the v2 base when sefinApi is v2`: a `MockAgent` client with `sefinApi: 'v2'` and `urls: { sefin: { v1: 'https://f/SefinNacional', v2: 'https://f/v2' }, adn: 'https://f/adn' }`; assert the intercepted paths start with `/v2/` for `issue`, `findByDpsId`, `getNfse`, `registerEvent`, and that `fetchDfe` still hits `/adn/contribuintes/DFe/`.
- [ ] **Step 2:** Run `pnpm --filter @notaflow/provider-nacional exec vitest run src/http/NacionalClient.test.ts`. Expected: FAIL (type error or `/SefinNacional` paths).
- [ ] **Step 3:** Implement: the client keeps `sefin = urls.sefin[sefinApi]` and `adn = urls.adn`. Update every existing `urls` caller to the new shape (`fake-nacional`, `config.ts:330`, server tests).
- [ ] **Step 4:** Run `pnpm typecheck && pnpm --filter @notaflow/provider-nacional test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(nacional): add the Sefin v2 endpoints behind a SefinApi option`.

### Task 3: Layout `nt009v102`, chosen by API

**Files:**
- Create: `packages/provider-nacional/schemas/nt009v102/` (the 10 files of `esquemas-xsd-v1.02-20261208.zip`, folder `1.02/`)
- Modify: `packages/provider-nacional/src/dps/layout.ts`, `packages/provider-nacional/src/dps/types.ts:40-45`, `packages/provider-nacional/src/dps/buildDpsXml.ts:9-28,39,127,196`, `packages/provider-nacional/test/xsd.ts:6-10`, `packages/provider-nacional/src/index.ts`
- Test: `packages/provider-nacional/src/dps/layout.test.ts`, `packages/provider-nacional/src/dps/nt009v102.test.ts` (new), `packages/provider-nacional/src/dps/nt009v101.test.ts`

**Interfaces:**
- Consumes: `SefinApi` (Task 2).
- Produces: `type DpsLayout = 'nt004' | 'nt009' | 'nt009v101' | 'nt009v102'`; `dpsLayout(environment: Environment, sefinApi: SefinApi): DpsLayout` (v2 gives `nt009v102`; v1 gives `nt004` in `producao` and `nt009v101` in `producao_restrita`, unless Task 0 says otherwise); `schemaVersion(layout: DpsLayout): '1.01' | '1.02'`.
- Produces: `DpsInput.sefinApi: SefinApi` (required) replaces `nt009V101` and `nt009From`. `SCHEMA_VERSION` export goes away; `index.ts` exports `schemaVersion` instead.

- [ ] **Step 1: Write the failing tests:** `layout.test.ts` cases `('producao','v1') → 'nt004'`, `('producao','v2') → 'nt009v102'`, `('producao_restrita','v1') → 'nt009v101'`, `('producao_restrita','v2') → 'nt009v102'`. `nt009v102.test.ts`: for each fixture input used in `nt009v101.test.ts` (domestic CNPJ, CPF with `indFinal 1`, export with USD, ISS retention, INSS retention, obra), `buildDpsXml({...input, sefinApi: 'v2'}).xml` starts with `<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02">` and `validateAgainstXsd(xml, 'DPS_v1.02.xsd', 'nt009v102').errors` equals `[]`; the same XML with `versao="1.02"` replaced by `1.01` equals the `nt009v101` XML of that input.
- [ ] **Step 2:** Run `pnpm --filter @notaflow/provider-nacional exec vitest run src/dps`. Expected: FAIL.
- [ ] **Step 3:** Implement: `nt009v102` takes every `nt009v101` branch in `buildDpsXml` (`layout === 'nt009v101'` checks become `isV101Shape(layout)`, true for both); the root uses `schemaVersion(layout)`. Add `nt009v102` to `SCHEMAS` in `test/xsd.ts`. Update `nt009v101.test.ts` and other tests that pass `nt009V101`/`nt009From` to pass `sefinApi`.
- [ ] **Step 4:** Run `pnpm --filter @notaflow/provider-nacional test`. Expected: PASS, including every XSD test.
- [ ] **Step 5:** Commit `feat(nacional): build layout 1.02 for the Sefin v2 and pick the layout by API, not by date`.

### Task 4: Cancel event 1.02 and parsers for 1.02

**Files:**
- Modify: `packages/provider-nacional/src/events/buildCancelEventXml.ts`, `packages/provider-nacional/src/parse/parseNfseXml.ts`, `packages/provider-nacional/src/parse/parseEventXml.ts`
- Create: `packages/provider-nacional/test/fixtures/nfse-1.02-emitRepres.xml` (synthetic: test-kit CNPJ, new-format key, `emitRepres` with `indRepresentacao` 3 and a test-kit CPF)
- Test: `packages/provider-nacional/src/events/buildCancelEventXml.test.ts`, `packages/provider-nacional/src/parse/parseNfseXml.test.ts`

**Interfaces:**
- Produces: `CancelEventInput.sefinApi: SefinApi` (required); the root `versao` is `'1.02'` for `v2`, `'1.01'` for `v1`.

- [ ] **Step 1: Write the failing tests:** `builds a 1.02 cancel event for v2` asserts `versao="1.02"` and `validateAgainstXsd(xml, 'pedRegEvento_v1.02.xsd', 'nt009v102').errors` equals `[]` for an old-format and a new-format key. `reads a 1.02 NFS-e with emitRepres` asserts `parseNfseXml(fixture)` gives the fixture's access key, number, provider CNPJ and service amount in cents, and no error.
- [ ] **Step 2:** Run `pnpm --filter @notaflow/provider-nacional exec vitest run src/events src/parse`. Expected: FAIL.
- [ ] **Step 3:** Implement: the event version from `sefinApi`; parsers ignore `emitRepres` and accept `versao` `1.00`, `1.01`, `1.02`.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(nacional): send 1.02 cancel events to the Sefin v2 and read 1.02 NFS-e`.

### Task 5: Issuer and provider take the API; fake serves `/v2`

**Files:**
- Modify: `packages/provider-nacional/src/NacionalIssuer.ts:27-66,103-115`, `packages/provider-nacional/src/NacionalProvider.ts`
- Modify: `packages/fake-nacional/src/startFakeNacional.ts:12-17,75-100,278`, `packages/fake-nacional/AGENTS.md`
- Test: `packages/provider-nacional/src/NacionalIssuer.test.ts`, `packages/fake-nacional/src/startFakeNacional.test.ts`

**Interfaces:**
- Consumes: Tasks 2 to 4.
- Produces: `NacionalIssuer` deps `{ client; certificate; environment; sefinApi: SefinApi; appVersion }` (no `nt009V101`, no `nt009From`); it passes `sefinApi` to `buildDpsXml` and `buildCancelEventXml`.
- Produces: `FakeNacional.urls: { sefin: Record<SefinApi, string>; adn: string }` with `sefin.v1 = base + '/SefinNacional'`, `sefin.v2 = base + '/v2'`. Under `/v2` the fake refuses a DPS or event whose root `versao` is not `1.02` with `E1235`; under `/SefinNacional` it refuses `1.02` with `E1235`. Both bases share one `FakeState`, so a DPS lookup on either base finds the DPS.

- [ ] **Step 1: Write the failing tests:** fake: `POST /v2/nfse` with a 1.01 DPS answers E1235; `POST /SefinNacional/nfse` with a 1.02 DPS answers E1235; a 1.02 DPS on `/v2` issues and `GET /SefinNacional/dps/{id}` finds it. Issuer: with the fake and `sefinApi: 'v2'`, `issue` gives `issued` and the stored XML has `versao="1.02"`; `cancel` gives `cancelled`.
- [ ] **Step 2:** Run `pnpm --filter @notaflow/fake-nacional test && pnpm --filter @notaflow/provider-nacional test`. Expected: FAIL.
- [ ] **Step 3:** Implement the deps change and the fake routes (each Sefin route pattern gets both bases; the handler reads the base to check `versao`).
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test`. Expected: PASS. Server tests that build issuers break here; fix their call sites to pass `sefinApi: 'v1'` (Task 8 replaces them).
- [ ] **Step 5:** Commit `feat(nacional): issue and cancel through the chosen Sefin API; fake Sefin serves /v2`. Open PR 1.

---

## PR 2: server

### Task 6: `invoices.sefin_api`

**Files:**
- Modify: `apps/server/src/db/schema.ts:358-414`
- Create: `apps/server/drizzle/0031_invoice_sefin_api.sql` (`pnpm --filter @notaflow/server exec drizzle-kit generate --name invoice_sefin_api`)
- Modify: `apps/server/src/repos/InvoiceRepository.ts:242,391-427,475-486,523-540`
- Test: `apps/server/src/repos/issueRepos.test.ts`

**Interfaces:**
- Consumes: `SefinApi` (Task 2).
- Produces: column `sefinApi: text('sefin_api', { enum: ['v1', 'v2'] })` (nullable, no default, no backfill). `createPending` input gains `sefinApi: SefinApi`. `get`, `issueState` and the cancel read (`:475-486`) return `sefinApi: SefinApi | null`.

- [ ] **Step 1: Write the failing test** `createPending stores sefinApi and issueState returns it`: create with `sefinApi: 'v2'`; assert `issueState(a, id)` matches `{ status: 'pending', sefinApi: 'v2' }` and `get(a, id)?.sefinApi === 'v2'`. Plus: a synced row reads `sefinApi: null`.
- [ ] **Step 2:** Run `pnpm --filter @notaflow/server exec vitest run src/repos/issueRepos.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the column, the generated migration, and the repo fields.
- [ ] **Step 4:** Run the same command, then `pnpm --filter @notaflow/server test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(issue): store the Sefin API of each invoice`.

### Task 7: The flag reader

**Files:**
- Create: `apps/server/src/flags/sefinApiFlags.ts`
- Modify: `apps/server/package.json` (add `posthog-node`), `apps/server/src/config.ts:27,299-301`, `apps/server/.env.example:38-39`, `deploy/.env.example`, `apps/server/src/observability/redact.ts`, `apps/server/src/metrics/metrics.ts`
- Test: `apps/server/src/flags/sefinApiFlags.test.ts`, `apps/server/src/observability/redact.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface SefinApiFlags {
    forAccount(accountId: string, invoice: { obra: boolean }): SefinApi;
    close(): Promise<void>;
  }
  export function posthogSefinApiFlags(
    posthog: { token: string; host: string; featureFlagsKey: string },
    onFallback: () => void,
  ): SefinApiFlags;
  export function fixedSefinApiFlags(api: SefinApi): SefinApiFlags;
  ```
- Produces: `config.posthog` gains `featureFlagsKey: string | null` from `POSTHOG_FEATURE_FLAGS_KEY`. `Metrics.flagFallback(): void` on counter `feature_flag_fallback_total` (the RFC's `notaflow_flag_fallback_total`, renamed to match the unprefixed metric names in `metrics.ts`).

- [ ] **Step 1: Write the failing tests** with a fake PostHog client injected through a factory parameter: (a) flag on for the account and obra false gives `v2`; (b) flag on, obra true, obra flag off gives `v1`; (c) both on and obra true gives `v2`; (d) flags not loaded yet (client returns `undefined`) gives `v1` and calls `onFallback` once; (e) the client throws gives `v1` and calls `onFallback`; (f) every call uses `onlyEvaluateLocally: true`, `sendFeatureFlagEvents: false`, distinct id = account id, `personProperties: { account_id: accountId }`. `redact.test.ts`: a log object with `POSTHOG_FEATURE_FLAGS_KEY` and with a `phs_` key value is redacted.
- [ ] **Step 2:** Run `pnpm --filter @notaflow/server exec vitest run src/flags src/observability`. Expected: FAIL.
- [ ] **Step 3:** Implement with `new PostHog(token, { host, personalApiKey: featureFlagsKey, featureFlagsPollingInterval: 30_000, disableGeoip: true })`, no `capture` calls. With no `featureFlagsKey` the server uses `fixedSefinApiFlags('v1')`.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(flags): read the Sefin API per account from a PostHog flag, v1 on any failure`.

### Task 8: `IssueService` uses the flag on first send and the stored API after

**Files:**
- Modify: `apps/server/src/issue/IssueService.ts:165,196,339,403,466,532`, `apps/server/src/providers/providerFactory.ts`, `apps/server/src/app.ts:100-101,287,377-384`, `apps/server/src/routes/issue.ts:211`, `apps/server/src/metrics/metrics.ts:42-43,74-85,318-324`, `apps/server/test/testApp.ts:120-130`
- Test: `apps/server/src/issue/IssueService.sefinApi.test.ts` (new), `apps/server/src/metrics/metrics.test.ts`

**Interfaces:**
- Consumes: `SefinApiFlags` (Task 7), repo fields (Task 6), `NacionalIssuer` deps (Task 5).
- Produces: `IssuerFactory = (input: { environment: Environment; sefinApi: SefinApi; certificate: CertificateMaterial }) => InvoiceIssuer`. `nacionalIssuerFactory(urls?, timeoutMs?)` (no NT 009 parameters). App deps gain `sefinApiFlags?: SefinApiFlags`.
- Produces: `storedSefinApi(row: { sefinApi: SefinApi | null }, xml: string | null): SefinApi` in `IssueService.ts`: the stored value, else `v2` when the stored XML root has `versao="1.02"`, else `v1`.
- Produces: `Metrics.invoice(result: string, api: SefinApi)` and `Metrics.cancel(result: string, api: SefinApi)`; both counters gain the label `api`. Issue and cancel log lines carry `sefinApi`.

- [ ] **Step 1: Write the failing tests** (fake Sefin, `fixedSefinApiFlags` or a stub):
  - new invoice with the flag at `v2`: the row has `sefin_api = 'v2'` and the fake got the DPS on `/v2`.
  - copy of an obra invoice, flag `v2`, obra flag off: `sefin_api = 'v1'`, DPS on `/SefinNacional`.
  - recovery of an `unknown` row with `sefin_api = 'v2'` while the flag now says `v1`: the lookup goes to `/v2`.
  - cancel of an issued row with `sefin_api = 'v1'` while the flag says `v2`: the event goes to `/SefinNacional` with `versao="1.01"`.
  - cancel of a synced row (`sefin_api` null) whose XML has `versao="1.02"` and a new-format key: the event goes to `/v2` with `versao="1.02"`.
  - `metrics.test.ts`: `invoice('issued','v2')` gives `invoices_issued_total{result="issued",api="v2"} 1`.
- [ ] **Step 2:** Run `pnpm --filter @notaflow/server exec vitest run src/issue src/metrics`. Expected: FAIL.
- [ ] **Step 3:** Implement: on new and copy, read `flags.forAccount(ctx.accountId, { obra })` before `issuerFactory` (obra = the template or the input has `workSite`), pass it to `createPending`. Recovery and cancel use `storedSefinApi`. Remove `config.nt009V101`, `config.nt009From`, and their env checks; `testApp.ts` stops passing them.
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(issue): send each invoice to the Sefin API of its account flag and keep it for retry, recovery and cancel`.

### Task 9: Import by key reads v1, then v2

**Files:**
- Modify: `apps/server/src/providers/providerFactory.ts:14-35`, `apps/server/src/routes/invoices.ts:166-180`, and every other `providerFactory(` caller (sync, emitter routes) to pass `sefinApi: 'v1'`
- Test: `apps/server/src/routes/invoices.import.test.ts` (existing import tests file, or new)

**Interfaces:**
- Produces: `ProviderFactory = (input: { environment: Environment; sefinApi: SefinApi; certificate: CertificateMaterial }) => InvoiceProvider`.

- [ ] **Step 1: Write the failing tests:** the fake has the NFS-e on `/v2` only: import answers 200 and stores it. The fake has it nowhere: 404 `invoice_not_found`. `/SefinNacional/nfse/{key}` answers 500: the route answers the error and never calls `/v2`.
- [ ] **Step 2:** Run `pnpm --filter @notaflow/server exec vitest run src/routes/invoices`. Expected: FAIL.
- [ ] **Step 3:** Implement: `getInvoice` on `v1`; on `null` (404), `getInvoice` on `v2`.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(invoices): import a key from the Sefin v2 when the v1 does not have it`.

### Task 10: Monitoring, C4, and docs

**Files:**
- Modify: `deploy/monitoring/prometheus/rules.yml`, `deploy/monitoring/prometheus/rules.test.yml`, `deploy/monitoring/grafana/dashboards/2-notaflow-modules.json:269,317`, `deploy/monitoring/grafana/dashboards/5-business.json`
- Modify: `docs/ENGINEERING/ARCHITECTURE/diagrams/c4-2-containers.mmd` and `.png`, `c4-3-server-components.mmd` and `.png`
- Modify: `apps/server/AGENTS.md`, `packages/provider-nacional/AGENTS.md`, RFC status line

- [ ] **Step 1: Write the failing rule test** in `rules.test.yml`: `feature_flag_fallback_total` growing for 10 minutes fires `FeatureFlagFallback`; flat does not.
- [ ] **Step 2:** Run the repo's `promtool test rules` command for `deploy/monitoring` (the `monitoring` CI job). Expected: FAIL.
- [ ] **Step 3:** Add the alert; group the two invoice panels `by (result, api)`; add a "Recusas por API" panel to dashboard 5. Add the server-to-PostHog arrow to both C4 diagrams and render the PNGs (`docs/ENGINEERING/ARCHITECTURE/diagrams/README.md`). Document the flags and `POSTHOG_FEATURE_FLAGS_KEY` in `apps/server/AGENTS.md`.
- [ ] **Step 4:** Run the rule test again and `pnpm lint`. Expected: PASS.
- [ ] **Step 5:** Commit `chore(monitoring): split invoice metrics by Sefin API and alert on flag fallback`. Open PR 2.

---

## Rollout (owner and Claude, after PR 2 merges)

- [ ] Before the deploy: create a PostHog feature flags secure API key; add `POSTHOG_FEATURE_FLAGS_KEY` to `/opt/notaflow/.env` (backup `.env.bak-<date>-sefinv2`). Create `nfse-sefin-v2` and `nfse-sefin-v2-obra` at 0%, both with a condition on person property `account_id`.
- [ ] After the deploy: install the monitoring files by hand from `origin/production`; check `feature_flag_fallback_total` stays at 0 for 30 minutes.
- [ ] Keep `NFSE_NT009_FROM` and `NFSE_NT009_V101` in the VPS `.env` until no line of `/opt/notaflow/deploys.log` predates PR 1. The new code ignores them, but an image from before PR 1 without them sends NT 009 to v1 again (the E1235 incident of 2026-12-07). Then remove both and recreate the app.
- [ ] Vapulab on `nfse-sefin-v2`: issue and cancel one real invoice of each kind (domestic CNPJ customer, CPF customer, export in foreign currency, ISS retention, INSS retention). Check `versao="1.02"` and the new key in each stored XML. Any refusal stops the rollout.
- [ ] One obra account on `nfse-sefin-v2-obra`; after its first obra invoice passes, obra flag to 100%.
- [ ] 10% for 2 days, 50% for 2 days, 100% no later than 2026-12-28. Compare refusals by API in Grafana at each step.
- Rollback after the first v2 invoice: set both flags to 0%. Do not roll back the image. If the image must go back anyway, do not reconcile or recover rows with `sefin_api = 'v2'` and status `pending` or `unknown` until the code rolls forward: older code sends them to v1.
