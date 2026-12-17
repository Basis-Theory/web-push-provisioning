# Mock network SDK

`web_sdk.js` stands in for the network's hosted script so an integration can be built and tested before you have an AppID. The payload request to the Basis Theory API works against it unchanged.

## Where it is served

`https://cdn.flock-dev.com/javascript/push-provisioning/mock/web_sdk.js`, exported from the package as `NETWORK_SDK_MOCK_URL`. Initialize the package with `environment: 'mock'` to load it, or pass a URL of your own as `networkSdkUrl` to load a local copy. The production CDN never carries it. The deployed copy lives in the `cdn.basistheory.com` repository under `dev/javascript/push-provisioning/mock/`; update it alongside this file.

## Configuration

The mock never ships a secret. Set the tenant's test Signature Secret from the page before the first `getSupportedWallets` call:

```typescript
const bt = BasisTheoryPushProvisioning('<SESSION_KEY>', {
  environment: 'mock',
});
await bt.loadNetworkSdk();
window.WebSDK.mock.configure({
  signatureSecret: '<tenant test signature secret>',
});
```

`WebSDKMockConfig`, when defined before the script loads, is read as the initial configuration. `WebSDK.mock.reset()` restores the defaults. `WebSDK.mock.config` reports the current options without the secret.

Use a dedicated test secret on a TEST tenant only: any script on the page can use it. Keep a separate tenant for the mock. A TEST tenant has a single sandbox credential slot, which is also where real sandbox credentials go, and those must never reach a browser.

| Option            | Default                      | Purpose                                                |
| ----------------- | ---------------------------- | ------------------------------------------------------ |
| `signatureSecret` | none, required               | Must match the tenant's active `web` Signature Secret. |
| `scenario`        | `success`                    | See below.                                             |
| `nonceTtlMs`      | `300000`                     | How long the session stays valid.                      |
| `resultDelayMs`   | `0`                          | Delay before a wallet button click reports its result. |
| `wallets`         | Apple and Google, `ELIGIBLE` | The wallets returned for the card.                     |

## Scenarios

| Scenario         | What the package reports                                                                                       |
| ---------------- | -------------------------------------------------------------------------------------------------------------- |
| `success`        | Each wallet resolves with `card_added`.                                                                        |
| `expired-nonce`  | The payload request is rejected with a `400` on `nonce`.                                                       |
| `lockout`        | `getSupportedWallets` rejects with `session_locked`.                                                           |
| `no-wallets`     | `getSupportedWallets` rejects with `no_wallets_available`.                                                     |
| `missing-button` | The wallet handler rejects with `button_not_found`. This also happens whenever a `buttonId` is not in the DOM. |
