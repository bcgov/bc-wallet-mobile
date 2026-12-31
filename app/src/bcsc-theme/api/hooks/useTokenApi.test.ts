import { VerifyAttestationPayload } from '@/bcsc-theme/api/hooks/useDeviceAttestationApi'
import { BCSCApiClientContext } from '@/bcsc-theme/contexts/BCSCApiClientContext'
import { getIdTokenMetadata } from '@/bcsc-theme/utils/id-token'
import { createDeviceCodeRequestBody } from '@/bcsc-theme/utils/token-request-bodies'
import { AppError, ErrorRegistry } from '@/errors'
import { AppEventCode } from '@/events/appEventCode'
import { cancelVerificationReminders } from '@/services/notifications/verificationReminders'
import { act, renderHook, waitFor } from '@testing-library/react-native'
import { BasicAppContext } from '__mocks__/helpers/app'
import { createElement, PropsWithChildren } from 'react'
import { setToken } from 'react-native-bcsc-core'
import BCSCApiClient from '../client'
import useTokenApi, { TokenResponse } from './useTokenApi'
import { withAccount } from './withAccountGuard'

// Prettier automatically adds a ; at the start of some lines, which causes eslint no-extra-semi to complain

// Mock dependencies
jest.mock('react-native-bcsc-core', () => ({
  TokenType: jest.requireActual('../../../../__mocks__/react-native-bcsc-core').TokenType,
  getToken: jest.fn().mockResolvedValue(null),
  setToken: jest.fn().mockResolvedValue(true),
  deleteToken: jest.fn().mockResolvedValue(true),
  // Delegate to the central manual mock so the predicate can't drift from the real implementation.
  isBcscNativeError: jest.requireActual('../../../../__mocks__/react-native-bcsc-core').isBcscNativeError,
}))

jest.mock('@/bcsc-theme/utils/token-request-bodies', () => ({
  createDeviceCodeRequestBody: jest.fn(),
}))

jest.mock('@/services/notifications/verificationReminders', () => ({
  cancelVerificationReminders: jest.fn(),
  scheduleVerificationReminders: jest.fn(),
}))

jest.mock('./withAccountGuard', () => ({
  withAccount: jest.fn(),
}))

jest.mock('../../utils/id-token', () => ({
  getIdTokenMetadata: jest.fn(),
}))

const mockJwk = { kty: 'RSA', e: 'AQAB', kid: 'test-kid', alg: 'RS256', n: 'test-modulus' }

describe('useTokenApi', () => {
  let mockApiClient: jest.Mocked<BCSCApiClient>
  let mockTokenResponse: TokenResponse
  let mockAxiosResponse: any

  beforeEach(() => {
    mockTokenResponse = {
      access_token: 'mock_access_token',
      expires_in: 3600,
      id_token: 'mock_id_token',
      refresh_token: 'mock_refresh_token',
      scope: 'openid profile',
      token_type: 'Bearer',
    }

    mockAxiosResponse = {
      data: mockTokenResponse,
      status: 200,
      statusText: 'OK',
      headers: {},
      config: {},
    }

    mockApiClient = {
      post: jest.fn(),
      endpoints: {
        token: '/oauth/token',
        attestation: '/attestation',
      },
      tokens: mockTokenResponse,
      getTokensForRefreshToken: jest.fn(),
      fetchJwk: jest.fn().mockResolvedValue(mockJwk),
      recoverTokens: jest.fn().mockResolvedValue(mockTokenResponse),
      logger: {
        info: jest.fn(),
        error: jest.fn(),
        warn: jest.fn(),
        debug: jest.fn(),
      },
    } as any
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.clearAllMocks()
    jest.useRealTimers()
  })

  describe('deviceToken', () => {
    it('should request device token as expected', async () => {
      const mockPayload: VerifyAttestationPayload = {
        device_code: 'mock_device_code',
        client_id: 'mock_client_id',
        client_assertion: 'mock_client_assertion',
        attestation: 'mock_attestation',
      }

      mockApiClient.post.mockResolvedValue(mockAxiosResponse)

      const { result } = renderHook(() => useTokenApi(mockApiClient), { wrapper: BasicAppContext })
      const response = await result.current.deviceToken(mockPayload)

      expect(mockApiClient.post).toHaveBeenCalledWith(
        '/oauth/token',
        {
          device_code: 'mock_device_code',
          client_id: 'mock_client_id',
          client_assertion: 'mock_client_assertion',
          client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        },
        {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          skipBearerAuth: true,
        }
      )

      expect(response).toEqual(mockTokenResponse)
    })
  })

  describe('checkDeviceCodeStatus', () => {
    it('should successfully check device code status', async () => {
      const mockAccount = {
        clientID: 'mock_client_id',
        issuer: 'mock_issuer',
      }

      const mockRequestBody = 'grant_type=device_code&device_code=test&client_id=test'

      jest.mocked(createDeviceCodeRequestBody).mockResolvedValue(mockRequestBody)
      ;(withAccount as jest.Mock).mockImplementation(async (callback) => {
        return callback(mockAccount)
      })

      mockApiClient.post.mockResolvedValue(mockAxiosResponse)
      mockApiClient.tokens = undefined

      const { result } = renderHook(() => useTokenApi(mockApiClient), {
        wrapper: ({ children }: PropsWithChildren) =>
          createElement(
            BasicAppContext,
            null,
            createElement(
              BCSCApiClientContext.Provider,
              { value: { client: mockApiClient, isClientReady: true, error: null } },
              children
            )
          ),
      })
      let response: TokenResponse | undefined
      await act(async () => {
        response = await result.current.checkDeviceCodeStatus('test_device_code', 'test_confirmation')
      })

      expect(createDeviceCodeRequestBody).toHaveBeenCalledWith({
        issuer: 'mock_issuer',
        clientId: 'mock_client_id',
        deviceCode: 'test_device_code',
        confirmationCode: 'test_confirmation',
      })

      expect(mockApiClient.post).toHaveBeenCalledWith('/oauth/token', mockRequestBody, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        skipBearerAuth: true,
      })

      expect(mockApiClient.tokens).toEqual(mockTokenResponse)
      expect(response).toEqual(mockTokenResponse)
    })

    it('should handle withAccount errors', async () => {
      const mockError = new Error('Account not found')
      ;(withAccount as jest.Mock).mockRejectedValue(mockError)

      const { result } = renderHook(() => useTokenApi(mockApiClient), { wrapper: BasicAppContext })

      await expect(result.current.checkDeviceCodeStatus('test_device_code', 'test_confirmation')).rejects.toThrow(
        'Account not found'
      )
    })

    it.each([
      ['E_KEYPAIR_RETRIEVAL_FAILED', AppEventCode.NO_SIGNING_KEYS],
      ['E_JWT_SIGN_FAILED', AppEventCode.ERR_207_UNABLE_TO_SIGN_CLAIMS_SET],
      ['E_UUID_NOT_FOUND', AppEventCode.UUID_NOT_FOUND],
    ])('maps a native %s rejection from the device code body to its own AppError', async (code, appEvent) => {
      const mockAccount = { clientID: 'mock_client_id', issuer: 'mock_issuer' }
      ;(withAccount as jest.Mock).mockImplementation(async (callback) => callback(mockAccount))
      jest
        .mocked(createDeviceCodeRequestBody)
        .mockRejectedValueOnce(Object.assign(new Error('native failure'), { code }))

      const { result } = renderHook(() => useTokenApi(mockApiClient), { wrapper: BasicAppContext })

      await expect(result.current.checkDeviceCodeStatus('test_device_code', 'test_confirmation')).rejects.toMatchObject(
        { appEvent, cause: { code } }
      )
      expect(mockApiClient.post).not.toHaveBeenCalled()
    })

    it('re-throws the mapped token-persistence error as-is when updateTokens fails', async () => {
      const mockAccount = { clientID: 'mock_client_id', issuer: 'mock_issuer' }
      ;(withAccount as jest.Mock).mockImplementation(async (callback) => callback(mockAccount))
      jest.mocked(createDeviceCodeRequestBody).mockResolvedValue('mock-body')
      mockApiClient.post.mockResolvedValue(mockAxiosResponse)
      // Native token write fails → real updateTokens maps it to TOKEN_SAVE_FAILED, which
      // checkDeviceCodeStatus must re-throw unchanged (not re-wrap under a storage catch-all).
      ;(setToken as jest.Mock).mockRejectedValue(
        Object.assign(new Error('native failure'), { code: 'E_TOKEN_SAVE_ERROR' })
      )

      const { result } = renderHook(() => useTokenApi(mockApiClient), { wrapper: BasicAppContext })

      await act(async () => {
        await expect(
          result.current.checkDeviceCodeStatus('test_device_code', 'test_confirmation')
        ).rejects.toMatchObject({
          appEvent: AppEventCode.TOKEN_SAVE_FAILED,
        })
      })
      expect(mockApiClient.logger.error).toHaveBeenCalledWith(
        '[checkDeviceCodeStatus] Failed to update tokens',
        expect.anything()
      )
    })
  })

  describe('"verify by" reminders', () => {
    beforeEach(() => {
      ;(withAccount as jest.Mock).mockImplementation(async (callback) =>
        callback({ clientID: 'mock_client_id', issuer: 'mock_issuer' })
      )
      jest.mocked(createDeviceCodeRequestBody).mockResolvedValue('mock-body')
      mockApiClient.post.mockResolvedValue(mockAxiosResponse)
      jest.mocked(setToken).mockResolvedValue(true)
    })

    const renderExchange = () => {
      const { result } = renderHook(() => useTokenApi(mockApiClient), { wrapper: BasicAppContext })
      return () => result.current.checkDeviceCodeStatus('test_device_code', 'test_confirmation')
    }

    it('cancels them once after the tokens are saved, and only then resolves', async () => {
      let finishCancel: () => void = () => {}
      jest.mocked(cancelVerificationReminders).mockReturnValueOnce(
        new Promise<void>((resolve) => {
          finishCancel = resolve
        })
      )
      let settled = false

      const exchange = renderExchange()().then(() => {
        settled = true
      })
      await waitFor(() => expect(cancelVerificationReminders).toHaveBeenCalled())
      await act(async () => {})

      expect(settled).toBe(false)
      expect(jest.mocked(setToken).mock.invocationCallOrder.at(-1)).toBeLessThan(
        jest.mocked(cancelVerificationReminders).mock.invocationCallOrder[0]
      )

      await act(async () => {
        finishCancel()
        await exchange
      })

      expect(settled).toBe(true)
      expect(cancelVerificationReminders).toHaveBeenCalledTimes(1)
    })

    it('keeps them when the tokens cannot be saved', async () => {
      jest.mocked(setToken).mockRejectedValue(new Error('storage unavailable'))

      const exchangeDeviceCode = renderExchange()

      await act(async () => {
        await expect(exchangeDeviceCode()).rejects.toThrow()
      })

      expect(cancelVerificationReminders).not.toHaveBeenCalled()
    })

    it('keeps them when the token request fails', async () => {
      mockApiClient.post.mockRejectedValue(new Error('request failed'))

      const exchangeDeviceCode = renderExchange()

      await act(async () => {
        await expect(exchangeDeviceCode()).rejects.toThrow('request failed')
      })

      expect(cancelVerificationReminders).not.toHaveBeenCalled()
    })
  })

  describe('getCachedIdTokenMetadata', () => {
    it('should return cached ID token metadata without refresh', async () => {
      const mockMetadata = { sub: 'user123', exp: 1234567890 }
      ;(getIdTokenMetadata as jest.Mock).mockReturnValue(mockMetadata)

      const { result } = renderHook(() => useTokenApi(mockApiClient), { wrapper: BasicAppContext })
      const metadata = await result.current.getCachedIdTokenMetadata({ refreshCache: false })

      expect(getIdTokenMetadata).toHaveBeenCalledWith('mock_id_token', mockJwk, mockApiClient.logger)
      expect(mockApiClient.getTokensForRefreshToken).not.toHaveBeenCalled()
      expect(metadata).toEqual(mockMetadata)
    })

    it('should refresh tokens before returning metadata when refreshCache is true', async () => {
      const mockMetadata = { sub: 'user123', exp: 1234567890 }
      ;(getIdTokenMetadata as jest.Mock).mockReturnValue(mockMetadata)

      mockApiClient.getTokensForRefreshToken.mockResolvedValue(mockTokenResponse)

      const { result } = renderHook(() => useTokenApi(mockApiClient), { wrapper: BasicAppContext })
      const metadata = await result.current.getCachedIdTokenMetadata({ refreshCache: true })

      expect(mockApiClient.getTokensForRefreshToken).toHaveBeenCalledWith('mock_refresh_token')
      expect(getIdTokenMetadata).toHaveBeenCalledWith('mock_id_token', mockJwk, mockApiClient.logger)
      expect(metadata).toEqual(mockMetadata)
    })

    it('should propagate ERR_119 when tokens cannot be recovered', async () => {
      mockApiClient.tokens = null as any
      mockApiClient.recoverTokens = jest.fn().mockRejectedValue(AppError.fromErrorDefinition(ErrorRegistry.TOKEN_NULL))

      const { result } = renderHook(() => useTokenApi(mockApiClient), { wrapper: BasicAppContext })

      await expect(result.current.getCachedIdTokenMetadata({ refreshCache: false })).rejects.toMatchObject({
        appEvent: AppEventCode.ERR_119_TOKEN_UNEXPECTEDLY_NULL,
      })
    })

    it('should rebuild the cache via recoverTokens without an extra refresh when tokens were missing', async () => {
      const mockMetadata = { sub: 'user123', exp: 1234567890 }
      const recoveredTokens = { ...mockTokenResponse, id_token: 'recovered_id_token' }
      ;(getIdTokenMetadata as jest.Mock).mockReturnValue(mockMetadata)
      // Cache empty at point of use; recoverTokens rebuilds it from secure storage
      mockApiClient.tokens = null as any
      mockApiClient.recoverTokens = jest.fn().mockResolvedValue(recoveredTokens)

      const { result } = renderHook(() => useTokenApi(mockApiClient), { wrapper: BasicAppContext })
      // Even with refreshCache true, a just-recovered (already fresh) cache should not refresh again
      const metadata = await result.current.getCachedIdTokenMetadata({ refreshCache: true })

      expect(mockApiClient.recoverTokens).toHaveBeenCalled()
      expect(mockApiClient.getTokensForRefreshToken).not.toHaveBeenCalled()
      expect(getIdTokenMetadata).toHaveBeenCalledWith('recovered_id_token', mockJwk, mockApiClient.logger)
      expect(metadata).toEqual(mockMetadata)
    })

    it('should handle refresh token errors', async () => {
      const mockError = new Error('Refresh token expired')
      mockApiClient.getTokensForRefreshToken.mockRejectedValue(mockError)

      const { result } = renderHook(() => useTokenApi(mockApiClient), { wrapper: BasicAppContext })

      await expect(result.current.getCachedIdTokenMetadata({ refreshCache: true })).rejects.toThrow(
        'Refresh token expired'
      )
    })

    it('should use updated tokens after refresh when refreshCache is true', async () => {
      const mockMetadata = { sub: 'user123', exp: 1234567890 }
      const updatedTokens = {
        ...mockTokenResponse,
        id_token: 'new_updated_id_token',
      }

      ;(getIdTokenMetadata as jest.Mock).mockReturnValue(mockMetadata)
      mockApiClient.getTokensForRefreshToken.mockImplementation(() => {
        // Simulate updating the tokens on the client
        mockApiClient.tokens = updatedTokens
        return Promise.resolve(updatedTokens)
      })

      const { result } = renderHook(() => useTokenApi(mockApiClient), { wrapper: BasicAppContext })
      await result.current.getCachedIdTokenMetadata({ refreshCache: true })

      expect(getIdTokenMetadata).toHaveBeenCalledWith('new_updated_id_token', mockJwk, mockApiClient.logger)
    })
  })
})
