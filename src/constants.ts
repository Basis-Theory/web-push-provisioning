export const BT_API_KEY_HEADER_NAME = 'BT-API-KEY';

export const BT_CORRELATION_ID_HEADER_NAME = 'BT-TRACE-ID';

export const API_BASE_URL = 'https://api.basistheory.com';

export const REGIONAL_API_BASE_URLS: Record<string, string> = {
  eu: 'https://api.eu.basistheory.com',
  us: 'https://api.us.basistheory.com',
};

export const API_ENVIRONMENTS: [hostSuffix: string, env: string][] = [
  ['api.test.basistheory.com', 'uat'],
  ['.btsandbox.com', 'uat'],
  ['.flock-dev.com', 'dev'],
  ['.basistheory.com', 'prod'],
];

export const PUSH_PROVISIONING_PATH = '/push-provisioning';

export const ENVIRONMENTS = ['sandbox', 'production', 'mock'] as const;

export type Environment = (typeof ENVIRONMENTS)[number];

export const NETWORK_SDK_MOCK_URL =
  'https://cdn.flock-dev.com/javascript/push-provisioning/mock/web_sdk.js';

export const NETWORK_SDK_BASE_URLS: Record<Environment, string> = {
  sandbox: 'https://sbx.digitalcardservice.com/web-sdk/V1/web_sdk.js',
  production: 'https://js.digitalcardservice.com/web-sdk/V1/web_sdk.js',
  mock: NETWORK_SDK_MOCK_URL,
};

export const NETWORK_SDK_GLOBAL_NAME = 'WebSDK';

export const NETWORK_SDK_CONTAINER_ID = 'web_sdk_container_id';

export const WALLETS = {
  APPLE: 'APPLE',
  GOOGLE: 'GOOGLE',
} as const;

export type Wallet = (typeof WALLETS)[keyof typeof WALLETS];

export const DEFAULT_BUTTON_IDS: Record<Wallet, string> = {
  APPLE: 'add-to-apple-wallet-button',
  GOOGLE: 'add-to-google-wallet-button',
};

export const PROVISIONING_SOME_DEVICES_CODES = ['VPPW_1206'] as const;

export const PROVISIONING_SUCCESS_CODES = [
  'VPPW_1200',
  'VPPW_2002',
  'VPPW_2003',
  'VPPW_2004',
] as const;

export const PROVISIONING_PARTIAL_CODES = ['VPPW_2005', 'VPPW_2006'] as const;

export const PROVISIONING_UNKNOWN_CODES = [
  'VPPW_1201',
  'VPPW_110001',
  'VPPW_110002',
] as const;

export const SETUP_FAILURE = 'SETUP_FAILURE';

export const ERROR_CODES: Partial<
  Record<
    string,
    | 'session_locked'
    | 'session_invalid'
    | 'session_not_started'
    | 'no_wallets_available'
    | 'button_not_found'
  >
> = {
  VDC_ERROR_409: 'session_locked',
  VDC_ERROR_401: 'session_invalid',
  VDC_ERROR_403: 'session_invalid',
  VW_ERROR_427: 'session_not_started',
  VPPW_ERROR_004: 'no_wallets_available',
  VPPW_ERROR_002: 'button_not_found',
};
