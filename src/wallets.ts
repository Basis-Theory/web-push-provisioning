import {
  DEFAULT_BUTTON_IDS,
  NETWORK_SDK_CONTAINER_ID,
  SETUP_FAILURE,
  WALLETS,
  Wallet,
} from '~src/constants';
import {
  ProvisioningResult,
  mapProvisioningResult,
} from '~src/handlers/results';
import {
  NetworkSdkAdapter,
  NetworkSetupResults,
  NetworkSupportedWallet,
  NetworkWalletSetup,
  NetworkWalletSetupOptions,
} from '~src/handlers/networkSdk';
import type {
  CardArt,
  CardholderInfo,
  EncryptedCardPayloadRequest,
  EncryptedCardPayloadResponse,
} from '~src/session';
import { toNetworkSdkError } from '~src/utils/errors';
import type { Logger } from '~src/utils/logging';

export type WalletStatus =
  'ELIGIBLE' | 'PROVISIONED' | 'UNSUPPORTED' | (string & {});

export type SupportedWallet = {
  name: Wallet;
  logoUrl?: string;
  status?: WalletStatus;
};

export type WalletHandlerOptions = {
  /**
   * Id of the button that starts provisioning. The network SDK binds the click
   * itself, so the element must already be in the DOM. Defaults to
   * `add-to-apple-wallet-button` and `add-to-google-wallet-button`.
   */
  buttonId?: string;
};

export type GoogleWalletHandlerOptions = WalletHandlerOptions & {
  /**
   * Also save the card to the cardholder's Google account, which shares the
   * card number with Google. Defaults to `false`; it needs network onboarding
   * configuration and your own cardholder disclosures.
   */
  provisionCardToGoogleAccount?: boolean;
  /**
   * Add the card to the cardholder's Android devices. Defaults to `true`.
   */
  provisionDeviceToken?: boolean;
};

export type AppleWalletHandler = (
  options?: WalletHandlerOptions
) => Promise<ProvisioningResult>;

export type GoogleWalletHandler = (
  options?: GoogleWalletHandlerOptions
) => Promise<ProvisioningResult>;

export type SupportedWalletsOptions = {
  /**
   * Id of the element the network SDK renders into. When omitted a hidden
   * `web_sdk_container_id` div is appended to the body.
   */
  containerId?: string;
  correlationId?: string;
  /**
   * The cardholder's name, phone number and billing address. The SDK sends
   * them to the Basis Theory API with the session key. Leave it out when the
   * card token stores them.
   */
  cardholderInfo?: CardholderInfo;
  /**
   * Mastercard card art for this card. Leave it out to use the default
   * configured for your tenant.
   */
  cardArt?: CardArt;
};

export type SupportedWalletsResponse = {
  wallets: SupportedWallet[];
  /**
   * Present when Apple Wallet was returned for the card.
   */
  appleWallet?: AppleWalletHandler;
  /**
   * Present when Google Wallet was returned for the card.
   */
  googleWallet?: GoogleWalletHandler;
};

export type WalletFlow = {
  getSupportedWallets: (
    cardTokenId: string,
    options?: SupportedWalletsOptions
  ) => Promise<SupportedWalletsResponse>;
  logout: () => Promise<void>;
};

type Session = {
  encryptedCardPayload: string;
  traceId?: string;
  setups: Map<Wallet, NetworkWalletSetup>;
  pendingSetup?: Promise<NetworkSetupResults>;
};

type WalletFlowDependencies = {
  getAdapter: () => Promise<NetworkSdkAdapter>;
  locale?: string;
  requestEncryptedCardPayload: (
    request: EncryptedCardPayloadRequest
  ) => Promise<EncryptedCardPayloadResponse>;
  logger: Logger;
};

const isWallet = (name: string): name is Wallet =>
  Object.values(WALLETS).includes(name as Wallet);

const resolveContainerId = (containerId?: string): string => {
  if (containerId) {
    if (!document.getElementById(containerId)) {
      throw new Error(`Container element "${containerId}" was not found`);
    }

    return containerId;
  }

  if (!document.getElementById(NETWORK_SDK_CONTAINER_ID)) {
    const container = document.createElement('div');
    container.id = NETWORK_SDK_CONTAINER_ID;
    document.body.appendChild(container);
  }

  return NETWORK_SDK_CONTAINER_ID;
};

const googleSetupOptions = (
  options: GoogleWalletHandlerOptions
): Pick<
  NetworkWalletSetupOptions,
  'provisionCardToGoogleAccount' | 'provisionDeviceToken'
> => {
  const provisionCardToGoogleAccount =
    options.provisionCardToGoogleAccount ?? false;
  const provisionDeviceToken = options.provisionDeviceToken ?? true;

  if (!provisionCardToGoogleAccount && !provisionDeviceToken) {
    throw new Error(
      'At least one of provisionCardToGoogleAccount or provisionDeviceToken must be true'
    );
  }

  return { provisionCardToGoogleAccount, provisionDeviceToken };
};

export const createWalletFlow = ({
  getAdapter,
  locale,
  requestEncryptedCardPayload,
  logger,
}: WalletFlowDependencies): WalletFlow => {
  let adapter: NetworkSdkAdapter | undefined;
  let adapterLoad: Promise<NetworkSdkAdapter> | undefined;
  let renderedContainerId: string | undefined;
  let session: Session | undefined;
  let initialized = false;
  let generation = 0;
  let endedByLogout = false;
  let initializing = 0;
  let unloadListenerAttached = false;

  const logoutNetwork = async () => {
    try {
      await adapter?.logout();
    } catch (error) {
      void logger.log.warn(
        `Network SDK logout failed: ${(error as Error).message}`
      );
    }
  };

  const endSession = async (): Promise<void> => {
    session = undefined;

    if (!initialized) {
      return;
    }

    initialized = false;
    await logoutNetwork();
  };

  const logout = (): Promise<void> => {
    generation += 1;
    endedByLogout = true;

    return endSession();
  };

  const attachUnloadListener = () => {
    if (unloadListenerAttached) {
      return;
    }

    unloadListenerAttached = true;
    window.addEventListener('pagehide', () => {
      void logout();
    });
  };

  const ensureRendered = async (containerId?: string) => {
    adapterLoad ??= getAdapter().catch((error: Error) => {
      adapterLoad = undefined;
      throw error;
    });
    adapter = await adapterLoad;
    const target = resolveContainerId(containerId);

    if (renderedContainerId !== target) {
      await adapter.render(target);
      renderedContainerId = target;
    }

    return adapter;
  };

  // Handlers called in the same tick share one network setup call: the wallet
  // scripts do not tolerate being initialized twice on the same button.
  const setUp = (
    current: Session,
    sdk: NetworkSdkAdapter
  ): Promise<NetworkSetupResults> => {
    current.pendingSetup ??= Promise.resolve().then(() => {
      current.pendingSetup = undefined;

      return sdk.setupPushProvisioning(
        current.encryptedCardPayload,
        Array.from(current.setups.values())
      );
    });

    return current.pendingSetup;
  };

  const createHandler =
    (wallet: Wallet, current: Session) =>
    async (
      options: GoogleWalletHandlerOptions = {}
    ): Promise<ProvisioningResult> => {
      const walletOptions =
        wallet === WALLETS.GOOGLE ? googleSetupOptions(options) : {};

      if (session !== current || !adapter) {
        throw new Error(
          'The push provisioning session has ended; call getSupportedWallets again'
        );
      }

      const sdk = adapter;

      return new Promise<ProvisioningResult>((resolve, reject) => {
        let settled = false;

        current.setups.set(wallet, {
          wallet,
          options: {
            ...walletOptions,
            buttonId: options.buttonId ?? DEFAULT_BUTTON_IDS[wallet],
            provisioningResultCallback: (raw) => {
              if (settled) {
                return;
              }

              settled = true;
              const result = mapProvisioningResult(
                wallet,
                raw,
                sdk.getCorrelationId()
              );

              void logger.log.info('push-provisioning-result', {
                wallet,
                status: result.status,
                code: result.code,
                networkCode: result.networkCode ?? '',
                correlationId: result.correlationId ?? '',
                traceId: current.traceId ?? '',
              });

              // A result from a session that was already replaced must not
              // end the one that replaced it.
              void (session === current ? endSession() : Promise.resolve()).then(
                () => resolve(result)
              );
            },
          },
        });

        setUp(current, sdk)
          .then((results) => {
            const setup = results[wallet];

            if (setup?.status === SETUP_FAILURE) {
              const error = toNetworkSdkError({
                ...setup,
                correlationId: sdk.getCorrelationId(),
              });

              void logger.log.warn(`Network SDK error: ${error.message}`, {
                networkCode: error.networkCode ?? '',
                wallet,
              });

              throw error;
            }
          })
          .catch((error: Error) => {
            current.setups.delete(wallet);
            settled = true;
            reject(error);
          });
      });
    };

  const getSupportedWallets = async (
    cardTokenId: string,
    options: SupportedWalletsOptions = {}
  ): Promise<SupportedWalletsResponse> => {
    if (!cardTokenId) {
      throw new Error('cardTokenId is required');
    }

    // Only the newest call may own the network session or tear it down.
    generation += 1;
    endedByLogout = false;
    const mine = generation;
    const superseded = () =>
      new Error(
        endedByLogout
          ? 'The push provisioning session was ended before this call completed'
          : 'getSupportedWallets was called again before this call completed'
      );

    await endSession();
    const sdk = await ensureRendered(options.containerId);
    attachUnloadListener();

    if (generation !== mine) {
      throw superseded();
    }

    if (locale) {
      sdk.setLocale(locale);
    }

    // The network session is shared: one left behind by a replaced call is
    // closed once no other call is starting or owns it.
    const closeUntracked = async () => {
      if (!initialized && initializing === 0) {
        await logoutNetwork();
      }
    };

    let nonce: string;
    initializing += 1;

    try {
      nonce = await sdk.initialize();
    } catch (error) {
      initializing -= 1;
      await closeUntracked();
      throw error;
    }

    initializing -= 1;

    if (generation !== mine) {
      await closeUntracked();
      throw superseded();
    }

    initialized = true;

    let encryptedCardPayload: string;
    let traceId: string | undefined;
    let supported: NetworkSupportedWallet[];

    try {
      ({ encryptedCardPayload, traceId } = await requestEncryptedCardPayload({
        nonce,
        tokenId: cardTokenId,
        cardholderInfo: options.cardholderInfo,
        cardArt: options.cardArt,
        correlationId: options.correlationId,
      }));

      if (generation !== mine) {
        throw superseded();
      }

      supported = await sdk.getSupportedWallets(encryptedCardPayload);

      if (generation !== mine) {
        throw superseded();
      }
    } catch (error) {
      if (generation === mine) {
        await endSession();
      }
      throw error;
    }

    const current: Session = {
      encryptedCardPayload,
      traceId,
      setups: new Map(),
    };
    session = current;

    const wallets: SupportedWallet[] = supported
      .filter((wallet) => isWallet(wallet.walletName))
      .map((wallet) => ({
        name: wallet.walletName as Wallet,
        logoUrl: wallet.walletLogo || undefined,
        status: wallet.walletStatus,
      }));

    const names = new Set(wallets.map((wallet) => wallet.name));

    return {
      wallets,
      appleWallet: names.has(WALLETS.APPLE)
        ? createHandler(WALLETS.APPLE, current)
        : undefined,
      googleWallet: names.has(WALLETS.GOOGLE)
        ? createHandler(WALLETS.GOOGLE, current)
        : undefined,
    };
  };

  return { getSupportedWallets, logout };
};
