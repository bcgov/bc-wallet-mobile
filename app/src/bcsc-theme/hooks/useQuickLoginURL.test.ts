import * as useBCSCApiClient from '@/bcsc-theme/hooks/useBCSCApiClient'
import { useQuickLoginURL } from '@/bcsc-theme/hooks/useQuickLoginUrl'
import * as deviceAssertions from '@/bcsc-theme/utils/device-assertions'
import * as tokens from '@/bcsc-theme/utils/push-notification-tokens'
import { AppError } from '@/errors/appError'
import { ErrorRegistry } from '@/errors/errorRegistry'
import { AppEventCode } from '@/events/appEventCode'
import * as useAlertsModule from '@/hooks/useAlerts'
import * as Bifold from '@bifold/core'
import { mockAppError } from '@mocks/helpers/error'
import { renderHook } from '@testing-library/react-native'
import * as BcscCore from 'react-native-bcsc-core'

jest.mock('@/contexts/NavigationContainerContext', () => ({
  navigationRef: { isReady: () => false, getCurrentRoute: () => undefined },
}))

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn() }),
  createNavigatorFactory: jest.fn(),
}))
jest.mock('@bifold/core')
jest.mock('@/bcsc-theme/hooks/useBCSCApiClient')
jest.mock('@bcsc-theme/utils/push-notification-tokens')
jest.mock('@/bcsc-theme/utils/device-assertions')
jest.mock('@/hooks/useAlerts')

const failure = (step: string, technicalMessage: string, appEvent = AppEventCode.LOGIN_DEVICE_ERROR) =>
  expect.objectContaining({
    appEvent,
    technicalMessage: expect.stringContaining(technicalMessage),
    context: expect.objectContaining({
      failure_flow: 'quick_login',
      failure_step: step,
      failure_elapsed_ms: expect.any(Number),
    }),
  })

// The login hint is signed as the device's client, so the account needs its client ID
const registeredAccount = { clientID: 'client-id', issuer: 'issuer' } as any

describe('useQuickLoginURL', () => {
  beforeEach(() => {
    jest.resetAllMocks()
    jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue({} as any)
    // resetAllMocks clears the shared mock's defaults; the real wrapper always returns a promise
    jest.mocked(BcscCore).getAccountReadStatus = jest.fn().mockResolvedValue({ status: 'ok' })
    jest
      .mocked(BcscCore.isAccountRegistered)
      .mockImplementation(((account?: { clientID?: string } | null) => Boolean(account?.clientID)) as any)
  })

  it('should return error when no initiate login uri', async () => {
    const useClientMock = jest.mocked(useBCSCApiClient)
    const bifoldMock = jest.mocked(Bifold)

    useClientMock.useBCSCApiClient.mockReturnValue({ fetchJwkResult: jest.fn() } as any)
    bifoldMock.useServices.mockReturnValue([{ error: jest.fn() }] as any)

    const hook = renderHook(() => useQuickLoginURL())
    const result = await hook.result.current({ client_ref_id: 'test' })

    expect(result).toEqual({ success: false, error: failure('service_config', 'login unavailable') })
  })

  it('should return error when no client access token', async () => {
    const useClientMock = jest.mocked(useBCSCApiClient)
    const bifoldMock = jest.mocked(Bifold)

    useClientMock.useBCSCApiClient.mockReturnValue({ fetchJwkResult: jest.fn() } as any)
    bifoldMock.useServices.mockReturnValue([{ error: jest.fn() }] as any)

    const hook = renderHook(() => useQuickLoginURL())
    const result = await hook.result.current({ client_ref_id: 'test', initiate_login_uri: 'https://example.com' })

    expect(result).toEqual({ success: false, error: failure('access_token', 'access token') })
  })

  it('should return error when no notification tokens available', async () => {
    const useClientMock = jest.mocked(useBCSCApiClient)
    const bifoldMock = jest.mocked(Bifold)
    const bcscCoreMock = jest.mocked(BcscCore)
    const tokensMock = jest.mocked(tokens)

    const fetchJwkMock = jest.fn()
    bcscCoreMock.getAccount = jest.fn()
    tokensMock.getNotificationTokens = jest.fn()

    useClientMock.useBCSCApiClient.mockReturnValue({
      tokens: { access_token: true },
      fetchJwkResult: fetchJwkMock,
    } as any)
    bifoldMock.useServices.mockReturnValue([{ error: jest.fn() }] as any)

    const hook = renderHook(() => useQuickLoginURL())
    const result = await hook.result.current({ client_ref_id: 'test', initiate_login_uri: 'https://example.com' })

    expect(result).toEqual({ success: false, error: failure('notification_tokens', 'notification tokens') })

    expect(tokensMock.getNotificationTokens).toHaveBeenCalledTimes(1)
    expect(bcscCoreMock.getAccount).toHaveBeenCalledTimes(1)
    expect(fetchJwkMock).toHaveBeenCalledTimes(1)
  })

  it('records why the native account read returned nothing', async () => {
    const useClientMock = jest.mocked(useBCSCApiClient)
    const bifoldMock = jest.mocked(Bifold)
    const bcscCoreMock = jest.mocked(BcscCore)
    const tokensMock = jest.mocked(tokens)

    bcscCoreMock.getAccount = jest.fn().mockResolvedValue(null)
    bcscCoreMock.getAccountReadStatus = jest.fn().mockResolvedValue({
      status: 'account_decode_failed',
      environment: 'PROD',
      detail: 'NSCocoaErrorDomain:4864',
    })
    tokensMock.getNotificationTokens = jest.fn().mockResolvedValue({ fcmDeviceToken: 'fcm', deviceToken: null })

    useClientMock.useBCSCApiClient.mockReturnValue({
      tokens: { access_token: true },
      fetchJwkResult: jest.fn().mockResolvedValue({ jwk: {}, error: null }),
    } as any)
    bifoldMock.useServices.mockReturnValue([{ error: jest.fn() }] as any)

    const hook = renderHook(() => useQuickLoginURL())
    const result = await hook.result.current({ client_ref_id: 'test', initiate_login_uri: 'https://example.com' })

    expect(result).toEqual({ success: false, error: failure('account', 'account') })
    expect((result as { error: { context: unknown } }).error.context).toMatchObject({
      account_read_status: 'account_decode_failed',
      account_read_environment: 'PROD',
      account_read_detail: 'NSCocoaErrorDomain:4864',
    })
  })

  it('still reports the account failure when the read status lookup fails', async () => {
    const useClientMock = jest.mocked(useBCSCApiClient)
    const bifoldMock = jest.mocked(Bifold)
    const bcscCoreMock = jest.mocked(BcscCore)
    const tokensMock = jest.mocked(tokens)

    bcscCoreMock.getAccount = jest.fn().mockResolvedValue(null)
    bcscCoreMock.getAccountReadStatus = jest.fn().mockRejectedValue(new Error('not linked'))
    tokensMock.getNotificationTokens = jest.fn().mockResolvedValue(true)

    useClientMock.useBCSCApiClient.mockReturnValue({ tokens: { access_token: true }, fetchJwkResult: jest.fn() } as any)
    bifoldMock.useServices.mockReturnValue([{ error: jest.fn() }] as any)

    const hook = renderHook(() => useQuickLoginURL())
    const result = await hook.result.current({ client_ref_id: 'test', initiate_login_uri: 'https://example.com' })

    expect(result).toEqual({ success: false, error: failure('account', 'account') })
    expect(
      (result as { error: { context: Record<string, unknown> } }).error.context.account_read_status
    ).toBeUndefined()
  })

  it('should return error when no account available', async () => {
    const useClientMock = jest.mocked(useBCSCApiClient)
    const bifoldMock = jest.mocked(Bifold)
    const bcscCoreMock = jest.mocked(BcscCore)
    const tokensMock = jest.mocked(tokens)

    const fetchJwkMock = jest.fn()
    bcscCoreMock.getAccount = jest.fn()
    tokensMock.getNotificationTokens = jest.fn().mockResolvedValue(true)

    useClientMock.useBCSCApiClient.mockReturnValue({
      tokens: { access_token: true },
      fetchJwkResult: fetchJwkMock,
    } as any)
    bifoldMock.useServices.mockReturnValue([{ error: jest.fn() }] as any)

    const hook = renderHook(() => useQuickLoginURL())
    const result = await hook.result.current({ client_ref_id: 'test', initiate_login_uri: 'https://example.com' })

    expect(result).toEqual({ success: false, error: failure('account', 'account') })

    expect(tokensMock.getNotificationTokens).toHaveBeenCalledTimes(1)
    expect(bcscCoreMock.getAccount).toHaveBeenCalledTimes(1)
    expect(fetchJwkMock).toHaveBeenCalledTimes(1)
  })

  it('should return error, without signing anything, when the account has no registration', async () => {
    const useClientMock = jest.mocked(useBCSCApiClient)
    const bifoldMock = jest.mocked(Bifold)
    const bcscCoreMock = jest.mocked(BcscCore)
    const tokensMock = jest.mocked(tokens)

    // An account that exists but has not registered yet: it has no client ID
    bcscCoreMock.getAccount = jest.fn().mockResolvedValue({ issuer: 'issuer' })
    tokensMock.getNotificationTokens = jest.fn().mockResolvedValue(true)

    useClientMock.useBCSCApiClient.mockReturnValue({
      tokens: { access_token: true },
      fetchJwkResult: jest.fn().mockResolvedValue({ jwk: true }),
    } as any)
    bifoldMock.useServices.mockReturnValue([{ error: jest.fn() }] as any)

    const hook = renderHook(() => useQuickLoginURL())
    const result = await hook.result.current({ client_ref_id: 'test', initiate_login_uri: 'https://example.com' })

    expect(result).toEqual({ success: false, error: failure('account', 'no registration') })
    expect(deviceAssertions.createQuickLoginToken).not.toHaveBeenCalled()
  })

  it('should return error and show alert when no jwk available', async () => {
    const useClientMock = jest.mocked(useBCSCApiClient)
    const bifoldMock = jest.mocked(Bifold)
    const bcscCoreMock = jest.mocked(BcscCore)
    const tokensMock = jest.mocked(tokens)

    // fetchJwkResult resolves jwk null on exhaustion/empty-keys — see BCSCApiClient.fetchJwk's fail-closed path
    const fetchJwkMock = jest.fn().mockResolvedValue({ jwk: null, error: new Error('JWKS endpoint returned no keys') })
    bcscCoreMock.getAccount = jest.fn().mockResolvedValue(registeredAccount)
    tokensMock.getNotificationTokens = jest.fn().mockResolvedValue(true)
    const mockAlerts = { missingJwkAlert: jest.fn() }

    useClientMock.useBCSCApiClient.mockReturnValue({
      tokens: { access_token: true },
      fetchJwkResult: fetchJwkMock,
    } as any)
    bifoldMock.useServices.mockReturnValue([{ error: jest.fn() }] as any)
    jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue(mockAlerts as any)

    const hook = renderHook(() => useQuickLoginURL())
    const result = await hook.result.current({ client_ref_id: 'test', initiate_login_uri: 'https://example.com' })

    expect(result).toEqual({ success: false, handled: true })
    expect(mockAlerts.missingJwkAlert).toHaveBeenCalled()

    expect(tokensMock.getNotificationTokens).toHaveBeenCalledTimes(1)
    expect(bcscCoreMock.getAccount).toHaveBeenCalledTimes(1)
    expect(fetchJwkMock).toHaveBeenCalledTimes(1)
  })

  it('should return error and show alert when jwk fetch rejects with missing-jwk app error', async () => {
    const useClientMock = jest.mocked(useBCSCApiClient)
    const bifoldMock = jest.mocked(Bifold)
    const bcscCoreMock = jest.mocked(BcscCore)
    const tokensMock = jest.mocked(tokens)

    const mockError = mockAppError(AppEventCode.ERR_111_UNABLE_TO_VERIFY_MISSING_JWK)
    const fetchJwkMock = jest.fn().mockRejectedValue(mockError)
    bcscCoreMock.getAccount = jest.fn().mockResolvedValue(registeredAccount)
    tokensMock.getNotificationTokens = jest.fn().mockResolvedValue(true)
    const mockAlerts = { missingJwkAlert: jest.fn() }

    useClientMock.useBCSCApiClient.mockReturnValue({
      tokens: { access_token: true },
      fetchJwkResult: fetchJwkMock,
    } as any)
    bifoldMock.useServices.mockReturnValue([{ error: jest.fn() }] as any)
    jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue(mockAlerts as any)

    const hook = renderHook(() => useQuickLoginURL())
    const result = await hook.result.current({ client_ref_id: 'test', initiate_login_uri: 'https://example.com' })

    expect(result).toEqual({ success: false, handled: true })
    expect(mockAlerts.missingJwkAlert).toHaveBeenCalled()

    expect(tokensMock.getNotificationTokens).toHaveBeenCalledTimes(1)
    expect(bcscCoreMock.getAccount).toHaveBeenCalledTimes(1)
    expect(fetchJwkMock).toHaveBeenCalledTimes(1)
  })

  it('should return error when failed to create quick login JWT', async () => {
    const useClientMock = jest.mocked(useBCSCApiClient)
    const bifoldMock = jest.mocked(Bifold)
    const bcscCoreMock = jest.mocked(BcscCore)
    const tokensMock = jest.mocked(tokens)

    const fetchJwkMock = jest.fn().mockResolvedValue({ jwk: true })
    bcscCoreMock.getAccount = jest.fn().mockResolvedValue(registeredAccount)
    tokensMock.getNotificationTokens = jest.fn().mockResolvedValue(true)
    const jwtError = new Error('failed jwt')
    jest.mocked(deviceAssertions.createQuickLoginToken).mockRejectedValue(jwtError)

    useClientMock.useBCSCApiClient.mockReturnValue({
      tokens: { access_token: true },
      fetchJwkResult: fetchJwkMock,
    } as any)
    bifoldMock.useServices.mockReturnValue([{ error: jest.fn() }] as any)

    const hook = renderHook(() => useQuickLoginURL())
    const result = await hook.result.current({ client_ref_id: 'test', initiate_login_uri: 'https://example.com' })

    expect(result).toEqual({ success: false, error: failure('sign_jwt', 'failed jwt') })
    expect((result as { error: AppError }).error.cause).toBe(jwtError)

    expect(tokensMock.getNotificationTokens).toHaveBeenCalledTimes(1)
    expect(bcscCoreMock.getAccount).toHaveBeenCalledTimes(1)
    expect(fetchJwkMock).toHaveBeenCalledTimes(1)
    expect(deviceAssertions.createQuickLoginToken).toHaveBeenCalledTimes(1)
  })

  it('should attach the failed step and the JWK fetch cause to the missing jwk alert', async () => {
    const useClientMock = jest.mocked(useBCSCApiClient)
    const bifoldMock = jest.mocked(Bifold)
    const bcscCoreMock = jest.mocked(BcscCore)
    const tokensMock = jest.mocked(tokens)

    bcscCoreMock.getAccount = jest.fn().mockResolvedValue(registeredAccount)
    tokensMock.getNotificationTokens = jest.fn().mockResolvedValue(true)
    const jwkError = new Error('timeout of 15000ms exceeded')
    const mockAlerts = { missingJwkAlert: jest.fn() }

    useClientMock.useBCSCApiClient.mockReturnValue({
      tokens: { access_token: true },
      fetchJwkResult: jest.fn().mockResolvedValue({ jwk: null, error: jwkError }),
    } as any)
    bifoldMock.useServices.mockReturnValue([{ error: jest.fn() }] as any)
    jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue(mockAlerts as any)

    const hook = renderHook(() => useQuickLoginURL())
    await hook.result.current({ client_ref_id: 'test', initiate_login_uri: 'https://example.com' })

    expect(mockAlerts.missingJwkAlert).toHaveBeenCalledWith(
      failure('jwks', 'timeout of 15000ms', AppEventCode.ERR_111_UNABLE_TO_VERIFY_MISSING_JWK)
    )
    expect(mockAlerts.missingJwkAlert.mock.calls[0][0].cause).toBe(jwkError)
  })

  it('should keep the native error code when signing fails', async () => {
    const useClientMock = jest.mocked(useBCSCApiClient)
    const bifoldMock = jest.mocked(Bifold)
    const bcscCoreMock = jest.mocked(BcscCore)
    const tokensMock = jest.mocked(tokens)

    bcscCoreMock.getAccount = jest.fn().mockResolvedValue(registeredAccount)
    tokensMock.getNotificationTokens = jest.fn().mockResolvedValue(true)
    jest
      .mocked(deviceAssertions.createQuickLoginToken)
      .mockRejectedValue(Object.assign(new Error('No keys available'), { code: 'E_NO_KEYS_FOUND' }))

    useClientMock.useBCSCApiClient.mockReturnValue({
      tokens: { access_token: true },
      fetchJwkResult: jest.fn().mockResolvedValue({ jwk: true }),
    } as any)
    bifoldMock.useServices.mockReturnValue([{ error: jest.fn() }] as any)

    const hook = renderHook(() => useQuickLoginURL())
    const result = await hook.result.current({ client_ref_id: 'test', initiate_login_uri: 'https://example.com' })

    expect(result).toEqual({ success: false, error: failure('sign_jwt', 'E_NO_KEYS_FOUND: No keys available') })
  })

  it('should report the step when reading the account rejects', async () => {
    const useClientMock = jest.mocked(useBCSCApiClient)
    const bifoldMock = jest.mocked(Bifold)
    const bcscCoreMock = jest.mocked(BcscCore)
    const tokensMock = jest.mocked(tokens)

    bcscCoreMock.getAccount = jest.fn().mockRejectedValue(new Error('storage read failed'))
    tokensMock.getNotificationTokens = jest.fn().mockResolvedValue(true)

    useClientMock.useBCSCApiClient.mockReturnValue({
      tokens: { access_token: true },
      fetchJwkResult: jest.fn().mockResolvedValue({ jwk: true }),
    } as any)
    bifoldMock.useServices.mockReturnValue([{ error: jest.fn() }] as any)

    const hook = renderHook(() => useQuickLoginURL())
    const result = await hook.result.current({ client_ref_id: 'test', initiate_login_uri: 'https://example.com' })

    expect(result).toEqual({ success: false, error: failure('account', 'storage read failed') })
  })

  it('should report a handled error as handled, so the caller does not alert a second time', async () => {
    const useClientMock = jest.mocked(useBCSCApiClient)
    const bifoldMock = jest.mocked(Bifold)
    const bcscCoreMock = jest.mocked(BcscCore)
    const tokensMock = jest.mocked(tokens)

    const handledError = AppError.fromErrorDefinition(ErrorRegistry.SERVER_ERROR, { track: false })
    handledError.handled = true
    bcscCoreMock.getAccount = jest.fn().mockRejectedValue(handledError)
    tokensMock.getNotificationTokens = jest.fn().mockResolvedValue(true)

    useClientMock.useBCSCApiClient.mockReturnValue({
      tokens: { access_token: true },
      fetchJwkResult: jest.fn().mockResolvedValue({ jwk: true }),
    } as any)
    bifoldMock.useServices.mockReturnValue([{ error: jest.fn() }] as any)

    const hook = renderHook(() => useQuickLoginURL())
    const result = await hook.result.current({ client_ref_id: 'test', initiate_login_uri: 'https://example.com' })

    expect(result).toEqual({ success: false, handled: true })
    // Labeled in place, so the report from the alert already shown says where it failed
    expect(handledError.handled).toBe(true)
    expect(handledError.context).toMatchObject({ failure_flow: 'quick_login', failure_step: 'account' })
  })

  it('should return the quick login URL', async () => {
    const useClientMock = jest.mocked(useBCSCApiClient)
    const bifoldMock = jest.mocked(Bifold)
    const bcscCoreMock = jest.mocked(BcscCore)
    const tokensMock = jest.mocked(tokens)

    const fetchJwkMock = jest.fn().mockResolvedValue({ jwk: 'jwk' })
    bcscCoreMock.getAccount = jest.fn().mockResolvedValue({ clientID: 'client-id', issuer: 'issuer' } as any)
    tokensMock.getNotificationTokens = jest.fn().mockResolvedValue({ fcmDeviceToken: 'fcm', deviceToken: 'apns' })
    jest.mocked(deviceAssertions.createQuickLoginToken).mockResolvedValue('test-jwt')

    useClientMock.useBCSCApiClient.mockReturnValue({
      tokens: { access_token: 'access-token' },
      fetchJwkResult: fetchJwkMock,
    } as any)
    bifoldMock.useServices.mockReturnValue([{ error: jest.fn() }] as any)

    const hook = renderHook(() => useQuickLoginURL())
    const result = await hook.result.current({ client_ref_id: 'test', initiate_login_uri: 'https://example.com' })

    expect(result).toEqual({ success: true, url: `https://example.com?login_hint=${encodeURIComponent('test-jwt')}` })

    expect(tokensMock.getNotificationTokens).toHaveBeenCalledTimes(1)
    expect(bcscCoreMock.getAccount).toHaveBeenCalledTimes(1)
    expect(fetchJwkMock).toHaveBeenCalledTimes(1)
    expect(deviceAssertions.createQuickLoginToken).toHaveBeenCalledTimes(1)
    expect(deviceAssertions.createQuickLoginToken).toHaveBeenCalledWith({
      accessToken: 'access-token',
      clientId: 'client-id',
      issuer: 'issuer',
      clientRefId: 'test',
      jwk: 'jwk',
      tokens: { fcmDeviceToken: 'fcm', deviceToken: 'apns' },
    })
  })
})
