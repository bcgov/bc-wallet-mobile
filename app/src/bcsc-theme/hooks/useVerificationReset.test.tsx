import * as useAlertsModule from '@/hooks/useAlerts'
import { BCDispatchAction, VerificationStatus } from '@/store'
import * as Bifold from '@bifold/core'
import { useNavigation } from '@react-navigation/core'
import { act, renderHook } from '@testing-library/react-native'
import { deleteToken, getAccount, TokenType } from 'react-native-bcsc-core'
import * as useRegistrationServiceModule from '../services/hooks/useRegistrationService'
import * as useSecureActionsModule from './useSecureActions'
import { useVerificationReset } from './useVerificationReset'

jest.mock('@bifold/core')
jest.mock('@react-navigation/core', () => ({
  useNavigation: jest.fn(),
}))
jest.mock('@/hooks/useAlerts', () => ({
  useAlerts: jest.fn(),
}))
jest.mock('react-native-bcsc-core', () => ({
  deleteToken: jest.fn(),
  getAccount: jest.fn(),
  isAccountRegistered: jest.fn().mockReturnValue(true),
  TokenType: {
    Refresh: 'Refresh',
    Access: 'Access',
    Registration: 'Registration',
  },
}))
jest.mock('../services/hooks/useRegistrationService', () => ({
  useRegistrationService: jest.fn(),
}))
jest.mock('./useSecureActions', () => ({
  useSecureActions: jest.fn(),
}))

const mockLogger = {
  info: jest.fn(),
  error: jest.fn(),
}

const mockNavigation = {
  navigate: jest.fn(),
  dispatch: jest.fn(),
}

const mockFactoryResetAlert = jest.fn()
const mockClearSecureState = jest.fn()
const mockDeleteVerificationData = jest.fn().mockResolvedValue(undefined)
const mockDeleteRegistration = jest.fn().mockResolvedValue({ success: true })
const mockCreateRegistration = jest.fn().mockResolvedValue({})
const mockDispatch = jest.fn()

const clearAccountSetupType = { type: BCDispatchAction.ACCOUNT_SETUP_TYPE, payload: [] }

describe('useVerificationReset', () => {
  beforeEach(() => {
    jest.clearAllMocks()

    jest.mocked(Bifold.useStore).mockReturnValue([
      {
        bcscSecure: {
          walletKey: 'wallet-key',
          securityMethod: 'device_authentication',
          registrationAccessToken: 'registration-token',
          savedServices: ['service-a', 'service-b'],
        },
      } as any,
      mockDispatch,
    ])
    jest.mocked(Bifold.useServices).mockReturnValue([mockLogger] as any)
    jest.mocked(useNavigation).mockReturnValue(mockNavigation as any)
    jest.mocked(useAlertsModule.useAlerts).mockReturnValue({
      factoryResetAlert: mockFactoryResetAlert,
    } as any)
    jest.mocked(useSecureActionsModule.useSecureActions).mockReturnValue({
      clearSecureState: mockClearSecureState,
      deleteVerificationData: mockDeleteVerificationData,
    } as any)
    jest.mocked(useRegistrationServiceModule.useRegistrationService).mockReturnValue({
      deleteRegistration: mockDeleteRegistration,
      createRegistration: mockCreateRegistration,
    } as any)
    jest.mocked(getAccount).mockResolvedValue({ clientID: 'client-id', securityMethod: 'device_authentication' } as any)
    jest.mocked(deleteToken).mockResolvedValue(true)
  })

  it('account is renewed successfully', async () => {
    const { result } = renderHook(() => useVerificationReset())

    await act(async () => {
      await result.current()
    })

    expect(mockClearSecureState).toHaveBeenCalledWith({
      isHydrated: true,
      walletKey: 'wallet-key',
      securityMethod: 'device_authentication',
      registrationAccessToken: 'registration-token',
      verified: false,
      verifiedStatus: VerificationStatus.UNVERIFIED,
    })
    expect(getAccount).toHaveBeenCalledTimes(1)
    expect(mockDeleteRegistration).toHaveBeenCalledWith('registration-token', 'client-id')
    expect(mockDeleteVerificationData).toHaveBeenCalledTimes(1)
    expect(deleteToken).toHaveBeenCalledTimes(3)
    expect(deleteToken).toHaveBeenNthCalledWith(1, TokenType.Access)
    expect(deleteToken).toHaveBeenNthCalledWith(2, TokenType.Refresh)
    expect(deleteToken).toHaveBeenNthCalledWith(3, TokenType.Registration)
    expect(mockCreateRegistration).toHaveBeenCalledWith('device_authentication')
    expect(mockFactoryResetAlert).not.toHaveBeenCalled()
    expect(mockLogger.error).not.toHaveBeenCalled()
  })

  it('can leave verification IN_PROGRESS for a reset that happens inside the flow', async () => {
    const { result } = renderHook(() => useVerificationReset())

    await act(async () => {
      await result.current({ verifiedStatus: VerificationStatus.IN_PROGRESS })
    })

    // Backing out of identity selection pops to the setup question; the stack must stay mounted
    expect(mockClearSecureState).toHaveBeenCalledWith(
      expect.objectContaining({ verified: false, verifiedStatus: VerificationStatus.IN_PROGRESS })
    )
    expect(mockCreateRegistration).toHaveBeenCalledWith('device_authentication')
  })

  it('clears the saved setup choice with the secure state, so the verify flow restarts at the setup question', async () => {
    const { result } = renderHook(() => useVerificationReset())

    await act(async () => {
      await result.current()
    })

    // An account first set up by transfer must be offered card/ID setup again, not sent back to the QR scan
    expect(mockDispatch).toHaveBeenCalledWith(clearAccountSetupType)
    const [clearOrder] = mockDispatch.mock.invocationCallOrder
    expect(clearOrder).toBeGreaterThan(mockClearSecureState.mock.invocationCallOrder[0])
    expect(clearOrder).toBeLessThan(mockDeleteRegistration.mock.invocationCallOrder[0])
  })

  it('has already cleared the saved setup choice when a native delete fails', async () => {
    mockDeleteVerificationData.mockRejectedValueOnce(new Error('delete failed'))

    const { result } = renderHook(() => useVerificationReset())

    await act(async () => {
      await result.current()
    })

    // The device is already unverified in memory, so the setup question is where it resumes
    expect(mockDispatch).toHaveBeenCalledWith(clearAccountSetupType)
    expect(mockFactoryResetAlert).toHaveBeenCalledTimes(1)
  })

  it('shows the factory reset alert when no account exists', async () => {
    jest.mocked(getAccount).mockResolvedValue(null)

    const { result } = renderHook(() => useVerificationReset())

    await act(async () => {
      await result.current()
    })

    expect(mockClearSecureState).not.toHaveBeenCalled()
    expect(mockDispatch).not.toHaveBeenCalled()
    expect(mockDeleteRegistration).not.toHaveBeenCalled()
    expect(mockCreateRegistration).not.toHaveBeenCalled()
    expect(mockFactoryResetAlert).toHaveBeenCalledTimes(1)
    expect(mockLogger.error).toHaveBeenCalledWith(
      '[useVerificationReset] Error during account renewal reset',
      expect.any(Error)
    )
  })

  it('shows the factory reset alert when re-registration fails', async () => {
    mockCreateRegistration.mockRejectedValueOnce(new Error('create failed'))

    const { result } = renderHook(() => useVerificationReset())

    await act(async () => {
      await result.current()
    })

    expect(mockClearSecureState).toHaveBeenCalledTimes(1)
    expect(mockDeleteVerificationData).toHaveBeenCalledTimes(1)
    expect(mockDeleteRegistration).toHaveBeenCalledWith('registration-token', 'client-id')
    expect(mockCreateRegistration).toHaveBeenCalledWith('device_authentication')
    expect(mockFactoryResetAlert).toHaveBeenCalledTimes(1)
    expect(mockLogger.error).toHaveBeenCalledWith(
      '[useVerificationReset] Error during account renewal reset',
      expect.any(Error)
    )
  })
})
