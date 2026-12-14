import { mapProvisioningResult } from '~src/handlers/results';

describe('mapProvisioningResult', () => {
  it.each([
    ['VPPW_1200', 'success', 'card_added'],
    ['VPPW_1206', 'success', 'card_added_to_some_devices'],
    ['VPPW_1201', 'unknown', 'outcome_unknown'],
    ['VPPW_110001', 'unknown', 'outcome_unknown'],
    ['VPPW_110002', 'unknown', 'outcome_unknown'],
    ['VPPW_1202', 'error', 'provisioning_failed'],
    ['VPPW_9999', 'error', 'provisioning_failed'],
  ])('maps the Apple result %s to %s', (networkCode, status, code) => {
    expect(
      mapProvisioningResult(
        'APPLE',
        { result: { code: networkCode, message: 'm' } },
        'session_VMCP'
      )
    ).toEqual({
      wallet: 'APPLE',
      success: status === 'success',
      status,
      code,
      message: 'm',
      networkCode,
      networkCodes: [networkCode],
      nonFatalErrors: [],
      correlationId: 'session_VMCP',
    });
  });

  it.each([
    ['VPPW_2002', 'success', 'card_added'],
    ['VPPW_2003', 'success', 'card_added'],
    ['VPPW_2004', 'success', 'card_added'],
    ['VPPW_2005', 'partial', 'card_partially_added'],
    ['VPPW_2006', 'partial', 'card_partially_added'],
  ])('maps the Google result %s to %s', (networkCode, status, code) => {
    expect(
      mapProvisioningResult('GOOGLE', {
        result: {
          resultCodes: [{ code: networkCode, message: 'm' }],
          nonFatalErrors: [{ code: 'E1', message: 'n' }],
        },
      })
    ).toMatchObject({
      success: status === 'success',
      status,
      code,
      message: 'm',
      networkCodes: [networkCode],
      nonFatalErrors: [{ networkCode: 'E1', message: 'n' }],
    });
  });

  it('maps an Apple error with its correlation id', () => {
    expect(
      mapProvisioningResult(
        'APPLE',
        {
          error: {
            code: 'VPPW_ERROR_1444',
            message: 'd',
            correlationId: 'abc_VMCP',
          },
        },
        'session_VMCP'
      )
    ).toEqual({
      wallet: 'APPLE',
      success: false,
      status: 'error',
      code: 'provisioning_failed',
      message: 'd',
      networkCode: 'VPPW_ERROR_1444',
      networkCodes: ['VPPW_ERROR_1444'],
      nonFatalErrors: [],
      correlationId: 'abc_VMCP',
    });
  });

  it('maps every Google error code and falls back to the session correlation id', () => {
    expect(
      mapProvisioningResult(
        'GOOGLE',
        {
          error: {
            errorCodes: [
              { code: 'VPPW_ERROR_2007', message: 'd' },
              { code: 'VPPW_ERROR_2305', message: 'e' },
            ],
          },
        },
        'session_VMCP'
      )
    ).toMatchObject({
      success: false,
      status: 'error',
      code: 'provisioning_failed',
      message: 'd',
      networkCodes: ['VPPW_ERROR_2007', 'VPPW_ERROR_2305'],
      correlationId: 'session_VMCP',
    });
  });

  it('names the errors it knows', () => {
    expect(
      mapProvisioningResult('APPLE', { error: { code: 'VPPW_ERROR_004' } })
    ).toMatchObject({ status: 'error', code: 'no_wallets_available' });
  });

  it('reads codes reported under the other prefix', () => {
    expect(
      mapProvisioningResult('APPLE', { result: { code: 'VW_PP_1200' } })
    ).toMatchObject({
      success: true,
      code: 'card_added',
      networkCode: 'VW_PP_1200',
    });
    expect(
      mapProvisioningResult('APPLE', { result: { code: 'VW_PP_1201' } })
    ).toMatchObject({ status: 'unknown' });
  });

  it('never reports success for an error that carries a success code', () => {
    expect(
      mapProvisioningResult('APPLE', { error: { code: 'VPPW_1200' } })
    ).toMatchObject({ success: false, status: 'error' });
  });

  it('treats a missing or empty result as an error', () => {
    expect(mapProvisioningResult('APPLE', undefined)).toMatchObject({
      success: false,
      status: 'error',
      code: 'provisioning_failed',
      networkCodes: [],
    });
    expect(
      mapProvisioningResult('GOOGLE', { result: { resultCodes: [] } })
    ).toMatchObject({
      success: false,
      status: 'error',
      networkCode: undefined,
    });
  });
});
