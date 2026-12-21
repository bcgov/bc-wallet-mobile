import useVerificationResponseViewModel from '@/bcsc-theme/features/verify/useVerificationResponseViewModel'
import * as useRegistrationServiceModule from '@/bcsc-theme/services/hooks/useRegistrationService'
import * as useTokenServiceModule from '@/bcsc-theme/services/hooks/useTokenService'
import { cancelVerificationReminders } from '@/services/notifications/verificationReminders'
import { BCDispatchAction, BCState } from '@/store'
import * as Bifold from '@bifold/core'
import { useNavigation } from '@react-navigation/native'
import { act, renderHook } from '@testing-library/react-native'

const mockGetCachedIdTokenMetadata = jest.fn().mockResolvedValue(undefined)

jest.mock('@bifold/core', () => {
  const actual = jest.requireActual('@bifold/core')
  return {
    ...actual,
    useStore: jest.fn(),
    useServices: jest.fn(),
  }
})

jest.mock('react-native-bcsc-core', () => ({
  isBcscNativeError: jest.fn().mockReturnValue(false),
  BcscNativeErrorCodes: jest.requireActual('../../../../__mocks__/react-native-bcsc-core').BcscNativeErrorCodes,
}))

const mockSaveCredentialRecord = jest.fn().mockResolvedValue(undefined)
const mockUpdateVerificationStarted = jest.fn()
const mockUpdateVerificationSkipped = jest.fn()
const mockClearUserMetadata = jest.fn()
const mockClearAuthorizationRequest = jest.fn().mockResolvedValue(undefined)

jest.mock('@/bcsc-theme/hooks/useSecureActions', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    clearAuthorizationRequest: mockClearAuthorizationRequest,
  })),
}))

jest.mock('@/bcsc-theme/state/bcsc-credential/useBCSCCredential', () => ({
  useBCSCCredential: () => ({ saveCredentialRecord: mockSaveCredentialRecord }),
}))

jest.mock('@/bcsc-theme/state/verification-progress/useVerificationProgress', () => ({
  useVerificationProgress: () => ({
    updateVerificationStarted: mockUpdateVerificationStarted,
    updateVerificationSkipped: mockUpdateVerificationSkipped,
  }),
}))

jest.mock('@/services/notifications/verificationReminders', () => ({
  cancelVerificationReminders: jest.fn().mockResolvedValue(undefined),
}))

jest.mock('@/bcsc-theme/state/non-bcsc-identity/useNonBCSCIdentity', () => ({
  useNonBCSCIdentity: () => ({ clearUserMetadata: mockClearUserMetadata }),
}))

describe('useVerificationResponseViewModel', () => {
  const mockDispatch = jest.fn()
  const mockLogger = {
    error: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
  }

  const mockStore: any = {
    bcscSecure: {
      deviceCode: 'test-device-code',
      userCode: 'test-user-code',
      registrationAccessToken: 'test-registration-token',
    },
    bcsc: {
      selectedNickname: 'TestNickname',
    },
  }

  const mockRegistrationService = {
    updateRegistration: jest.fn(),
  }

  beforeEach(() => {
    jest.restoreAllMocks()
    jest.clearAllMocks()

    // Reset mock implementations
    mockSaveCredentialRecord.mockResolvedValue(undefined)
    mockClearAuthorizationRequest.mockResolvedValue(undefined)
    mockGetCachedIdTokenMetadata.mockResolvedValue({ given_name: 'TestNickname' })
    mockRegistrationService.updateRegistration.mockResolvedValue(undefined)

    const bifoldMock = jest.mocked(Bifold)
    bifoldMock.useStore.mockReturnValue([mockStore as BCState, mockDispatch])
    bifoldMock.useServices.mockReturnValue([mockLogger] as any)

    jest.spyOn(useRegistrationServiceModule, 'useRegistrationService').mockReturnValue(mockRegistrationService as any)
    jest.spyOn(useTokenServiceModule, 'useTokenService').mockReturnValue({
      getCachedIdTokenMetadata: mockGetCachedIdTokenMetadata,
    } as any)
  })

  describe('Initial state', () => {
    it('should return initial state with handleAccountSetup function', () => {
      const { result } = renderHook(() => useVerificationResponseViewModel())

      expect(result.current.isSettingUpAccount).toBe(false)
      expect(result.current.handleAccountSetup).toBeDefined()
    })
  })

  describe('handleAccountSetup', () => {
    it('should complete account setup successfully with all operations', async () => {
      mockRegistrationService.updateRegistration.mockResolvedValue(undefined)

      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })

      expect(mockClearUserMetadata).toHaveBeenCalled()
      expect(mockGetCachedIdTokenMetadata).toHaveBeenCalledWith({ refreshCache: true })
      expect(mockDispatch).toHaveBeenNthCalledWith(1, {
        type: BCDispatchAction.UPDATE_NICKNAME,
        payload: ['TestNickname'],
      })
      expect(mockRegistrationService.updateRegistration).toHaveBeenCalledWith('TestNickname')
      expect(mockSaveCredentialRecord).toHaveBeenCalledWith()
      expect(mockDispatch).toHaveBeenCalledWith({
        type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_VIDEO_SUBMITTED_AT,
        payload: [undefined],
      })
    })

    it('should set isSettingUpAccount to true during setup', async () => {
      let resolveRegistration: () => void
      mockRegistrationService.updateRegistration.mockReturnValue(
        new Promise<void>((resolve) => {
          resolveRegistration = resolve
        })
      )

      const { result } = renderHook(() => useVerificationResponseViewModel())

      expect(result.current.isSettingUpAccount).toBe(false)

      let setupPromise: Promise<void>
      await act(async () => {
        setupPromise = result.current.handleAccountSetup()
      })

      expect(result.current.isSettingUpAccount).toBe(true)

      await act(async () => {
        resolveRegistration!()
        await setupPromise!
      })

      expect(result.current.isSettingUpAccount).toBe(false)
    })

    it('should set isSettingUpAccount to false even when an error occurs', async () => {
      mockRegistrationService.updateRegistration.mockRejectedValue(new Error('Device code error'))

      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })

      expect(result.current.isSettingUpAccount).toBe(false)
      expect(mockLogger.error).toHaveBeenCalled()
    })

    it('should log error if checkDeviceCodeStatus fails', async () => {
      const errorMessage = 'Device code validation failed'
      mockRegistrationService.updateRegistration.mockRejectedValue(new Error(errorMessage))

      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })
      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.stringContaining(`Failed to update registration: ${errorMessage}`)
      )
    })

    it('should handle error when updateRegistration fails', async () => {
      const registrationError = new Error('Registration update failed')
      mockRegistrationService.updateRegistration.mockRejectedValue(registrationError)

      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })
      expect(mockLogger.error).toHaveBeenCalled()
      expect(result.current.isSettingUpAccount).toBe(false)
    })

    it('should handle non-Error objects thrown as exceptions', async () => {
      mockRegistrationService.updateRegistration.mockRejectedValue('String error')

      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })
      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.stringContaining('Failed to update registration: String error')
      )
    })

    it('should handle error with no message gracefully', async () => {
      mockRegistrationService.updateRegistration.mockRejectedValue({})

      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })
      expect(mockLogger.error).toHaveBeenCalled()
    })

    it('marks verification finished and cancels reminders only after the credential record is saved', async () => {
      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })

      // Nothing is left to resume on launch, and the user is no longer a first-time verifier
      expect(mockUpdateVerificationStarted).toHaveBeenCalledWith(false)
      expect(mockUpdateVerificationSkipped).toHaveBeenCalledWith(true)
      expect(cancelVerificationReminders).toHaveBeenCalledWith(mockLogger)
      const saved = mockSaveCredentialRecord.mock.invocationCallOrder[0]
      expect(mockUpdateVerificationStarted.mock.invocationCallOrder[0]).toBeGreaterThan(saved)
      expect(mockUpdateVerificationSkipped.mock.invocationCallOrder[0]).toBeGreaterThan(saved)
      expect(jest.mocked(cancelVerificationReminders).mock.invocationCallOrder[0]).toBeGreaterThan(saved)
    })

    it('leaves verification unfinished and reminders scheduled when the credential record cannot be saved', async () => {
      mockSaveCredentialRecord.mockRejectedValue(new Error('write failed'))

      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })

      expect(mockUpdateVerificationStarted).not.toHaveBeenCalled()
      expect(mockUpdateVerificationSkipped).not.toHaveBeenCalled()
      expect(cancelVerificationReminders).not.toHaveBeenCalled()
    })

    it('logs and stops loading instead of surfacing a credential record save failure', async () => {
      mockSaveCredentialRecord.mockRejectedValue(new Error('Complete verification failed'))

      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })

      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.stringContaining('Failed to clean up verification process: Complete verification failed')
      )
      expect(mockDispatch).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_VIDEO_SUBMITTED_AT })
      )
      expect(result.current.isSettingUpAccount).toBe(false)
    })

    it('should not perform imperative navigation on success (#4368)', async () => {
      mockRegistrationService.updateRegistration.mockResolvedValue(undefined)

      const nav = useNavigation()
      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })

      expect(nav.navigate).not.toHaveBeenCalled()
      expect(nav.reset).not.toHaveBeenCalled()
      expect(nav.dispatch).not.toHaveBeenCalled()
    })

    it('calls clearAuthorizationRequest after marking the account verified', async () => {
      mockRegistrationService.updateRegistration.mockResolvedValue(undefined)

      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })

      expect(mockClearAuthorizationRequest).toHaveBeenCalled()
      expect(mockSaveCredentialRecord.mock.invocationCallOrder[0]).toBeLessThan(
        mockClearAuthorizationRequest.mock.invocationCallOrder[0]
      )
    })

    it('logs and skips navigating home when clearAuthorizationRequest fails', async () => {
      mockRegistrationService.updateRegistration.mockResolvedValue(undefined)
      mockClearAuthorizationRequest.mockRejectedValue(new Error('Native delete failed'))

      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })

      expect(mockSaveCredentialRecord).toHaveBeenCalledWith()
      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.stringContaining('Failed to clean up verification process: Native delete failed')
      )
      expect(mockDispatch).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_STATUS })
      )
      expect(result.current.isSettingUpAccount).toBe(false)
    })

    it('does not clear the authorization request when the credential record is never saved', async () => {
      mockSaveCredentialRecord.mockRejectedValue(new Error('Complete verification failed'))

      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })

      expect(mockClearAuthorizationRequest).not.toHaveBeenCalled()
    })
  })

  describe('Complex scenarios', () => {
    it('should complete full account setup flow successfully', async () => {
      mockSaveCredentialRecord.mockResolvedValue(undefined)
      mockRegistrationService.updateRegistration.mockResolvedValue(undefined)

      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })

      // Verify all operations were called in order:
      // clearUserMetadata → token refresh → updateRegistration → saveCredentialRecord → clearAuthorizationRequest
      const calls = [
        mockClearUserMetadata.mock.invocationCallOrder[0],
        mockGetCachedIdTokenMetadata.mock.invocationCallOrder[0],
        mockRegistrationService.updateRegistration.mock.invocationCallOrder[0],
        mockSaveCredentialRecord.mock.invocationCallOrder[0],
        mockClearAuthorizationRequest.mock.invocationCallOrder[0],
      ]

      for (let i = 1; i < calls.length; i++) {
        expect(calls[i]).toBeGreaterThan(calls[i - 1])
      }
    })

    it('should not save the credential record when token refresh fails', async () => {
      mockRegistrationService.updateRegistration.mockResolvedValue(undefined)
      mockGetCachedIdTokenMetadata.mockRejectedValue(new Error('Token refresh failed'))

      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })

      expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('Failed to clean up verification process'))
      expect(mockDispatch).not.toHaveBeenCalled()
      expect(mockSaveCredentialRecord).not.toHaveBeenCalled()
      expect(result.current.isSettingUpAccount).toBe(false)
    })

    it('should handle case where device code is missing', async () => {
      const storeWithoutDeviceCode: any = {
        bcscSecure: {
          deviceCode: null,
          userCode: 'test-user-code',
          registrationAccessToken: 'test-registration-token',
        },
        bcsc: {
          selectedNickname: 'TestNickname',
        },
      }

      const bifoldMock = jest.mocked(Bifold)
      bifoldMock.useStore.mockReturnValue([storeWithoutDeviceCode as BCState, mockDispatch])

      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })

      // Should still proceed with other operations even without device code
      expect(mockClearUserMetadata).toHaveBeenCalled()
      expect(mockGetCachedIdTokenMetadata).toHaveBeenCalledWith({ refreshCache: true })
      expect(mockSaveCredentialRecord).toHaveBeenCalledWith()
    })
  })

  describe('mononym support (#4258)', () => {
    it('falls back to family_name for mononym users (no given_name)', async () => {
      mockGetCachedIdTokenMetadata.mockResolvedValue({ given_name: undefined, family_name: 'RC0000080' })
      mockRegistrationService.updateRegistration.mockResolvedValue(undefined)

      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })

      expect(mockDispatch).toHaveBeenNthCalledWith(1, {
        type: BCDispatchAction.UPDATE_NICKNAME,
        payload: ['RC0000080'],
      })
      expect(mockRegistrationService.updateRegistration).toHaveBeenCalledWith('RC0000080')
    })

    it('prefers given_name over family_name when both are present', async () => {
      mockGetCachedIdTokenMetadata.mockResolvedValue({ given_name: 'Jamie', family_name: 'Doe' })
      mockRegistrationService.updateRegistration.mockResolvedValue(undefined)

      const { result } = renderHook(() => useVerificationResponseViewModel())

      await act(async () => {
        await result.current.handleAccountSetup()
      })

      expect(mockDispatch).toHaveBeenNthCalledWith(1, {
        type: BCDispatchAction.UPDATE_NICKNAME,
        payload: ['Jamie'],
      })
      expect(mockRegistrationService.updateRegistration).toHaveBeenCalledWith('Jamie')
    })
  })
})
