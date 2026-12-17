import { toNetworkSdkError } from '~src/utils/errors';

describe('toNetworkSdkError', () => {
  it.each([
    ['an Error', Object.assign(new Error('Locked'), { code: 'VDC_ERROR_409' })],
    ['a plain object', { code: 'VDC_ERROR_409', message: 'Locked' }],
    [
      'a read-only error',
      Object.freeze(
        Object.assign(new Error('Locked'), { code: 'VDC_ERROR_409' })
      ),
    ],
  ])('converts %s', (_, cause) => {
    expect(toNetworkSdkError(cause)).toMatchObject({
      name: 'NetworkSdkError',
      code: 'session_locked',
      networkCode: 'VDC_ERROR_409',
      message: 'Locked',
    });
  });

  it.each([
    ['a string', 'boom', 'boom'],
    ['nothing', undefined, 'The network SDK reported an error'],
    [
      'an unknown code',
      { code: 'constructor' },
      'The network SDK reported an error',
    ],
  ])('falls back to network_error for %s', (_, cause, message) => {
    expect(toNetworkSdkError(cause)).toMatchObject({
      name: 'NetworkSdkError',
      code: 'network_error',
      message,
    });
  });

  it('reports an expired network session as session_invalid', () => {
    expect(toNetworkSdkError({ code: 'VDC_ERROR_401' }).code).toBe(
      'session_invalid'
    );
  });
});
