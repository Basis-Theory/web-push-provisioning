# `web-push-provisioning`

Browser SDK that lets a cardholder add a Basis Theory vaulted card to Apple Pay or Google Wallet from a web page, without the card number ever reaching the page. It wraps the card network's JavaScript SDK and exchanges the network session nonce for an encrypted card payload through the Basis Theory API.

## Install

```bash
npm install @basis-theory/web-push-provisioning
```

## Usage

The page needs a button per wallet in the DOM before provisioning starts: the network SDK binds the click itself and opens the wallet's own window. Always show both wallets on web, since the cardholder may be adding the card to a different device.

```html
<button id="add-to-apple-wallet-button">Add to Apple Wallet</button>
<button id="add-to-google-wallet-button">Add to Google Wallet</button>
```

```typescript
import { BasisTheoryPushProvisioning } from '@basis-theory/web-push-provisioning';

const bt = BasisTheoryPushProvisioning('<SESSION_KEY>', {
  environment: 'sandbox', // or 'production'
  appId: '<APP_ID>',
});

// Loads the network script, starts a session, exchanges its nonce for an
// encrypted card payload through the Basis Theory API, and asks which
// wallets the card can be added to.
const { wallets, appleWallet, googleWallet } = await bt.getSupportedWallets(
  '<CARD_TOKEN_ID>',
  {
    // Leave it out when the card token stores these details.
    cardholderInfo: {
      name: 'Jane Doe',
      phoneNumber: '+1-512-555-0100',
      address: {
        line1: '5 Central Drive',
        city: 'Austin',
        stateCode: 'TX',
        postalCode: '78757',
        countryCode: 'US',
      },
    },
  }
);

// wallets -> [{ name: 'APPLE', logoUrl, status: 'ELIGIBLE' }, { name: 'GOOGLE', ... }]
// status is 'ELIGIBLE', 'PROVISIONED' or 'UNSUPPORTED'

// Each handler binds its button and resolves once the wallet reports back.
appleWallet?.().then(showResult);
googleWallet?.().then(showResult);

function showResult(result) {
  if (result.success) {
    // Card added. Call getSupportedWallets again to refresh the status.
  } else if (result.status === 'unknown') {
    // The outcome could not be confirmed: the card may still be added.
    // Ask the cardholder to check their device before retrying.
  } else {
    // result.status is 'partial' or 'error'; log result.correlationId for support.
  }
}
```

The key must be the `session_key` of a Basis Theory session that your backend authorized for this card, with a rule that grants `token:card:push-provision` on that one token id. A public key alone is rejected with `403`, and private keys must never be used in the browser. The [wallet example](examples/wallet/README.md) shows the session and the backend call.

### Options

| Option             | Description                                                                         |
| ------------------ | ----------------------------------------------------------------------------------- |
| `environment`      | `sandbox` (default), `production`, or `mock`; selects the network script.           |
| `appId`            | AppID issued to you during onboarding. Required for `sandbox` and `production`.     |
| `apiBaseUrl`       | Overrides the Basis Theory API host.                                                |
| `region`           | `us` or `eu`; selects a regional API host. `apiBaseUrl` takes precedence.           |
| `locale`           | Language for Google Wallet's window, for example `en-US`.                           |
| `networkSdkUrl`    | Overrides the network script URL, for example to point at a local copy of the mock. |
| `disableTelemetry` | Disables SDK telemetry.                                                             |

### `getSupportedWallets(cardTokenId, options?)`

| Option           | Description                                                                                                                                                                              |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `containerId`    | Element the network SDK renders into. When omitted a `web_sdk_container_id` div is appended to the body.                                                                                 |
| `correlationId`  | Sent to the Basis Theory API as `BT-TRACE-ID`.                                                                                                                                           |
| `cardholderInfo` | The cardholder's `name`, `phoneNumber` and `address` (`line1`, `line2`, `line3`, `city`, `stateCode`, `postalCode`, `countryCode`). Sent to the Basis Theory API and never to telemetry. |
| `cardArt`        | Mastercard card art for this card: `imageId`, `termsId` and `profileId`. Leave it out to use the default configured for the tenant.                                                      |

The wallets need the cardholder's name, phone number and billing address. Pass them as `cardholderInfo`, or store them on the card token as `cardholder_name` and a `billing_address` with `line1`, `city`, `state_code`, `postal_code`, `country_code` and `phone_number`. When both exist, `cardholderInfo` is used.

Returns `{ wallets, appleWallet, googleWallet }`. A handler is present only when that wallet was returned for the card. Failures from the network SDK reject with a `NetworkSdkError` carrying `code`, `networkCode` and `correlationId`; Basis Theory API errors reject with a `BasisTheoryPushProvisioningError` carrying the HTTP `status`. Anything else rejects with a plain `Error` that has no `code`: the network script did not load, the container is missing, the call was replaced by a newer `getSupportedWallets` or by `logout`, or the handler's session has ended.

`NetworkSdkError.code` is one of `session_locked` (too many attempts; wait before retrying), `session_invalid` (the session expired or was rejected; start again), `session_not_started`, `no_wallets_available` (the card cannot be added to any wallet), `button_not_found` (the wallet's button is not in the DOM) or `network_error`.

### Wallet handlers

Call a handler before the cardholder clicks, not from the click: it binds the button through the network SDK and resolves with a `ProvisioningResult` when the wallet flow completes. Call both handlers together, as in the example above: handlers called in the same tick are set up with a single network call.

| Option                         | Wallet | Description                                                                 |
| ------------------------------ | ------ | --------------------------------------------------------------------------- |
| `buttonId`                     | both   | Defaults to `add-to-apple-wallet-button` and `add-to-google-wallet-button`. |
| `provisionCardToGoogleAccount` | Google | Also save the card to the Google account. Defaults to `false`.              |
| `provisionDeviceToken`         | Google | Add the card to the cardholder's Android devices. Defaults to `true`.       |

At least one of the two Google options must stay `true`. `provisionCardToGoogleAccount` shares the card number with Google: enable it only when the network has configured it for your program and your page carries the cardholder disclosures and consent it requires. A handler rejects with a `NetworkSdkError` when its wallet cannot be set up (for example `button_not_found`); the other wallet's handler is not affected.

`ProvisioningResult`:

| Field            | Description                                                                                                                                          |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `success`        | `true` only when the card was reported as added.                                                                                                     |
| `status`         | `success`, `partial`, `unknown` or `error`.                                                                                                          |
| `code`           | `card_added`, `card_added_to_some_devices`, `card_partially_added`, `outcome_unknown`, `provisioning_failed`, or one of the `NetworkSdkError` codes. |
| `message`        | Message reported with the result, when there is one.                                                                                                 |
| `networkCode`    | Opaque code for support. Its values can change: do not branch on it.                                                                                 |
| `networkCodes`   | Every opaque code reported. Google Wallet can report more than one.                                                                                  |
| `nonFatalErrors` | Problems Google Wallet reported alongside a result that still went through, each with `networkCode` and `message`.                                   |
| `correlationId`  | Id of the attempt; support needs it.                                                                                                                 |
| `wallet`         | `APPLE` or `GOOGLE`.                                                                                                                                 |

`unknown` means the outcome could not be confirmed and the card may still reach the device, so do not present it as a failure. `card_added_to_some_devices` means the card was added to some of the Apple devices the cardholder selected. `card_partially_added` means Google Wallet added the card to the device or to the Google account, but not both.

Once any wallet reports a result the network session ends (`logout()`), so the other wallet's handler stays pending and the page should call `getSupportedWallets` again. The session also ends when the cardholder leaves the page, and on an explicit `bt.logout()`. Switching to another tab does not end it.

### Mock network SDK for dev and UAT

Until you have an AppID, the dev CDN serves a mock of the network script that works with the tenant's test Signature Secret. Dev and UAT integrations both load it from there with `environment: 'mock'`; no `appId` is needed. Configure the secret before the first `getSupportedWallets` call, either by defining `window.WebSDKMockConfig` before the script loads or by preloading the script:

```typescript
const bt = BasisTheoryPushProvisioning('<SESSION_KEY>', {
  environment: 'mock',
});
await bt.loadNetworkSdk();
window.WebSDK.mock.configure({
  signatureSecret: '<tenant test signature secret>',
});
```

See [`examples/mock/README.md`](examples/mock/README.md) for the scenarios and options.

## Prerequisites

- A Basis Theory tenant enabled for push provisioning. Basis Theory enables the feature, stores the tenant's network credentials, and turns on BIN details enrichment, which the payload needs to report the card's funding type.
- Card tokens with a card number and expiration, and the cardholder's name, phone number and billing address, passed as `cardholderInfo` or stored on the token.
- A tenant dedicated to mock testing, separate from the one that holds network-issued sandbox credentials.
- Wallet onboarding (Apple and Google) owned by the card program.

## Development

```bash
yarn install
yarn build
yarn test
yarn lint
```

See [`examples/`](examples/README.md) for integration samples, including a [runnable wallet page](examples/wallet/README.md).

## License

Apache-2.0
