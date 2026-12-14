import {
  PROVISIONING_PARTIAL_CODES,
  PROVISIONING_SOME_DEVICES_CODES,
  PROVISIONING_SUCCESS_CODES,
  PROVISIONING_UNKNOWN_CODES,
  Wallet,
} from '~src/constants';
import type {
  NetworkProvisioningResult,
  NetworkResultCode,
} from '~src/handlers/networkSdk';
import { ErrorCode, canonicalCode, errorCodeOf } from '~src/utils/errors';

export type ProvisioningStatus = 'success' | 'partial' | 'unknown' | 'error';

export type ProvisioningCode =
  | 'card_added'
  | 'card_added_to_some_devices'
  | 'card_partially_added'
  | 'outcome_unknown'
  | 'provisioning_failed'
  | ErrorCode;

export type NonFatalError = {
  networkCode?: string;
  message?: string;
};

export type ProvisioningResult = {
  wallet: Wallet;
  success: boolean;
  /**
   * `unknown` means the outcome could not be confirmed and the card may still
   * be added to the device; ask the cardholder to check before retrying.
   */
  status: ProvisioningStatus;
  code: ProvisioningCode;
  message?: string;
  /**
   * Opaque code for support. Its values can change: do not branch on it.
   */
  networkCode?: string;
  networkCodes: string[];
  /**
   * Problems Google Wallet reported alongside a result that still went
   * through.
   */
  nonFatalErrors: NonFatalError[];
  /**
   * Id of the attempt. Log it: support needs it.
   */
  correlationId?: string;
};

const includes = (codes: readonly string[], code?: string): boolean =>
  code !== undefined && codes.includes(code);

const outcomeOf = (
  reported?: string
): [ProvisioningStatus, ProvisioningCode] => {
  const code = canonicalCode(reported);

  if (includes(PROVISIONING_SOME_DEVICES_CODES, code)) {
    return ['success', 'card_added_to_some_devices'];
  }
  if (includes(PROVISIONING_SUCCESS_CODES, code)) {
    return ['success', 'card_added'];
  }
  if (includes(PROVISIONING_PARTIAL_CODES, code)) {
    return ['partial', 'card_partially_added'];
  }
  if (includes(PROVISIONING_UNKNOWN_CODES, code)) {
    return ['unknown', 'outcome_unknown'];
  }

  return ['error', 'provisioning_failed'];
};

const reported = (
  entries: (NetworkResultCode | undefined)[]
): NetworkResultCode[] =>
  entries.filter((entry): entry is NetworkResultCode =>
    Boolean(entry?.code || entry?.message)
  );

export const mapProvisioningResult = (
  wallet: Wallet,
  result: NetworkProvisioningResult | undefined,
  fallbackCorrelationId?: string
): ProvisioningResult => {
  const raw = result ?? {};
  const { error } = raw;
  const outcome = raw.result ?? {};

  const entries = reported(
    error ? (error.errorCodes ?? [error]) : (outcome.resultCodes ?? [outcome])
  );
  const [first] = entries;
  const [status, code]: [ProvisioningStatus, ProvisioningCode] = error
    ? ['error', errorCodeOf(first?.code, 'provisioning_failed')]
    : outcomeOf(first?.code);

  return {
    wallet,
    success: status === 'success',
    status,
    code,
    message: first?.message,
    networkCode: first?.code,
    networkCodes: entries.flatMap((entry) => (entry.code ? [entry.code] : [])),
    nonFatalErrors: error
      ? []
      : reported(outcome.nonFatalErrors ?? []).map((entry) => ({
          networkCode: entry.code,
          message: entry.message,
        })),
    correlationId:
      error?.correlationId ?? outcome.correlationId ?? fallbackCorrelationId,
  };
};
