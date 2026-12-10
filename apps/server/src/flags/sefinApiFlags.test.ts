import { expect, test, vi } from 'vitest';
import { fixedSefinApiFlags, posthogSefinApiFlags, type FlagClient } from './sefinApiFlags';

type Values = Record<string, boolean | string | undefined>;

function setup(values: Values, failWith?: Error, ready = true) {
  const getFeatureFlag = vi.fn((key: string) => {
    if (failWith) return Promise.reject(failWith);
    return Promise.resolve(values[key]);
  });
  const client: FlagClient = {
    getFeatureFlag,
    isLocalEvaluationReady: () => ready,
    on: vi.fn(),
    shutdown: vi.fn(() => Promise.resolve()),
  };
  const create = vi.fn(() => client);
  const onFallback = vi.fn();
  const flags = posthogSefinApiFlags(
    { token: 'phc_test', host: 'https://us.i.posthog.com', featureFlagsKey: 'phs_secret' },
    onFallback,
    create,
  );
  return { flags, getFeatureFlag, create, onFallback, client };
}

test('a flag on for the account gives v2 for an invoice that is not an obra', async () => {
  const { flags, onFallback } = setup({ 'nfse-sefin-v2': true });
  await expect(flags.forAccount('acc-1', { obra: false })).resolves.toBe('v2');
  expect(onFallback).not.toHaveBeenCalled();
});

test('a non-obra invoice reads only the main flag, once', async () => {
  const { flags, getFeatureFlag } = setup({ 'nfse-sefin-v2': true, 'nfse-sefin-v2-obra': true });
  await flags.forAccount('acc-1', { obra: false });
  expect(getFeatureFlag).toHaveBeenCalledTimes(1);
  expect(getFeatureFlag.mock.calls[0]?.[0]).toBe('nfse-sefin-v2');
});

test('rules not ready give v1 and one fallback without calling the SDK', async () => {
  const { flags, getFeatureFlag, onFallback } = setup({ 'nfse-sefin-v2': true }, undefined, false);
  await expect(flags.forAccount('acc-1', { obra: true })).resolves.toBe('v1');
  expect(getFeatureFlag).not.toHaveBeenCalled();
  expect(onFallback).toHaveBeenCalledTimes(1);
});

test('a poll error reports only its HTTP status', () => {
  const { client } = setup({});
  const onPollError = vi.fn();
  posthogSefinApiFlags(
    { token: 'phc_test', host: 'https://us.i.posthog.com', featureFlagsKey: 'phs_secret' },
    vi.fn(),
    () => client,
    onPollError,
  );
  const listener = (client.on as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[1] as (
    e: unknown,
  ) => void;
  listener({ status: 401, message: 'key phs_secret rejected' });
  listener(new Error('socket hang up'));
  expect(onPollError.mock.calls).toEqual([[401], [null]]);
});

test('a poll error maps the SDK message of a 401, 403 or 429 to its status', () => {
  const { client } = setup({});
  const onPollError = vi.fn();
  posthogSefinApiFlags(
    { token: 'phc_test', host: 'https://us.i.posthog.com', featureFlagsKey: 'phs_secret' },
    vi.fn(),
    () => client,
    onPollError,
  );
  const listener = (client.on as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[1] as (
    e: unknown,
  ) => void;
  listener(new Error('Your project key or secret key is invalid. Setting next polling interval'));
  listener(new Error('Your secret key does not have permission to fetch feature flag definitions'));
  listener(new Error('You are being rate limited. Setting next polling interval to 60000ms.'));
  listener(new Error('Invalid response when getting feature flags: {}'));
  expect(onPollError.mock.calls).toEqual([[401], [403], [429], [null]]);
});

test('an SDK throw on the ready check gives v1 and one fallback', async () => {
  const { flags, client, onFallback } = setup({ 'nfse-sefin-v2': true });
  client.isLocalEvaluationReady = () => {
    throw new Error('poller gone');
  };
  await expect(flags.forAccount('acc-1', { obra: false })).resolves.toBe('v1');
  expect(onFallback).toHaveBeenCalledTimes(1);
});

test('a flag that is off gives v1 and is not a fallback', async () => {
  const { flags, onFallback } = setup({ 'nfse-sefin-v2': false });
  await expect(flags.forAccount('acc-1', { obra: false })).resolves.toBe('v1');
  expect(onFallback).not.toHaveBeenCalled();
});

test('an obra invoice stays on v1 while the obra flag is off', async () => {
  const { flags } = setup({ 'nfse-sefin-v2': true, 'nfse-sefin-v2-obra': false });
  await expect(flags.forAccount('acc-1', { obra: true })).resolves.toBe('v1');
});

test('an obra invoice gets v2 when both flags are on', async () => {
  const { flags } = setup({ 'nfse-sefin-v2': true, 'nfse-sefin-v2-obra': true });
  await expect(flags.forAccount('acc-1', { obra: true })).resolves.toBe('v2');
});

test('the obra flag alone does not give v2', async () => {
  const { flags } = setup({ 'nfse-sefin-v2': false, 'nfse-sefin-v2-obra': true });
  await expect(flags.forAccount('acc-1', { obra: true })).resolves.toBe('v1');
});

test('rules not loaded yet give v1 and one fallback', async () => {
  const { flags, onFallback } = setup({});
  await expect(flags.forAccount('acc-1', { obra: false })).resolves.toBe('v1');
  expect(onFallback).toHaveBeenCalledTimes(1);
});

test('a missing obra flag gives v1 and one fallback', async () => {
  const { flags, onFallback } = setup({ 'nfse-sefin-v2': true });
  await expect(flags.forAccount('acc-1', { obra: true })).resolves.toBe('v1');
  expect(onFallback).toHaveBeenCalledTimes(1);
});

test('a variant string is not an enabled flag', async () => {
  const { flags } = setup({ 'nfse-sefin-v2': 'test' });
  await expect(flags.forAccount('acc-1', { obra: false })).resolves.toBe('v1');
});

test('an SDK error gives v1 and one fallback', async () => {
  const { flags, onFallback } = setup({}, new Error('boom'));
  await expect(flags.forAccount('acc-1', { obra: false })).resolves.toBe('v1');
  expect(onFallback).toHaveBeenCalledTimes(1);
});

test('every call is local, sends no event, and carries only the account id', async () => {
  const { flags, getFeatureFlag } = setup({ 'nfse-sefin-v2': true, 'nfse-sefin-v2-obra': true });
  await flags.forAccount('acc-7', { obra: true });
  expect(getFeatureFlag).toHaveBeenCalledTimes(2);
  for (const call of getFeatureFlag.mock.calls as unknown[][]) {
    expect(call[1]).toBe('acc-7');
    expect(call[2]).toEqual({
      onlyEvaluateLocally: true,
      sendFeatureFlagEvents: false,
      personProperties: { account_id: 'acc-7' },
    });
  }
});

test('the client polls every 30 s, drops geo lookup, and gets the flags key', () => {
  const { create } = setup({});
  expect(create).toHaveBeenCalledWith('phc_test', {
    host: 'https://us.i.posthog.com',
    personalApiKey: 'phs_secret',
    featureFlagsPollingInterval: 30_000,
    disableGeoip: true,
  });
});

test('close shuts the client down', async () => {
  const { flags, client } = setup({});
  await flags.close();
  expect(client.shutdown).toHaveBeenCalledTimes(1);
});

test('the fixed reader answers one API and has nothing to close', async () => {
  const flags = fixedSefinApiFlags('v2');
  await expect(flags.forAccount('acc-1', { obra: true })).resolves.toBe('v2');
  await expect(flags.close()).resolves.toBeUndefined();
});
