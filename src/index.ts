import {
  ENVIRONMENTS,
  Environment,
  NETWORK_SDK_BASE_URLS,
} from '~src/constants';
import {
  NetworkWebSdkFactory,
  createNetworkSdkAdapter,
  loadNetworkSdkFactory,
} from '~src/handlers/networkSdk';
import { createRequestEncryptedCardPayload } from '~src/session';
import {
  createHttpClient,
  resolveApiBaseUrlOverride,
  resolveApiEnv,
} from '~src/utils/http';
import { createLogger } from '~src/utils/logging';
import { createWalletFlow } from '~src/wallets';

declare global {
  interface Window {
    BasisTheoryPushProvisioning?: typeof BasisTheoryPushProvisioning;
  }
}

export type ConfigOptions = {
  /**
   * Selects the network script: `sandbox` (default), `production`, or `mock`
   * (the Basis Theory mock served from the dev CDN for dev and UAT tenants).
   */
  environment?: Environment;
  /**
   * AppID issued to you during onboarding. Required for `sandbox` and
   * `production`; the mock ignores it.
   */
  appId?: string;
  /**
   * Overrides the Basis Theory API host. Takes precedence over `region`.
   */
  apiBaseUrl?: string;
  /**
   * Selects a regional API host: `us` or `eu`.
   */
  region?: string;
  /**
   * Language for Google Wallet's window, for example `en-US`. Apple Wallet
   * uses the browser's language.
   */
  locale?: string;
  /**
   * Overrides the network script URL, for example to load a local mock.
   */
  networkSdkUrl?: string;
  /**
   * Disables SDK telemetry.
   */
  disableTelemetry?: boolean;
};

export const resolveNetworkSdkUrl = (
  options?: Pick<ConfigOptions, 'environment' | 'networkSdkUrl' | 'appId'>
): string => {
  const environment = options?.environment ?? 'sandbox';

  if (!ENVIRONMENTS.includes(environment)) {
    throw new Error(`Unknown environment ${String(environment)}`);
  }

  const base = options?.networkSdkUrl ?? NETWORK_SDK_BASE_URLS[environment];
  const appId = options?.appId;

  if (!appId) {
    if (environment === 'mock' || options?.networkSdkUrl) {
      return base;
    }

    throw new Error(`appId is required for the ${environment} environment`);
  }

  return `${base}?appId=${encodeURIComponent(appId)}`;
};

/**
 * Creates a push provisioning client. `apiKey` must be a Basis Theory
 * session key authorized for the card; public keys are rejected by the API
 * and private keys must never be used in the browser.
 */
const BasisTheoryPushProvisioning = (
  apiKey: string,
  configOptions?: ConfigOptions
) => {
  const apiBaseUrl = resolveApiBaseUrlOverride(configOptions);
  const logger = createLogger({
    disableTelemetry: configOptions?.disableTelemetry ?? false,
    env: resolveApiEnv(apiBaseUrl),
  });

  const http = createHttpClient(apiKey, logger, apiBaseUrl);

  const environment: Environment = configOptions?.environment ?? 'sandbox';
  const scriptOptions = { ...configOptions, environment };

  let factory: Promise<NetworkWebSdkFactory> | undefined;

  const loadNetworkSdk = (): Promise<NetworkWebSdkFactory> => {
    factory ??= Promise.resolve()
      .then(() => loadNetworkSdkFactory(resolveNetworkSdkUrl(scriptOptions)))
      .catch((error: Error) => {
        factory = undefined;
        throw error;
      });

    return factory;
  };

  const flow = createWalletFlow({
    getAdapter: () =>
      loadNetworkSdk().then((loaded) =>
        createNetworkSdkAdapter(loaded, (error) => {
          void logger.log.warn(
            `Network SDK error: ${error?.message ?? 'unknown'}`,
            {
              networkCode: String((error as { code?: string })?.code ?? ''),
            }
          );
        })
      ),
    locale: configOptions?.locale,
    requestEncryptedCardPayload: createRequestEncryptedCardPayload(http),
    logger,
  });

  return {
    environment,
    /**
     * Injects the network script ahead of time. `getSupportedWallets` loads it on
     * demand, so this is optional.
     */
    loadNetworkSdk,
    /**
     * Starts a network session for the card token and returns the wallets the
     * card can be added to, with a handler per wallet.
     */
    getSupportedWallets: flow.getSupportedWallets,
    /**
     * Ends the network session. Called automatically after a wallet reports its
     * result and when the page is hidden or unloaded.
     */
    logout: flow.logout,
  };
};

if (typeof window !== 'undefined') {
  window.BasisTheoryPushProvisioning = BasisTheoryPushProvisioning;
}

export { BasisTheoryPushProvisioning };
export type BasisTheoryPushProvisioningClient = ReturnType<
  typeof BasisTheoryPushProvisioning
>;
export {
  DEFAULT_BUTTON_IDS,
  NETWORK_SDK_CONTAINER_ID,
  NETWORK_SDK_MOCK_URL,
  WALLETS,
} from '~src/constants';
export type { Environment, Wallet } from '~src/constants';
export type {
  NonFatalError,
  ProvisioningCode,
  ProvisioningResult,
  ProvisioningStatus,
} from '~src/handlers/results';
export type {
  CardArt,
  CardholderAddress,
  CardholderInfo,
  EncryptedCardPayloadRequest,
  EncryptedCardPayloadResponse,
} from '~src/session';
export type {
  BasisTheoryPushProvisioningError,
  ErrorCode,
  NetworkSdkError,
} from '~src/utils/errors';
export type {
  AppleWalletHandler,
  GoogleWalletHandler,
  GoogleWalletHandlerOptions,
  SupportedWallet,
  SupportedWalletsOptions,
  SupportedWalletsResponse,
  WalletHandlerOptions,
  WalletStatus,
} from '~src/wallets';
