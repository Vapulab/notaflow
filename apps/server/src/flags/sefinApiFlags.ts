import { PostHog } from 'posthog-node';
import type { SefinApi } from '@notaflow/core';

const FLAG = 'nfse-sefin-v2';
const FLAG_OBRA = 'nfse-sefin-v2-obra';

export interface SefinApiFlags {
  // Async only because the SDK is; with local rules it never waits on the network.
  forAccount(accountId: string, invoice: { obra: boolean }): Promise<SefinApi>;
  close(): Promise<void>;
}

// The part of the PostHog client this module uses, so a test can inject a fake.
export interface FlagClient {
  getFeatureFlag(
    key: string,
    distinctId: string,
    options: {
      onlyEvaluateLocally: boolean;
      sendFeatureFlagEvents: boolean;
      personProperties: Record<string, string>;
    },
  ): Promise<boolean | string | undefined>;
  // The SDK fetches missing rules on every read, so a read waits for the network unless this is true.
  isLocalEvaluationReady(): boolean;
  on(event: 'error', listener: (error: unknown) => void): unknown;
  shutdown(): Promise<void>;
}

export type FlagClientFactory = (
  token: string,
  options: {
    host: string;
    personalApiKey: string;
    featureFlagsPollingInterval: number;
    disableGeoip: boolean;
  },
) => FlagClient;

const createPostHog: FlagClientFactory = (token, options) => new PostHog(token, options);

export function posthogSefinApiFlags(
  posthog: { token: string; host: string; featureFlagsKey: string },
  onFallback: () => void,
  create: FlagClientFactory = createPostHog,
  onPollError: (status: number | null) => void = () => undefined,
): SefinApiFlags {
  const client = create(posthog.token, {
    host: posthog.host,
    personalApiKey: posthog.featureFlagsKey,
    featureFlagsPollingInterval: 30_000,
    disableGeoip: true,
  });
  // Only the HTTP status goes out: the SDK error text can carry the request.
  client.on('error', (error) => {
    const status = (error as { status?: unknown } | null)?.status;
    onPollError(typeof status === 'number' ? status : null);
  });

  // `true` is the only enabled value; `undefined` means no loaded rule, so v1 and a fallback.
  async function enabled(key: string, accountId: string): Promise<boolean | undefined> {
    try {
      const value = await client.getFeatureFlag(key, accountId, {
        onlyEvaluateLocally: true,
        sendFeatureFlagEvents: false,
        personProperties: { account_id: accountId },
      });
      return value === undefined ? undefined : value === true;
    } catch {
      return undefined;
    }
  }

  return {
    async forAccount(accountId, invoice) {
      if (!client.isLocalEvaluationReady()) {
        onFallback();
        return 'v1';
      }
      const keys = invoice.obra ? [FLAG, FLAG_OBRA] : [FLAG];
      for (const key of keys) {
        const on = await enabled(key, accountId);
        if (on === undefined) {
          onFallback();
          return 'v1';
        }
        if (!on) return 'v1';
      }
      return 'v2';
    },
    close: () => client.shutdown(),
  };
}

export function fixedSefinApiFlags(api: SefinApi): SefinApiFlags {
  return {
    forAccount: () => Promise.resolve(api),
    close: () => Promise.resolve(),
  };
}
