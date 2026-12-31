import BCSCApiClient, { CLOCK_CHECK_MAX_WAIT_MS } from '@/bcsc-theme/api/client'
import { loadPersistedJwk, persistJwk } from '@/bcsc-theme/api/jwk-cache'
import { createRefreshTokenRequestBody } from '@/bcsc-theme/utils/token-request-bodies'
import { BCSC_API_TIMEOUT_MS, JWK_CACHE_TTL_MS } from '@/constants'
import { AppError } from '@/errors/appError'
import { ErrorCategory } from '@/errors/errorRegistry'
import { AppEventCode } from '@/events/appEventCode'
import { BCSCEventTypes } from '@/events/eventTypes'
import { localization } from '@/localization'
import { Analytics } from '@/utils/analytics/analytics-singleton'
import { initLanguages } from '@bifold/core'
import { AxiosError } from 'axios'
import { jwtDecode } from 'jwt-decode'
import { DeviceEventEmitter, Platform } from 'react-native'
import {
  beginBackgroundTask,
  endBackgroundTask,
  getAccount,
  getTokenWithDiagnostics,
  NativeAccount,
  TokenType,
} from 'react-native-bcsc-core'

jest.mock('jwt-decode', () => ({
  jwtDecode: jest.fn(),
}))

jest.mock('@/bcsc-theme/api/jwk-cache')

jest.mock('@/bcsc-theme/utils/token-request-bodies', () => ({
  createRefreshTokenRequestBody: jest.fn(),
}))

const createMockLogger = () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() })

describe('BCSC Client', () => {
  beforeAll(() => {
    initLanguages(localization)
  })

  beforeEach(() => {
    jest.mocked(createRefreshTokenRequestBody).mockResolvedValue('mock-request-body')
  })

  // Several tests spy on BCSCApiClient.prototype.fetchTokens; without this the spy leaks
  // into every later describe in the file.
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('should set Content-Type default header to application/json with charset=utf-8', () => {
    const mockLogger = createMockLogger()
    const client = new BCSCApiClient('https://example.com', mockLogger as any)

    expect(client.client.defaults.headers['Content-Type']).toBe('application/json; charset=utf-8')
  })

  it('should set the default request timeout above the 60s reverse proxy timeout', () => {
    const mockLogger = createMockLogger()
    const client = new BCSCApiClient('https://example.com', mockLogger as any)

    expect(client.client.defaults.timeout).toBe(BCSC_API_TIMEOUT_MS)
    expect(BCSC_API_TIMEOUT_MS).toBeGreaterThan(60_000)
  })

  it('should set User-Agent default header', () => {
    const mockLogger = createMockLogger()
    const client = new BCSCApiClient('https://example.com', mockLogger as any)

    expect(client.client.defaults.headers['User-Agent']).toBeDefined()
  })

  // Rejects every request with an AxiosError carrying the given status, so the response
  // interceptor runs against a realistic error shape without a real HTTP call. The code
  // has to track the status the way axios' settle.js does — axios-error-utils routes
  // ERR_BAD_REQUEST through the per-status client mapping and ERR_BAD_RESPONSE straight
  // to SERVER_ERROR, so a hardcoded code silently mis-maps every 4xx.
  const rejectWithStatus = (status: number, statusText: string) => (config: any) =>
    Promise.reject(
      new AxiosError('Request failed', status >= 500 ? 'ERR_BAD_RESPONSE' : 'ERR_BAD_REQUEST', config, null, {
        status,
        data: {},
        statusText,
        headers: {} as any,
        config,
      })
    )

  it('should suppress logging for status codes if suppressStatusCodeLogs prop is set', async () => {
    const mockLogger = createMockLogger()
    const baseURL = 'https://example.com'

    const client = new BCSCApiClient(baseURL, mockLogger as any)

    client.client.defaults.adapter = rejectWithStatus(404, 'Not Found')

    const axiosGetSpy = jest.spyOn(client.client, 'get')

    await expect(
      client.get('/endpoint', { suppressStatusCodeLogs: [404], skipBearerAuth: true })
    ).rejects.toBeInstanceOf(AppError)

    expect(axiosGetSpy).toHaveBeenCalledWith(
      '/endpoint',
      expect.objectContaining({
        suppressStatusCodeLogs: [404],
      })
    )

    expect(mockLogger.error).not.toHaveBeenCalled()
  })

  it('should log error for status codes not in suppressStatusCodeLogs', async () => {
    const mockLogger = createMockLogger()
    const baseURL = 'https://example.com'

    const client = new BCSCApiClient(baseURL, mockLogger as any)

    client.client.defaults.adapter = rejectWithStatus(500, 'Internal Server Error')

    const axiosGetSpy = jest.spyOn(client.client, 'get')

    await expect(
      client.get('/endpoint', { suppressStatusCodeLogs: [404], skipBearerAuth: true })
    ).rejects.toBeInstanceOf(AppError)

    expect(axiosGetSpy).toHaveBeenCalledWith(
      '/endpoint',
      expect.objectContaining({
        suppressStatusCodeLogs: [404],
      })
    )

    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.stringContaining('[BCSCApiClient]'),
      expect.objectContaining({ code: expect.any(String) })
    )
  })

  describe('uploadLogContext', () => {
    const uploadLogContext = {
      media_kind: 'image' as const,
      media_stage: 'binary' as const,
      media_bytes: 1234,
      media_format: 'image/jpeg' as const,
    }

    it('carries uploadLogContext in the error context on a 4xx/5xx failure', async () => {
      const mockLogger = { error: jest.fn(), info: jest.fn() }
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      client.client.defaults.adapter = (config: any) => {
        return Promise.reject(
          new AxiosError('Request failed', 'ERR_BAD_RESPONSE', config, null, {
            status: 500,
            data: {},
            statusText: 'Internal Server Error',
            headers: {} as any,
            config,
          })
        )
      }

      try {
        await client.get('/endpoint', { skipBearerAuth: true, uploadLogContext })
        expect(true).toBe(false) // Force fail if no error is thrown
      } catch (error) {
        expect(mockLogger.error).toHaveBeenCalledWith(
          expect.stringContaining('[BCSCApiClient]'),
          expect.objectContaining({ context: expect.objectContaining(uploadLogContext) })
        )
        // context is what downstream log/report consumers serialize via toJSON().
        expect((error as AppError).toJSON().context).toEqual(expect.objectContaining(uploadLogContext))
      }
    })

    it('still carries the fields on a network-style failure with no response', async () => {
      const mockLogger = { error: jest.fn(), info: jest.fn() }
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      client.client.defaults.adapter = (config: any) => {
        return Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK', config, null, undefined))
      }

      try {
        await client.get('/endpoint', { skipBearerAuth: true, uploadLogContext })
        expect(true).toBe(false) // Force fail if no error is thrown
      } catch (error) {
        expect(mockLogger.error).toHaveBeenCalledWith(
          expect.stringContaining('[BCSCApiClient]'),
          expect.objectContaining({ context: expect.objectContaining(uploadLogContext) })
        )
        // context is what downstream log/report consumers serialize via toJSON().
        expect((error as AppError).toJSON().context).toEqual(expect.objectContaining(uploadLogContext))
      }
    })

    it('logs no media_* keys for a failing request with no uploadLogContext', async () => {
      const mockLogger = { error: jest.fn(), info: jest.fn() }
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      client.client.defaults.adapter = (config: any) => {
        return Promise.reject(
          new AxiosError('Request failed', 'ERR_BAD_RESPONSE', config, null, {
            status: 500,
            data: {},
            statusText: 'Internal Server Error',
            headers: {} as any,
            config,
          })
        )
      }

      try {
        await client.get('/endpoint', { skipBearerAuth: true })
        expect(true).toBe(false) // Force fail if no error is thrown
      } catch {
        const loggedContext = mockLogger.error.mock.calls[0][1].context
        expect(Object.keys(loggedContext).some((key) => key.startsWith('media_'))).toBe(false)
      }
    })
  })

  describe('getTokensForRefreshToken', () => {
    it('should return the promise if already exists', async () => {
      const mockLogger = createMockLogger()
      const baseURL = 'https://example.com'

      const client = new BCSCApiClient(baseURL, mockLogger as any)

      client.tokensPromise = Promise.resolve('tokens') as any

      const tokensPromise1 = client.getTokensForRefreshToken('refreshToken1')
      const tokensPromise2 = client.getTokensForRefreshToken('refreshToken2')

      expect(await tokensPromise1).toBe('tokens')
      expect(await tokensPromise2).toBe('tokens')
    })

    it('should fetch new tokens if no existing promise', async () => {
      const mockLogger = createMockLogger()
      const baseURL = 'https://example.com'

      const client = new BCSCApiClient(baseURL, mockLogger as any)

      const mockTokens = {
        access_token: 'accessToken',
        refresh_token: 'refreshToken',
      }

      const privateFetchTokens = jest.spyOn(BCSCApiClient.prototype as any, 'fetchTokens').mockResolvedValue(mockTokens)

      const tokens = client.getTokensForRefreshToken('refreshToken1')
      expect(client.tokensPromise).toBeInstanceOf(Promise)
      expect(client.tokens).toBeUndefined()

      await tokens

      expect(privateFetchTokens).toHaveBeenCalledWith('refreshToken1')
      expect(client.tokens).toBe(mockTokens)
      expect(client.tokensPromise).toBeNull()
    })

    it('posts the refresh body from the account and the refresh token, unchanged and without a bearer token', async () => {
      const client = new BCSCApiClient('https://example.com', createMockLogger() as any)
      jest
        .mocked(getAccount)
        .mockResolvedValueOnce({ clientID: 'client-id', issuer: 'https://issuer' } as NativeAccount)
      jest.mocked(createRefreshTokenRequestBody).mockResolvedValueOnce('grant_type=refresh_token&a=b')
      const postSpy = jest
        .spyOn(client, 'post')
        .mockResolvedValue({ data: { access_token: 'access', refresh_token: 'refresh' } } as any)

      await client.getTokensForRefreshToken('refresh-token')

      expect(createRefreshTokenRequestBody).toHaveBeenCalledWith({
        issuer: 'https://issuer',
        clientId: 'client-id',
        refreshToken: 'refresh-token',
      })
      expect(postSpy).toHaveBeenCalledWith(client.endpoints.token, 'grant_type=refresh_token&a=b', {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        skipBearerAuth: true,
      })
    })
  })

  describe('recoverTokens', () => {
    it('should return the in-memory tokens without reading storage when the cache is populated', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      const tokens = { access_token: 'a', refresh_token: 'r' }
      client.tokens = tokens as any
      ;(getTokenWithDiagnostics as jest.Mock).mockClear()

      const result = await client.recoverTokens()

      expect(result).toBe(tokens)
      expect(getTokenWithDiagnostics).not.toHaveBeenCalled()
    })

    it('should rebuild the cache from the stored refresh token when empty', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      client.tokens = undefined
      ;(getTokenWithDiagnostics as jest.Mock).mockResolvedValue({
        token: { token: 'stored-refresh', type: TokenType.Refresh },
      })

      const recoveredTokens = { access_token: 'recovered-access', refresh_token: 'recovered-refresh' }
      const privateFetchTokens = jest
        .spyOn(BCSCApiClient.prototype as any, 'fetchTokens')
        .mockResolvedValue(recoveredTokens)

      const result = await client.recoverTokens()

      expect(getTokenWithDiagnostics).toHaveBeenCalledWith(TokenType.Refresh)
      expect(privateFetchTokens).toHaveBeenCalledWith('stored-refresh')
      expect(result).toEqual(recoveredTokens)
      expect(client.tokens).toEqual(recoveredTokens)
    })

    it('should emit TOKENS_REFRESHED after a successful rebuild', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      client.tokens = undefined
      ;(getTokenWithDiagnostics as jest.Mock).mockResolvedValue({
        token: { token: 'stored-refresh', type: TokenType.Refresh },
      })

      const recoveredTokens = { access_token: 'recovered-access', refresh_token: 'recovered-refresh' }
      jest.spyOn(BCSCApiClient.prototype as any, 'fetchTokens').mockResolvedValue(recoveredTokens)
      const emitSpy = jest.spyOn(DeviceEventEmitter, 'emit').mockClear()

      await client.recoverTokens()

      expect(emitSpy).toHaveBeenCalledWith(BCSCEventTypes.TOKENS_REFRESHED)
    })

    it('should not emit TOKENS_REFRESHED when the cache is already populated', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      client.tokens = { access_token: 'a', refresh_token: 'r' } as any
      const emitSpy = jest.spyOn(DeviceEventEmitter, 'emit').mockClear()

      await client.recoverTokens()

      expect(emitSpy).not.toHaveBeenCalledWith(BCSCEventTypes.TOKENS_REFRESHED)
    })

    it('should not emit TOKENS_REFRESHED when the rebuild fails', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      client.tokens = undefined
      ;(getTokenWithDiagnostics as jest.Mock).mockResolvedValue({
        token: { token: 'stored-refresh', type: TokenType.Refresh },
      })

      jest.spyOn(BCSCApiClient.prototype as any, 'fetchTokens').mockRejectedValue(new Error('Network Error'))
      const emitSpy = jest.spyOn(DeviceEventEmitter, 'emit').mockClear()

      await expect(client.recoverTokens()).rejects.toThrow('Network Error')

      expect(emitSpy).not.toHaveBeenCalledWith(BCSCEventTypes.TOKENS_REFRESHED)
    })

    it('should throw TOKEN_NULL when the cache is empty and no refresh token is stored', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      client.tokens = undefined
      ;(getTokenWithDiagnostics as jest.Mock).mockResolvedValue({
        token: null,
        diagnostic: '-25300 (The specified item could not be found in the keychain.)',
      })

      await expect(client.recoverTokens()).rejects.toMatchObject({
        appEvent: AppEventCode.ERR_119_TOKEN_UNEXPECTEDLY_NULL,
      })
      expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('no refresh token in secure storage'))
      expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('nativeDiagnostic=-25300'))
    })

    it('throws without a network call when the stored refresh token is expired (#4654)', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      client.tokens = undefined
      ;(getTokenWithDiagnostics as jest.Mock).mockResolvedValue({
        token: { token: 'expired-refresh', type: TokenType.Refresh },
      })
      ;(jwtDecode as jest.Mock).mockReturnValue({ exp: 0 })

      const fetchTokensSpy = jest.spyOn(BCSCApiClient.prototype as any, 'fetchTokens')
      const emitSpy = jest.spyOn(DeviceEventEmitter, 'emit').mockClear()

      await expect(client.recoverTokens()).rejects.toThrow('Refresh token expired')

      expect(fetchTokensSpy).not.toHaveBeenCalled()
      expect(emitSpy).not.toHaveBeenCalledWith(BCSCEventTypes.TOKENS_REFRESHED)
      expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('Stored refresh token is expired'))
    })
  })

  describe('native error mapping', () => {
    const nativeError = (code: string) => Object.assign(new Error(`native ${code}`), { code })

    it('maps a native signing rejection from the refresh body during fetchTokens', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      ;(getAccount as jest.Mock).mockResolvedValueOnce({ clientID: 'c', issuer: 'https://issuer' })
      jest.mocked(createRefreshTokenRequestBody).mockRejectedValueOnce(nativeError('E_NO_KEYS_FOUND'))

      await expect(client.getTokensForRefreshToken('refresh-token')).rejects.toMatchObject({
        appEvent: AppEventCode.NO_SIGNING_KEYS,
      })
    })

    it('maps a native getToken rejection during recoverTokens', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      client.tokens = undefined
      ;(getTokenWithDiagnostics as jest.Mock).mockRejectedValueOnce(nativeError('E_KEYSTORE_UNAVAILABLE'))

      await expect(client.recoverTokens()).rejects.toMatchObject({
        appEvent: AppEventCode.ERR_120_KEYCHAIN_UNAVAILABLE_ERROR,
      })
    })
  })

  it('should log error when initialized with empty URL', () => {
    const mockLogger = createMockLogger()
    const client = new BCSCApiClient('', mockLogger as any)

    expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('initialized with empty URL'))
    expect(client.baseURL).toBe('')
  })

  describe('clearTokens', () => {
    it('should clear tokens and tokensPromise', () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      client.tokens = { access_token: 'a', refresh_token: 'r' } as any
      client.tokensPromise = Promise.resolve({} as any)

      client.clearTokens()

      expect(client.tokens).toBeUndefined()
      expect(client.tokensPromise).toBeNull()
    })

    describe('while a refresh is running', () => {
      const lateTokens = { access_token: 'late-access', refresh_token: 'late-refresh' }
      const newTokens = { access_token: 'new-access', refresh_token: 'new-refresh' }

      // Holds every refresh open: finishRefresh[n] ends the nth one started
      const setupHeldRefreshes = () => {
        const client = new BCSCApiClient('https://example.com', createMockLogger() as any)
        client.tokens = { access_token: 'expired-access', refresh_token: 'refresh' } as any
        jest.mocked(getAccount).mockResolvedValue({ issuer: 'iss', clientID: 'cid' } as NativeAccount)
        const inOneHour = Math.floor(Date.now() / 1000) + 3600
        jest.mocked(jwtDecode).mockImplementation((token) => ({ exp: token === 'expired-access' ? 0 : inOneHour }))

        const finishRefresh: ((tokens: typeof newTokens) => void)[] = []
        const fetchTokens = jest
          .spyOn(BCSCApiClient.prototype as any, 'fetchTokens')
          .mockImplementation(() => new Promise((resolve) => finishRefresh.push(resolve)))

        return { client, fetchTokens, finishRefresh }
      }

      it.each([
        ['a status push', (client: BCSCApiClient) => client.getTokensForRefreshToken('refresh')],
        ['an expired access token', (client: BCSCApiClient) => client.getAccessToken()],
        ['a rejected access token', (client: BCSCApiClient) => client.getAccessToken({ forceRefresh: true })],
      ])('does not keep the tokens of a refresh started by %s', async (_, startRefresh) => {
        const { client, finishRefresh } = setupHeldRefreshes()

        const refresh = startRefresh(client)
        // A macrotask, so the ones that read the account first have started their refresh
        await new Promise((resolve) => setTimeout(resolve, 0))
        client.clearTokens()
        finishRefresh[0](lateTokens)
        await refresh

        expect(client.tokens).toBeUndefined()
      })

      it('keeps the refresh started since, which later callers still join once the older one finishes', async () => {
        const { client, fetchTokens, finishRefresh } = setupHeldRefreshes()

        const olderRefresh = client.getTokensForRefreshToken('refresh')
        client.clearTokens()
        const newerRefresh = client.getTokensForRefreshToken('new-refresh')
        finishRefresh[0](lateTokens)
        await olderRefresh

        const joinedRefresh = client.getTokensForRefreshToken('new-refresh')
        expect(fetchTokens).toHaveBeenCalledTimes(2)

        finishRefresh[1](newTokens)
        await Promise.all([newerRefresh, joinedRefresh])
        expect(client.tokens).toBe(newTokens)
      })
    })
  })

  describe('setErrorHandler', () => {
    it('should set the onError callback', () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      const handler = jest.fn()

      client.setErrorHandler(handler)

      expect(client.onError).toBe(handler)
    })
  })

  describe('response interceptor', () => {
    it('should pass through AppError instances without re-wrapping', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      const appError = new AppError('test error', {
        category: ErrorCategory.GENERAL,
        appEvent: AppEventCode.ERR_100_FAILED_TO_WRITE_LOCAL_STORAGE,
        statusCode: 1000,
      })

      client.client.defaults.adapter = () => {
        return Promise.reject(appError)
      }

      await expect(client.get('/endpoint', { skipBearerAuth: true })).rejects.toThrow(appError)
    })

    it('should pass through non-AxiosError instances unchanged', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      const genericError = new TypeError('something broke')

      client.client.defaults.adapter = () => {
        return Promise.reject(genericError)
      }

      await expect(client.get('/endpoint', { skipBearerAuth: true })).rejects.toThrow(genericError)
    })

    it('should call onError handler and log error on handled onError callback failure', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      const handlerError = new Error('handler blew up')
      client.setErrorHandler(() => {
        throw handlerError
      })

      client.client.defaults.adapter = (config: any) => {
        return Promise.reject(
          new AxiosError('Request failed', 'ERR_BAD_RESPONSE', config, null, {
            status: 500,
            data: {},
            statusText: 'Internal Server Error',
            headers: {} as any,
            config,
          })
        )
      }

      await expect(client.get('/endpoint', { skipBearerAuth: true })).rejects.toThrow()
      expect(mockLogger.error).toHaveBeenCalledWith('[BCSCApiClient] Error handler threw', handlerError)
    })

    it.each([
      ['android', AppEventCode.SERVER_TIMEOUT],
      ['ios', AppEventCode.NO_INTERNET],
    ])('on %s, maps a network error raised after the request timeout elapsed to %s', async (os, expectedAppEvent) => {
      jest.replaceProperty(Platform, 'OS', os as typeof Platform.OS)
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      // Android's OkHttp callTimeout surfaces as a generic ERR_NETWORK; the interceptor should
      // reclassify it from the elapsed time so it is reported as a timeout, not as offline.
      client.client.defaults.adapter = async (config: any) => {
        await new Promise((resolve) => setTimeout(resolve, 5))
        throw new AxiosError('Network Error', 'ERR_NETWORK', config)
      }

      await expect(client.get('/endpoint', { skipBearerAuth: true, timeout: 1 })).rejects.toMatchObject({
        appEvent: expectedAppEvent,
      })
    })

    it('should not call onError when skipOnErrorHandler is set, but still log the error', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      const onError = jest.fn()
      client.setErrorHandler(onError)
      client.client.defaults.adapter = rejectWithStatus(500, 'Internal Server Error')

      await expect(client.get('/endpoint', { skipBearerAuth: true, skipOnErrorHandler: true })).rejects.toBeInstanceOf(
        AppError
      )

      expect(onError).not.toHaveBeenCalled()
      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.stringContaining('[BCSCApiClient]'),
        expect.objectContaining({ code: expect.any(String) })
      )
    })

    describe('network errors (no response)', () => {
      const TLS_NATIVE_TEXT =
        'Hostname id.example.com not verified:\n    certificate: sha256/abc=\n    subjectAltNames: [other.example.com]'

      // What React Native leaves on the XMLHttpRequest axios attaches to the error: the native
      // reason in responseText, for a text-type request
      const rejectWithNativeText = (responseText: string) => (config: any) =>
        Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK', config, { responseType: '', responseText }))

      it('classifies a rejected certificate as UNSECURED_NETWORK and keeps the host out of the reason', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://id.example.com', mockLogger as any)
        const onError = jest.fn()
        client.setErrorHandler(onError)
        client.client.defaults.adapter = rejectWithNativeText(TLS_NATIVE_TEXT)

        let caught: AppError | undefined
        try {
          await client.get('/cardtap/v3/terms', { skipBearerAuth: true })
        } catch (error) {
          caught = error as AppError
        }

        expect(caught).toBeInstanceOf(AppError)
        expect(caught?.appEvent).toBe(AppEventCode.UNSECURED_NETWORK)
        expect(caught?.technicalMessage).toBe('Network Error: Hostname <host> not verified:')
        expect(caught?.context).toMatchObject({ http_route: '/cardtap/v3/terms' })
        expect(onError).toHaveBeenCalledWith(caught, expect.objectContaining({ statusCode: 0 }))

        // The interceptor's log line carries the redacted reason, never the native string
        const [, logged] = mockLogger.error.mock.calls[0]
        expect(logged.cause.message).toBe('Network Error: Hostname <host> not verified:')
      })

      it('still reports NO_INTERNET when the request carries no native text', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://id.example.com', mockLogger as any)
        client.client.defaults.adapter = (config: any) =>
          Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK', config, null, undefined))

        await expect(client.get('/endpoint', { skipBearerAuth: true })).rejects.toMatchObject({
          appEvent: AppEventCode.NO_INTERNET,
          technicalMessage: 'Network Error',
        })
      })
    })
  })

  describe('401 recovery', () => {
    // A bearer request with locally-valid tokens: handleRequest attaches the bearer and won't refresh
    // on its own, so the only refresh is the interceptor's force-refresh-and-retry.
    const setupBearerClient = (mockLogger: any) => {
      const client = new BCSCApiClient('https://example.com', mockLogger)
      client.tokens = { access_token: 'access-1', refresh_token: 'refresh-1' } as any
      ;(getAccount as jest.Mock).mockResolvedValue({ issuer: 'iss', clientID: 'cid' })
      ;(jwtDecode as jest.Mock).mockReturnValue({ exp: Math.floor(Date.now() / 1000) + 3600 })
      return client
    }

    const reject401 = (config: any) =>
      Promise.reject(
        new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', config, null, {
          status: 401,
          data: {},
          statusText: 'Unauthorized',
          headers: {} as any,
          config,
        })
      )

    it('should refresh tokens and retry once on a 401, then succeed', async () => {
      const mockLogger = createMockLogger()
      const client = setupBearerClient(mockLogger)

      const forceRefreshSpy = jest
        .spyOn(BCSCApiClient.prototype as any, 'forceRefreshTokens')
        .mockResolvedValue({ access_token: 'access-2', refresh_token: 'refresh-2' })

      let callCount = 0
      client.client.defaults.adapter = (config: any) => {
        callCount += 1
        return callCount === 1
          ? reject401(config)
          : Promise.resolve({ status: 200, data: { ok: true }, statusText: 'OK', headers: {} as any, config })
      }

      const response = await client.get('/protected')

      expect(forceRefreshSpy).toHaveBeenCalledTimes(1)
      expect(callCount).toBe(2) // original + one retry
      expect(response.status).toBe(200)
      expect(response.data).toEqual({ ok: true })
    })

    it('should not retry a 401 on a skipBearerAuth request', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      const forceRefreshSpy = jest.spyOn(BCSCApiClient.prototype as any, 'forceRefreshTokens')

      let callCount = 0
      client.client.defaults.adapter = (config: any) => {
        callCount += 1
        return reject401(config)
      }

      await expect(client.get('/token', { skipBearerAuth: true })).rejects.toBeInstanceOf(AppError)
      expect(forceRefreshSpy).not.toHaveBeenCalled()
      expect(callCount).toBe(1)
    })

    it('should retry a 401 only once, then surface the error', async () => {
      const mockLogger = createMockLogger()
      const client = setupBearerClient(mockLogger)

      const forceRefreshSpy = jest
        .spyOn(BCSCApiClient.prototype as any, 'forceRefreshTokens')
        .mockResolvedValue({ access_token: 'access-2', refresh_token: 'refresh-2' })

      let callCount = 0
      client.client.defaults.adapter = (config: any) => {
        callCount += 1
        return reject401(config)
      }

      await expect(client.get('/protected')).rejects.toBeInstanceOf(AppError)
      expect(forceRefreshSpy).toHaveBeenCalledTimes(1)
      expect(callCount).toBe(2) // original + one retry, then surfaced
    })

    it('should propagate a failed token refresh as-is, without retrying or running the error pipeline', async () => {
      const mockLogger = createMockLogger()
      const client = setupBearerClient(mockLogger)
      const onError = jest.fn()
      client.setErrorHandler(onError)

      const refreshError = new Error('refresh failed')
      jest.spyOn(BCSCApiClient.prototype as any, 'forceRefreshTokens').mockRejectedValue(refreshError)

      let callCount = 0
      client.client.defaults.adapter = (config: any) => {
        callCount += 1
        return reject401(config)
      }

      await expect(client.get('/protected')).rejects.toBe(refreshError)

      expect(callCount).toBe(1) // no retry was sent
      expect(onError).not.toHaveBeenCalled()
      expect(mockLogger.error).not.toHaveBeenCalledWith(expect.stringContaining('[BCSCApiClient]'), expect.anything())
    })

    it('should handle a failed refresh request once, in its own interceptor pass, and rethrow it from the 401 pass', async () => {
      const mockLogger = createMockLogger()
      const client = setupBearerClient(mockLogger)
      const onError = jest.fn()
      client.setErrorHandler(onError)
      jest.mocked(createRefreshTokenRequestBody).mockResolvedValueOnce('grant_type=refresh_token')

      let protectedCalls = 0
      client.client.defaults.adapter = (config: any) => {
        if (config.url === client.endpoints.token) {
          return rejectWithStatus(400, 'Bad Request')(config)
        }
        protectedCalls += 1
        return reject401(config)
      }

      await expect(client.get('/protected')).rejects.toBeInstanceOf(AppError)

      expect(protectedCalls).toBe(1) // no retry was sent
      expect(onError).toHaveBeenCalledTimes(1)
      expect(onError).toHaveBeenCalledWith(
        expect.any(AppError),
        expect.objectContaining({ endpoint: client.endpoints.token, statusCode: 400 })
      )
    })
  })

  describe('fetchEndpointsAndConfig', () => {
    it('should merge server config and endpoints into client', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      jest.spyOn(client, 'get').mockResolvedValue({
        data: {
          pair_device_with_qrcode_supported: false,
          maximum_accounts_per_device: 5,
          allowed_identification_processes: ['process1'],
          credential_flows_supported: 'flow1',
          multiple_accounts_supported: true,
          attestation_time_to_live: 120,
          attestation_endpoint: 'https://example.com/attestation-new',
          issuer: 'https://example.com/issuer-new',
          authorization_endpoint: 'https://example.com/auth-new',
          userinfo_endpoint: 'https://example.com/userinfo-new',
          device_authorization_endpoint: 'https://example.com/deviceauth-new',
          jwks_uri: 'https://example.com/jwks-new',
          registration_endpoint: 'https://example.com/reg-new',
          client_metadata_endpoint: 'https://example.com/metadata-new',
          saved_services_endpoint: 'https://example.com/services-new',
          token_endpoint: 'https://example.com/token-new',
          credential_endpoint: 'https://example.com/credential-new',
          evidence_endpoint: 'https://example.com/evidence-new',
          video_call_endpoint: 'https://example.com/video-new',
          cardtap_endpoint: 'https://example.com/cardtap-new',
          barcodes_endpoint: 'https://example.com/barcodes-new',
          account_devices_endpoint: 'https://example.com/devices-new',
          account_endpoint: 'https://example.com/account-new',
        },
      } as any)

      await client.fetchEndpointsAndConfig()

      expect(client.config.pairDeviceWithQRCodeSupported).toBe(false)
      expect(client.config.maximumAccountsPerDevice).toBe(5)
      expect(client.config.multipleAccountsSupported).toBe(true)
      expect(client.config.attestationTimeToLive).toBe(120)
      expect(client.endpoints.attestation).toBe('https://example.com/attestation-new')
      expect(client.endpoints.token).toBe('https://example.com/token-new')
      expect(client.endpoints.video).toBe('https://example.com/video-new')
    })

    it('should not share fallback config or endpoints between client instances', async () => {
      const clientA = new BCSCApiClient('https://example.com', createMockLogger() as any)

      jest.spyOn(clientA, 'get').mockResolvedValue({
        data: {
          maximum_accounts_per_device: 5,
          allowed_identification_processes: ['process1'],
          token_endpoint: 'https://example.com/token-new',
        },
      } as any)
      await clientA.fetchEndpointsAndConfig()

      const clientB = new BCSCApiClient('https://example.com', createMockLogger() as any)

      expect(clientA.config.allowedIdentificationProcesses).toEqual([
        'process1',
        expect.any(String),
        expect.any(String),
      ])
      expect(clientB.config.maximumAccountsPerDevice).toBe(0)
      expect(clientB.config.allowedIdentificationProcesses).toEqual([
        'IDIM L3 Remote BCSC Photo Identity Verification',
        'IDIM L3 Remote BCSC Non-Photo Identity Verification',
        'IDIM L3 Remote Non-BCSC Identity Verification',
      ])
      expect(clientB.config.allowedIdentificationProcesses).not.toBe(clientA.config.allowedIdentificationProcesses)
      expect(clientB.endpoints.token).toBe('https://example.com/device/token')
    })
  })

  describe('getAccessToken', () => {
    const valid = { exp: Math.floor(Date.now() / 1000) + 3600 }

    it('returns the cached access token without refreshing when it is still valid', async () => {
      const client = new BCSCApiClient('https://example.com', createMockLogger() as any)
      client.tokens = { access_token: 'cached-access', refresh_token: 'r' } as any
      ;(getAccount as jest.Mock).mockResolvedValue({ issuer: 'iss', clientID: 'cid' })
      ;(jwtDecode as jest.Mock).mockReturnValue(valid)
      const fetchTokens = jest.spyOn(BCSCApiClient.prototype as any, 'fetchTokens')

      await expect(client.getAccessToken()).resolves.toBe('cached-access')
      expect(fetchTokens).not.toHaveBeenCalled()
    })

    it('refreshes first when the cached access token is expired', async () => {
      const client = new BCSCApiClient('https://example.com', createMockLogger() as any)
      client.tokens = { access_token: 'stale-access', refresh_token: 'valid-refresh' } as any
      ;(getAccount as jest.Mock).mockResolvedValue({ issuer: 'iss', clientID: 'cid' })
      ;(jwtDecode as jest.Mock)
        .mockReturnValueOnce(valid) // refresh token
        .mockReturnValueOnce({ exp: 0 }) // access token
      jest
        .spyOn(BCSCApiClient.prototype as any, 'fetchTokens')
        .mockResolvedValue({ access_token: 'new-access', refresh_token: 'new-refresh' })

      await expect(client.getAccessToken()).resolves.toBe('new-access')
      expect(client.tokens?.access_token).toBe('new-access')
    })

    it('refreshes even when the cached access token looks valid with forceRefresh', async () => {
      const client = new BCSCApiClient('https://example.com', createMockLogger() as any)
      client.tokens = { access_token: 'rejected-access', refresh_token: 'valid-refresh' } as any
      ;(getAccount as jest.Mock).mockResolvedValue({ issuer: 'iss', clientID: 'cid' })
      ;(jwtDecode as jest.Mock).mockReturnValue(valid)
      const fetchTokens = jest
        .spyOn(BCSCApiClient.prototype as any, 'fetchTokens')
        .mockResolvedValue({ access_token: 'new-access', refresh_token: 'new-refresh' })

      await expect(client.getAccessToken({ forceRefresh: true })).resolves.toBe('new-access')
      expect(fetchTokens).toHaveBeenCalledWith('valid-refresh')
    })
  })

  describe('ensureValidTokens', () => {
    it('should return existing promise if tokens are already being refreshed', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      const mockTokens = { access_token: 'a', refresh_token: 'r' }
      client.tokensPromise = Promise.resolve(mockTokens as any)
      ;(getAccount as jest.Mock).mockResolvedValue({ issuer: 'iss', clientID: 'cid' })

      const result = await (client as any).ensureValidTokens()

      expect(result).toEqual(mockTokens)
    })

    it('should throw TOKEN_NULL when tokens are missing and unrecoverable', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      client.tokens = undefined
      ;(getAccount as jest.Mock).mockResolvedValue({ issuer: 'iss', clientID: 'cid' })
      ;(getTokenWithDiagnostics as jest.Mock).mockResolvedValue({ token: null })

      await expect((client as any).ensureValidTokens()).rejects.toMatchObject({
        appEvent: AppEventCode.ERR_119_TOKEN_UNEXPECTEDLY_NULL,
      })
    })

    it('should recover tokens from secure storage when the in-memory cache is empty', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      client.tokens = undefined
      ;(getAccount as jest.Mock).mockResolvedValue({ issuer: 'iss', clientID: 'cid' })
      ;(getTokenWithDiagnostics as jest.Mock).mockResolvedValue({
        token: { token: 'stored-refresh', type: TokenType.Refresh },
      })

      const recoveredTokens = { access_token: 'recovered-access', refresh_token: 'recovered-refresh' }
      jest.spyOn(BCSCApiClient.prototype as any, 'fetchTokens').mockResolvedValue(recoveredTokens)
      // Recovered tokens are freshly fetched, so neither is expired
      ;(jwtDecode as jest.Mock).mockReturnValue({ exp: Math.floor(Date.now() / 1000) + 3600 })

      const result = await (client as any).ensureValidTokens()

      expect(getTokenWithDiagnostics).toHaveBeenCalledWith(TokenType.Refresh)
      expect(result).toEqual(recoveredTokens)
      expect(client.tokens).toEqual(recoveredTokens)
    })

    it('should throw when refresh token is expired', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      client.tokens = { access_token: 'a', refresh_token: 'r' } as any
      ;(getAccount as jest.Mock).mockResolvedValue({ issuer: 'iss', clientID: 'cid' })

      // Both tokens expired
      ;(jwtDecode as jest.Mock).mockReturnValue({ exp: 0 })

      await expect((client as any).ensureValidTokens()).rejects.toThrow('Refresh token expired')
    })

    it('should return tokens when access token is still valid', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      const mockTokens = { access_token: 'a', refresh_token: 'r' }
      client.tokens = mockTokens as any
      ;(getAccount as jest.Mock).mockResolvedValue({ issuer: 'iss', clientID: 'cid' })

      // Both tokens valid (far future)
      ;(jwtDecode as jest.Mock).mockReturnValue({ exp: Math.floor(Date.now() / 1000) + 3600 })

      const result = await (client as any).ensureValidTokens()

      expect(result).toBe(mockTokens)
    })

    it('should refresh tokens when access token is expired but refresh token is valid', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      const oldTokens = { access_token: 'old-access', refresh_token: 'valid-refresh' }
      const newTokens = { access_token: 'new-access', refresh_token: 'new-refresh' }
      client.tokens = oldTokens as any
      ;(getAccount as jest.Mock).mockResolvedValue({ issuer: 'iss', clientID: 'cid' })

      // First call (refresh_token) -> valid, second call (access_token) -> expired
      ;(jwtDecode as jest.Mock)
        .mockReturnValueOnce({ exp: Math.floor(Date.now() / 1000) + 3600 }) // refresh token valid
        .mockReturnValueOnce({ exp: 0 }) // access token expired

      jest.spyOn(BCSCApiClient.prototype as any, 'fetchTokens').mockResolvedValue(newTokens)

      const result = await (client as any).ensureValidTokens()

      expect(result).toEqual(newTokens)
      expect(client.tokens).toEqual(newTokens)
      expect(client.tokensPromise).toBeNull()
    })
  })

  describe('handleRequest', () => {
    it('should skip bearer auth when skipBearerAuth is set', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      const config = {
        url: '/test',
        method: 'get',
        headers: { set: jest.fn() },
        skipBearerAuth: true,
      }

      const result = await (client as any).handleRequest(config)

      expect(result).toBe(config)
      expect(config.headers.set).not.toHaveBeenCalled()
    })

    it('should add bearer auth header when skipBearerAuth is not set', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      client.tokens = { access_token: 'my-token', refresh_token: 'r' } as any
      ;(getAccount as jest.Mock).mockResolvedValue({ issuer: 'iss', clientID: 'cid' })

      // Token is valid
      ;(jwtDecode as jest.Mock).mockReturnValue({ exp: Math.floor(Date.now() / 1000) + 3600 })

      const config = {
        url: '/test',
        method: 'get',
        headers: { set: jest.fn() },
      }

      await (client as any).handleRequest(config)

      expect(config.headers.set).toHaveBeenCalledWith('Authorization', 'Bearer my-token')
    })

    it('should stamp the dispatch time on the config for elapsed-time logging', async () => {
      jest.spyOn(Date, 'now').mockReturnValue(123_456)
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      const config = {
        url: '/test',
        method: 'get',
        headers: { set: jest.fn() },
        skipBearerAuth: true,
      }

      const result = await (client as any).handleRequest(config)

      expect(result._requestStartedAt).toBe(123_456)
    })
  })

  describe('HTTP methods', () => {
    it('should delegate post to client.post', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      const mockResponse = { data: 'ok' }

      jest.spyOn(client.client, 'post').mockResolvedValue(mockResponse)

      const result = await client.post('/endpoint', { key: 'value' })

      expect(client.client.post).toHaveBeenCalledWith('/endpoint', { key: 'value' }, undefined)
      expect(result).toBe(mockResponse)
    })

    it('should delegate put to client.put', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      const mockResponse = { data: 'ok' }

      jest.spyOn(client.client, 'put').mockResolvedValue(mockResponse)

      const result = await client.put('/endpoint', { key: 'value' })

      expect(client.client.put).toHaveBeenCalledWith('/endpoint', { key: 'value' }, undefined)
      expect(result).toBe(mockResponse)
    })

    it('should delegate delete to client.delete', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      const mockResponse = { data: 'ok' }

      jest.spyOn(client.client, 'delete').mockResolvedValue(mockResponse)

      const result = await client.delete('/endpoint')

      expect(client.client.delete).toHaveBeenCalledWith('/endpoint', undefined)
      expect(result).toBe(mockResponse)
    })
  })

  describe('iOS background time', () => {
    const ok = (config: any) =>
      Promise.resolve({ status: 200, data: { ok: true }, statusText: 'OK', headers: {} as any, config })

    const setup = () => {
      const client = new BCSCApiClient('https://example.com', createMockLogger() as any)
      client.client.defaults.adapter = ok
      return client
    }

    const flush = () => new Promise((resolve) => setImmediate(resolve))

    let nextTaskId: number
    beforeEach(() => {
      nextTaskId = 1
      jest
        .mocked(beginBackgroundTask)
        .mockReset()
        .mockImplementation(async () => nextTaskId++)
      jest.mocked(endBackgroundTask).mockReset().mockResolvedValue(undefined)
    })

    it.each([
      ['post', 'IAS POST', (c: BCSCApiClient) => c.post('/x', {}, { skipBearerAuth: true })],
      ['put', 'IAS PUT', (c: BCSCApiClient) => c.put('/x', {}, { skipBearerAuth: true })],
      ['delete', 'IAS DELETE', (c: BCSCApiClient) => c.delete('/x', { skipBearerAuth: true })],
    ])('holds one task around a successful %s', async (_method, name, call) => {
      await call(setup())
      await flush()

      expect(beginBackgroundTask).toHaveBeenCalledTimes(1)
      expect(beginBackgroundTask).toHaveBeenCalledWith(name)
      expect(endBackgroundTask).toHaveBeenCalledTimes(1)
      expect(endBackgroundTask).toHaveBeenCalledWith(1)
    })

    it.each([
      ['post', (c: BCSCApiClient) => c.post('/x', {}, { skipBearerAuth: true })],
      ['put', (c: BCSCApiClient) => c.put('/x', {}, { skipBearerAuth: true })],
      ['delete', (c: BCSCApiClient) => c.delete('/x', { skipBearerAuth: true })],
    ])('releases the task when a %s fails', async (_method, call) => {
      const client = setup()
      client.client.defaults.adapter = rejectWithStatus(500, 'Server Error')

      await expect(call(client)).rejects.toBeInstanceOf(AppError)
      await flush()

      expect(beginBackgroundTask).toHaveBeenCalledTimes(1)
      expect(endBackgroundTask).toHaveBeenCalledWith(1)
    })

    it('holds no task for a plain get', async () => {
      await setup().get('/x', { skipBearerAuth: true })
      await flush()

      expect(beginBackgroundTask).not.toHaveBeenCalled()
      expect(endBackgroundTask).not.toHaveBeenCalled()
    })

    it('holds a task for a get that opts in with holdBackgroundTime', async () => {
      await setup().get('/x', { skipBearerAuth: true, holdBackgroundTime: true })
      await flush()

      expect(beginBackgroundTask).toHaveBeenCalledWith('IAS GET')
      expect(endBackgroundTask).toHaveBeenCalledWith(1)
    })

    it('gives overlapping requests their own tasks and ends each one on its own', async () => {
      const client = setup()
      const gates: Array<(config: any) => void> = []
      client.client.defaults.adapter = (config: any) =>
        new Promise((resolve) => {
          gates.push(() => resolve({ status: 200, data: {}, statusText: 'OK', headers: {} as any, config }))
        })

      const first = client.post('/a', {}, { skipBearerAuth: true })
      const second = client.put('/b', {}, { skipBearerAuth: true })
      await flush()
      expect(beginBackgroundTask).toHaveBeenCalledTimes(2)

      gates[1](undefined)
      await second
      await flush()
      expect(endBackgroundTask).toHaveBeenCalledTimes(1)
      expect(endBackgroundTask).toHaveBeenCalledWith(2)

      gates[0](undefined)
      await first
      await flush()
      expect(endBackgroundTask).toHaveBeenCalledTimes(2)
      expect(endBackgroundTask).toHaveBeenLastCalledWith(1)
    })

    it('gives the 401 token refresh its own task and starts none for the retry', async () => {
      const client = new BCSCApiClient('https://example.com', createMockLogger() as any)
      client.tokens = { access_token: 'access-1', refresh_token: 'refresh-1' } as any
      ;(getAccount as jest.Mock).mockResolvedValue({ issuer: 'iss', clientID: 'cid' })
      ;(jwtDecode as jest.Mock).mockReturnValue({ exp: Math.floor(Date.now() / 1000) + 3600 })
      jest.mocked(createRefreshTokenRequestBody).mockResolvedValueOnce('grant_type=refresh_token')

      let protectedCalls = 0
      client.client.defaults.adapter = (config: any) => {
        if (config.url === client.endpoints.token) {
          return Promise.resolve({
            status: 200,
            data: { access_token: 'access-2', refresh_token: 'refresh-2' },
            statusText: 'OK',
            headers: {} as any,
            config,
          })
        }
        protectedCalls += 1
        return protectedCalls === 1 ? rejectWithStatus(401, 'Unauthorized')(config) : ok(config)
      }

      await client.post('/protected', {})
      await flush()

      expect(protectedCalls).toBe(2)
      expect(client.tokens?.access_token).toBe('access-2')
      expect(beginBackgroundTask).toHaveBeenCalledTimes(2)
      expect(jest.mocked(endBackgroundTask).mock.calls).toEqual([[2], [1]])
    })
  })

  describe('fetchJwk', () => {
    const mockJwk = { kty: 'RSA', kid: 'key-1' }

    beforeEach(() => {
      // Default: nothing persisted, persistence always "succeeds" — individual tests override.
      jest.mocked(persistJwk).mockReset().mockResolvedValue(undefined)
      jest.mocked(loadPersistedJwk).mockReset().mockResolvedValue(null)
    })

    it('should return the first JWK from the JWKS endpoint', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      jest.spyOn(client, 'get').mockResolvedValue({
        data: { keys: [mockJwk, { kty: 'RSA', kid: 'key-2' }] },
      } as any)

      const result = await client.fetchJwk()

      expect(result).toEqual(mockJwk)
    })

    it('should return null when JWKS endpoint returns empty keys array', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      jest.spyOn(client, 'get').mockResolvedValue({
        data: { keys: [] },
      } as any)

      const result = await client.fetchJwk()

      expect(result).toBeNull()
    })

    it('should return null and log error when JWKS fetch fails', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      // A plain Error (not AxiosError/AppError) is not retryable, so this exercises the
      // single-attempt-then-fail path without needing fake timers.
      jest.spyOn(client, 'get').mockRejectedValue(new Error('Network error'))

      const result = await client.fetchJwk()

      expect(result).toBeNull()
      expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('Failed to fetch JWK'))
    })

    it('should return null when keys property is undefined', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      jest.spyOn(client, 'get').mockResolvedValue({
        data: {},
      } as any)

      const result = await client.fetchJwk()

      expect(result).toBeNull()
    })

    it('should cache the JWK and not refetch while baseURL is unchanged', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      const getSpy = jest.spyOn(client, 'get').mockResolvedValue({
        data: { keys: [mockJwk] },
      } as any)

      const first = await client.fetchJwk()
      const second = await client.fetchJwk()

      expect(first).toEqual(mockJwk)
      expect(second).toEqual(mockJwk)
      expect(getSpy).toHaveBeenCalledTimes(1)
    })

    it('should refetch the JWK when baseURL changes', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      const getSpy = jest.spyOn(client, 'get').mockResolvedValue({
        data: { keys: [{ kty: 'RSA', kid: 'key-1' }] },
      } as any)

      await client.fetchJwk()

      const mutableClient = client as unknown as { baseURL: string }
      mutableClient.baseURL = 'https://example.com/other'

      await client.fetchJwk()

      expect(getSpy).toHaveBeenCalledTimes(2)
    })

    it('should request the JWKS endpoint with skipOnErrorHandler set', async () => {
      const mockLogger = createMockLogger()
      const client = new BCSCApiClient('https://example.com', mockLogger as any)

      const getSpy = jest.spyOn(client, 'get').mockResolvedValue({
        data: { keys: [mockJwk] },
      } as any)

      await client.fetchJwk()

      expect(getSpy).toHaveBeenCalledWith(
        client.endpoints.jwksURI,
        expect.objectContaining({ skipBearerAuth: true, skipOnErrorHandler: true })
      )
    })

    describe('retry and persisted fallback', () => {
      beforeEach(() => {
        jest.useFakeTimers()
      })

      afterEach(() => {
        jest.useRealTimers()
      })

      it('retries a transient network error up to the max attempts, then returns the persisted key', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://example.com', mockLogger as any)
        const trackErrorEventSpy = jest.spyOn(Analytics, 'trackErrorEvent')

        // Real adapter (not a `client.get` spy) so the failure flows through the response
        // interceptor exactly as it does in production: getAppErrorFromAxiosError converts it into
        // an AppError with appEvent NO_INTERNET, which is the actual shape isRetryableJwkFetchError's
        // isNetworkError check receives at runtime (a hand-rolled AxiosError bypasses the interceptor
        // and never exercises that branch).
        client.client.defaults.adapter = (config: any) => {
          return Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK', config))
        }
        const axiosGetSpy = jest.spyOn(client.client, 'get')
        jest.mocked(loadPersistedJwk).mockResolvedValueOnce(mockJwk as any)

        const resultPromise = client.fetchJwk()
        // Two backoff delays between three attempts: 500ms, then 1000ms
        await jest.advanceTimersByTimeAsync(500)
        await jest.advanceTimersByTimeAsync(1000)
        const result = await resultPromise

        expect(axiosGetSpy).toHaveBeenCalledTimes(3)
        expect(result).toEqual(mockJwk)
        // Exactly one error log total — fetchJwk's own final-exhaustion log (it still logs this even
        // though a persisted fallback is subsequently found). Zero of the 3 attempts came from the
        // interceptor: suppressStatusCodeLogs (status 0 for a network error) keeps its log line and
        // analytics tracking silent, so a transient outage isn't amplified 3x on dashboards.
        expect(mockLogger.error).toHaveBeenCalledTimes(1)
        expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('Failed to fetch JWK'))
        expect(trackErrorEventSpy).not.toHaveBeenCalled()
      })

      it('resolves fetchJwkResult with the last network error when every attempt fails', async () => {
        const client = new BCSCApiClient('https://example.com', createMockLogger() as any)
        client.client.defaults.adapter = (config: any) =>
          Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK', config))

        const resultPromise = client.fetchJwkResult()
        await jest.advanceTimersByTimeAsync(1500)

        const result = await resultPromise
        expect(result.jwk).toBeNull()
        expect(result.error).toBeInstanceOf(AppError)
      })

      it('resolves fetchJwkResult with a "no keys" error when the endpoint returns an empty key set', async () => {
        const client = new BCSCApiClient('https://example.com', createMockLogger() as any)
        jest.spyOn(client, 'get').mockResolvedValue({ data: { keys: [] } } as any)

        const result = await client.fetchJwkResult()

        expect(result).toEqual({ jwk: null, error: new Error('JWKS endpoint returned no keys') })
      })

      it('gives callers that join an in-flight fetch the same failure reason', async () => {
        const client = new BCSCApiClient('https://example.com', createMockLogger() as any)
        client.client.defaults.adapter = (config: any) =>
          Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK', config))

        const firstPromise = client.fetchJwkResult()
        const joinedPromise = client.fetchJwkResult()
        await jest.advanceTimersByTimeAsync(1500)

        const [first, joined] = await Promise.all([firstPromise, joinedPromise])
        expect(first.error).toBeInstanceOf(AppError)
        expect(joined.error).toBe(first.error)
      })

      it('retries a rejected certificate like any other network error', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://example.com', mockLogger as any)
        // Classified as UNSECURED_NETWORK by the interceptor; the no-response cause keeps it retryable
        client.client.defaults.adapter = (config: any) =>
          Promise.reject(
            new AxiosError('Network Error', 'ERR_NETWORK', config, {
              responseType: '',
              responseText: 'Hostname example.com not verified:',
            })
          )
        const axiosGetSpy = jest.spyOn(client.client, 'get')
        jest.mocked(loadPersistedJwk).mockResolvedValueOnce(mockJwk as any)

        const resultPromise = client.fetchJwk()
        await jest.advanceTimersByTimeAsync(500)
        await jest.advanceTimersByTimeAsync(1000)
        const result = await resultPromise

        expect(axiosGetSpy).toHaveBeenCalledTimes(3)
        expect(result).toEqual(mockJwk)
      })

      it('succeeds on a retry, caching and persisting the fresh key', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://example.com', mockLogger as any)
        const networkError = new AxiosError('Network Error', 'ERR_NETWORK')
        const getSpy = jest
          .spyOn(client, 'get')
          .mockRejectedValueOnce(networkError)
          .mockResolvedValueOnce({ data: { keys: [mockJwk] } } as any)

        const resultPromise = client.fetchJwk()
        await jest.advanceTimersByTimeAsync(500)
        const result = await resultPromise

        expect(result).toEqual(mockJwk)
        expect(getSpy).toHaveBeenCalledTimes(2)
        expect(persistJwk).toHaveBeenCalledWith('https://example.com', mockJwk, mockLogger)
      })

      it('logs a warn for each retried attempt, even when a later attempt succeeds', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://example.com', mockLogger as any)

        // Real adapter so the 503 hits the interceptor's suppressStatusCodeLogs gate — the per-retry
        // warn is then the only trace of the failed attempt.
        let attempts = 0
        client.client.defaults.adapter = (config: any) => {
          attempts += 1
          if (attempts === 1) {
            return Promise.reject(
              new AxiosError('Service Unavailable', 'ERR_BAD_RESPONSE', config, null, {
                status: 503,
                data: {},
                statusText: 'Service Unavailable',
                headers: {} as any,
                config,
              })
            )
          }
          return Promise.resolve({ data: { keys: [mockJwk] }, status: 200, statusText: 'OK', headers: {}, config })
        }

        const resultPromise = client.fetchJwk()
        await jest.advanceTimersByTimeAsync(500)
        const result = await resultPromise

        expect(result).toEqual(mockJwk)
        expect(mockLogger.warn).toHaveBeenCalledTimes(1)
        expect(mockLogger.warn).toHaveBeenCalledWith(
          expect.stringContaining('[BCSCApiClient] JWK fetch attempt 1 failed, retrying')
        )
        expect(mockLogger.error).not.toHaveBeenCalled()
      })

      it('retries a request timeout and succeeds on the next attempt', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://example.com', mockLogger as any)
        let attempts = 0

        // Real adapter so the timeout flows through the response interceptor and reaches the retry
        // gate as the SERVER_TIMEOUT AppError it is in production.
        client.client.defaults.adapter = (config: any) => {
          attempts += 1
          if (attempts === 1) {
            return Promise.reject(new AxiosError('timeout of 15000ms exceeded', 'ECONNABORTED', config))
          }
          return Promise.resolve({ data: { keys: [mockJwk] }, status: 200, statusText: 'OK', headers: {}, config })
        }

        const resultPromise = client.fetchJwk()
        await jest.advanceTimersByTimeAsync(500)
        const result = await resultPromise

        expect(attempts).toBe(2)
        expect(result).toEqual(mockJwk)
      })

      it('uses a short per-attempt timeout so retried timeouts stay bounded', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://example.com', mockLogger as any)
        const getSpy = jest.spyOn(client, 'get').mockResolvedValue({ data: { keys: [mockJwk] } } as any)

        await client.fetchJwk()

        const [, config] = getSpy.mock.calls[0]
        expect(config?.timeout).toBeGreaterThan(0)
        expect(config?.timeout).toBeLessThan(BCSC_API_TIMEOUT_MS)
      })

      it('does not retry a non-retryable 4xx error and falls back to the persisted key', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://example.com', mockLogger as any)
        const clientError = { cause: { response: { status: 400 } } } as any
        const getSpy = jest.spyOn(client, 'get').mockRejectedValue(clientError)
        jest.mocked(loadPersistedJwk).mockResolvedValueOnce(mockJwk as any)

        const result = await client.fetchJwk()

        expect(getSpy).toHaveBeenCalledTimes(1)
        expect(result).toEqual(mockJwk)
      })

      it('does not retry a well-formed empty keys response and falls back to the persisted key', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://example.com', mockLogger as any)
        const getSpy = jest.spyOn(client, 'get').mockResolvedValue({ data: { keys: [] } } as any)
        jest.mocked(loadPersistedJwk).mockResolvedValueOnce(mockJwk as any)

        const result = await client.fetchJwk()

        expect(getSpy).toHaveBeenCalledTimes(1)
        expect(result).toEqual(mockJwk)
      })

      it('returns null when all retry attempts fail and nothing is persisted', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://example.com', mockLogger as any)
        const trackErrorEventSpy = jest.spyOn(Analytics, 'trackErrorEvent')

        // Real adapter so a 503 flows through the response interceptor and is subject to the same
        // suppressStatusCodeLogs gate production traffic hits.
        client.client.defaults.adapter = (config: any) => {
          return Promise.reject(
            new AxiosError('Service Unavailable', 'ERR_BAD_RESPONSE', config, null, {
              status: 503,
              data: {},
              statusText: 'Service Unavailable',
              headers: {} as any,
              config,
            })
          )
        }
        const axiosGetSpy = jest.spyOn(client.client, 'get')

        const resultPromise = client.fetchJwk()
        await jest.advanceTimersByTimeAsync(500)
        await jest.advanceTimersByTimeAsync(1000)
        const result = await resultPromise

        expect(axiosGetSpy).toHaveBeenCalledTimes(3)
        expect(result).toBeNull()
        // Exactly one error log total — fetchJwk's own final-exhaustion log. Zero of the 3 attempts
        // came from the interceptor (suppressed for the retryable 503), and no analytics event was
        // tracked per attempt.
        expect(mockLogger.error).toHaveBeenCalledTimes(1)
        expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('Failed to fetch JWK'))
        expect(trackErrorEventSpy).not.toHaveBeenCalled()
      })

      it('does not hydrate the in-memory cache from a persisted fallback', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://example.com', mockLogger as any)
        const clientError = { cause: { response: { status: 400 } } } as any
        const getSpy = jest.spyOn(client, 'get').mockRejectedValue(clientError)
        jest.mocked(loadPersistedJwk).mockResolvedValue(mockJwk as any)

        const first = await client.fetchJwk()
        const second = await client.fetchJwk()

        expect(first).toEqual(mockJwk)
        expect(second).toEqual(mockJwk)
        // The network is retried on the second call too — the fallback never populated the in-memory cache.
        expect(getSpy).toHaveBeenCalledTimes(2)
      })
    })

    describe('in-memory cache time to live', () => {
      const startTime = 1_700_000_000_000
      let nowSpy: jest.SpyInstance<number, []>

      beforeEach(() => {
        nowSpy = jest.spyOn(Date, 'now').mockReturnValue(startTime)
      })

      afterEach(() => {
        nowSpy.mockRestore()
      })

      it('serves the cached key while it is within the time to live', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://example.com', mockLogger as any)
        const getSpy = jest.spyOn(client, 'get').mockResolvedValue({ data: { keys: [mockJwk] } } as any)

        await client.fetchJwk()
        nowSpy.mockReturnValue(startTime + JWK_CACHE_TTL_MS - 1)
        const result = await client.fetchJwk()

        expect(result).toEqual(mockJwk)
        expect(getSpy).toHaveBeenCalledTimes(1)
      })

      it('refetches from the network once the cached key has expired', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://example.com', mockLogger as any)
        const rotatedJwk = { kty: 'RSA', kid: 'key-2' }
        const getSpy = jest
          .spyOn(client, 'get')
          .mockResolvedValueOnce({ data: { keys: [mockJwk] } } as any)
          .mockResolvedValueOnce({ data: { keys: [rotatedJwk] } } as any)

        await client.fetchJwk()
        nowSpy.mockReturnValue(startTime + JWK_CACHE_TTL_MS)
        const result = await client.fetchJwk()

        expect(result).toEqual(rotatedJwk)
        expect(getSpy).toHaveBeenCalledTimes(2)
        expect(persistJwk).toHaveBeenLastCalledWith('https://example.com', rotatedJwk, mockLogger)
      })

      it('restarts the time to live after a successful refetch', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://example.com', mockLogger as any)
        const getSpy = jest.spyOn(client, 'get').mockResolvedValue({ data: { keys: [mockJwk] } } as any)

        await client.fetchJwk()
        const refetchTime = startTime + JWK_CACHE_TTL_MS
        nowSpy.mockReturnValue(refetchTime)
        await client.fetchJwk()
        nowSpy.mockReturnValue(refetchTime + JWK_CACHE_TTL_MS - 1)
        await client.fetchJwk()

        expect(getSpy).toHaveBeenCalledTimes(2)
      })

      it('falls back to the persisted key when the refetch after expiry fails', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://example.com', mockLogger as any)
        const clientError = { cause: { response: { status: 400 } } } as any
        const getSpy = jest
          .spyOn(client, 'get')
          .mockResolvedValueOnce({ data: { keys: [mockJwk] } } as any)
          .mockRejectedValueOnce(clientError)
        jest.mocked(loadPersistedJwk).mockResolvedValueOnce(mockJwk as any)

        await client.fetchJwk()
        nowSpy.mockReturnValue(startTime + JWK_CACHE_TTL_MS)
        const result = await client.fetchJwk()

        expect(result).toEqual(mockJwk)
        expect(getSpy).toHaveBeenCalledTimes(2)
        expect(loadPersistedJwk).toHaveBeenCalledWith('https://example.com', mockLogger)
      })
    })

    describe('single-flight dedupe', () => {
      beforeEach(() => {
        jest.useFakeTimers()
      })

      afterEach(() => {
        jest.useRealTimers()
      })

      it('joins a single in-flight fetch: two concurrent calls make exactly one request and resolve to the same key', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://example.com', mockLogger as any)
        const getSpy = jest.spyOn(client, 'get').mockResolvedValue({ data: { keys: [mockJwk] } } as any)

        // Calling fetchJwk() twice without awaiting in between: both calls run synchronously up to
        // their first await, so the second call's in-flight check sees the promise the first call
        // already set and joins it instead of starting its own retry loop.
        const [first, second] = await Promise.all([client.fetchJwk(), client.fetchJwk()])

        expect(getSpy).toHaveBeenCalledTimes(1)
        expect(first).toEqual(mockJwk)
        expect(second).toEqual(mockJwk)
      })

      it('joins a single in-flight retry loop: concurrent calls during a failing fetch share one set of attempts', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://example.com', mockLogger as any)
        const networkError = new AxiosError('Network Error', 'ERR_NETWORK')
        const getSpy = jest.spyOn(client, 'get').mockRejectedValue(networkError)
        jest.mocked(loadPersistedJwk).mockResolvedValueOnce(mockJwk as any)

        const firstPromise = client.fetchJwk()
        const secondPromise = client.fetchJwk()

        await jest.advanceTimersByTimeAsync(500)
        await jest.advanceTimersByTimeAsync(1000)

        const [first, second] = await Promise.all([firstPromise, secondPromise])

        // One shared retry loop (3 attempts), not two independent ones (6 attempts).
        expect(getSpy).toHaveBeenCalledTimes(3)
        expect(first).toEqual(mockJwk)
        expect(second).toEqual(mockJwk)
      })

      it('does not join an in-flight fetch started for a different baseURL', async () => {
        const mockLogger = createMockLogger()
        const client = new BCSCApiClient('https://example.com', mockLogger as any)
        const getSpy = jest.spyOn(client, 'get').mockResolvedValue({ data: { keys: [mockJwk] } } as any)

        const firstPromise = client.fetchJwk()

        const mutableClient = client as unknown as { baseURL: string }
        mutableClient.baseURL = 'https://example.com/other'

        const secondPromise = client.fetchJwk()

        await Promise.all([firstPromise, secondPromise])

        // The second call didn't join the first's in-flight promise — it started its own fetch.
        expect(getSpy).toHaveBeenCalledTimes(2)
      })
    })
  })

  describe('tokens race condition smoke test', () => {
    it('should never have stale tokens when multiple requests are made simultaneously', async () => {
      const mockLogger = createMockLogger()
      const baseURL = 'https://example.com'

      const client = new BCSCApiClient(baseURL, mockLogger as any)

      // Requests go through the real adapter seam so handleRequest (and therefore
      // ensureValidTokens) runs and we can observe the bearer each request actually carried.
      const authorizationByUrl: Record<string, string | undefined> = {}
      client.client.defaults.adapter = (config: any) => {
        authorizationByUrl[String(config.url)] = config.headers?.get?.('Authorization')
        return Promise.resolve({ status: 200, data: 'response', statusText: 'OK', headers: {} as any, config })
      }
      ;(getAccount as jest.Mock).mockResolvedValue({ issuer: 'iss', clientID: 'cid' })
      // Neither token is near expiry, so ensureValidTokens never starts a refresh of its own —
      // the only refresh is the explicit getTokensForRefreshToken call below.
      ;(jwtDecode as jest.Mock).mockReturnValue({ exp: Math.floor(Date.now() / 1000) + 3600 })

      const mockInitialTokens = {
        access_token: 'accessToken',
        refresh_token: 'refreshToken',
      }

      const mockRefreshedTokens = {
        access_token: 'newAccessToken',
        refresh_token: 'newRefreshToken',
      }

      // The second refresh is held open deliberately. With an already-resolved promise
      // the refresh settles before axios runs the request interceptor for B, so B never
      // reaches the `if (this.tokensPromise)` join in ensureValidTokens and the
      // assertion below would pass even with that guard deleted.
      let releaseRefresh: (tokens: typeof mockRefreshedTokens) => void = () => {}
      const heldRefresh = new Promise<typeof mockRefreshedTokens>((resolve) => {
        releaseRefresh = resolve
      })

      jest
        .spyOn(BCSCApiClient.prototype as any, 'fetchTokens')
        .mockResolvedValueOnce(mockInitialTokens)
        .mockReturnValueOnce(heldRefresh)

      // Initialize tokens
      await client.getTokensForRefreshToken('initialRefreshToken')
      await client.get('/endpointA')
      expect(client.tokens).toBe(mockInitialTokens)
      expect(client.tokensPromise).toBeNull()
      expect(authorizationByUrl['/endpointA']).toBe('Bearer accessToken')

      // Trigger refresh
      const tokenRefresh = client.getTokensForRefreshToken('newRefreshToken')
      expect(client.tokens).toBe(mockInitialTokens)
      expect(client.tokensPromise).toBeInstanceOf(Promise)

      // Parallel request during refresh: issued, then given a macrotask to reach the
      // interceptor, all while the refresh is still pending.
      const clientReqB = client.get('/endpointB')
      await new Promise((resolve) => setTimeout(resolve, 0))

      releaseRefresh(mockRefreshedTokens)

      // Wait for refresh completion
      await tokenRefresh
      expect(client.tokens).toBe(mockRefreshedTokens)
      expect(client.tokensPromise).toBeNull()

      // Request after refresh
      const clientReqC = client.get('/endpointC')

      await Promise.all([clientReqB, clientReqC])

      // B was issued while the refresh was in flight: it must have waited for the new
      // access token rather than sending the stale one it saw at call time.
      expect(authorizationByUrl['/endpointB']).toBe('Bearer newAccessToken')
      expect(authorizationByUrl['/endpointC']).toBe('Bearer newAccessToken')
    })
  })

  describe('device clock', () => {
    const DEVICE_NOW = Date.parse('2026-11-04T20:41:16Z')
    const MINUTE_MS = 60 * 1000

    // A device clock an hour ahead, as in the field report
    const createSkewedClient = (mockLogger = createMockLogger()) => {
      const client = new BCSCApiClient('https://example.com', mockLogger as any)
      client.recordServerTime(new Date(DEVICE_NOW - 60 * MINUTE_MS))
      return client
    }

    const resolveOk = (config: any) =>
      Promise.resolve({ status: 200, data: { ok: true }, statusText: 'OK', headers: {} as any, config })

    beforeEach(() => {
      jest.spyOn(Date, 'now').mockReturnValue(DEVICE_NOW)
    })

    it('has no reading until a status check records one', () => {
      const client = new BCSCApiClient('https://example.com', createMockLogger() as any)

      expect(client.clockSkewSeconds).toBeNull()
      expect(client.isClockSkewed).toBe(false)
    })

    it.each([
      ['an hour ahead', -60 * MINUTE_MS, true],
      ['five minutes ahead', -5 * MINUTE_MS, true],
      ['under five minutes ahead', -5 * MINUTE_MS + 1000, false],
      ['in sync', 0, false],
      ['under five minutes behind', 5 * MINUTE_MS - 1000, false],
      ['five minutes behind', 5 * MINUTE_MS, true],
    ])('reads a device clock %s as skewed: %s', (_label, serverMinusDeviceMs, skewed) => {
      const client = new BCSCApiClient('https://example.com', createMockLogger() as any)

      client.recordServerTime(new Date(DEVICE_NOW + serverMinusDeviceMs))

      expect(client.isClockSkewed).toBe(skewed)
      expect(client.clockSkewSeconds).toBe(serverMinusDeviceMs / 1000)
    })

    it('forgets the reading when recorded without a time', () => {
      const client = createSkewedClient()

      client.recordServerTime()

      expect(client.clockSkewSeconds).toBeNull()
      expect(client.isClockSkewed).toBe(false)
    })

    it('refuses a token request without sending it, and hands the error to the error policies', async () => {
      const client = createSkewedClient()
      const onError = jest.fn()
      client.setErrorHandler(onError)
      const adapter = jest.fn(resolveOk)
      client.client.defaults.adapter = adapter

      await expect(
        client.post(client.endpoints.token, 'grant_type=refresh_token', { skipBearerAuth: true })
      ).rejects.toMatchObject({
        appEvent: AppEventCode.CLOCK_SKEW_ERROR,
        technicalMessage: expect.stringContaining('device clock is 3600s ahead of the server'),
      })

      expect(adapter).not.toHaveBeenCalled()
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({ appEvent: AppEventCode.CLOCK_SKEW_ERROR }),
        expect.objectContaining({ endpoint: client.endpoints.token, statusCode: 0 })
      )
    })

    it('keeps the refused request body, which holds the refresh token, out of the logs', async () => {
      const mockLogger = createMockLogger()
      const client = createSkewedClient(mockLogger)
      client.client.defaults.adapter = jest.fn(resolveOk)

      await expect(
        client.post(client.endpoints.token, 'grant_type=refresh_token&refresh_token=secret-refresh-token', {
          skipBearerAuth: true,
        })
      ).rejects.toMatchObject({ appEvent: AppEventCode.CLOCK_SKEW_ERROR })

      expect(mockLogger.error).toHaveBeenCalled()
      expect(JSON.stringify(mockLogger.error.mock.calls)).not.toContain('secret-refresh-token')
    })

    it('refuses the token refresh a bearer request needs, so neither request is sent', async () => {
      const client = createSkewedClient()
      client.tokens = { access_token: 'expired-access', refresh_token: 'valid-refresh' } as any
      ;(getAccount as jest.Mock).mockResolvedValue({ issuer: 'iss', clientID: 'cid' })
      jest.mocked(createRefreshTokenRequestBody).mockResolvedValue('grant_type=refresh_token')
      ;(jwtDecode as jest.Mock).mockImplementation((token: string) => ({
        exp: token === 'expired-access' ? 0 : Math.floor(DEVICE_NOW / 1000) + 3600,
      }))
      const adapter = jest.fn(resolveOk)
      client.client.defaults.adapter = adapter

      await expect(client.get('/protected')).rejects.toMatchObject({ appEvent: AppEventCode.CLOCK_SKEW_ERROR })

      expect(adapter).not.toHaveBeenCalled()
    })

    it('sends requests that carry no device assertion while the clock is off', async () => {
      const client = createSkewedClient()
      client.client.defaults.adapter = resolveOk

      await expect(client.get('/cardtap/v3/status/ios/mobile_card', { skipBearerAuth: true })).resolves.toMatchObject({
        status: 200,
      })
    })

    it('sends token requests once the reading is forgotten and there is no clock check to run', async () => {
      const client = createSkewedClient()
      const adapter = jest.fn(resolveOk)
      client.client.defaults.adapter = adapter

      client.recordServerTime()

      await expect(
        client.post(client.endpoints.token, 'grant_type=refresh_token', { skipBearerAuth: true })
      ).resolves.toMatchObject({ status: 200 })
      expect(adapter).toHaveBeenCalledTimes(1)
    })

    describe('with no reading', () => {
      const postToken = (client: BCSCApiClient) =>
        client.post(client.endpoints.token, 'grant_type=refresh_token', { skipBearerAuth: true })

      it('runs the clock check before the token request, and refuses it when the clock is off', async () => {
        const client = new BCSCApiClient('https://example.com', createMockLogger() as any)
        const adapter = jest.fn(resolveOk)
        client.client.defaults.adapter = adapter
        const clockCheck = jest.fn(async () => client.recordServerTime(new Date(DEVICE_NOW - 60 * MINUTE_MS)))
        client.setClockCheck(clockCheck)

        await expect(postToken(client)).rejects.toMatchObject({ appEvent: AppEventCode.CLOCK_SKEW_ERROR })

        expect(clockCheck).toHaveBeenCalledTimes(1)
        expect(adapter).not.toHaveBeenCalled()
      })

      it('sends the token request when the check finds the clock in sync', async () => {
        const client = new BCSCApiClient('https://example.com', createMockLogger() as any)
        const adapter = jest.fn(resolveOk)
        client.client.defaults.adapter = adapter
        client.setClockCheck(async () => client.recordServerTime(new Date(DEVICE_NOW)))

        await expect(postToken(client)).resolves.toMatchObject({ status: 200 })
        expect(adapter).toHaveBeenCalledTimes(1)
      })

      it('sends the token request when the check fails', async () => {
        const client = new BCSCApiClient('https://example.com', createMockLogger() as any)
        const adapter = jest.fn(resolveOk)
        client.client.defaults.adapter = adapter
        client.setClockCheck(() => Promise.reject(new Error('status fetch failed')))

        await expect(postToken(client)).resolves.toMatchObject({ status: 200 })
        expect(adapter).toHaveBeenCalledTimes(1)
      })

      it('sends the token request once a slow check reaches the cap, and still takes its reading', async () => {
        jest.useFakeTimers({ doNotFake: ['Date'] })
        try {
          const client = new BCSCApiClient('https://example.com', createMockLogger() as any)
          const adapter = jest.fn(resolveOk)
          client.client.defaults.adapter = adapter
          let answer = () => {}
          client.setClockCheck(
            () =>
              new Promise<void>((resolve) => {
                answer = () => {
                  client.recordServerTime(new Date(DEVICE_NOW - 60 * MINUTE_MS))
                  resolve()
                }
              })
          )

          const request = postToken(client)
          await jest.advanceTimersByTimeAsync(CLOCK_CHECK_MAX_WAIT_MS - 1)
          expect(adapter).not.toHaveBeenCalled()

          await jest.advanceTimersByTimeAsync(1)
          await expect(request).resolves.toMatchObject({ status: 200 })
          expect(adapter).toHaveBeenCalledTimes(1)

          answer()
          expect(client.isClockSkewed).toBe(true)
        } finally {
          jest.useRealTimers()
        }
      })

      it('does not run the check when there is a reading', async () => {
        const client = createSkewedClient()
        client.client.defaults.adapter = jest.fn(resolveOk)
        const clockCheck = jest.fn(async () => undefined)
        client.setClockCheck(clockCheck)

        await expect(postToken(client)).rejects.toMatchObject({ appEvent: AppEventCode.CLOCK_SKEW_ERROR })
        expect(clockCheck).not.toHaveBeenCalled()
      })
    })

    it.each([
      'Assertion Token was issued in the future: Wed Nov 04 12:41:16 PST 2026',
      'Assertion Token is expired: Wed Nov 04 12:41:16 PST 2026',
    ])('reports an IAS 401 "%s" as CLOCK_SKEW_ERROR when there was no reading', async (errorDescription) => {
      const client = new BCSCApiClient('https://example.com', createMockLogger() as any)
      const onError = jest.fn()
      client.setErrorHandler(onError)
      client.client.defaults.adapter = (config: any) =>
        Promise.reject(
          new AxiosError('Request failed', 'ERR_BAD_REQUEST', config, null, {
            status: 401,
            data: { error: 'unauthorized', error_description: errorDescription },
            statusText: 'Unauthorized',
            headers: {} as any,
            config,
          })
        )

      await expect(
        client.post(client.endpoints.token, 'grant_type=refresh_token', { skipBearerAuth: true })
      ).rejects.toMatchObject({ appEvent: AppEventCode.CLOCK_SKEW_ERROR, technicalMessage: errorDescription })
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({ appEvent: AppEventCode.CLOCK_SKEW_ERROR }),
        expect.objectContaining({ statusCode: 401 })
      )
    })

    it('keeps the IAS code for an expired assertion when the 401 shows the device clock in sync', async () => {
      // Sent long after it was signed: the clock is not the cause, so unlock still gets to recover
      const errorDescription = 'Assertion Token is expired: Wed Nov 04 12:41:16 PST 2026'
      const client = new BCSCApiClient('https://example.com', createMockLogger() as any)
      client.client.defaults.adapter = (config: any) =>
        Promise.reject(
          new AxiosError('Request failed', 'ERR_BAD_REQUEST', config, null, {
            status: 401,
            data: { error: 'unauthorized', error_description: errorDescription },
            statusText: 'Unauthorized',
            headers: { date: new Date(DEVICE_NOW).toUTCString() } as any,
            config,
          })
        )

      await expect(
        client.post(client.endpoints.token, 'grant_type=refresh_token', { skipBearerAuth: true })
      ).rejects.toMatchObject({ appEvent: AppEventCode.UNKNOWN_SERVER_ERROR, technicalMessage: errorDescription })
    })
  })
})
