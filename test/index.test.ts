import * as publicApi from '~src/index';
import { BasisTheoryPushProvisioning, resolveNetworkSdkUrl } from '~src/index';

describe('resolveNetworkSdkUrl', () => {
  it('defaults to the sandbox script', () => {
    expect(resolveNetworkSdkUrl({ appId: 'app 1' })).toBe(
      'https://sbx.digitalcardservice.com/web-sdk/V1/web_sdk.js?appId=app%201'
    );
  });

  it('selects the production script', () => {
    expect(
      resolveNetworkSdkUrl({ appId: 'app', environment: 'production' })
    ).toBe('https://js.digitalcardservice.com/web-sdk/V1/web_sdk.js?appId=app');
  });

  it('selects the mock without requiring an app id', () => {
    expect(resolveNetworkSdkUrl({ environment: 'mock' })).toBe(
      'https://cdn.flock-dev.com/javascript/push-provisioning/mock/web_sdk.js'
    );
  });

  it('allows a custom script url', () => {
    expect(
      resolveNetworkSdkUrl({
        appId: 'app',
        networkSdkUrl: 'http://localhost:4000/sdk.js',
      })
    ).toBe('http://localhost:4000/sdk.js?appId=app');
    expect(
      resolveNetworkSdkUrl({ networkSdkUrl: 'http://localhost:4000/sdk.js' })
    ).toBe('http://localhost:4000/sdk.js');
  });

  it('requires an app id for the network-hosted scripts', () => {
    expect(() => resolveNetworkSdkUrl({ environment: 'production' })).toThrow(
      'appId is required for the production environment'
    );
  });

  it('rejects unknown environments', () => {
    expect(() =>
      resolveNetworkSdkUrl({ appId: 'app', environment: 'staging' as never })
    ).toThrow('Unknown environment staging');
  });
});

describe('BasisTheoryPushProvisioning', () => {
  it('exposes the configured environment and the client surface', () => {
    const sdk = BasisTheoryPushProvisioning('key_test', {
      environment: 'production',
      appId: 'app',
      disableTelemetry: true,
    });

    expect(sdk.environment).toBe('production');
    expect(typeof sdk.loadNetworkSdk).toBe('function');
    expect(typeof sdk.getSupportedWallets).toBe('function');
    expect(typeof sdk.logout).toBe('function');
    expect(window.BasisTheoryPushProvisioning).toBe(
      BasisTheoryPushProvisioning
    );
  });

  it('rejects an empty api key', () => {
    expect(() => BasisTheoryPushProvisioning('')).toThrow('Missing api key');
  });

  it('fails the script load when the app id is missing', async () => {
    const sdk = BasisTheoryPushProvisioning('key_test', {
      disableTelemetry: true,
    });

    await expect(sdk.loadNetworkSdk()).rejects.toThrow('appId is required');
  });
});

describe('public exports', () => {
  it('exposes only network-neutral names', () => {
    expect(Object.keys(publicApi).sort()).toEqual([
      'BasisTheoryPushProvisioning',
      'DEFAULT_BUTTON_IDS',
      'NETWORK_SDK_CONTAINER_ID',
      'NETWORK_SDK_MOCK_URL',
      'WALLETS',
      'resolveNetworkSdkUrl',
    ]);
  });
});
