import * as useTokenApiModule from '@/bcsc-theme/api/hooks/useTokenApi'
import { AppEventCode } from '@/events/appEventCode'
import * as useAlertsModule from '@/hooks/useAlerts'
import { mockAppError } from '@mocks/helpers/error'
import { renderHook } from '@testing-library/react-native'
import { useTokenService } from './useTokenService'

describe('useTokenService', () => {
  describe('getCachedIdTokenMetadata', () => {
    it('should call tokenApi.getCachedIdTokenMetadata and return data', async () => {
      const mockData = { metadata: 'test' }
      const tokenApi = {
        getCachedIdTokenMetadata: jest.fn().mockResolvedValue(mockData),
      } as any

      jest.spyOn(useTokenApiModule, 'default').mockReturnValue(tokenApi)
      jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue({} as any)

      const { result } = renderHook(() => useTokenService())

      const data = await result.current.getCachedIdTokenMetadata({ refreshCache: true })

      expect(tokenApi.getCachedIdTokenMetadata).toHaveBeenCalledWith({ refreshCache: true })
      expect(data).toEqual(mockData)
    })

    it('should show alert on decryption error and rethrow error', async () => {
      const mockError = mockAppError(AppEventCode.ERR_105_UNABLE_TO_DECRYPT_AND_VERIFY_ID_TOKEN)
      const tokenApi = {
        getCachedIdTokenMetadata: jest.fn().mockRejectedValue(mockError),
      } as any
      const mockAlerts = { unableToDecryptIdTokenAlert: jest.fn() }

      jest.spyOn(useTokenApiModule, 'default').mockReturnValue(tokenApi)
      jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue(mockAlerts as any)

      const { result } = renderHook(() => useTokenService())

      await expect(result.current.getCachedIdTokenMetadata({ refreshCache: false })).rejects.toThrow(mockError)
      expect(tokenApi.getCachedIdTokenMetadata).toHaveBeenCalledWith({ refreshCache: false })
      expect(mockAlerts.unableToDecryptIdTokenAlert).toHaveBeenCalled()
    })

    it('should show alert on JSON deserialization error and rethrow error', async () => {
      const mockError = mockAppError(AppEventCode.ERR_109_FAILED_TO_DESERIALIZE_JSON)
      const tokenApi = {
        getCachedIdTokenMetadata: jest.fn().mockRejectedValue(mockError),
      } as any
      const mockAlerts = { failedToDeserializeJsonAlert: jest.fn() }

      jest.spyOn(useTokenApiModule, 'default').mockReturnValue(tokenApi)
      jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue(mockAlerts as any)

      const { result } = renderHook(() => useTokenService())

      await expect(result.current.getCachedIdTokenMetadata({ refreshCache: false })).rejects.toThrow(mockError)
      expect(tokenApi.getCachedIdTokenMetadata).toHaveBeenCalledWith({ refreshCache: false })
      expect(mockAlerts.failedToDeserializeJsonAlert).toHaveBeenCalled()
    })

    it('should show alert on missing JWK error and rethrow error', async () => {
      const mockError = mockAppError(AppEventCode.ERR_111_UNABLE_TO_VERIFY_MISSING_JWK)
      const tokenApi = {
        getCachedIdTokenMetadata: jest.fn().mockRejectedValue(mockError),
      } as any
      const mockAlerts = { missingJwkAlert: jest.fn() }

      jest.spyOn(useTokenApiModule, 'default').mockReturnValue(tokenApi)
      jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue(mockAlerts as any)

      const { result } = renderHook(() => useTokenService())

      await expect(result.current.getCachedIdTokenMetadata({ refreshCache: false })).rejects.toThrow(mockError)
      expect(tokenApi.getCachedIdTokenMetadata).toHaveBeenCalledWith({ refreshCache: false })
      expect(mockAlerts.missingJwkAlert).toHaveBeenCalled()
    })

    it('should show alert on JWS verification error and rethrow error', async () => {
      const mockError = mockAppError(AppEventCode.ERR_112_JWS_VERIFICATION_FAILED)
      const tokenApi = {
        getCachedIdTokenMetadata: jest.fn().mockRejectedValue(mockError),
      } as any
      const mockAlerts = { jwsVerificationFailedAlert: jest.fn() }

      jest.spyOn(useTokenApiModule, 'default').mockReturnValue(tokenApi)
      jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue(mockAlerts as any)

      const { result } = renderHook(() => useTokenService())

      await expect(result.current.getCachedIdTokenMetadata({ refreshCache: false })).rejects.toThrow(mockError)
      expect(tokenApi.getCachedIdTokenMetadata).toHaveBeenCalledWith({ refreshCache: false })
      expect(mockAlerts.jwsVerificationFailedAlert).toHaveBeenCalled()
    })

    it('should show alert on JOSE exception error and rethrow error', async () => {
      const mockError = mockAppError(AppEventCode.ERR_113_UNABLE_TO_VERIFY_JOSE_EXCEPTION)
      const tokenApi = {
        getCachedIdTokenMetadata: jest.fn().mockRejectedValue(mockError),
      } as any
      const mockAlerts = { joseExceptionAlert: jest.fn() }

      jest.spyOn(useTokenApiModule, 'default').mockReturnValue(tokenApi)
      jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue(mockAlerts as any)

      const { result } = renderHook(() => useTokenService())

      await expect(result.current.getCachedIdTokenMetadata({ refreshCache: false })).rejects.toThrow(mockError)
      expect(mockAlerts.joseExceptionAlert).toHaveBeenCalled()
    })

    it('should show alert on claims set error and rethrow error', async () => {
      const mockError = mockAppError(AppEventCode.ERR_114_FAILED_TO_GET_CLAIMS_SET_AFTER_DECRYPT_AND_VERIFY)
      const tokenApi = {
        getCachedIdTokenMetadata: jest.fn().mockRejectedValue(mockError),
      } as any
      const mockAlerts = { failedToGetClaimsSetAlert: jest.fn() }

      jest.spyOn(useTokenApiModule, 'default').mockReturnValue(tokenApi)
      jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue(mockAlerts as any)

      const { result } = renderHook(() => useTokenService())

      await expect(result.current.getCachedIdTokenMetadata({ refreshCache: false })).rejects.toThrow(mockError)
      expect(tokenApi.getCachedIdTokenMetadata).toHaveBeenCalledWith({ refreshCache: false })
      expect(mockAlerts.failedToGetClaimsSetAlert).toHaveBeenCalled()
    })

    it('should show alert on JWS parse error and rethrow error', async () => {
      const mockError = mockAppError(AppEventCode.ERR_117_FAILED_TO_PARSE_JWS)
      const tokenApi = {
        getCachedIdTokenMetadata: jest.fn().mockRejectedValue(mockError),
      } as any
      const mockAlerts = { failedToParseJwsAlert: jest.fn() }

      jest.spyOn(useTokenApiModule, 'default').mockReturnValue(tokenApi)
      jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue(mockAlerts as any)

      const { result } = renderHook(() => useTokenService())

      await expect(result.current.getCachedIdTokenMetadata({ refreshCache: false })).rejects.toThrow(mockError)
      expect(tokenApi.getCachedIdTokenMetadata).toHaveBeenCalledWith({ refreshCache: false })
      expect(mockAlerts.failedToParseJwsAlert).toHaveBeenCalled()
    })

    it('should show alert on token unexpectedly null error and rethrow error', async () => {
      const mockError = mockAppError(AppEventCode.ERR_119_TOKEN_UNEXPECTEDLY_NULL)
      const tokenApi = {
        getCachedIdTokenMetadata: jest.fn().mockRejectedValue(mockError),
      } as any
      const mockAlerts = { tokenUnexpectedlyNullAlert: jest.fn() }

      jest.spyOn(useTokenApiModule, 'default').mockReturnValue(tokenApi)
      jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue(mockAlerts as any)

      const { result } = renderHook(() => useTokenService())

      await expect(result.current.getCachedIdTokenMetadata({ refreshCache: false })).rejects.toThrow(mockError)
      expect(tokenApi.getCachedIdTokenMetadata).toHaveBeenCalledWith({ refreshCache: false })
      expect(mockAlerts.tokenUnexpectedlyNullAlert).toHaveBeenCalled()
    })

    it('should rethrow error without showing alert if error is not decryption error', async () => {
      const mockError = mockAppError('ERR_SOME_OTHER_ERROR')
      const tokenApi = {
        getCachedIdTokenMetadata: jest.fn().mockRejectedValue(mockError),
      } as any
      const unableToDecryptIdTokenAlert = jest.fn()
      const mockAlerts = { unableToDecryptIdTokenAlert }

      jest.spyOn(useTokenApiModule, 'default').mockReturnValue(tokenApi)
      jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue(mockAlerts as any)

      const { result } = renderHook(() => useTokenService())

      await expect(result.current.getCachedIdTokenMetadata({ refreshCache: false })).rejects.toThrow(mockError)
      expect(tokenApi.getCachedIdTokenMetadata).toHaveBeenCalledWith({ refreshCache: false })
      expect(unableToDecryptIdTokenAlert).not.toHaveBeenCalled()
    })
  })

  describe('checkVerificationStatus', () => {
    it('should return true when device code status check succeeds', async () => {
      const tokenApi = {
        checkDeviceCodeStatus: jest.fn().mockResolvedValue(undefined),
      } as any

      jest.spyOn(useTokenApiModule, 'default').mockReturnValue(tokenApi)
      jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue({} as any)

      const { result } = renderHook(() => useTokenService())

      const status = await result.current.checkVerificationStatus('device-code', 'confirmation-code')

      expect(tokenApi.checkDeviceCodeStatus).toHaveBeenCalledWith('device-code', 'confirmation-code')
      expect(status).toBe(true)
    })

    it('should return false when authorization is pending', async () => {
      const mockError = mockAppError(AppEventCode.AUTHORIZATION_PENDING)
      const tokenApi = {
        checkDeviceCodeStatus: jest.fn().mockRejectedValue(mockError),
      } as any

      jest.spyOn(useTokenApiModule, 'default').mockReturnValue(tokenApi)
      jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue({} as any)

      const { result } = renderHook(() => useTokenService())

      const status = await result.current.checkVerificationStatus('device-code', 'confirmation-code')

      expect(tokenApi.checkDeviceCodeStatus).toHaveBeenCalledWith('device-code', 'confirmation-code')
      expect(status).toBe(false)
    })

    it('should return false when verification is not complete', async () => {
      const mockError = mockAppError(AppEventCode.VERIFY_NOT_COMPLETE)
      const tokenApi = {
        checkDeviceCodeStatus: jest.fn().mockRejectedValue(mockError),
      } as any

      jest.spyOn(useTokenApiModule, 'default').mockReturnValue(tokenApi)
      jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue({} as any)

      const { result } = renderHook(() => useTokenService())

      const status = await result.current.checkVerificationStatus('device-code', 'confirmation-code')

      expect(tokenApi.checkDeviceCodeStatus).toHaveBeenCalledWith('device-code', 'confirmation-code')
      expect(status).toBe(false)
    })

    it('should return true when already verified', async () => {
      const mockError = mockAppError(AppEventCode.ALREADY_VERIFIED)
      const tokenApi = {
        checkDeviceCodeStatus: jest.fn().mockRejectedValue(mockError),
      } as any

      jest.spyOn(useTokenApiModule, 'default').mockReturnValue(tokenApi)
      jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue({} as any)

      const { result } = renderHook(() => useTokenService())

      const status = await result.current.checkVerificationStatus('device-code', 'confirmation-code')

      expect(tokenApi.checkDeviceCodeStatus).toHaveBeenCalledWith('device-code', 'confirmation-code')
      expect(status).toBe(true)
    })

    it('should rethrow error when error is not authorization pending', async () => {
      const mockError = mockAppError('ERR_SOME_OTHER_ERROR')
      const tokenApi = {
        checkDeviceCodeStatus: jest.fn().mockRejectedValue(mockError),
      } as any

      jest.spyOn(useTokenApiModule, 'default').mockReturnValue(tokenApi)
      jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue({} as any)

      const { result } = renderHook(() => useTokenService())

      await expect(result.current.checkVerificationStatus('device-code', 'confirmation-code')).rejects.toThrow(
        mockError
      )
      expect(tokenApi.checkDeviceCodeStatus).toHaveBeenCalledWith('device-code', 'confirmation-code')
    })
  })

  it('should return memoized functions', () => {
    const tokenApi = {
      getCachedIdTokenMetadata: jest.fn(),
      checkDeviceCodeStatus: jest.fn(),
      deviceToken: 'test-device-token',
    } as any

    jest.spyOn(useTokenApiModule, 'default').mockReturnValue(tokenApi)
    jest.spyOn(useAlertsModule, 'useAlerts').mockReturnValue({} as any)

    const { result, rerender } = renderHook(() => useTokenService())

    const firstResult = result.current

    rerender(undefined)

    const secondResult = result.current

    expect(firstResult).toBe(secondResult)
  })
})
