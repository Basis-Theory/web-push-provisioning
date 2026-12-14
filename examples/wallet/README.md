# Wallet page example

A runnable page that adds a card to Apple Wallet or Google Wallet with `@basis-theory/web-push-provisioning`, plus the one backend call the flow needs. It runs against the [mock network SDK](../mock/README.md) by default, so it works before you have an AppID.

| File         | Role                                                                                                                  |
| ------------ | --------------------------------------------------------------------------------------------------------------------- |
| `index.html` | The wallet screen: sign-in gate, SDK container, both wallet buttons, result panel.                                    |
| `wallet.js`  | Browser flow: session, `getSupportedWallets`, wallet handlers, confirmation, retry.                                   |
| `server.mjs` | Stand-in for your backend: serves the page, authorizes the session for one card and returns the cardholder's details. |

## Run it

You need a TEST tenant enabled for push provisioning, with a push provisioning source, `web` credentials configured for the sandbox environment and BIN details enrichment turned on (the payload needs the card's funding type). Basis Theory sets these up for the tenant. You also need two applications:

- a public application, used by the page to create a session;
- a private application with `token:create` and `token:card:push-provision`, used by the server to create a sample card token and authorize the session.

```bash
yarn install
yarn build

BT_PUBLIC_API_KEY=<public key> \
BT_PRIVATE_API_KEY=<private key> \
PUSH_PROVISIONING_SIGNATURE_SECRET=<tenant test signature secret> \
yarn example
```

Open <http://127.0.0.1:4173>. The server listens on loopback only, because it holds the private key.

| Variable                             | Default                                 | Purpose                                                                       |
| ------------------------------------ | --------------------------------------- | ----------------------------------------------------------------------------- |
| `BT_PUBLIC_API_KEY`                  | required                                | Public application key. Sent to the browser.                                  |
| `BT_PRIVATE_API_KEY`                 | required                                | Private application key. Stays on the server.                                 |
| `BT_API_URL`                         | `https://api.test.basistheory.com`      | Basis Theory API host.                                                        |
| `PUSH_PROVISIONING_ENVIRONMENT`      | `mock`                                  | `mock`, `sandbox` or `production`.                                            |
| `PUSH_PROVISIONING_SIGNATURE_SECRET` | required for `mock`                     | The tenant's active `web` Signature Secret. The mock signs its nonce with it. |
| `PUSH_PROVISIONING_APP_ID`           | required for `sandbox` and `production` | AppID issued to you during onboarding.                                        |
| `CARD_TOKEN_ID`                      | a sample card created on startup        | Card token to provision. It must store the cardholder's details.              |
| `PORT`                               | `4173`                                  | Port the example listens on.                                                  |

With the mock, the Signature Secret is sent to the browser. Use a dedicated test secret on a TEST tenant only, and keep that tenant for mock work: a TEST tenant has a single sandbox credential slot, so a tenant that holds network-issued sandbox credentials must never be used with the mock. Append `?scenario=<name>` to the URL to try the mock's [failure scenarios](../mock/README.md#scenarios), for example `?scenario=no-wallets`.

## What the page shows

1. **Strong authentication comes first.** The Sign in button stands in for your portal's login. Start provisioning only for an authenticated member.
2. **Session.** The page creates a Basis Theory session with the public key and sends its `nonce` to the backend. The backend authorizes the session with a `token:card:push-provision` rule scoped to the one card token by its id, so the session key cannot generate a payload for any other card.
3. **Wallets.** The page passes the cardholder's name, phone number and billing address, which it got from the backend, as `cardholderInfo`. `getSupportedWallets` loads the network script into the `web_sdk_container_id` element, exchanges its nonce for an encrypted card payload and returns the wallets the card can be added to. A page whose card tokens store those details leaves `cardholderInfo` out, which is what the example does when you set `CARD_TOKEN_ID`.
4. **Buttons.** `add-to-apple-wallet-button` and `add-to-google-wallet-button` are always in the DOM with those ids, and both wallets are always shown: the member may be adding the card to a different device. The network SDK binds the click, so the page calls each wallet handler before the click and only enables the button afterwards.
5. **Result.** Each handler resolves with a `ProvisioningResult`. On success the page shows a confirmation; on a partial, unknown or failed result it shows the code, the correlation id and a retry. Either way the network session has ended, so the next attempt starts again from a new session.

## Rules to carry into your page

- **Do not close or navigate away from the page while a wallet window is open.** Apple and Google open their own windows, and provisioning can still succeed after the member dismisses them. Leaving the page ends the network session and loses the result. The example warns through `beforeunload` from the wallet button click until the result arrives; keep single-page-app route changes out of that window too.
- **Google's button is a Google-hosted image.** Load it from `https://pay.google.com/gp/v/a/pushprovisioning/saveButtonImage?hl=en-US` at a height of 46 px and reserve 100 to 300 px of width: the width changes with the locale in `hl`, so do not fix it.
- **Apple's button here is a placeholder.** The real asset comes from Apple Business Register during the implementation project. Swap it in and follow Apple's brand guidelines. They forbid a dimmed badge, so the example hides a wallet button while it is not ready and never greys it out.
- **Saving the card to the Google account is on in this example only.** The page passes `provisionCardToGoogleAccount: true` so both Google paths get exercised. It shares the card number with Google, so a real page turns it on only after it is enabled for the program and the page shows the cardholder disclosures it requires.
- **Show each wallet's name, and its logo when one is returned.** The example labels each wallet and adds `logoUrl` from `getSupportedWallets` when present. Do not draw your own wallet icons.
- **Log `correlationId`.** Support needs it to trace an attempt.
