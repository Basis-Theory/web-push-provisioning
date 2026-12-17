import { createRequestEncryptedCardPayload } from '~src/session';
import { createHttpClient } from '~src/utils/http';
import { createLogger } from '~src/utils/logging';

const jsonResponse = (status: number, body: unknown) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'BT-TRACE-ID': 'trace-1' }),
    json: () => Promise.resolve(body),
  }) as Response;

const cardholderInfo = {
  name: 'Jane Doe',
  phoneNumber: '+1-512-555-0100',
  address: {
    line1: '5 Central Drive',
    line2: 'Apt 11',
    city: 'Austin',
    stateCode: 'TX',
    postalCode: '78757',
    countryCode: 'US',
  },
};

describe('requestEncryptedCardPayload', () => {
  const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>();
  const requestEncryptedCardPayload = createRequestEncryptedCardPayload(
    createHttpClient(
      'key_test_123',
      createLogger({ disableTelemetry: true }),
      'https://api.flock-dev.com'
    )
  );

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it('posts the nonce and token id in snake_case and maps the response', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, { encrypted_card_payload: 'header.payload.signature' })
    );

    const result = await requestEncryptedCardPayload({
      nonce: 'enc-nonce',
      tokenId: 'token-id',
      cardholderInfo,
      cardArt: { imageId: 'image', termsId: 'terms', profileId: 'profile' },
      correlationId: 'corr-1',
    });

    expect(result).toEqual({
      encryptedCardPayload: 'header.payload.signature',
      traceId: 'trace-1',
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.flock-dev.com/push-provisioning');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      nonce: 'enc-nonce',
      token_id: 'token-id',
      cardholder_info: {
        name: 'Jane Doe',
        phone_number: '+1-512-555-0100',
        address: {
          line1: '5 Central Drive',
          line2: 'Apt 11',
          city: 'Austin',
          state_code: 'TX',
          postal_code: '78757',
          country_code: 'US',
        },
      },
      card_art: { image_id: 'image', terms_id: 'terms', profile_id: 'profile' },
    });
    expect(init.headers).toMatchObject({
      'BT-API-KEY': 'key_test_123',
      'BT-TRACE-ID': 'corr-1',
    });
  });

  it('surfaces problem details from the API as a typed error', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(400, {
        title: 'One or more validation errors occurred.',
        status: 400,
        errors: { nonce: ["'nonce' is expired"] },
      })
    );

    await expect(
      requestEncryptedCardPayload({
        nonce: 'old',
        tokenId: 'token-id',
        cardholderInfo,
      })
    ).rejects.toMatchObject({
      name: 'BasisTheoryPushProvisioningError',
      status: 400,
      errors: { nonce: ["'nonce' is expired"] },
    });
  });

  it('fails clearly when the API returns a non-problem error body', async () => {
    fetchMock.mockResolvedValue(jsonResponse(502, {}));

    await expect(
      requestEncryptedCardPayload({
        nonce: 'n',
        tokenId: 'token-id',
        cardholderInfo,
      })
    ).rejects.toMatchObject({
      name: 'BasisTheoryPushProvisioningError',
      status: 502,
      message: 'Payload request failed with status 502',
    });
  });

  it('keeps the status when the error body is not JSON', async () => {
    fetchMock.mockResolvedValue({
      ...jsonResponse(403, undefined),
      json: () =>
        Promise.reject(new SyntaxError('Unexpected end of JSON input')),
    } as Response);

    await expect(
      requestEncryptedCardPayload({ nonce: 'n', tokenId: 'token-id' })
    ).rejects.toMatchObject({
      name: 'BasisTheoryPushProvisioningError',
      status: 403,
    });
  });

  it('rejects a success response without a payload', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, {}));

    await expect(
      requestEncryptedCardPayload({ nonce: 'n', tokenId: 'token-id' })
    ).rejects.toThrow('did not include an encrypted card payload');
  });
});
