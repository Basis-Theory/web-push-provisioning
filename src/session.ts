import {
  BT_CORRELATION_ID_HEADER_NAME,
  PUSH_PROVISIONING_PATH,
} from '~src/constants';
import { isApiError, processApiError } from '~src/utils/errors';
import type { HttpClient } from '~src/utils/http';

export type CardholderAddress = {
  line1: string;
  line2?: string;
  line3?: string;
  city: string;
  stateCode: string;
  postalCode: string;
  countryCode: string;
};

export type CardholderInfo = {
  name: string;
  phoneNumber: string;
  address: CardholderAddress;
};

export type CardArt = {
  imageId: string;
  termsId: string;
  profileId: string;
};

export type EncryptedCardPayloadRequest = {
  nonce: string;
  tokenId: string;
  cardholderInfo?: CardholderInfo;
  cardArt?: CardArt;
  correlationId?: string;
};

export type EncryptedCardPayloadResponse = {
  encryptedCardPayload: string;
  /**
   * Trace id the Basis Theory API answered with; it identifies the request in
   * Basis Theory's logs.
   */
  traceId?: string;
};

export const createRequestEncryptedCardPayload =
  (http: HttpClient) =>
  async ({
    nonce,
    tokenId,
    cardholderInfo,
    cardArt,
    correlationId,
  }: EncryptedCardPayloadRequest): Promise<EncryptedCardPayloadResponse> => {
    const response = await http.post(
      PUSH_PROVISIONING_PATH,
      {
        nonce,
        token_id: tokenId,
        cardholder_info: cardholderInfo && {
          name: cardholderInfo.name,
          phone_number: cardholderInfo.phoneNumber,
          address: {
            line1: cardholderInfo.address.line1,
            line2: cardholderInfo.address.line2,
            line3: cardholderInfo.address.line3,
            city: cardholderInfo.address.city,
            state_code: cardholderInfo.address.stateCode,
            postal_code: cardholderInfo.address.postalCode,
            country_code: cardholderInfo.address.countryCode,
          },
        },
        card_art: cardArt && {
          image_id: cardArt.imageId,
          terms_id: cardArt.termsId,
          profile_id: cardArt.profileId,
        },
      },
      correlationId
    );

    const body = (await response.json().catch(() => undefined)) as unknown;

    if (!response.ok) {
      processApiError(
        isApiError(body)
          ? { ...body, status: body.status ?? response.status }
          : {
              status: response.status,
              detail: `Payload request failed with status ${response.status}`,
            }
      );
    }

    const encryptedCardPayload = (
      body as { encrypted_card_payload?: unknown } | undefined
    )?.encrypted_card_payload;

    if (typeof encryptedCardPayload !== 'string' || !encryptedCardPayload) {
      return processApiError({
        status: response.status,
        detail:
          'The payload response did not include an encrypted card payload',
      });
    }

    return {
      encryptedCardPayload,
      traceId: response.headers.get(BT_CORRELATION_ID_HEADER_NAME) ?? undefined,
    };
  };
