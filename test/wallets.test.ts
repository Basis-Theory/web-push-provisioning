import { webcrypto } from 'crypto';
import { TextEncoder } from 'util';
import { BasisTheoryPushProvisioning, NETWORK_SDK_MOCK_URL } from '~src/index';
import type { NetworkWebSdkFactory } from '~src/handlers/networkSdk';
import type { SupportedWalletsOptions } from '~src/wallets';

type MockFactory = NetworkWebSdkFactory & {
  mock: { configure: (c: object) => void; reset: () => void };
};

const secret = 'test-signature-secret';
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const payloadResponse = (encryptedCardPayload: string) =>
  ({
    ok: true,
    status: 200,
    headers: new Headers({ 'BT-TRACE-ID': 'trace-1' }),
    json: () =>
      Promise.resolve({ encrypted_card_payload: encryptedCardPayload }),
  }) as Response;

describe('wallet flow against the mock network SDK', () => {
  let WebSDK: MockFactory;
  const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>();

  beforeAll(() => {
    Object.defineProperty(globalThis, 'crypto', {
      value: webcrypto,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'TextEncoder', {
      value: TextEncoder,
      configurable: true,
    });
    require('../examples/mock/web_sdk');
    WebSDK = (window as unknown as { WebSDK: MockFactory }).WebSDK;

    // jsdom never executes injected scripts: register the mock's tag so the
    // loader finds the global already defined by the expected url.
    const tag = document.createElement('script');
    tag.src = NETWORK_SDK_MOCK_URL;
    document.head.appendChild(tag);
  });

  beforeEach(() => {
    document.body.innerHTML = `
      <button id="add-to-apple-wallet-button"></button>
      <button id="add-to-google-wallet-button"></button>
      <button id="custom-google-button"></button>`;
    WebSDK.mock.reset();
    WebSDK.mock.configure({ signatureSecret: secret });
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(payloadResponse('header.payload.signature'));
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  const cardholderInfo = {
    name: 'Jane Doe',
    phoneNumber: '+1-512-555-0100',
    address: {
      line1: '5 Central Drive',
      city: 'Austin',
      stateCode: 'TX',
      postalCode: '78757',
      countryCode: 'US',
    },
  };

  const client = (apiKey = 'key_test', telemetry = false) => {
    const bt = BasisTheoryPushProvisioning(apiKey, {
      environment: 'mock',
      apiBaseUrl: 'https://api.flock-dev.com',
      disableTelemetry: !telemetry,
    });

    return {
      ...bt,
      getSupportedWallets: (
        cardTokenId: string,
        options: SupportedWalletsOptions = {}
      ) => bt.getSupportedWallets(cardTokenId, { cardholderInfo, ...options }),
    };
  };

  const click = async (id: string) => {
    await tick();
    document.getElementById(id)!.click();
    await tick();
  };

  // Wraps the mock factory so a test can observe the instance the wrapper
  // creates; restore() puts the real factory back.
  const captureSdk = () => {
    const real = WebSDK;
    const instances: ReturnType<NetworkWebSdkFactory>[] = [];
    const capturing: NetworkWebSdkFactory = (options) => {
      const sdk = real(options);
      instances.push(sdk);
      return sdk;
    };
    (window as unknown as { WebSDK: unknown }).WebSDK = capturing;

    return {
      instances,
      restore: () => {
        (window as unknown as { WebSDK: unknown }).WebSDK = real;
      },
    };
  };

  it('exchanges the nonce for a payload and returns both wallets with handlers', async () => {
    const bt = client();

    const { wallets, appleWallet, googleWallet } = await bt.getSupportedWallets(
      'token-1',
      { correlationId: 'corr-1' }
    );

    expect(wallets).toEqual([
      { name: 'APPLE', logoUrl: undefined, status: 'ELIGIBLE' },
      {
        name: 'GOOGLE',
        logoUrl: expect.stringContaining('pay.google.com') as string,
        status: 'ELIGIBLE',
      },
    ]);
    expect(typeof appleWallet).toBe('function');
    expect(typeof googleWallet).toBe('function');

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.flock-dev.com/push-provisioning');
    const body = JSON.parse(init.body as string) as {
      nonce: string;
      token_id: string;
      cardholder_info: unknown;
    };
    expect(body.token_id).toBe('token-1');
    expect(body.nonce.split('.')).toHaveLength(3);
    expect(body.cardholder_info).toEqual({
      name: 'Jane Doe',
      phone_number: '+1-512-555-0100',
      address: {
        line1: '5 Central Drive',
        city: 'Austin',
        state_code: 'TX',
        postal_code: '78757',
        country_code: 'US',
      },
    });
    expect(init.headers).toMatchObject({ 'BT-TRACE-ID': 'corr-1' });
    expect(document.getElementById('web_sdk_container_id')).not.toBeNull();
  });

  it('never sends the cardholder details to telemetry', async () => {
    const bt = client('key_test', true);

    const { appleWallet } = await bt.getSupportedWallets('token-1');
    const pending = appleWallet!();
    await click('add-to-apple-wallet-button');
    await pending;

    const telemetry = fetchMock.mock.calls
      .filter(([url]) => url.includes('datadoghq.com'))
      .map(([, init]) => init.body as string);

    expect(telemetry.length).toBeGreaterThan(0);
    for (const value of [
      'Jane Doe',
      '512-555-0100',
      '5 Central Drive',
      '78757',
    ]) {
      expect(telemetry.join('\n')).not.toContain(value);
    }
  });

  it('resolves the Apple handler with a success result and logs out', async () => {
    const bt = client();
    const { appleWallet } = await bt.getSupportedWallets('token-1');

    const pending = appleWallet!();
    await click('add-to-apple-wallet-button');

    await expect(pending).resolves.toEqual({
      wallet: 'APPLE',
      success: true,
      status: 'success',
      code: 'card_added',
      message: expect.any(String) as string,
      networkCode: 'VPPW_1200',
      networkCodes: ['VPPW_1200'],
      nonFatalErrors: [],
      correlationId: expect.stringMatching(/_VMCP$/u) as string,
    });

    // The session ended: setting up again needs a new getSupportedWallets.
    await expect(appleWallet!()).rejects.toThrow('session has ended');
  });

  it('reports the result with the correlation id and the API trace id', async () => {
    const bt = client('key_test', true);
    const { appleWallet } = await bt.getSupportedWallets('token-1');

    const pending = appleWallet!();
    await click('add-to-apple-wallet-button');
    const result = await pending;

    const reported = fetchMock.mock.calls
      .filter(([url]) => url.includes('datadoghq.com'))
      .map(([, init]) => JSON.parse(init.body as string) as object);

    expect(reported).toContainEqual(
      expect.objectContaining({
        message: 'push-provisioning-result',
        wallet: 'APPLE',
        code: 'card_added',
        networkCode: 'VPPW_1200',
        correlationId: result.correlationId,
        traceId: 'trace-1',
      })
    );
  });

  it('keeps both buttons bound when both handlers are set up', async () => {
    const bt = client();
    const { appleWallet, googleWallet } = await bt.getSupportedWallets('t');

    const apple = appleWallet!();
    const google = googleWallet!({ buttonId: 'custom-google-button' });
    await tick();
    await click('custom-google-button');

    await expect(google).resolves.toMatchObject({
      wallet: 'GOOGLE',
      success: true,
      code: 'card_added',
    });
    // Apple's handler stays pending: its session is gone.
    let settled = false;
    void apple.finally(() => {
      settled = true;
    });
    await click('add-to-apple-wallet-button');
    expect(settled).toBe(false);
  });

  it('sets up both wallets in one network call and passes the locale', async () => {
    const captured = captureSdk();

    try {
      const bt = BasisTheoryPushProvisioning('key_test', {
        environment: 'mock',
        apiBaseUrl: 'https://api.flock-dev.com',
        disableTelemetry: true,
        locale: 'es-ES',
      });
      const locales: string[] = [];
      const real = (window as unknown as { WebSDK: NetworkWebSdkFactory })
        .WebSDK;
      (window as unknown as { WebSDK: unknown }).WebSDK = ((options) => {
        const sdk = real(options);
        sdk.setLocale = (locale) => locales.push(locale);
        return sdk;
      }) as NetworkWebSdkFactory;

      const { appleWallet, googleWallet } = await bt.getSupportedWallets('t', {
        cardholderInfo,
      });
      const setups: unknown[] = [];
      const sdk = captured.instances[0].pushProvisioningSdk;
      const { setupPushProvisionSDK } = sdk;
      sdk.setupPushProvisionSDK = (payload, wallets) => {
        setups.push(wallets);
        return setupPushProvisionSDK(payload, wallets);
      };

      void appleWallet!();
      void googleWallet!();
      await tick();

      expect(locales).toEqual(['es-ES']);
      expect(setups).toHaveLength(1);
      expect(setups[0]).toMatchObject([
        { wallet: 'APPLE' },
        { wallet: 'GOOGLE' },
      ]);
    } finally {
      captured.restore();
    }
  });

  it('passes the Google options and button id to the network SDK', async () => {
    const captured = captureSdk();

    try {
      const { googleWallet } = await client().getSupportedWallets('t');
      const setups: unknown[] = [];
      const sdk = captured.instances[0].pushProvisioningSdk;
      const { setupPushProvisionSDK } = sdk;
      sdk.setupPushProvisionSDK = (payload, wallets) => {
        setups.push(wallets);
        return setupPushProvisionSDK(payload, wallets);
      };

      await expect(
        googleWallet!({
          provisionCardToGoogleAccount: false,
          provisionDeviceToken: false,
        })
      ).rejects.toThrow('At least one of');
      expect(setups).toEqual([]);

      await expect(
        googleWallet!({ provisionDeviceToken: false })
      ).rejects.toThrow('At least one of');

      void googleWallet!({ buttonId: 'custom-google-button' });
      await tick();

      expect(setups).toEqual([
        [
          {
            wallet: 'GOOGLE',
            options: {
              buttonId: 'custom-google-button',
              provisionCardToGoogleAccount: false,
              provisionDeviceToken: true,
              provisioningResultCallback: expect.any(Function) as unknown,
            },
          },
        ],
      ]);
    } finally {
      captured.restore();
    }
  });

  it('logs out of the network when the payload exchange fails after initialize', async () => {
    const captured = captureSdk();
    fetchMock.mockResolvedValue({
      ok: false,
      status: 502,
      json: () => Promise.resolve({}),
    } as Response);

    try {
      const bt = client();
      await expect(bt.getSupportedWallets('t')).rejects.toThrow(
        'Payload request failed'
      );

      const sdk = captured.instances[0];
      await expect(
        sdk.pushProvisioningSdk.getSupportedWallets('payload')
      ).rejects.toMatchObject({ code: 'VW_ERROR_427' });

      fetchMock.mockResolvedValue(payloadResponse('p'));
      await expect(bt.getSupportedWallets('t')).resolves.toMatchObject({
        wallets: expect.any(Array) as unknown,
      });
    } finally {
      captured.restore();
    }
  });

  // Resolves with the deferred fetch's resolver once the wrapper actually
  // calls fetch, so the older call is known to be past initialize().
  const deferNextFetch = () =>
    new Promise<(response: Response) => void>((started) => {
      fetchMock.mockImplementationOnce(
        () => new Promise<Response>((resolve) => started(resolve))
      );
    });

  it('keeps the newer session when an older overlapping call fails', async () => {
    const olderFetch = deferNextFetch();
    const bt = client();

    const older = bt.getSupportedWallets('t');
    const failOlder = await olderFetch;
    const newer = await bt.getSupportedWallets('t');

    failOlder({
      ok: false,
      status: 502,
      json: () => Promise.resolve({}),
    } as Response);
    await expect(older).rejects.toThrow('Payload request failed');

    const pending = newer.appleWallet!();
    await click('add-to-apple-wallet-button');
    await expect(pending).resolves.toMatchObject({ success: true });
  });

  it('rejects an older overlapping call that would otherwise win', async () => {
    const olderFetch = deferNextFetch();
    const bt = client();

    const older = bt.getSupportedWallets('t');
    const finishOlder = await olderFetch;
    const newer = await bt.getSupportedWallets('t');
    finishOlder(payloadResponse('late'));

    await expect(older).rejects.toThrow('called again before');

    const pending = newer.googleWallet!();
    await click('add-to-google-wallet-button');
    await expect(pending).resolves.toMatchObject({ success: true });
  });

  it('logs out a superseded call whose initialize finished after the newer call failed', async () => {
    const captured = captureSdk();
    const real = (window as unknown as { WebSDK: NetworkWebSdkFactory }).WebSDK;
    // Resolves with a function that lets the deferred initialize() finish,
    // once the older call has actually reached it.
    const initializeStarted = new Promise<() => void>((started) => {
      (window as unknown as { WebSDK: unknown }).WebSDK = ((options) => {
        const sdk = real(options);
        const { initialize } = sdk;
        sdk.initialize = () =>
          new Promise<void>((resolve) => started(resolve)).then(() =>
            initialize.call(sdk)
          );
        return sdk;
      }) as NetworkWebSdkFactory;
    });

    try {
      const bt = client();
      const older = bt.getSupportedWallets('t');
      const finishInitialize = await initializeStarted;
      await expect(
        bt.getSupportedWallets('t', { containerId: 'missing' })
      ).rejects.toThrow('was not found');

      finishInitialize();
      await expect(older).rejects.toThrow('called again before');

      const sdk = captured.instances[0];
      await expect(
        sdk.pushProvisioningSdk.getSupportedWallets('payload')
      ).rejects.toMatchObject({ code: 'VW_ERROR_427' });
    } finally {
      captured.restore();
    }
  });

  it('keeps the current session when a result arrives from a replaced one', async () => {
    WebSDK.mock.configure({ resultDelayMs: 20 });
    const bt = client();
    const first = await bt.getSupportedWallets('t');
    const late = first.appleWallet!();
    await click('add-to-apple-wallet-button');

    const second = await bt.getSupportedWallets('t');
    await expect(late).resolves.toMatchObject({ wallet: 'APPLE' });

    WebSDK.mock.configure({ resultDelayMs: 0 });
    const pending = second.googleWallet!();
    await click('add-to-google-wallet-button');
    await expect(pending).resolves.toMatchObject({ success: true });
  });

  it('ends the network session when logout is called during the payload request', async () => {
    const captured = captureSdk();
    const pendingFetch = deferNextFetch();

    try {
      const bt = client();
      const call = bt.getSupportedWallets('t');
      const finishFetch = await pendingFetch;
      await bt.logout();
      finishFetch(payloadResponse('late'));

      await expect(call).rejects.toThrow('was ended before');
      await expect(
        captured.instances[0].pushProvisioningSdk.getSupportedWallets('payload')
      ).rejects.toMatchObject({ code: 'VW_ERROR_427' });
    } finally {
      captured.restore();
    }
  });

  it('closes the network session when both overlapping calls reject', async () => {
    const real = WebSDK;
    let sdk: ReturnType<NetworkWebSdkFactory> | undefined;
    let finishFirst = () => {};
    (window as unknown as { WebSDK: unknown }).WebSDK = ((options) => {
      const created = real(options);
      const { initialize } = created;
      let calls = 0;
      created.initialize = () => {
        calls += 1;

        return calls === 1
          ? new Promise<void>((resolve) => {
              finishFirst = resolve;
            }).then(() => initialize.call(created))
          : Promise.reject({ code: 'VDC_ERROR_409' });
      };
      sdk = created;

      return created;
    }) as NetworkWebSdkFactory;

    try {
      const bt = client();
      const older = bt.getSupportedWallets('t');
      await tick();
      await expect(bt.getSupportedWallets('t')).rejects.toMatchObject({
        code: 'session_locked',
      });

      finishFirst();
      await expect(older).rejects.toThrow('called again before');
      await expect(
        sdk!.pushProvisioningSdk.getSupportedWallets('payload')
      ).rejects.toMatchObject({ code: 'VW_ERROR_427' });
    } finally {
      (window as unknown as { WebSDK: unknown }).WebSDK = real;
    }
  });

  it('creates one network SDK instance for overlapping first calls', async () => {
    const captured = captureSdk();

    try {
      const bt = client();
      const older = bt.getSupportedWallets('t');
      const newer = bt.getSupportedWallets('t');

      await expect(older).rejects.toThrow('called again before');
      await expect(newer).resolves.toMatchObject({
        wallets: expect.any(Array),
      });
      expect(captured.instances).toHaveLength(1);
    } finally {
      captured.restore();
    }
  });

  it('sends card art given to getSupportedWallets', async () => {
    await client().getSupportedWallets('t', {
      cardArt: { imageId: 'image', termsId: 'terms', profileId: 'profile' },
    });

    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as {
      card_art: unknown;
    };
    expect(body.card_art).toEqual({
      image_id: 'image',
      terms_id: 'terms',
      profile_id: 'profile',
    });
  });

  it('maps a partial Google result', async () => {
    const bt = client();
    const { googleWallet } = await bt.getSupportedWallets('t');
    const results: unknown[] = [];
    WebSDK.mock.configure({
      results: {
        GOOGLE: { code: 'VPPW_2005', message: 'Added to account only' },
      },
    });

    const pending = googleWallet!({ provisionCardToGoogleAccount: true }).then(
      (r) => results.push(r)
    );
    await click('add-to-google-wallet-button');
    await pending;

    expect(results).toEqual([
      expect.objectContaining({
        wallet: 'GOOGLE',
        success: false,
        status: 'partial',
        code: 'card_partially_added',
      }),
    ]);
  });

  it('resolves an error result from the wallet callback as a typed result', async () => {
    WebSDK.mock.configure({
      results: {
        APPLE: { error: { code: 'VPPW_ERROR_2007', message: 'Declined' } },
      },
    });
    const bt = client();
    const { appleWallet } = await bt.getSupportedWallets('t');

    const pending = appleWallet!();
    await click('add-to-apple-wallet-button');

    await expect(pending).resolves.toEqual({
      wallet: 'APPLE',
      success: false,
      status: 'error',
      code: 'provisioning_failed',
      message: 'Declined',
      networkCode: 'VPPW_ERROR_2007',
      networkCodes: ['VPPW_ERROR_2007'],
      nonFatalErrors: [],
      correlationId: expect.stringMatching(/_VMCP$/u) as string,
    });
  });

  it('resolves an unconfirmed Apple result as unknown', async () => {
    WebSDK.mock.configure({
      results: { APPLE: { code: 'VPPW_1201', message: 'Status Unknown.' } },
    });
    const { appleWallet } = await client().getSupportedWallets('t');

    const pending = appleWallet!();
    await click('add-to-apple-wallet-button');

    await expect(pending).resolves.toMatchObject({
      success: false,
      status: 'unknown',
      code: 'outcome_unknown',
    });
  });

  it('rejects only the wallet whose setup failed', async () => {
    const { appleWallet, googleWallet } =
      await client().getSupportedWallets('t');

    const google = googleWallet!();
    await expect(appleWallet!({ buttonId: 'nope' })).rejects.toMatchObject({
      name: 'NetworkSdkError',
      code: 'button_not_found',
    });
    await click('add-to-google-wallet-button');

    await expect(google).resolves.toMatchObject({ success: true });
  });

  it('reports a wallet setup failure to telemetry', async () => {
    const bt = client('key_test', true);
    const { appleWallet, googleWallet } = await bt.getSupportedWallets('t');

    void googleWallet!();
    await expect(appleWallet!({ buttonId: 'nope' })).rejects.toThrow();
    await tick();

    const reported = fetchMock.mock.calls
      .filter(([url]) => url.includes('datadoghq.com'))
      .map(([, init]) => JSON.parse(init.body as string) as object);

    expect(reported).toContainEqual(
      expect.objectContaining({
        message: 'Network SDK error: Button not found: nope',
        networkCode: 'VPPW_ERROR_002',
        wallet: 'APPLE',
      })
    );
  });

  it('rejects the handler when the network fails the whole setup', async () => {
    WebSDK.mock.configure({ nonceTtlMs: 200 });
    const { appleWallet } = await client().getSupportedWallets('t');
    await new Promise((resolve) => setTimeout(resolve, 250));

    await expect(appleWallet!()).rejects.toMatchObject({
      name: 'NetworkSdkError',
      code: 'session_invalid',
      correlationId: expect.stringMatching(/_VMCP$/u) as string,
    });
  });

  it('rejects the handler with a network error when the button is missing', async () => {
    const bt = client();
    const { appleWallet } = await bt.getSupportedWallets('t');

    await expect(appleWallet!({ buttonId: 'nope' })).rejects.toMatchObject({
      name: 'NetworkSdkError',
      code: 'button_not_found',
      networkCode: 'VPPW_ERROR_002',
      correlationId: expect.stringMatching(/_VMCP$/u) as string,
    });
  });

  it.each([
    ['lockout', 'session_locked'],
    ['no-wallets', 'no_wallets_available'],
  ])('surfaces the %s scenario as a network error', async (scenario, code) => {
    WebSDK.mock.configure({ scenario });

    await expect(client().getSupportedWallets('t')).rejects.toMatchObject({
      name: 'NetworkSdkError',
      code,
    });
  });

  it('surfaces payload API errors before calling the network', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      json: () =>
        Promise.resolve({
          title: 'One or more validation errors occurred.',
          status: 400,
          errors: { nonce: ["'nonce' is expired"] },
        }),
    } as Response);

    await expect(client().getSupportedWallets('t')).rejects.toMatchObject({
      name: 'BasisTheoryPushProvisioningError',
      status: 400,
    });
  });

  it('renders into a caller-provided container and rejects a missing one', async () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="mine"></div>');
    const bt = client();

    await bt.getSupportedWallets('t', { containerId: 'mine' });

    expect(document.querySelector('#mine data-provider')).not.toBeNull();
    expect(document.getElementById('web_sdk_container_id')).toBeNull();
    await expect(
      client().getSupportedWallets('t', { containerId: 'missing' })
    ).rejects.toThrow('Container element "missing" was not found');
  });

  it('logs out on page hide and on an explicit logout', async () => {
    const bt = client();
    const first = await bt.getSupportedWallets('t');
    window.dispatchEvent(new Event('pagehide'));
    await tick();

    await expect(first.appleWallet!()).rejects.toThrow('session has ended');

    const second = await bt.getSupportedWallets('t');
    await bt.logout();
    await expect(second.googleWallet!()).rejects.toThrow('session has ended');
  });

  it('omits the handler for a wallet the network did not return', async () => {
    WebSDK.mock.configure({
      wallets: [
        { walletName: 'APPLE', walletLogo: '', walletStatus: 'ELIGIBLE' },
      ],
    });

    const { wallets, appleWallet, googleWallet } =
      await client().getSupportedWallets('t');

    expect(wallets.map((w) => w.name)).toEqual(['APPLE']);
    expect(appleWallet).toBeDefined();
    expect(googleWallet).toBeUndefined();
  });
});
