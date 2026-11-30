// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { brasiliaToday, previousMonthEnd } from '../format';
import { installDialogPolyfill } from '../test/dialog';
import { meFor, renderWithMe } from '../test/renderWithMe';
import { type StubCall, stubApi } from '../test/stubApi';
import { NewInvoicePage } from './NewInvoicePage';

const KEY = '11111111-1111-4111-8111-111111111111';

beforeAll(installDialogPolyfill);
beforeEach(() => {
  vi.spyOn(crypto, 'randomUUID')
    .mockReturnValueOnce(KEY)
    .mockReturnValue('22222222-2222-4222-8222-222222222222');
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

const emitter = {
  id: 'em1',
  cnpj: '12345678000195',
  companyName: 'EMPRESA TESTE LTDA',
  environment: 'producao',
  municipality: '4113700',
  dpsSeries: '900',
  autoEmailCustomer: false,
  certificate: null,
};
const fiscal = {
  simplesAnnex: 'III',
  simplesBand: 2,
  simplesPercent: 613,
  simplesRbt12Cents: 18_470_000,
  simplesRbt12At: new Date().toISOString(),
  rates: { domestic: 613, export: 312, iss: 196 },
  issRate: 196,
  ibscbsRegime: 'inside_das',
  ibscbsRegimeFrom: null,
};
const service = {
  id: 's1',
  emitterId: 'em1',
  name: 'Desenvolvimento',
  nationalTaxCode: '010101',
  description: 'Desenvolvimento de software',
  origin: 'manual',
  archived: false,
};
const brazil = {
  id: 'c1',
  emitterId: 'em1',
  documentType: 'CNPJ',
  document: '11222333000181',
  name: 'Cliente Teste Ltda',
  email: null,
  phone: null,
  municipalRegistration: null,
  address: {
    kind: 'domestic',
    municipality: '4113700',
    zip: '86010000',
    street: 'R',
    number: '1',
    district: 'C',
  },
  origin: 'manual',
  archived: false,
};
const abroad = {
  ...brazil,
  id: 'c2',
  documentType: 'NIF',
  document: '00-0000000',
  name: 'Foreign Customer Inc',
  address: {
    kind: 'foreign',
    country: 'US',
    postalCode: '1',
    city: 'X',
    region: 'NY',
    street: 'S',
    number: '1',
    district: 'D',
  },
};
const base = '/api/accounts/acc';
const routes = (overrides: Record<string, unknown> = {}) => ({
  [`${base}/emitters`]: [emitter],
  [`${base}/emitters/em1/fiscal`]: fiscal,
  [`${base}/emitters/em1/services`]: [service],
  [`${base}/customers`]: [brazil, abroad],
  [`${base}/exchange-rate`]: {
    currency: 'USD',
    date: '2026-09-30',
    rate: '5.4321',
    rateE4: 54321,
    source: 'PTAX venda, fechamento',
  },
  ...overrides,
});
const sent = (calls: StubCall[]) =>
  calls.filter((c) => c.url.endsWith('/invoices/new') && c.init?.method === 'POST');

type User = ReturnType<typeof userEvent.setup>;

async function pickCustomer(user: User, name: string) {
  await user.type(await screen.findByRole('combobox', { name: 'Cliente' }), name.slice(0, 4));
  await user.click(await screen.findByRole('option', { name: new RegExp(name) }));
}

async function fillBrazil(user: User) {
  await pickCustomer(user, 'Cliente Teste Ltda');
  await user.selectOptions(screen.getByLabelText('Serviço'), 's1');
  await user.type(screen.getByLabelText('Valor em reais'), '1.234,00');
}

test('the route parses new before an invoice id; the page starts with today rules', async () => {
  stubApi(routes());
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const competence = (await screen.findByLabelText('Competência')) as HTMLInputElement;
  expect(competence.value).toBe(previousMonthEnd(brasiliaToday()));
  expect(competence.max).toBe(brasiliaToday());
  expect(screen.queryByLabelText('Emitente')).toBeNull();
});

test('without a fiscal configuration the owner gets a link and a member is told to ask', async () => {
  stubApi(
    routes({
      [`${base}/emitters/em1/fiscal`]: {
        ...fiscal,
        simplesPercent: null,
        simplesAnnex: null,
        simplesBand: null,
        simplesRbt12Cents: null,
        simplesRbt12At: null,
        rates: null,
      },
    }),
  );
  const owner = renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const link = await screen.findByRole('link', { name: 'Configurar o emitente' });
  expect(link.getAttribute('href')).toBe('/app/acc/emitentes/em1');
  expect(screen.queryByLabelText('Competência')).toBeNull();
  owner.unmount();
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user', 'member'));
  expect(await screen.findByText(/Peça ao dono da conta/)).toBeTruthy();
});

test('a Brazil invoice: the service fills the description, and the computed rate is not sent', async () => {
  const calls = stubApi(
    routes({ [`${base}/invoices/new`]: { id: 'new1', status: 'issued', number: '7' } }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  expect((screen.getByLabelText('Descrição') as HTMLTextAreaElement).value).toBe(
    'Desenvolvimento de software',
  );
  expect(screen.getByText('6,13% (faixa 2)')).toBeTruthy();
  expect(screen.getByText('ISS no DAS (não retido)')).toBeTruthy();
  expect(screen.queryByLabelText('Moeda')).toBeNull();
  expect(calls.some((c) => c.url.includes('/customers?emitterId=em1&q=Clie'))).toBe(true);
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  const review = screen.getByRole('table');
  expect(within(review).getByText('Cliente Teste Ltda')).toBeTruthy();
  expect(within(review).getByText('6,13% (faixa 2)')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await waitFor(() =>
    expect(window.location.pathname + window.location.search).toBe('/app/acc/notas/new1'),
  );
  const [post] = sent(calls);
  expect(new Headers(post?.init?.headers).get('idempotency-key')).toBe(KEY);
  expect(JSON.parse(String(post?.init?.body))).toEqual({
    emitterId: 'em1',
    customerId: 'c1',
    serviceId: 's1',
    competence: previousMonthEnd(brasiliaToday()),
    serviceCents: 123400,
    description: 'Desenvolvimento de software',
  });
});

test('a revenue informed before this month asks to be updated', async () => {
  stubApi(
    routes({
      [`${base}/emitters/em1/fiscal`]: { ...fiscal, simplesRbt12At: '2020-01-15T12:00:00Z' },
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  expect(await screen.findByText(/Atualize a receita dos últimos 12 meses/)).toBeTruthy();
});

test('a customer abroad: currency, foreign amount, and reais from the PTAX of the competence', async () => {
  const calls = stubApi(routes({ [`${base}/invoices/new`]: { id: 'new1', status: 'issued' } }));
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await pickCustomer(user, 'Foreign Customer Inc');
  await user.selectOptions(screen.getByLabelText('Serviço'), 's1');
  expect(screen.getByText('Exportação: sem ISS')).toBeTruthy();
  // An export leaves out ISS, PIS, and COFINS from the Simples rate.
  expect(screen.getByText('3,12% (faixa 2, exportação sem ISS, PIS e COFINS)')).toBeTruthy();
  expect((screen.getByLabelText('Moeda') as HTMLSelectElement).value).toBe('220');
  await user.type(screen.getByLabelText('Valor em USD'), '1.234,00');
  const brl = screen.getByLabelText('Valor em reais') as HTMLInputElement;
  expect(brl.readOnly).toBe(true);
  await waitFor(() => expect(brl.value).toBe('6.703,21'));
  expect(screen.getByText(/PTAX venda de 30\/09\/2026: 5,4321/)).toBeTruthy();
  const competence = previousMonthEnd(brasiliaToday());
  expect(calls.some((c) => c.url.endsWith(`/exchange-rate?currency=220&date=${competence}`))).toBe(
    true,
  );
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await waitFor(() => expect(sent(calls)).toHaveLength(1));
  expect(JSON.parse(String(sent(calls)[0]?.init?.body))).toMatchObject({
    customerId: 'c2',
    serviceCents: 670321,
    foreignCurrency: '220',
    foreignAmountCents: 123400,
  });
});

test('without the rate a customer abroad cannot be reviewed', async () => {
  stubApi(routes({ [`${base}/exchange-rate`]: { error: 'ptax_unavailable' } }));
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await pickCustomer(user, 'Foreign Customer Inc');
  await user.selectOptions(screen.getByLabelText('Serviço'), 's1');
  await user.type(screen.getByLabelText('Valor em USD'), '100,00');
  expect(await screen.findByText(/cotação PTAX da competência/)).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Revisar' }) as HTMLButtonElement).disabled).toBe(
    true,
  );
});

test('+ Novo cliente opens the customer form for this emitter', async () => {
  stubApi(routes());
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: '+ Novo cliente' }));
  const dialog = screen.getByRole('dialog', { name: 'Novo cliente' });
  expect(within(dialog).getByRole('radio', { name: 'Cliente no Brasil' })).toBeTruthy();
  expect(within(dialog).queryByLabelText('Emitente')).toBeNull();
});

test('a customer from the link starts selected', async () => {
  stubApi(routes({ [`${base}/customers/c1`]: brazil }));
  renderWithMe(<NewInvoicePage accountId="acc" customerId="c1" />, meFor('user'));
  expect(await screen.findByDisplayValue('Cliente Teste Ltda (11222333000181)')).toBeTruthy();
});

test('a Sefin refusal shows its codes and lets the user go back', async () => {
  stubApi(
    routes({
      [`${base}/invoices/new`]: {
        id: 'new1',
        status: 'rejected',
        errors: [{ code: 'E0625', message: 'Alíquota não permitida' }],
      },
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  expect(await screen.findByText(/E0625: Alíquota não permitida/)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Voltar e editar' }));
  expect(screen.getByLabelText('Competência')).toBeTruthy();
});

test('an unclear answer locks the review; a reload keeps the key and the values', async () => {
  const calls = stubApi(routes({ [`${base}/invoices/new`]: { error: 'http_524' } }));
  const first = renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  expect(await screen.findByText(/pode ter sido emitida/i)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Voltar e editar' })).toBeNull();
  first.unmount();
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  expect(await screen.findByText('Cliente Teste Ltda')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  await waitFor(() => expect(sent(calls)).toHaveLength(2));
  expect(sent(calls).map((c) => new Headers(c.init?.headers).get('idempotency-key'))).toEqual([
    KEY,
    KEY,
  ]);
});

test('a platform admin sees the environment on the confirm button', async () => {
  stubApi(routes());
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('admin'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  expect(screen.getByRole('button', { name: 'Emitir em PRODUÇÃO' })).toBeTruthy();
});

async function openMore(user: User) {
  await user.click(screen.getByRole('button', { name: 'Mais opções' }));
}

test('Mais opções: a CNPJ customer may retain the ISS, at the ISS share of the band', async () => {
  const calls = stubApi(routes({ [`${base}/invoices/new`]: { id: 'new1', status: 'issued' } }));
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await openMore(user);
  await user.click(screen.getByLabelText('ISS retido pelo cliente'));
  expect((screen.getByLabelText('Alíquota de ISS (%)') as HTMLInputElement).value).toBe('1,96');
  expect(screen.getByText('Parcela do ISS na faixa 2 do Simples Nacional.')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  expect(
    within(screen.getByRole('table')).getByText('ISS retido pelo cliente: 1,96%'),
  ).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await waitFor(() => expect(sent(calls)).toHaveLength(1));
  // The server applies the band's rate itself; only a changed rate goes in the body.
  const body = JSON.parse(String(sent(calls)[0]?.init?.body)) as Record<string, unknown>;
  expect(body.issRetained).toBe(true);
  expect(body).not.toHaveProperty('issRate');
});

test('Mais opções: a CNPJ customer may retain the INSS, 11% of the service by default', async () => {
  const calls = stubApi(routes({ [`${base}/invoices/new`]: { id: 'new1', status: 'issued' } }));
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await openMore(user);
  await user.click(screen.getByLabelText('INSS retido pelo cliente'));
  expect((screen.getByLabelText('INSS retido (R$)') as HTMLInputElement).value).toBe('135,74');
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  expect(
    within(screen.getByRole('table')).getByText('INSS retido pelo cliente: R$ 135,74'),
  ).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await waitFor(() => expect(sent(calls)).toHaveLength(1));
  const body = JSON.parse(String(sent(calls)[0]?.init?.body)) as Record<string, unknown>;
  expect(body.inssRetainedCents).toBe(13574);
});

test('Mais opções: a retained INSS at or above the service amount blocks the review', async () => {
  stubApi(routes());
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await openMore(user);
  await user.click(screen.getByLabelText('INSS retido pelo cliente'));
  const amount = screen.getByLabelText('INSS retido (R$)');
  await user.clear(amount);
  await user.type(amount, '1.234,00');
  expect((screen.getByRole('button', { name: 'Revisar' }) as HTMLButtonElement).disabled).toBe(
    true,
  );
});

test('Mais opções: the works subitems accept a rate below 2%', async () => {
  stubApi(
    routes({
      [`${base}/emitters/em1/services`]: [{ ...service, nationalTaxCode: '070202' }],
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await openMore(user);
  await user.click(screen.getByLabelText('ISS retido pelo cliente'));
  // A typed rate, other than the band's, follows the minimum of the service.
  const rate = screen.getByLabelText('Alíquota de ISS (%)');
  await user.clear(rate);
  await user.type(rate, '150');
  expect(screen.getByText('Mínimo para este serviço: acima de zero.')).toBeTruthy();
});

test('Mais opções: a customer abroad has no retention option', async () => {
  stubApi(routes());
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await pickCustomer(user, 'Foreign Customer Inc');
  await user.selectOptions(screen.getByLabelText('Serviço'), 's1');
  await openMore(user);
  expect(screen.queryByLabelText('ISS retido pelo cliente')).toBeNull();
  expect(screen.getByLabelText('Modo de prestação')).toBeTruthy();
});

test('Mais opções: another Simples percent and changed service codes go as overrides', async () => {
  const calls = stubApi(
    routes({
      [`${base}/invoices/new`]: { id: 'new1', status: 'issued' },
      [`${base}/service-codes`]: [
        { code: '010701', description: 'Suporte técnico em informática.' },
      ],
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await openMore(user);
  await user.type(screen.getByLabelText('Outro percentual do Simples (%)'), '7,50');
  await user.type(screen.getByRole('combobox', { name: 'Código nacional' }), 'suporte');
  await user.click(
    await screen.findByRole('option', { name: '01.07.01 – Suporte técnico em informática.' }),
  );
  await user.type(screen.getByLabelText('NBS'), '115022000');
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  const table = within(screen.getByRole('table'));
  expect(table.getByText('Código nacional: 01.07.01')).toBeTruthy();
  expect(table.getByText('Percentual do Simples: 7,50%')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await waitFor(() => expect(sent(calls)).toHaveLength(1));
  const body = JSON.parse(String(sent(calls)[0]?.init?.body)) as Record<string, unknown>;
  expect(body.simplesPercent).toBe(750);
  expect(body.overrides).toEqual({ nationalTaxCode: '010701', nbsCode: '115022000' });
});

test('Mais opções: a code typed with dots goes as digits', async () => {
  const calls = stubApi(routes({ [`${base}/invoices/new`]: { id: 'new1', status: 'issued' } }));
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await openMore(user);
  await user.type(screen.getByLabelText('NBS'), '1.0107.30.00');
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  expect(within(screen.getByRole('table')).getByText('NBS: 101073000')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await waitFor(() => expect(sent(calls)).toHaveLength(1));
  const body = JSON.parse(String(sent(calls)[0]?.init?.body)) as Record<string, unknown>;
  expect(body.overrides).toEqual({ nbsCode: '101073000' });
});

test('a field the server refuses is named', async () => {
  stubApi(
    routes({
      [`${base}/invoices/new`]: {
        error: 'bad_request',
        detail: 'body/overrides/nbsCode must match pattern "^[0-9]{9}$"',
      },
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  expect(await screen.findByText(/O campo NBS está num formato inválido\./)).toBeTruthy();
});

test('a rate under the minimum of the service shows the minimum', async () => {
  stubApi(routes({ [`${base}/invoices/new`]: { error: 'invalid_iss_rate', minimum: '2.00' } }));
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await openMore(user);
  await user.click(screen.getByLabelText('ISS retido pelo cliente'));
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  expect(await screen.findByText(/A alíquota mínima deste serviço é 2,00%\./)).toBeTruthy();
});

test('Mais opções shows the IBS/CBS codes of the item, prefilled, for a Brazil customer', async () => {
  const calls = stubApi(routes({ [`${base}/invoices/new`]: { id: 'new1', status: 'issued' } }));
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await openMore(user);
  const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
  expect(value('Indicador de operação (IBS/CBS)')).toBe('100301');
  expect(value('CST do IBS/CBS')).toBe('000');
  expect(value('Classificação tributária (IBS/CBS)')).toBe('000001');
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await waitFor(() => expect(sent(calls)).toHaveLength(1));
  // The defaults stay dynamic: nothing goes in the body.
  const body = JSON.parse(String(sent(calls)[0]?.init?.body)) as Record<string, unknown>;
  expect(body).not.toHaveProperty('overrides');
});

test('Mais opções: a typed IBS/CBS code goes as an override', async () => {
  const calls = stubApi(routes({ [`${base}/invoices/new`]: { id: 'new1', status: 'issued' } }));
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await openMore(user);
  const classCode = screen.getByLabelText('Classificação tributária (IBS/CBS)');
  await user.clear(classCode);
  await user.type(classCode, '200003');
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  expect(
    within(screen.getByRole('table')).getByText('IBS/CBS: 100301, CST 000, 200003'),
  ).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await waitFor(() => expect(sent(calls)).toHaveLength(1));
  const body = JSON.parse(String(sent(calls)[0]?.init?.body)) as Record<string, unknown>;
  expect(body.overrides).toEqual({
    ibsCbs: { operationCode: '100301', cst: '000', classCode: '200003' },
  });
});

test('Mais opções: the IBS/CBS defaults follow another national code', async () => {
  const calls = stubApi(
    routes({
      [`${base}/invoices/new`]: { id: 'new1', status: 'issued' },
      [`${base}/service-codes`]: [
        { code: '010701', description: 'Suporte técnico em informática.' },
      ],
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await openMore(user);
  await user.type(screen.getByRole('combobox', { name: 'Código nacional' }), 'suporte');
  await user.click(
    await screen.findByRole('option', { name: '01.07.01 – Suporte técnico em informática.' }),
  );
  expect((screen.getByLabelText('Indicador de operação (IBS/CBS)') as HTMLInputElement).value).toBe(
    '050101',
  );
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await waitFor(() => expect(sent(calls)).toHaveLength(1));
  const body = JSON.parse(String(sent(calls)[0]?.init?.body)) as Record<string, unknown>;
  expect(body.overrides).toEqual({ nationalTaxCode: '010701' });
});

test('Mais opções: edited codes that still equal the old defaults follow a new code; others stay', async () => {
  const calls = stubApi(
    routes({
      [`${base}/invoices/new`]: { id: 'new1', status: 'issued' },
      [`${base}/service-codes`]: [
        { code: '010701', description: 'Suporte técnico em informática.' },
      ],
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await openMore(user);
  const operation = screen.getByLabelText('Indicador de operação (IBS/CBS)');
  await user.clear(operation);
  await user.type(operation, '100301');
  await user.type(screen.getByRole('combobox', { name: 'Código nacional' }), 'suporte');
  await user.click(
    await screen.findByRole('option', { name: '01.07.01 – Suporte técnico em informática.' }),
  );
  expect((operation as HTMLInputElement).value).toBe('050101');
  await user.clear(operation);
  await user.type(operation, '100302');
  await user.click(screen.getByRole('combobox', { name: 'Código nacional' }));
  await user.click(
    await screen.findByRole('option', { name: '01.07.01 – Suporte técnico em informática.' }),
  );
  expect((operation as HTMLInputElement).value).toBe('100302');
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await waitFor(() => expect(sent(calls)).toHaveLength(1));
});

test('Mais opções: a Brazil invoice with a half-cleared IBS/CBS group blocks the review', async () => {
  stubApi(routes());
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await openMore(user);
  await user.clear(screen.getByLabelText('CST do IBS/CBS'));
  expect(screen.getByText(/Revise Mais opções/)).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Revisar' }) as HTMLButtonElement).disabled).toBe(
    true,
  );
});

test('the result screen has one page header', async () => {
  stubApi(
    routes({
      [`${base}/invoices/new`]: {
        id: 'new1',
        status: 'rejected',
        errors: [{ code: 'E1', message: 'x' }],
      },
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await screen.findByText(/E1: x/);
  expect(screen.getAllByRole('banner')).toHaveLength(1);
});

test('a pending send can be discarded after a warning, and the form starts fresh', async () => {
  stubApi(routes({ [`${base}/invoices/new`]: { error: 'http_524' } }));
  const first = renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await screen.findByText(/pode ter sido emitida/i);
  first.unmount();
  renderWithMe(<NewInvoicePage accountId="acc" customerId="c2" />, meFor('user'));
  expect(await screen.findByText(/O cliente do link foi ignorado/)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Descartar envio pendente' }));
  const dialog = screen.getByRole('dialog', { name: 'Descartar envio pendente' });
  expect(within(dialog).getByRole('link', { name: 'Ver as notas' }).getAttribute('href')).toBe(
    '/app/acc/notas',
  );
  await user.click(within(dialog).getByRole('button', { name: 'Descartar' }));
  expect(await screen.findByLabelText('Competência')).toBeTruthy();
  expect(sessionStorage.length).toBe(0);
});

test('the review shows the typed Simples percent in place of the band', async () => {
  stubApi(routes());
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await openMore(user);
  await user.type(screen.getByLabelText('Outro percentual do Simples (%)'), '7,50');
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  expect(within(screen.getByRole('table')).getByText('Percentual informado: 7,50%')).toBeTruthy();
  expect(within(screen.getByRole('table')).queryByText('6,13% (faixa 2)')).toBeNull();
});

test('an incomplete IBS/CBS group blocks the review with a hint', async () => {
  stubApi(routes());
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await pickCustomer(user, 'Foreign Customer Inc');
  await user.selectOptions(screen.getByLabelText('Serviço'), 's1');
  await user.type(screen.getByLabelText('Valor em USD'), '100,00');
  await screen.findByText(/PTAX venda de/);
  await openMore(user);
  await user.type(screen.getByLabelText('CST do IBS/CBS'), '410');
  expect(screen.getByText(/Revise Mais opções/)).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Revisar' }) as HTMLButtonElement).disabled).toBe(
    true,
  );
});

test('a services error shows its text instead of a spinner', async () => {
  stubApi(routes({ [`${base}/emitters/em1/services`]: { error: 'not_found' } }));
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  expect(await screen.findByText('Não encontrado.')).toBeTruthy();
});

test('a retained ISS rate above 5% blocks the review with a hint', async () => {
  stubApi(routes());
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await openMore(user);
  await user.click(screen.getByLabelText('ISS retido pelo cliente'));
  const rate = screen.getByLabelText('Alíquota de ISS (%)');
  await user.clear(rate);
  await user.type(rate, '6,00');
  expect(screen.getByText(/Revise Mais opções/)).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Revisar' }) as HTMLButtonElement).disabled).toBe(
    true,
  );
});

test('the customer field lists the emitter customers before anything is typed', async () => {
  const calls = stubApi(routes());
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await user.click(await screen.findByRole('combobox', { name: 'Cliente' }));
  expect(await screen.findByRole('option', { name: /Cliente Teste Ltda/ })).toBeTruthy();
  expect(screen.getByRole('option', { name: /Foreign Customer Inc/ })).toBeTruthy();
  expect(calls.some((c) => c.url === `${base}/customers?emitterId=em1`)).toBe(true);
});

test('Mais opções: a code suggested by the CNAEs can be chosen before any typing', async () => {
  const calls = stubApi(
    routes({
      [`${base}/invoices/new`]: { id: 'new1', status: 'issued' },
      [`${base}/emitters/em1/service-codes/suggested`]: {
        cnaes: ['6201501'],
        codes: [{ code: '010201', description: 'Programação.' }],
      },
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await openMore(user);
  await user.click(screen.getByRole('combobox', { name: 'Código nacional' }));
  await user.click(
    await screen.findByRole('option', {
      name: '01.02.01 – Programação.',
    }),
  );
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await waitFor(() => expect(sent(calls)).toHaveLength(1));
  const body = JSON.parse(String(sent(calls)[0]?.init?.body)) as Record<string, unknown>;
  expect(body.overrides).toEqual({ nationalTaxCode: '010201' });
});

function withSuggestion() {
  const services = [service];
  const created = { ...service, id: 's2', name: 'Programação', nationalTaxCode: '010201' };
  return routes({
    [`${base}/emitters/em1/services`]: (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        services.push(created);
        return created;
      }
      return services;
    },
    [`${base}/emitters/em1/service-codes/suggested`]: {
      cnaes: ['6201501'],
      codes: [{ code: '010201', description: 'Programação.' }],
    },
  });
}

test('Serviço: the owner registers a code suggested by the CNAEs, and it goes into the invoice', async () => {
  const calls = stubApi(withSuggestion());
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await user.selectOptions(
    await screen.findByLabelText('Serviço'),
    screen.getByRole('option', { name: 'Cadastrar: 01.02.01 – Programação.' }),
  );
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('combobox', { name: 'Código nacional' })).toHaveProperty(
    'value',
    '01.02.01 – Programação.',
  );
  await user.type(within(dialog).getByLabelText('Nome'), 'Programação');
  await user.click(within(dialog).getByRole('button', { name: 'Salvar serviço' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() => expect(screen.getByLabelText('Serviço')).toHaveProperty('value', 's2'));
  const post = calls.find((c) => c.init?.method === 'POST');
  expect(JSON.parse(String(post?.init?.body))).toMatchObject({
    name: 'Programação',
    nationalTaxCode: '010201',
    description: 'Programação.',
  });
});

test('Serviço: a member, who cannot register services, sees no suggestions there', async () => {
  stubApi(withSuggestion());
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user', 'member'));
  await screen.findByLabelText('Serviço');
  expect(screen.queryByRole('option', { name: /^Cadastrar:/ })).toBeNull();
});

test('the amounts fill like a cash register, with the currency inside the field', async () => {
  stubApi(routes());
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('Valor em reais'), '123456');
  expect(screen.getByLabelText('Valor em reais')).toHaveProperty('value', '1.234,56');
  expect(screen.getByText('R$')).toBeTruthy();
  await pickCustomer(user, 'Foreign Customer Inc');
  await user.type(screen.getByLabelText('Valor em USD'), '100000');
  expect(screen.getByLabelText('Valor em USD')).toHaveProperty('value', '1.000,00');
  expect(screen.getByText('US$')).toBeTruthy();
});

test('Mais opções: export codes typed are dropped when a Brazil customer is picked', async () => {
  const calls = stubApi(routes({ [`${base}/invoices/new`]: { id: 'new1', status: 'issued' } }));
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await pickCustomer(user, 'Foreign Customer Inc');
  await user.selectOptions(screen.getByLabelText('Serviço'), 's1');
  await openMore(user);
  await user.type(screen.getByLabelText('CST do IBS/CBS'), '300');
  await pickCustomer(user, 'Cliente Teste Ltda');
  const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
  expect(value('Indicador de operação (IBS/CBS)')).toBe('100301');
  expect(value('CST do IBS/CBS')).toBe('000');
  expect(value('Classificação tributária (IBS/CBS)')).toBe('000001');
  await user.type(screen.getByLabelText('Valor em reais'), '1.234,00');
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await waitFor(() => expect(sent(calls)).toHaveLength(1));
  const body = JSON.parse(String(sent(calls)[0]?.init?.body)) as Record<string, unknown>;
  expect(body).not.toHaveProperty('overrides');
});

test('Mais opções: Brazil codes typed are dropped when a customer abroad is picked', async () => {
  stubApi(routes());
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await openMore(user);
  const classCode = screen.getByLabelText('Classificação tributária (IBS/CBS)');
  await user.clear(classCode);
  await user.type(classCode, '200003');
  await pickCustomer(user, 'Foreign Customer Inc');
  const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
  expect(value('Indicador de operação (IBS/CBS)')).toBe('');
  expect(value('CST do IBS/CBS')).toBe('');
  expect(value('Classificação tributária (IBS/CBS)')).toBe('');
});

test('a customer whose last invoice had the ISS retained starts retained at that rate', async () => {
  const calls = stubApi(
    routes({
      [`${base}/customers/c1/iss-retention`]: { retained: true, issRate: 200 },
      [`${base}/invoices/new`]: { id: 'new1', status: 'issued' },
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  expect(
    await screen.findByText(/A última nota para este cliente teve ISS retido \(2,00%\)/),
  ).toBeTruthy();
  expect((screen.getByLabelText('ISS retido pelo cliente') as HTMLInputElement).checked).toBe(true);
  expect((screen.getByLabelText('Alíquota de ISS (%)') as HTMLInputElement).value).toBe('2,00');
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  expect(within(screen.getByRole('table')).getByText('Retido pelo cliente')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await waitFor(() => expect(sent(calls)).toHaveLength(1));
  const body = JSON.parse(String(sent(calls)[0]?.init?.body)) as Record<string, unknown>;
  expect(body).toMatchObject({ issRetained: true, issRate: 200 });
});

test('unchecking the retention from the history warns, and the invoice goes without it', async () => {
  const calls = stubApi(
    routes({
      [`${base}/customers/c1/iss-retention`]: { retained: true, issRate: 200 },
      [`${base}/invoices/new`]: { id: 'new1', status: 'issued' },
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await user.click(await screen.findByLabelText('ISS retido pelo cliente'));
  expect(
    screen.getByText('A última nota para este cliente teve ISS retido, e esta vai sem retenção.'),
  ).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await waitFor(() => expect(sent(calls)).toHaveLength(1));
  const body = JSON.parse(String(sent(calls)[0]?.init?.body)) as Record<string, unknown>;
  expect(body).not.toHaveProperty('issRetained');
});

test('a customer without a retained history starts as before, and another customer drops the retention', async () => {
  stubApi(
    routes({
      [`${base}/customers`]: [
        brazil,
        { ...brazil, id: 'c3', document: '44555666000177', name: 'Outro Cliente Ltda' },
      ],
      [`${base}/customers/c1/iss-retention`]: { retained: true, issRate: 200 },
      [`${base}/customers/c3/iss-retention`]: { retained: false },
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  expect(await screen.findByLabelText('ISS retido pelo cliente')).toBeTruthy();
  await user.clear(screen.getByRole('combobox', { name: 'Cliente' }));
  await pickCustomer(user, 'Outro Cliente Ltda');
  await waitFor(() =>
    expect((screen.getByLabelText('ISS retido pelo cliente') as HTMLInputElement).checked).toBe(
      false,
    ),
  );
  expect(screen.queryByText(/A última nota para este cliente/)).toBeNull();
  expect(screen.getByText('ISS no DAS (não retido)')).toBeTruthy();
});

const construction = { ...service, nationalTaxCode: '070201', description: 'Reforma' };

test('a construction service asks for the obra, blocks the review without it, and sends it', async () => {
  const calls = stubApi(
    routes({
      [`${base}/emitters/em1/services`]: [construction],
      [`${base}/customers/c1/work-site`]: null,
      [`${base}/invoices/new`]: { id: 'new1', status: 'issued' },
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  expect(await screen.findByText('Dados da obra')).toBeTruthy();
  expect(screen.getByLabelText('CIB')).toBeTruthy();
  expect(screen.getByLabelText('Endereço da obra')).toBeTruthy();
  expect(screen.getByText('Informe o CNO ou CEI da obra.')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Revisar' }) as HTMLButtonElement).disabled).toBe(
    true,
  );
  await user.type(screen.getByLabelText('CNO ou CEI da obra'), '51.234.56789/01');
  await user.type(screen.getByLabelText('Inscrição imobiliária (opcional)'), '123');
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  expect(
    within(screen.getByRole('table')).getByText(
      'CNO/CEI 51.234.56789/01, inscrição imobiliária 123',
    ),
  ).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await waitFor(() => expect(sent(calls)).toHaveLength(1));
  const body = JSON.parse(String(sent(calls)[0]?.init?.body)) as Record<string, unknown>;
  expect(body.workSite).toEqual({
    kind: 'cno',
    code: '51.234.56789/01',
    propertyRegistration: '123',
  });
});

test('a service outside the list has no obra block', async () => {
  stubApi(routes());
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  expect(screen.queryByText('Dados da obra')).toBeNull();
});

test('the obra starts with the one of the last invoice to the customer', async () => {
  stubApi(
    routes({
      [`${base}/emitters/em1/services`]: [construction],
      [`${base}/customers/c1/work-site`]: {
        kind: 'address',
        zip: '86010000',
        street: 'Rua A',
        number: '10',
        district: 'Centro',
      },
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await waitFor(() =>
    expect((screen.getByLabelText('Endereço da obra') as HTMLInputElement).checked).toBe(true),
  );
  expect((screen.getByLabelText('Logradouro da obra') as HTMLInputElement).value).toBe('Rua A');
  expect((screen.getByLabelText('CEP da obra') as HTMLInputElement).value).toBe('86010-000');
});

test('a code changed under Mais opções to one outside the list drops the obra', async () => {
  const calls = stubApi(
    routes({
      [`${base}/emitters/em1/services`]: [construction],
      [`${base}/customers/c1/work-site`]: { kind: 'cno', code: 'CNO-1' },
      [`${base}/invoices/new`]: { id: 'new1', status: 'issued' },
      [`${base}/service-codes`]: [
        { code: '071002', description: 'Limpeza, manutenção e conservação de imóveis.' },
      ],
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await waitFor(() =>
    expect((screen.getByLabelText('CNO ou CEI da obra') as HTMLInputElement).value).toBe('CNO-1'),
  );
  await openMore(user);
  await user.type(screen.getByRole('combobox', { name: 'Código nacional' }), 'limpeza');
  await user.click(await screen.findByRole('option', { name: /07\.10\.02/ }));
  expect(screen.queryByText('Dados da obra')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  await waitFor(() => expect(sent(calls)).toHaveLength(1));
  const body = JSON.parse(String(sent(calls)[0]?.init?.body)) as Record<string, unknown>;
  expect(body).not.toHaveProperty('workSite');
});

test('the server asking for the obra shows the reason', async () => {
  stubApi(
    routes({
      [`${base}/emitters/em1/services`]: [construction],
      [`${base}/customers/c1/work-site`]: { kind: 'cib', code: 'AB12CD34' },
      [`${base}/invoices/new`]: { error: 'work_site_required' },
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await waitFor(() =>
    expect((screen.getByLabelText('CIB') as HTMLInputElement).checked).toBe(true),
  );
  await user.click(screen.getByRole('button', { name: 'Revisar' }));
  await user.click(screen.getByRole('button', { name: 'Emitir nota' }));
  expect(await screen.findByText('Este serviço exige os dados da obra.')).toBeTruthy();
});

test('the obra of one customer does not carry to a customer without one', async () => {
  const calls = stubApi(
    routes({
      [`${base}/customers`]: [
        brazil,
        { ...brazil, id: 'c3', document: '44555666000177', name: 'Outro Cliente Ltda' },
      ],
      [`${base}/emitters/em1/services`]: [construction],
      [`${base}/customers/c1/work-site`]: { kind: 'cno', code: 'CNO-1' },
      [`${base}/customers/c3/work-site`]: null,
      [`${base}/invoices/new`]: { id: 'new1', status: 'issued' },
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await fillBrazil(user);
  await waitFor(() =>
    expect((screen.getByLabelText('CNO ou CEI da obra') as HTMLInputElement).value).toBe('CNO-1'),
  );
  await user.clear(screen.getByRole('combobox', { name: 'Cliente' }));
  await pickCustomer(user, 'Outro Cliente Ltda');
  await waitFor(() =>
    expect((screen.getByLabelText('CNO ou CEI da obra') as HTMLInputElement).value).toBe(''),
  );
  expect(calls.some((c) => c.url.endsWith('/customers/c3/work-site'))).toBe(true);
});

test('typed obra data is not replaced by the history of a customer picked after', async () => {
  stubApi(
    routes({
      [`${base}/emitters/em1/services`]: [construction],
      [`${base}/customers/c1/work-site`]: { kind: 'cno', code: 'CNO-1' },
    }),
  );
  renderWithMe(<NewInvoicePage accountId="acc" />, meFor('user'));
  const user = userEvent.setup();
  await user.selectOptions(await screen.findByLabelText('Serviço'), 's1');
  await user.type(screen.getByLabelText('CNO ou CEI da obra'), 'TYPED-9');
  await pickCustomer(user, 'Cliente Teste Ltda');
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect((screen.getByLabelText('CNO ou CEI da obra') as HTMLInputElement).value).toBe('TYPED-9');
});
