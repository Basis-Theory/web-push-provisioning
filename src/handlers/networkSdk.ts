import { NETWORK_SDK_GLOBAL_NAME, Wallet } from '~src/constants';
import { loadScript } from '~src/handlers/loadScript';
import { toNetworkSdkError } from '~src/utils/errors';

export type NetworkSupportedWallet = {
  walletName: string;
  walletLogo?: string;
  walletStatus?: string;
};

export type NetworkResultCode = {
  code?: string;
  message?: string;
};

export type NetworkProvisioningError = NetworkResultCode & {
  correlationId?: string;
  errorCodes?: NetworkResultCode[];
};

export type NetworkProvisioningOutcome = NetworkResultCode & {
  correlationId?: string;
  resultCodes?: NetworkResultCode[];
  nonFatalErrors?: NetworkResultCode[];
};

/**
 * Exactly one of `result` or `error`. Apple Wallet reports a single `code`
 * and `message`; Google Wallet reports arrays.
 */
export type NetworkProvisioningResult = {
  result?: NetworkProvisioningOutcome;
  error?: NetworkProvisioningError;
};

export type NetworkWalletSetupResult = NetworkResultCode & {
  status?: 'SETUP_SUCCESS' | 'SETUP_FAILURE' | (string & {});
};

/**
 * Setting up a list of wallets always resolves, with one entry per wallet.
 */
export type NetworkSetupResults = Partial<Record<Wallet, NetworkWalletSetupResult>>;

export type NetworkWalletSetupOptions = {
  buttonId: string;
  provisioningResultCallback: (result: NetworkProvisioningResult) => void;
  provisionCardToGoogleAccount?: boolean;
  provisionDeviceToken?: boolean;
};

export type NetworkWalletSetup = {
  wallet: Wallet;
  options: NetworkWalletSetupOptions;
};

/**
 * Surface of the network script the wrapper depends on.
 */
export type NetworkWebSdk = {
  render: (containerId: string) => Promise<unknown>;
  setLocale?: (locale: string) => void;
  initialize: () => Promise<{ encNonce: string }>;
  logout: () => Promise<unknown>;
  getCorrelationId: () => string;
  pushProvisioningSdk: {
    SUPPORTED_WALLETS: Record<string, string>;
    getSupportedWallets: (
      encryptedCardPayload: string
    ) => Promise<NetworkSupportedWallet[]>;
    setupPushProvisionSDK: (
      encryptedCardPayload: string,
      wallets: NetworkWalletSetup[]
    ) => Promise<unknown>;
  };
};

export type NetworkWebSdkFactory = (options?: {
  onError?: (error: Error) => void;
}) => NetworkWebSdk;

/**
 * The seam between the wrapper and whichever script backs it: the network's
 * hosted bundle or the mock. Nothing above this layer knows where the methods
 * live or how their failures are shaped.
 */
export type NetworkSdkAdapter = {
  render: (containerId: string) => Promise<void>;
  setLocale: (locale: string) => void;
  initialize: () => Promise<string>;
  getSupportedWallets: (
    encryptedCardPayload: string
  ) => Promise<NetworkSupportedWallet[]>;
  setupPushProvisioning: (
    encryptedCardPayload: string,
    wallets: NetworkWalletSetup[]
  ) => Promise<NetworkSetupResults>;
  logout: () => Promise<void>;
  getCorrelationId: () => string | undefined;
};

export const loadNetworkSdkFactory = (url: string): Promise<NetworkWebSdkFactory> =>
  loadScript(url, { globalName: NETWORK_SDK_GLOBAL_NAME }).then((global) => {
    if (typeof global !== 'function') {
      throw new Error(`${NETWORK_SDK_GLOBAL_NAME} is not a constructor`);
    }

    return global as NetworkWebSdkFactory;
  });

const guard = async <T>(call: () => Promise<T>): Promise<T> => {
  try {
    return await call();
  } catch (error) {
    throw toNetworkSdkError(error);
  }
};

export const createNetworkSdkAdapter = (
  factory: NetworkWebSdkFactory,
  onError?: (error: Error) => void
): NetworkSdkAdapter => {
  const sdk = factory({ onError });

  return {
    render: (containerId) =>
      guard(async () => {
        await sdk.render(containerId);
      }),
    setLocale: (locale) => sdk.setLocale?.(locale),
    initialize: () =>
      guard(async () => {
        const { encNonce } = await sdk.initialize();

        if (typeof encNonce !== 'string' || !encNonce) {
          throw new Error('The network SDK did not return a nonce');
        }

        return encNonce;
      }),
    getSupportedWallets: (encryptedCardPayload) =>
      guard(async () => {
        const wallets =
          await sdk.pushProvisioningSdk.getSupportedWallets(
            encryptedCardPayload
          );

        return Array.isArray(wallets) ? wallets : [];
      }),
    setupPushProvisioning: (encryptedCardPayload, wallets) =>
      guard(async () => {
        const results = (await sdk.pushProvisioningSdk.setupPushProvisionSDK(
          encryptedCardPayload,
          wallets
        )) as
          (NetworkSetupResults & { error?: NetworkProvisioningError }) | undefined;

        if (results?.error) {
          throw toNetworkSdkError(results.error);
        }

        return results ?? {};
      }),
    logout: () =>
      guard(async () => {
        await sdk.logout();
      }),
    getCorrelationId: () => {
      try {
        return sdk.getCorrelationId();
      } catch {
        return undefined;
      }
    },
  };
};
