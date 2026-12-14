# Web Push Provisioning

TypeScript browser SDK that wraps the card network's JavaScript SDK and exchanges its session nonce for an encrypted card payload through the Basis Theory API.

## Build & Test

```bash
yarn install
yarn build                              # prepare.js + generateTypes + parcel build
yarn test                               # Jest unit tests (jsdom)
yarn lint                               # ESLint
npx jest --testPathPattern="<pattern>"  # Targeted test
yarn test:coverage                      # Tests with coverage
```

Always verify fixes with targeted tests before considering done.

## Project Structure

- `src/index.ts` — Public factory `BasisTheoryPushProvisioning(apiKey, options)`
- `src/wallets.ts` — `getSupportedWallets` session flow, per-wallet handlers, logout
- `src/session.ts` — Nonce and payload exchange with `POST /push-provisioning`
- `src/handlers/networkSdk.ts` — Adapter seam over the network script's global (mock or live); the only place that knows where the network's methods live
- `src/handlers/results.ts` — Network result to `ProvisioningResult` mapping, with our own `code` values
- `src/handlers/loadScript.ts` — Script injection that waits for the global
- `src/constants.ts` — API hosts, network script URLs, header names
- `src/utils/` — HTTP client, logging, error mapping
- `test/` — Unit tests (Jest + jsdom)
- `examples/` — Integration samples
- `examples/wallet/` — Runnable wallet page and its stand-in backend (`yarn example`)
- `examples/mock/web_sdk.js` — Mock network SDK served from the dev CDN for dev and UAT (deployed copy lives in `cdn.basistheory.com` under `dev/javascript/push-provisioning/mock/`)
- `scripts/prepare.js` — Creates dist/package.json before the Parcel build

## Gotchas

- **Parcel bundler**: targets configured in `package.json` `"targets"`. Outputs: `dist/main/` (CJS), `dist/module/` (ESM), `dist/types/` (declarations), `dist/bundle/` (browser global).
- **The network script is network-hosted**: it is loaded by URL with the tenant's AppID and sets its global synchronously; wait for the global, not the script `load` event.
- **The network script binds the buttons**: setup attaches click listeners itself and replaces earlier bindings on every call, so the wallet flow re-sends every wallet set up in the session on each setup call, and handlers called in the same tick share one call (the wallet scripts refuse a second initialization of the same button). Handlers must be called before the click, not from it.
- **Result shapes**: Apple and Google report results in different shapes, and setting up a list of wallets always resolves with a status per wallet, so a resolved setup is not a successful one. `src/handlers/results.ts` and the adapter normalize both; keep the mock emitting the network's shapes.
- **Network-neutral public surface**: nothing a customer sees (option names, exported types, result and error `code` values, README, examples) names the card network or its codes. Raw codes leave the package only as the opaque `networkCode` fields. Keep new public names and docs neutral.
- **Mock in jsdom**: the mock needs `crypto.subtle` and `TextEncoder` from Node, and jsdom never executes injected scripts, so tests `require` the mock and add a `<script src>` tag matching the configured URL for `loadScript` to find it.
- **Wire format**: the Basis Theory API uses snake_case (`token_id`, `encrypted_card_payload`); the SDK exposes camelCase.
- **Size limits**: `size-limit` in `package.json` caps the main and module targets.
- **Husky git hooks**: `husky install` runs on `prepare`. CI disables with `HUSKY=0`.
- **`yarn` not `npm`**: yarn classic with `yarn.lock`.
- **Version in package.json**: CI pins it from the release tag via `make update-version` before publish.

## Release

`deploy-dev.yml` runs on every push to master: build, then a `v*` tag and GitHub pre-release. Promoting the pre-release to a release triggers `release.yml`: verify the tag, build, `npm publish` with trusted publishing (OIDC, `PROD` environment), and commit the version back to master. Published as `@basis-theory/web-push-provisioning`.
