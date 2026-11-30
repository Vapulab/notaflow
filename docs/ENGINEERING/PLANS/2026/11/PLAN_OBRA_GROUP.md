# Plan: the obra group of the DPS

NotaFlow writes the `serv/obra` group of the DPS, so an emitter can issue an invoice for a construction service. Issue [#143](https://github.com/Vapulab/notaflow/issues/143).

## Why

The Sefin rejects a DPS with E0370 when `cTribNac` is 07.02.01, 07.02.02, 07.04.01, 07.05.01, 07.05.02, 07.06.01, 07.06.02, 07.07.01, 07.08.01, 07.17.01, 07.19.01, 14.14.03 or 14.14.04 and the DPS has no `obra` group. A customer hit it on 2026-11-30. Today NotaFlow cannot issue these codes at all.

## Goals

- Nova nota asks for the work data when the code needs it, and writes `<obra>`.
- Copying an invoice that has `<obra>` keeps it.
- The form starts with the work data of the last issued invoice to the same customer.

## Non-goals

- A register of works per emitter or per customer (approach C, B below).
- A work site abroad (`end/endExt`). `readTemplate` keeps refusing it.
- New DANFSe fields. The DANFSe already prints `cObra`; the official layout has no CIB or address of the work.
- Changing the work data on the copy screen. To change it, the user issues a Nova nota.

## Approaches

- **A. The work data lives on the invoice (picked).** The form asks for it, prefilled from the last invoice to the customer; a copy keeps it. Small, and it fits both a monthly service to the same building and a builder with many works.
- B. On the customer record. Good for one work per customer, wrong for a builder with many.
- C. A register of works per emitter. The most complete and the most work, with no real case that asks for it.

## Design

### The type

`@notaflow/core` gets one type, used by `NewInvoiceInput.service` and `DpsInput.service`:

```ts
export type WorkSite = { propertyRegistration?: string } & (
  | { kind: 'cno'; code: string } // cObra: CNO or CEI, 1 to 30 characters
  | { kind: 'cib'; code: string } // cCIB: 8 characters
  | { kind: 'address'; zip: string; street: string; number: string; complement?: string; district: string }
);
```

`propertyRegistration` is `inscImobFisc`.

### The rule

`packages/provider-nacional/src/rules/workSite.ts` exports `WORK_SITE_CODES` and `needsWorkSite(code)`. The browser entry (`./simples`) and the main entry export both, so the form and the server use the same list.

### provider-nacional

- `buildDpsXml` writes `<obra>` after `comExt` (the XSD order: `locPrest`, `cServ`, `comExt`, ..., `obra`) in every layout: `inscImobFisc`, then `cObra`, `cCIB` or `end` (`CEP`, `xLgr`, `nro`, `xCpl`, `xBairro`).
- `readTemplate` reads the group back. `SUPPORTED` gets the new paths, so reading and building stay inverse.
- `buildTemplate` copies `service.workSite` and throws a `RangeError` when `needsWorkSite` and no work site, or a work site and not `needsWorkSite`.

### Server

- `NewInvoiceRequest` and the `POST .../invoices/new` schema get `workSite`. `issueNew` checks it against the effective code (`overrides.code` or the service code) and answers 400 `work_site_required` or `work_site_not_allowed`. Text fields go through `xsdDescription`; the CIB is `[0-9A-Z]{8}`; the CEP is 8 digits.
- `GET /api/accounts/:accountId/customers/:customerId/work-site` returns the work site of the last issued invoice to the customer, or `null`. It reuses `lastIssuedXmlTo` and `readTemplate`, and an XML it cannot read gives `null`, like `iss-retention`.
- The copy preview returns the template's work site, so the copy screen can show it.

### Web

- Nova nota shows a "Dados da obra" block when `needsWorkSite(effectiveCode)`: a choice of "CNO ou CEI", "CIB" or "Endereço da obra", the matching fields, and "Inscrição imobiliária (opcional)". The address uses the CEP lookup the customer form uses.
- When the customer or the code changes and the code needs it, the block starts with the result of `work-site`.
- The review step and the copy screen show the work site as one line.

### Fake Sefin

`fake-nacional` rejects with E0370 when the code needs the group and the DPS has none, with the Sefin text.

## Left to the builder

- The CNO is kept as the user types it, trimmed. The XSD takes any 1 to 30 characters, and we have no Sefin evidence of a mask rule.
- The exact error texts in Portuguese.

---

# Obra Group Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Issue invoices with the E0370 codes by writing, copying and prefilling the `serv/obra` group.

**Architecture:** One `WorkSite` type in core flows through `NewInvoiceInput`, `DpsTemplate` and `DpsInput`; `buildDpsXml` writes it and `readTemplate` reads it back. The server checks it against the effective code; the form asks for it and prefills it from the last invoice.

**Tech Stack:** TypeScript, Vitest, Fastify, React, the XSD checks in `packages/provider-nacional/test/xsd.ts`.

**Spec:** the design above, in this file.

## Global Constraints

- Work in `.claude/worktrees/obra-group`, branch `feat/obra-group`, PR to `production`, body says `Closes #143`.
- No non-null assertions, no AI attribution, one-line comments only, English STE with no em dash.
- The codes: `070201 070202 070401 070501 070502 070601 070602 070701 070801 071701 071901 141403 141404`.
- The `obra` group is the same in every XSD layout; test it against each layout the test file already covers.

## Review Focus

- A user changes the code under "Mais opções" to one outside the list after filling the work data: the form hides the block and sends no `workSite` (Task 5).
- A copy of an invoice with `<obra>` and a new amount and month keeps the same `<obra>` (Tasks 2 and 4).
- The last invoice to the customer has no `<obra>` or an unreadable XML: `work-site` answers `null` and the form starts empty (Task 4).
- A street with `&` or `<`: escaped in the XML and valid against the XSD (Task 2).
- A CIB typed in lower case: the server upper-cases it before the `[0-9A-Z]{8}` check (Task 4).

---

### Task 1: The type and the rule

**Files:**
- Modify: `packages/core/src/ports/InvoiceIssuer.ts` (add `WorkSite`, add `workSite?: WorkSite` to `NewInvoiceInput['service']`), `packages/core/src/index.ts`
- Create: `packages/provider-nacional/src/rules/workSite.ts`, `workSite.test.ts`
- Modify: `packages/provider-nacional/src/index.ts`, `packages/provider-nacional/src/simples.ts` (export both names)

**Interfaces:**
- Produces: `type WorkSite` (spec shape); `WORK_SITE_CODES: ReadonlySet<string>`; `needsWorkSite(nationalTaxCode: string): boolean`.

- [ ] Test `needsWorkSite`: `true` for each of the 13 codes, `false` for `071002`, `010101` and `''`.
- [ ] Run `pnpm vitest run packages/provider-nacional/src/rules/workSite.test.ts`: FAIL.
- [ ] Implement; run again: PASS. `pnpm typecheck`: clean.
- [ ] Commit `feat(core): add the work site type and the E0370 code list`.

### Task 2: Write and read the group

**Files:**
- Modify: `packages/provider-nacional/src/dps/types.ts` (`service.workSite?: WorkSite`), `buildDpsXml.ts` (a `workSite(w)` writer called after `comExt` in `service()`), `template/readTemplate.ts` (`SUPPORTED` gets `serv/obra/inscImobFisc serv/obra/cObra serv/obra/cCIB serv/obra/end/CEP serv/obra/end/xLgr serv/obra/end/nro serv/obra/end/xCpl serv/obra/end/xBairro`; a `workSiteOf(obra)` reader), `template/buildTemplate.ts`
- Test: `buildDpsXml.test.ts`, `template/buildTemplate.test.ts`, and the round-trip tests of `readTemplate`

**Interfaces:**
- Consumes: Task 1.
- Produces: `DpsInput.service.workSite`, read back by `readTemplate` into `DpsTemplate.service.workSite`.

- [ ] Tests in `buildDpsXml.test.ts`, each valid against the XSD of every covered layout:
  - `cno` with `propertyRegistration: '123'` gives `<obra><inscImobFisc>123</inscImobFisc><cObra>CNO-1</cObra></obra>` right before `</serv>`.
  - `cib` gives `<obra><cCIB>AB12CD34</cCIB></obra>`.
  - `address` with `street: 'Rua A & B'` and no complement gives `<obra><end><CEP>86010000</CEP><xLgr>Rua A &amp; B</xLgr><nro>10</nro><xBairro>Centro</xBairro></end></obra>`.
  - No `workSite`: no `<obra>`.
- [ ] Round trip: for each kind, `readTemplate` of an NFS-e that wraps the built DPS returns the same `workSite`. A DPS with `serv/obra/end/endExt` still throws `TemplateUnsupportedError`.
- [ ] `buildTemplate`: code `070201` without `workSite` throws `RangeError('This service needs the work data (obra).')`; code `010101` with one throws `RangeError('Only a construction service takes the work data (obra).')`; `070201` with a `cno` copies it to `template.service.workSite`.
- [ ] Run `pnpm vitest run packages/provider-nacional`: the new tests FAIL. Implement; run: PASS.
- [ ] Commit `feat(nacional): write and read the obra group of the DPS`.

### Task 3: The fake Sefin asks for the group

**Files:**
- Modify: `packages/fake-nacional/src/fakeXml.ts` (`DpsFacts` gets `nationalTaxCode` and `hasWorkSite`), `startFakeNacional.ts` (`issue` rejects before the E0014 check)
- Test: `packages/fake-nacional/src/startFakeNacional.test.ts`

- [ ] Test: a DPS with `cTribNac` `070201` and no `<obra>` gets 400 with `erros: [{ Codigo: 'E0370', Descricao }]`, the Sefin text: "O grupo de informações de obra é obrigatório quando o código de tributação nacional pertencer a um dos subitens 07.02.01, 07.02.02, 07.04.01, 07.05.01, 07.05.02, 07.06.01, 07.06.02, 07.07.01, 07.08.01, 07.17.01, 07.19.01, 14.14.03 e 14.14.04 da lista de serviços." With `<obra>`: 201.
- [ ] Run: FAIL. Implement with `needsWorkSite`. Run: PASS.
- [ ] Commit `test(fake-nacional): reject a construction DPS without the obra group`.

### Task 4: Server

**Files:**
- Modify: `apps/server/src/routes/issue.ts` (`workSite` in `newInvoiceSchema`: object with `kind` enum, `additionalProperties: false`, `maxLength` 30 for `code` and `propertyRegistration`, 255 for `street`, 60 for `number`, `district`, `complement`, `zip` pattern `^\d{8}$`), `apps/server/src/issue/IssueService.ts` (`NewInvoiceRequest.workSite?: WorkSite`; check in `issueNew`; `draft` returns `workSite: template.service.workSite ?? null`), `apps/server/src/routes/customers.ts` (the `work-site` route beside `iss-retention`)
- Test: `apps/server/src/routes/issueNew.test.ts`, `issue.test.ts`, `customers.test.ts`

**Interfaces:**
- Consumes: Tasks 1 to 3.
- Produces: `POST .../invoices/new` body `workSite`; `GET /api/accounts/:accountId/customers/:customerId/work-site` → `WorkSite | null`; `draft()` gets `workSite: WorkSite | null`.

- [ ] Tests:
  - A `070201` service with a `cno`: issued, and the stored XML has `<cObra>`.
  - Same service, no `workSite`: 400 `work_site_required`. A `010101` service with a `workSite`: 400 `work_site_not_allowed`. The effective code is `overrides.nationalTaxCode` when present.
  - `cib: 'ab12cd34'` is stored as `AB12CD34`; `cib: 'AB12'` gives 400 `invalid_work_site`; a text that fails `xsdDescription` gives 400 `invalid_work_site`; the kind's required fields missing gives 400 `invalid_work_site`.
  - Copying an issued invoice with `<obra>` issues a DPS with the same `<obra>`; `draft` returns its `workSite`.
  - `work-site`: the `cno` of the last issued invoice to the customer; `null` when that invoice has no group, when there is no invoice, and when the XML cannot be read; 404 for a customer of another account.
- [ ] Run `pnpm vitest run apps/server`: FAIL. Implement; run: PASS.
- [ ] One line in `docs/ENGINEERING/ARCHITECTURE/INVOICE_LIFECYCLE.md` beside the ISS retention default: the form also starts with the work data of the last invoice.
- [ ] Commit `feat(issue): take the work data of a construction service`.

### Task 5: Web

**Files:**
- Create: `apps/web/src/pages/WorkSiteFields.tsx` (the address part reuses the CEP call of `components/AddressFields.tsx`), `WorkSiteFields.test.tsx`
- Modify: `apps/web/src/api.ts` (`WorkSite` type, `workSite` in the new-invoice body and in the draft), `NewInvoicePage.tsx`, `IssuePage.tsx`, `apps/web/src/format.ts` (`formatWorkSite(w: WorkSite): string`)
- Test: `NewInvoicePage.test.tsx`, `IssuePage.test.tsx`, `format.test.ts`

**Interfaces:**
- Consumes: Task 4 routes; `needsWorkSite` from `@notaflow/provider-nacional/simples`.

- [ ] Tests:
  - `formatWorkSite`: `cno` → `CNO/CEI CNO-1`; `cib` → `CIB AB12CD34`; `address` → `Rua A, 10, Centro, CEP 86010-000`; with `propertyRegistration` it adds `, inscrição imobiliária 123`.
  - Nova nota with a `070201` service shows "Dados da obra" with the choice "CNO ou CEI" / "CIB" / "Endereço da obra" and "Inscrição imobiliária (opcional)"; with `010101` it does not.
  - The block starts with the answer of `work-site` for the chosen customer.
  - Changing the code under "Mais opções" to `071002` hides the block and the request has no `workSite`.
  - Submitting with an empty CNO shows "Informe o CNO ou CEI da obra." and sends nothing.
  - The review step lists `Obra` with `formatWorkSite`; the copy screen shows the same line when `draft.workSite` is not null.
  - The server error `work_site_required` shows "Este serviço exige os dados da obra."
- [ ] Run `pnpm vitest run apps/web`: FAIL. Implement; run: PASS.
- [ ] Commit `feat(web): ask for the work data of a construction service`.

### Task 6: Finish

- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`: all clean.
- [ ] In the browser, against `pnpm dev:server` and `pnpm fake:nacional`: issue `070201` with each kind, no E0370, and the PDF shows `Cod. Obra` for a CNO.
- [ ] Push and open the PR to `production` with `Closes #143`.
