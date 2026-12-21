import useCancelledReviewViewModel from '@/bcsc-theme/features/verify/send-video/CancelledReviewViewModel'
import { useVerificationState } from '@/bcsc-theme/state/verification/useVerificationState'
import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { BCDispatchAction } from '@/store'
import * as Bifold from '@bifold/core'
import { CommonActions, useNavigation } from '@mocks/@react-navigation/native'
import { renderHook } from '@testing-library/react-native'

jest.mock('@bifold/core', () => {
  const actual = jest.requireActual('@bifold/core')
  return {
    ...actual,
    useStore: jest.fn(),
    useServices: jest.fn(),
  }
})

const mockUpdateUserSubmittedVerificationVideo = jest.fn().mockResolvedValue(undefined)
const mockUpdateVerificationRequest = jest.fn().mockResolvedValue(undefined)
const mockContinueVerificationProcess = jest.fn()
jest.mock('@/bcsc-theme/hooks/useSecureActions', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    continueVerificationProcess: mockContinueVerificationProcess,
  })),
}))

jest.mock('@/bcsc-theme/state/account-flags/useAccountFlags', () => ({
  useAccountFlags: jest.fn(() => ({
    updateUserSubmittedVerificationVideo: mockUpdateUserSubmittedVerificationVideo,
  })),
}))

// Keeps the real hook on the store mock and replaces only the native-backed write
jest.mock('@/bcsc-theme/state/verification-request/useVerificationRequest', () => {
  const actual = jest.requireActual('@/bcsc-theme/state/verification-request/useVerificationRequest')
  return {
    useVerificationRequest: () => ({
      ...actual.useVerificationRequest(),
      updateVerificationRequest: mockUpdateVerificationRequest,
    }),
  }
})

jest.mock('@/bcsc-theme/state/verification/useVerificationState', () => ({
  useVerificationState: jest.fn(),
}))

describe('useCancelledReviewViewModel', () => {
  const mockDispatch = jest.fn()

  beforeEach(() => {
    jest.clearAllMocks()
    // useVerificationMedia reads its fields from the same mocked store
    jest.mocked(Bifold).useStore.mockReturnValue([{ bcsc: {}, bcscSecure: {} } as any, mockDispatch])
    jest.mocked(Bifold).useServices.mockReturnValue([{ warn: jest.fn() }] as any)
    jest.mocked(useVerificationState).mockReturnValue({
      isVerified: false,
      isDeviceVerifiedByIas: false,
      isVerificationInProgress: true,
      isCardInactive: false,
      needsFreshStart: false,
      needsVerification: false,
    })
  })

  describe('cleanUpVerificationData', () => {
    it('clears the verification request', async () => {
      const { result } = renderHook(() => useCancelledReviewViewModel())

      await result.current.cleanUpVerificationData()

      expect(mockUpdateVerificationRequest).toHaveBeenCalledWith(undefined, null)
    })

    it('resets send video and video prompt state', async () => {
      const { result } = renderHook(() => useCancelledReviewViewModel())

      await result.current.cleanUpVerificationData()

      expect(mockDispatch).toHaveBeenCalledWith({ type: BCDispatchAction.RESET_SEND_VIDEO })
      expect(mockDispatch).toHaveBeenCalledWith({
        type: BCDispatchAction.UPDATE_VIDEO_PROMPTS,
        payload: [undefined],
      })
    })

    it('clears the secure verification request status and message', async () => {
      const { result } = renderHook(() => useCancelledReviewViewModel())

      await result.current.cleanUpVerificationData()

      expect(mockDispatch).toHaveBeenCalledWith({
        type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_STATUS,
        payload: [undefined],
      })
      expect(mockDispatch).toHaveBeenCalledWith({
        type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_STATUS_MESSAGE,
        payload: [undefined],
      })
    })

    it('clears the secure verification video submitted at timestamp', async () => {
      const { result } = renderHook(() => useCancelledReviewViewModel())

      await result.current.cleanUpVerificationData()

      expect(mockDispatch).toHaveBeenCalledWith({
        type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_VIDEO_SUBMITTED_AT,
        payload: [undefined],
      })
    })

    it('resets the userSubmittedVerificationVideo account flag', async () => {
      const { result } = renderHook(() => useCancelledReviewViewModel())

      await result.current.cleanUpVerificationData()

      expect(mockUpdateUserSubmittedVerificationVideo).toHaveBeenCalledWith(false)
    })

    it('dispatches exactly the expected five actions', async () => {
      const { result } = renderHook(() => useCancelledReviewViewModel())

      await result.current.cleanUpVerificationData()

      expect(mockDispatch).toHaveBeenCalledTimes(5)
    })
  })

  describe('resumeVerification', () => {
    it('continues the verification process', () => {
      const { result } = renderHook(() => useCancelledReviewViewModel())

      result.current.resumeVerification()

      expect(mockContinueVerificationProcess).toHaveBeenCalledTimes(1)
    })
  })

  describe('retryWithNewVideo', () => {
    // Mounted in the VerifyStack the user is already in the verify flow, so the store swap the
    // MainStack mount relies on would remount nothing — it has to reset in-stack instead.
    it('resets to verification method selection when the verify flow is already mounted', () => {
      const { result } = renderHook(() => useCancelledReviewViewModel())

      result.current.retryWithNewVideo()

      expect(CommonActions.reset).toHaveBeenCalledWith({
        index: 0,
        routes: [{ name: BCSCScreens.VerificationMethodSelection }],
      })
      expect(useNavigation().dispatch).toHaveBeenCalledTimes(1)
      expect(mockContinueVerificationProcess).not.toHaveBeenCalled()
    })

    // Reached from the home notification card, where there is no verify route to navigate to.
    it('re-enters the verify flow via store state when mounted outside it', () => {
      jest.mocked(useVerificationState).mockReturnValue({
        isVerified: false,
        isDeviceVerifiedByIas: false,
        isVerificationInProgress: false,
        isCardInactive: false,
        needsFreshStart: false,
        needsVerification: true,
      })

      const { result } = renderHook(() => useCancelledReviewViewModel())

      result.current.retryWithNewVideo()

      expect(mockContinueVerificationProcess).toHaveBeenCalledTimes(1)
      expect(useNavigation().dispatch).not.toHaveBeenCalled()
    })

    // The full reset is the other button's job; retry keeps the ID, address and email steps.
    it('does not clear verification data', () => {
      const { result } = renderHook(() => useCancelledReviewViewModel())

      result.current.retryWithNewVideo()

      expect(mockUpdateVerificationRequest).not.toHaveBeenCalled()
      expect(mockUpdateUserSubmittedVerificationVideo).not.toHaveBeenCalled()
    })
  })
})
