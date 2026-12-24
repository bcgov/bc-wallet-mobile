import { useEnterBirthdateViewModel } from '@/bcsc-theme/features/verify/EnterBirthdate/useEnterBirthdateViewModel'
import { useDeviceAuthorizationRecovery } from '@/bcsc-theme/hooks/useDeviceAuthorizationRecovery'
import { useAuthorizationService } from '@/bcsc-theme/services/hooks/useAuthorizationService'
import { useAccountFlags } from '@/bcsc-theme/state/account-flags/useAccountFlags'
import { CardProcess } from '@/bcsc-theme/state/card-info/card-process'
import { selectCardInfo } from '@/bcsc-theme/state/card-info/selectors'
import { useCardInfo } from '@/bcsc-theme/state/card-info/useCardInfo'
import { useDeviceCodes } from '@/bcsc-theme/state/device-codes/useDeviceCodes'
import { useVerificationRequest } from '@/bcsc-theme/state/verification-request/useVerificationRequest'
import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { AccountSetupType } from '@/store'
import * as Bifold from '@bifold/core'
import { CommonActions } from '@react-navigation/native'
import { renderHook, waitFor } from '@testing-library/react-native'

const mockAuthorizeDevice = jest.fn().mockResolvedValue(null)

jest.mock('@/bcsc-theme/services/hooks/useAuthorizationService')
const mockUseAuthorizationService = jest.mocked(useAuthorizationService)

// Transparent passthrough by default — its own recovery behavior is covered by
// useDeviceAuthorizationRecovery.test.ts.
const mockAttemptWithRecovery = jest.fn((thunk: () => Promise<unknown>) => thunk())
jest.mock('@/bcsc-theme/hooks/useDeviceAuthorizationRecovery')
jest.mocked(useDeviceAuthorizationRecovery).mockReturnValue(mockAttemptWithRecovery as any)

// Mock card info
const mockUpdateSerialAndBirthdate = jest.fn()
const mockUpdateEmail = jest.fn()
const mockUpdateDeviceCodes = jest.fn()
const mockUpdateCardProcess = jest.fn()
const mockUpdateVerificationOptions = jest.fn()

jest.mock('@/bcsc-theme/state/card-info/useCardInfo')
const mockUseCardInfo = jest.mocked(useCardInfo)

jest.mock('@/bcsc-theme/state/device-codes/useDeviceCodes')
const mockUseDeviceCodes = jest.mocked(useDeviceCodes)

jest.mock('@/bcsc-theme/state/account-flags/useAccountFlags')
const mockUseAccountFlags = jest.mocked(useAccountFlags)

jest.mock('@/bcsc-theme/state/verification-request/useVerificationRequest')
const mockUseVerificationRequest = jest.mocked(useVerificationRequest)

jest.mock('@bifold/core', () => {
  const actual = jest.requireActual('@bifold/core')
  return {
    ...actual,
    useStore: jest.fn(),
    useServices: jest.fn(),
  }
})

// Mock navigation
const mockNavigation = {
  navigate: jest.fn(),
  dispatch: jest.fn(),
} as any

// Mock logger
const mockLogger = {
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  debug: jest.fn(),
}

describe('EnterBirthdateViewModel', () => {
  const mockSerial = '123456789'
  const mockBirthdate = new Date('1990-01-15')
  const mockStore: any = {
    bcsc: { accountSetupType: AccountSetupType.AddAccount },
    bcscSecure: {
      serial: mockSerial,
      birthdate: mockBirthdate,
      additionalEvidenceData: [],
    },
  }

  beforeEach(() => {
    jest.clearAllMocks()

    mockUseAuthorizationService.mockReturnValue({
      authorizeDevice: mockAuthorizeDevice,
    } as any)

    mockUseCardInfo.mockReturnValue({
      ...selectCardInfo(mockStore),
      updateSerialAndBirthdate: mockUpdateSerialAndBirthdate,
      updateCardProcess: mockUpdateCardProcess,
    } as any)

    mockUseVerificationRequest.mockReturnValue({
      updateVerificationOptions: mockUpdateVerificationOptions,
    } as any)
    mockUseDeviceCodes.mockReturnValue({ updateDeviceCodes: mockUpdateDeviceCodes } as any)
    mockUseAccountFlags.mockReturnValue({ updateEmail: mockUpdateEmail } as any)

    // Setup mocks
    const bifoldMock = jest.mocked(Bifold)
    bifoldMock.useStore.mockReturnValue([mockStore, jest.fn()])
    bifoldMock.useServices.mockReturnValue([mockLogger] as any)
  })

  afterEach(() => {
    jest.clearAllMocks()
  })

  it('returns the saved serial and birthdate for the screen to show', () => {
    const { result } = renderHook(() => useEnterBirthdateViewModel(mockNavigation))

    expect(result.current.serial).toBe(mockSerial)
    expect(result.current.initialDate).toEqual(mockBirthdate)
  })

  describe('authorizeDevice', () => {
    it('should navigate to the verification-method-selection step for a photo BCSC with a verified email', async () => {
      const mockDeviceAuth = {
        device_code: 'test-device-code',
        user_code: 'ABCD1234',
        verified_email: 'test@example.com',
        expires_in: 3600,
        verification_options: 'video_call',
        process: CardProcess.BCSCPhoto,
      }

      mockAuthorizeDevice.mockResolvedValue(mockDeviceAuth)

      const { result } = renderHook(() => useEnterBirthdateViewModel(mockNavigation))

      await result.current.authorizeDevice(mockSerial, mockBirthdate)

      const expectedExpiresAt = new Date(Date.now() + mockDeviceAuth.expires_in * 1000)

      await waitFor(() => {
        // Verify updateSerialAndBirthdate was called for birthdate
        expect(mockUpdateSerialAndBirthdate).toHaveBeenCalledWith({ birthdate: mockBirthdate })

        expect(mockUpdateEmail).toHaveBeenCalledWith({
          emailAddress: mockDeviceAuth.verified_email,
          isEmailVerified: true,
        })

        // Verify updateDeviceCodes was called
        expect(mockUpdateDeviceCodes).toHaveBeenCalledWith({
          deviceCode: mockDeviceAuth.device_code,
          userCode: mockDeviceAuth.user_code,
          deviceCodeExpiresAt: expect.any(Date),
        })

        // Verify the expiration time is correct
        const deviceCodesCall = mockUpdateDeviceCodes.mock.calls[0][0]
        expect(deviceCodesCall.deviceCodeExpiresAt.getTime()).toBeCloseTo(expectedExpiresAt.getTime(), -2)

        // Verify updateCardProcess was called
        expect(mockUpdateCardProcess).toHaveBeenCalledWith(mockDeviceAuth.process)

        // Verify updateVerificationOptions was called
        expect(mockUpdateVerificationOptions).toHaveBeenCalledWith(['video_call'])

        // Photo BCSC + verified email ⇒ steps 1/2/3 are auto-complete ⇒ next step is verify
        expect(mockNavigation.dispatch).toHaveBeenCalledWith(
          CommonActions.reset({
            index: 0,
            routes: [{ name: BCSCScreens.VerificationMethodSelection }],
          })
        )
      })
    })

    it('asks the authorization service to send card_not_found to the card scanning error', async () => {
      mockAuthorizeDevice.mockResolvedValue({
        device_code: 'test-device-code',
        user_code: 'ABCD1234',
        expires_in: 3600,
        verification_options: 'video_call',
        process: CardProcess.BCSCPhoto,
      })

      const { result } = renderHook(() => useEnterBirthdateViewModel(mockNavigation))

      await result.current.authorizeDevice(mockSerial, mockBirthdate)

      expect(mockAuthorizeDevice).toHaveBeenCalledWith(mockSerial, mockBirthdate, {
        cardNotFoundToScanningError: true,
      })
    })

    it('should handle verified email as undefined', async () => {
      const mockDeviceAuth = {
        device_code: 'test-device-code',
        user_code: 'ABCD1234',
        verified_email: undefined,
        expires_in: 3600,
        verification_options: 'video_call',
        process: CardProcess.BCSCPhoto,
      }

      mockAuthorizeDevice.mockResolvedValue(mockDeviceAuth)

      const { result } = renderHook(() => useEnterBirthdateViewModel(mockNavigation))

      await result.current.authorizeDevice(mockSerial, mockBirthdate)

      await waitFor(() => {
        expect(mockUpdateEmail).toHaveBeenCalledWith({
          emailAddress: undefined,
          isEmailVerified: false,
        })
      })
    })
  })

  describe('authorizeDevice - verification options parsing', () => {
    it('should correctly split space-delimited verification options', async () => {
      const mockDeviceAuth = {
        device_code: 'test-device-code',
        user_code: 'ABCD1234',
        verified_email: 'test@example.com',
        expires_in: 3600,
        verification_options: 'video_call back_check counter self',
        process: CardProcess.NonBCSC,
      }

      mockAuthorizeDevice.mockResolvedValue(mockDeviceAuth)

      const { result } = renderHook(() => useEnterBirthdateViewModel(mockNavigation))

      await result.current.authorizeDevice(mockSerial, mockBirthdate)

      await waitFor(() => {
        expect(mockUpdateVerificationOptions).toHaveBeenCalledWith(['video_call', 'back_check', 'counter', 'self'])
      })
    })

    it('should handle single verification option', async () => {
      const mockDeviceAuth = {
        device_code: 'test-device-code',
        user_code: 'ABCD1234',
        verified_email: 'test@example.com',
        expires_in: 3600,
        verification_options: 'self',
        process: CardProcess.BCSCPhoto,
      }

      mockAuthorizeDevice.mockResolvedValue(mockDeviceAuth)

      const { result } = renderHook(() => useEnterBirthdateViewModel(mockNavigation))

      await result.current.authorizeDevice(mockSerial, mockBirthdate)

      await waitFor(() => {
        expect(mockUpdateVerificationOptions).toHaveBeenCalledWith(['self'])
      })
    })
  })

  describe('authorizeDevice - expiration calculation', () => {
    it('should calculate correct expiration time from expires_in', async () => {
      const mockDeviceAuth = {
        device_code: 'test-device-code',
        user_code: 'ABCD1234',
        verified_email: 'test@example.com',
        expires_in: 7200, // 2 hours
        verification_options: 'video_call',
        process: CardProcess.BCSCPhoto,
      }

      mockAuthorizeDevice.mockResolvedValue(mockDeviceAuth)

      const beforeTime = Date.now()

      const { result } = renderHook(() => useEnterBirthdateViewModel(mockNavigation))

      await result.current.authorizeDevice(mockSerial, mockBirthdate)

      const afterTime = Date.now()

      await waitFor(() => {
        expect(mockUpdateDeviceCodes).toHaveBeenCalled()

        const deviceCodesCall = mockUpdateDeviceCodes.mock.calls[0][0]
        const expiresAt = deviceCodesCall.deviceCodeExpiresAt as Date
        const expectedMin = beforeTime + mockDeviceAuth.expires_in * 1000
        const expectedMax = afterTime + mockDeviceAuth.expires_in * 1000

        expect(expiresAt.getTime()).toBeGreaterThanOrEqual(expectedMin)
        expect(expiresAt.getTime()).toBeLessThanOrEqual(expectedMax)
      })
    })
  })

  describe('authorizeDevice - call order', () => {
    it('should call updateSerialAndBirthdate with birthdate before calling authorizeDevice API', async () => {
      const mockDeviceAuth = {
        device_code: 'test-device-code',
        user_code: 'ABCD1234',
        verified_email: 'test@example.com',
        expires_in: 3600,
        verification_options: 'video_call',
        process: CardProcess.BCSCPhoto,
      }

      mockAuthorizeDevice.mockResolvedValue(mockDeviceAuth)

      const { result } = renderHook(() => useEnterBirthdateViewModel(mockNavigation))

      await result.current.authorizeDevice(mockSerial, mockBirthdate)

      await waitFor(() => {
        // updateSerialAndBirthdate should be called first with birthdate
        expect(mockUpdateSerialAndBirthdate.mock.calls[0]).toEqual([{ birthdate: mockBirthdate }])
        expect(mockAuthorizeDevice).toHaveBeenCalledWith(mockSerial, mockBirthdate, expect.anything())
      })
    })

    it('should call all secure actions in correct sequence', async () => {
      const mockDeviceAuth = {
        device_code: 'test-device-code',
        user_code: 'ABCD1234',
        verified_email: 'test@example.com',
        expires_in: 3600,
        verification_options: 'video_call',
        process: CardProcess.BCSCPhoto,
      }

      mockAuthorizeDevice.mockResolvedValue(mockDeviceAuth)

      const { result } = renderHook(() => useEnterBirthdateViewModel(mockNavigation))

      await result.current.authorizeDevice(mockSerial, mockBirthdate)

      await waitFor(() => {
        // Verify call order
        expect(mockUpdateSerialAndBirthdate).toHaveBeenCalledTimes(1)
        expect(mockUpdateSerialAndBirthdate.mock.calls[0]).toEqual([{ birthdate: mockBirthdate }])
        expect(mockUpdateEmail).toHaveBeenCalledTimes(1)
        expect(mockUpdateEmail).toHaveBeenCalledWith({
          emailAddress: mockDeviceAuth.verified_email,
          isEmailVerified: true,
        })
        expect(mockUpdateDeviceCodes).toHaveBeenCalledTimes(1)
        expect(mockUpdateCardProcess).toHaveBeenCalledTimes(1)
        expect(mockUpdateVerificationOptions).toHaveBeenCalledTimes(1)
      })
    })
  })

  describe('authorizeDevice - error handling', () => {
    it('should propagate errors from authorization API', async () => {
      const mockError = new Error('Authorization failed')
      mockAuthorizeDevice.mockRejectedValue(mockError)

      const { result } = renderHook(() => useEnterBirthdateViewModel(mockNavigation))

      await expect(result.current.authorizeDevice(mockSerial, mockBirthdate)).rejects.toThrow('Authorization failed')

      // Verify updateSerialAndBirthdate was still called before error
      expect(mockUpdateSerialAndBirthdate).toHaveBeenCalledWith({ birthdate: mockBirthdate })
    })
  })
})
