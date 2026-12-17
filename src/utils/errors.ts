import { ERROR_CODES } from '~src/constants';

type ApiError = {
  title?: string;
  status?: number;
  detail?: string;
  errors?: Record<string, string[]>;
};

type BasisTheoryPushProvisioningError = Error & {
  title?: string;
  status?: number;
  detail?: string;
  errors?: Record<string, string[]>;
};

type ErrorCode =
  | 'session_locked'
  | 'session_invalid'
  | 'session_not_started'
  | 'no_wallets_available'
  | 'button_not_found'
  | 'network_error';

/**
 * An error raised while talking to the card network. `networkCode` is an
 * opaque code for support and can change: branch on `code`.
 */
type NetworkSdkError = Error & {
  code: ErrorCode;
  networkCode?: string;
  correlationId?: string;
};

const isApiError = (error: unknown): error is ApiError =>
  typeof error === 'object' &&
  error !== null &&
  ('title' in error || 'status' in error || 'detail' in error);

const createError = (apiError: ApiError): BasisTheoryPushProvisioningError => {
  const message =
    apiError.detail || apiError.title || 'An unknown error occurred';

  const error = new Error(message) as BasisTheoryPushProvisioningError;
  error.name = 'BasisTheoryPushProvisioningError';
  error.title = apiError.title;
  error.status = apiError.status;
  error.detail = apiError.detail;
  error.errors = apiError.errors;

  return error;
};

const processApiError = (apiError: ApiError): never => {
  throw createError(apiError);
};

// The same codes are reported under two prefixes.
const canonicalCode = (code?: string): string | undefined =>
  code?.replace(/^VW_PP_/u, 'VPPW_');

const errorCodeOf = <T extends string>(
  reported: string | undefined,
  fallback: T
): ErrorCode | T => {
  const code = canonicalCode(reported);

  return (
    (code && Object.hasOwn(ERROR_CODES, code) && ERROR_CODES[code]) || fallback
  );
};

const toNetworkSdkError = (cause: unknown): NetworkSdkError => {
  if (cause instanceof Error && cause.name === 'NetworkSdkError') {
    return cause as NetworkSdkError;
  }

  const source = (typeof cause === 'object' && cause !== null ? cause : {}) as {
    message?: unknown;
    code?: unknown;
    correlationId?: unknown;
  };
  const message =
    typeof source.message === 'string' && source.message
      ? source.message
      : typeof cause === 'string'
        ? cause
        : 'The network SDK reported an error';
  const networkCode = typeof source.code === 'string' ? source.code : undefined;

  const error = new Error(message, { cause }) as NetworkSdkError;
  error.name = 'NetworkSdkError';
  error.code = errorCodeOf(networkCode, 'network_error');
  error.networkCode = networkCode;
  error.correlationId =
    typeof source.correlationId === 'string' ? source.correlationId : undefined;

  return error;
};

export {
  canonicalCode,
  errorCodeOf,
  isApiError,
  processApiError,
  toNetworkSdkError,
};
export type {
  ApiError,
  BasisTheoryPushProvisioningError,
  ErrorCode,
  NetworkSdkError,
};
