import useApi from '@/bcsc-theme/api/hooks/useApi'
import { DeviceVerificationOption } from '@/bcsc-theme/api/hooks/useAuthorizationApi'
import { VerificationVideoCache } from '@/bcsc-theme/features/verify/send-video/VideoReviewScreen'
import useVerificationMethodModel from '@/bcsc-theme/features/verify/useVerificationMethodModel'
import { discardInFlightVerificationRequests } from '@/bcsc-theme/hooks/useVideoPrompts'
import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { checkFileSystemFreeStorage, removeFileSafely } from '@/bcsc-theme/utils/file-info'
import { formatServiceAndUnavailableHours, isLiveCallAvailable } from '@/bcsc-theme/utils/service-hours-formatter'
import { AppEventCode } from '@/events/appEventCode'
import { useAlerts } from '@/hooks/useAlerts'
import { BCDispatchAction } from '@/store'
import * as Bifold from '@bifold/core'
import { mockEvidenceError } from '@mocks/helpers/evidence-error'
import { act, renderHook, waitFor } from '@testing-library/react-native'
import { IASEnvironment } from '@utils/environment'
import { BCSCCardType } from 'react-native-bcsc-core'

jest.mock('@/bcsc-theme/api/hooks/useApi')
jest.mock('@/bcsc-theme/utils/file-info')
jest.mock('@/bcsc-theme/utils/service-hours-formatter')
jest.mock('@/hooks/useAlerts')
jest.mock('@/bcsc-theme/features/verify/send-video/VideoReviewScreen', () => ({
  VerificationVideoCache: {
    clearCache: jest.fn(),
  },
}))
jest.mock('@bifold/core', () => {
  const actual = jest.requireActual('@bifold/core')
  return {
    ...actual,
    useStore: jest.fn(),
    useServices: jest.fn(),
  }
})

describe('useVerificationMethodModel', () => {
  const mockDispatch = jest.fn()
  const mockLogger = {
    error: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
  }
  const mockNavigation = {
    navigate: jest.fn(),
  } as any
  const mockVideoPromptsMissingAlert = jest.fn()

  const mockStore: any = {
    bcsc: {
      appVersion: '1.0.0',
      cardType: BCSCCardType.ComboCard,
      selectedNickname: 'Bob',
      bookmarks: [],
      analyticsOptIn: false,
      videoPath: '/path/to/video.mp4',
      photoPath: '/path/to/photo.jpg',
      videoThumbnailPath: '/path/to/thumbnail.jpg',
    },
    bcscSecure: {
      isHydrated: true,
      additionalEvidenceData: [],
      verificationOptions: [
        DeviceVerificationOption.LIVE_VIDEO_CALL,
        DeviceVerificationOption.SEND_VIDEO,
        DeviceVerificationOption.IN_PERSON,
      ],
    },
    developer: {
      environment: IASEnvironment.DEV,
    },
  }

  const mockEvidenceApi = {
    createVerificationRequest: jest.fn(),
    getVerificationRequestPrompts: jest.fn(),
  }

  const mockVideoCallApi = {
    getVideoDestinations: jest.fn(),
    getServiceHours: jest.fn(),
  }

  /**
   * Settles the mount effect that caches destinations and service hours.
   *
   * Until it resolves, `handlePressLiveCall` refetches both instead of using the cached pair, so any
   * call-count assertion has to wait for it.
   */
  const flushMountEffect = async (result: { current: { hoursLoading: boolean } }) => {
    await waitFor(() => expect(result.current.hoursLoading).toBe(false))
  }

  beforeEach(() => {
    const useApiMock = jest.mocked(useApi)
    useApiMock.mockReturnValue({
      evidence: mockEvidenceApi,
      video: mockVideoCallApi,
    } as any)

    const bifoldMock = jest.mocked(Bifold)
    bifoldMock.useStore.mockReturnValue([mockStore, mockDispatch])
    bifoldMock.useServices.mockReturnValue([mockLogger] as any)

    jest.mocked(useAlerts).mockReturnValue({ videoPromptsMissingAlert: mockVideoPromptsMissingAlert } as any)

    // `clearMocks` clears call history but keeps return values, so the auto-mocked service-hours
    // helpers need a known baseline every test rather than inheriting the previous test's stub.
    jest.mocked(formatServiceAndUnavailableHours).mockReturnValue([])
    jest.mocked(isLiveCallAvailable).mockReturnValue(false)
  })

  describe('Initial state', () => {
    it('should return initial loading states and verification options', async () => {
      const { result } = renderHook(() => useVerificationMethodModel({ navigation: mockNavigation }))

      expect(result.current.sendVideoLoading).toBe(false)
      expect(result.current.liveCallLoading).toBe(false)
      expect(result.current.verificationOptions).toEqual(['video_call', 'back_check', 'counter'])

      await flushMountEffect(result)
    })
  })

  describe('handlePressSendVideo', () => {
    it('should successfully create verification request and navigate', async () => {
      const mockVerificationRequest = {
        sha256: 'test-sha256',
        id: 'test-id',
        prompts: [{ id: 'prompt-1' }, { id: 'prompt-2' }],
      }

      mockEvidenceApi.createVerificationRequest.mockResolvedValue(mockVerificationRequest)
      const clearCacheMock = jest.mocked(VerificationVideoCache.clearCache)
      const removeFileSafelyMock = jest.mocked(removeFileSafely)
      removeFileSafelyMock.mockResolvedValue(undefined)
      jest
        .mocked(checkFileSystemFreeStorage)
        .mockResolvedValue({ hasFreeStorage: true, freeStorageMb: 1000, totalStorageMb: 64000 })

      const { result } = renderHook(() => useVerificationMethodModel({ navigation: mockNavigation }))

      await act(async () => {
        await result.current.handlePressSendVideo()
      })

      expect(mockEvidenceApi.createVerificationRequest).toHaveBeenCalledTimes(1)
      expect(removeFileSafelyMock).toHaveBeenCalledWith(mockStore.bcsc.videoPath, mockLogger)
      expect(removeFileSafelyMock).toHaveBeenCalledWith(mockStore.bcsc.photoPath, mockLogger)
      expect(removeFileSafelyMock).toHaveBeenCalledWith(mockStore.bcsc.videoThumbnailPath, mockLogger)
      expect(clearCacheMock).toHaveBeenCalledTimes(1)

      expect(mockDispatch).toHaveBeenCalledWith({ type: BCDispatchAction.RESET_SEND_VIDEO })
      expect(mockDispatch).toHaveBeenCalledWith({
        type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_ID,
        payload: ['test-id'],
      })
      expect(mockDispatch).toHaveBeenCalledWith({
        type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_SHA,
        payload: ['test-sha256'],
      })
      expect(mockDispatch).toHaveBeenCalledWith({
        type: BCDispatchAction.UPDATE_VIDEO_PROMPTS,
        payload: [mockVerificationRequest.prompts],
      })

      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.PhotoInstructions, { forLiveCall: false })
      expect(result.current.sendVideoLoading).toBe(false)
    })

    it('should set loading state during request', async () => {
      let resolveRequest: (value: any) => void
      const requestPromise = new Promise((resolve) => {
        resolveRequest = resolve
      })

      mockEvidenceApi.createVerificationRequest.mockReturnValue(requestPromise)
      const removeFileSafelyMock = jest.mocked(removeFileSafely)
      removeFileSafelyMock.mockResolvedValue(undefined)

      const { result } = renderHook(() => useVerificationMethodModel({ navigation: mockNavigation }))

      act(() => {
        result.current.handlePressSendVideo()
      })

      expect(result.current.sendVideoLoading).toBe(true)

      await act(async () => {
        resolveRequest!({
          sha256: 'test-sha256',
          id: 'test-id',
          prompts: [{ id: 1, prompt: 'Say your name' }],
        })
        await requestPromise
      })

      expect(result.current.sendVideoLoading).toBe(false)
    })

    it('should handle errors gracefully and log them', async () => {
      const mockError = new Error('Failed to create verification request')
      mockEvidenceApi.createVerificationRequest.mockRejectedValue(mockError)

      const { result } = renderHook(() => useVerificationMethodModel({ navigation: mockNavigation }))

      await act(async () => {
        await result.current.handlePressSendVideo()
      })

      expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('No verification request available'))
      expect(mockVideoPromptsMissingAlert).toHaveBeenCalledTimes(1)
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
      expect(mockDispatch).not.toHaveBeenCalled()
      expect(result.current.sendVideoLoading).toBe(false)
    })

    it('logs and stops loading when the cleanup step throws', async () => {
      mockEvidenceApi.createVerificationRequest.mockResolvedValue({
        sha256: 'test-sha256',
        id: 'test-id',
        prompts: [{ id: 1, prompt: 'Say your name' }],
      })
      jest.mocked(removeFileSafely).mockResolvedValue(undefined)
      const cacheError = new Error('Failed to clear cache')
      jest.mocked(VerificationVideoCache.clearCache).mockImplementationOnce(() => {
        throw cacheError
      })

      const { result } = renderHook(() => useVerificationMethodModel({ navigation: mockNavigation }))

      await act(async () => {
        await result.current.handlePressSendVideo()
      })

      expect(mockLogger.error).toHaveBeenCalledWith('Error sending video:', cacheError)
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
      expect(result.current.sendVideoLoading).toBe(false)
    })

    it('should handle file cleanup errors gracefully', async () => {
      const mockVerificationRequest = {
        sha256: 'test-sha256',
        id: 'test-id',
        prompts: [{ id: 1, prompt: 'Say your name' }],
      }

      mockEvidenceApi.createVerificationRequest.mockResolvedValue(mockVerificationRequest)
      const removeFileSafelyMock = jest.mocked(removeFileSafely)
      removeFileSafelyMock.mockRejectedValue(new Error('Failed to remove file'))
      jest
        .mocked(checkFileSystemFreeStorage)
        .mockResolvedValue({ hasFreeStorage: true, freeStorageMb: 1000, totalStorageMb: 64000 })

      const { result } = renderHook(() => useVerificationMethodModel({ navigation: mockNavigation }))

      await act(async () => {
        await result.current.handlePressSendVideo()
      })

      // Should still proceed with dispatch and navigation even if file cleanup fails
      // (Promise.allSettled is used so rejections don't stop the flow)
      expect(mockDispatch).toHaveBeenCalled()
      expect(mockNavigation.navigate).toHaveBeenCalled()
    })

    it('does not rotate the prompts of a request that is already open', async () => {
      // Prompts rotate on every GET, and the set the user records against is the one VideoInstructions
      // issues immediately before recording. Spending one here would only be discarded.
      const fullyHydrated = {
        ...mockStore,
        bcsc: { ...mockStore.bcsc, prompts: [{ id: 1, prompt: 'Say your name' }] },
        bcscSecure: {
          ...mockStore.bcscSecure,
          verificationRequestId: 'existing-id',
          verificationRequestSha: 'cached-sha',
        },
      }
      jest.mocked(Bifold).useStore.mockReturnValue([fullyHydrated, mockDispatch])
      jest.mocked(removeFileSafely).mockResolvedValue(undefined)
      jest
        .mocked(checkFileSystemFreeStorage)
        .mockResolvedValue({ hasFreeStorage: true, freeStorageMb: 1000, totalStorageMb: 64000 })

      const { result } = renderHook(() => useVerificationMethodModel({ navigation: mockNavigation }))

      await act(async () => {
        await result.current.handlePressSendVideo()
      })

      expect(mockEvidenceApi.createVerificationRequest).not.toHaveBeenCalled()
      expect(mockEvidenceApi.getVerificationRequestPrompts).not.toHaveBeenCalled()
      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.PhotoInstructions, { forLiveCall: false })
    })

    it('stops with a storage alert and no navigation when the device is low on storage', async () => {
      const mockDeviceStorageFullAlert = jest.fn()
      jest.mocked(useAlerts).mockReturnValue({
        videoPromptsMissingAlert: mockVideoPromptsMissingAlert,
        deviceStorageFullAlert: mockDeviceStorageFullAlert,
      } as any)
      mockEvidenceApi.createVerificationRequest.mockResolvedValue({
        id: 'test-id',
        sha256: 'test-sha256',
        prompts: [{ id: 1, prompt: 'Say your name' }],
      })
      jest.mocked(removeFileSafely).mockResolvedValue(undefined)
      jest
        .mocked(checkFileSystemFreeStorage)
        .mockResolvedValue({ hasFreeStorage: false, freeStorageMb: 120, totalStorageMb: 64000 })

      const { result } = renderHook(() => useVerificationMethodModel({ navigation: mockNavigation }))

      await act(async () => {
        await result.current.handlePressSendVideo()
      })

      expect(checkFileSystemFreeStorage).toHaveBeenCalledWith(500, mockLogger)
      expect(mockDeviceStorageFullAlert).toHaveBeenCalledTimes(1)
      expect(mockDeviceStorageFullAlert).toHaveBeenCalledWith(
        expect.objectContaining({ appEvent: AppEventCode.DEVICE_STORAGE_FULL })
      )
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
      expect(result.current.sendVideoLoading).toBe(false)
    })

    it('aborts with a retryable alert and no navigation when no prompts are returned', async () => {
      // Regression for #4018: the server can return an empty prompt set; never walk the user into
      // TakeVideoScreen (which hard-stops) — show a retryable alert and stay put instead. Catching it
      // here saves the user the photo steps before they hit the wall on VideoInstructions.
      mockEvidenceApi.createVerificationRequest.mockResolvedValue({ id: 'test-id', sha256: 'sha', prompts: [] })
      jest.mocked(removeFileSafely).mockResolvedValue(undefined)

      const { result } = renderHook(() => useVerificationMethodModel({ navigation: mockNavigation }))

      await act(async () => {
        await result.current.handlePressSendVideo()
      })

      expect(mockVideoPromptsMissingAlert).toHaveBeenCalledTimes(1)
      expect(mockVideoPromptsMissingAlert).toHaveBeenCalledWith(
        expect.objectContaining({
          appEvent: AppEventCode.VIDEO_PROMPTS_MISSING,
          technicalMessage: 'Server returned no usable prompts (prompts was an empty array)',
        })
      )
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
      expect(result.current.sendVideoLoading).toBe(false)
    })

    it('does nothing when verification is restarted while the request is in flight', async () => {
      let resolveRequest: (value: any) => void
      mockEvidenceApi.createVerificationRequest.mockReturnValue(
        new Promise((resolve) => {
          resolveRequest = resolve
        })
      )

      const { result } = renderHook(() => useVerificationMethodModel({ navigation: mockNavigation }))

      let pressed: Promise<void> = Promise.resolve()
      act(() => {
        pressed = result.current.handlePressSendVideo()
      })
      expect(result.current.sendVideoLoading).toBe(true)

      await act(async () => {
        discardInFlightVerificationRequests()
        resolveRequest!({ id: 'old-id', sha256: 'old-sha', prompts: [{ id: 1, prompt: 'Say your name' }] })
        await pressed
      })

      expect(mockNavigation.navigate).not.toHaveBeenCalled()
      expect(mockVideoPromptsMissingAlert).not.toHaveBeenCalled()
      expect(mockDispatch).not.toHaveBeenCalled()
      expect(removeFileSafely).not.toHaveBeenCalled()
      expect(mockLogger.error).not.toHaveBeenCalled()
      expect(result.current.sendVideoLoading).toBe(false)
    })
  })

  describe('handlePressSendVideo when the request is rejected', () => {
    const pressSendVideoAgainst = async (status: number) => {
      const { appError } = mockEvidenceError(
        status,
        { method: 'post', path: '/v1/verifications' },
        { alerts: { serverErrorAlert: jest.fn() } }
      )
      mockEvidenceApi.createVerificationRequest.mockRejectedValue(appError)
      const { result } = renderHook(() => useVerificationMethodModel({ navigation: mockNavigation }))

      await act(async () => {
        await result.current.handlePressSendVideo()
      })

      return result
    }

    it('shows nothing of its own when the verification session has expired', async () => {
      const result = await pressSendVideoAgainst(401)

      expect(mockEvidenceApi.createVerificationRequest).toHaveBeenCalledTimes(1)
      expect(mockVideoPromptsMissingAlert).not.toHaveBeenCalled()
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
      expect(removeFileSafely).not.toHaveBeenCalled()
      expect(result.current.sendVideoLoading).toBe(false)
    })

    it('still alerts with a 2412 on a server error', async () => {
      await pressSendVideoAgainst(502)

      expect(mockVideoPromptsMissingAlert).toHaveBeenCalledTimes(1)
      expect(mockVideoPromptsMissingAlert).toHaveBeenCalledWith(
        expect.objectContaining({ appEvent: AppEventCode.VIDEO_PROMPTS_MISSING })
      )
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
    })
  })

  describe('handlePressLiveCall', () => {
    const mockDestinations = [
      { destination_name: 'Test Harness Queue Destination', id: 'test-1' },
      { destination_name: 'Other Destination', id: 'test-2' },
    ]

    const mockServiceHours = {
      time_zone: 'America/Vancouver',
      regular_service_periods: [
        {
          start_day: 'MONDAY',
          end_day: 'FRIDAY',
          start_time: '07:30',
          end_time: '17:00',
        },
      ],
    }

    it('should navigate to PhotoInstructions when destination is available and within service hours', async () => {
      const formattedHours = [{ title: 'Monday to Friday', hours: '7:30am - 5pm Pacific Time' }]

      mockVideoCallApi.getVideoDestinations.mockResolvedValue(mockDestinations)
      mockVideoCallApi.getServiceHours.mockResolvedValue(mockServiceHours)
      jest.mocked(formatServiceAndUnavailableHours).mockReturnValue(formattedHours)
      jest.mocked(isLiveCallAvailable).mockReturnValue(true)

      const { result } = renderHook(() => useVerificationMethodModel({ navigation: mockNavigation }))

      await flushMountEffect(result)

      await act(async () => {
        await result.current.handlePressLiveCall()
      })

      expect(mockVideoCallApi.getVideoDestinations).toHaveBeenCalledTimes(1)
      expect(mockVideoCallApi.getServiceHours).toHaveBeenCalledTimes(1)
      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.PhotoInstructions, {
        forLiveCall: true,
      })
      expect(result.current.liveCallLoading).toBe(false)
    })

    it('should navigate to CallBusyOrClosed when no destination is found', async () => {
      const formattedHours = [{ title: 'Monday to Friday', hours: '7:30am - 5pm Pacific Time' }]

      mockVideoCallApi.getVideoDestinations.mockResolvedValue([{ destination_name: 'Other Destination', id: 'test-2' }])
      mockVideoCallApi.getServiceHours.mockResolvedValue(mockServiceHours)
      jest.mocked(formatServiceAndUnavailableHours).mockReturnValue(formattedHours)

      const { result } = renderHook(() => useVerificationMethodModel({ navigation: mockNavigation }))

      await act(async () => {
        await result.current.handlePressLiveCall()
      })

      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.CallBusyOrClosed, {
        busy: true,
        formattedHours,
      })
      expect(result.current.liveCallLoading).toBe(false)
    })

    it('should navigate to CallBusyOrClosed when outside service hours', async () => {
      const formattedHours = [{ title: 'Monday to Friday', hours: '7:30am - 5pm Pacific Time' }]

      mockVideoCallApi.getVideoDestinations.mockResolvedValue(mockDestinations)
      mockVideoCallApi.getServiceHours.mockResolvedValue(mockServiceHours)
      jest.mocked(formatServiceAndUnavailableHours).mockReturnValue(formattedHours)
      jest.mocked(isLiveCallAvailable).mockReturnValue(false)

      const { result } = renderHook(() => useVerificationMethodModel({ navigation: mockNavigation }))

      await act(async () => {
        await result.current.handlePressLiveCall()
      })

      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.CallBusyOrClosed, {
        busy: false,
        formattedHours,
      })
      expect(result.current.liveCallLoading).toBe(false)
    })

    it('should set loading state during request', async () => {
      let resolveDestinations: (value: any) => void
      let resolveServiceHours: (value: any) => void

      const destinationsPromise = new Promise((resolve) => {
        resolveDestinations = resolve
      })
      const serviceHoursPromise = new Promise((resolve) => {
        resolveServiceHours = resolve
      })

      mockVideoCallApi.getVideoDestinations.mockReturnValue(destinationsPromise)
      mockVideoCallApi.getServiceHours.mockReturnValue(serviceHoursPromise)
      jest
        .mocked(formatServiceAndUnavailableHours)
        .mockReturnValue([{ title: 'Monday to Friday', hours: '7:30am - 5pm Pacific Time' }])
      jest.mocked(isLiveCallAvailable).mockReturnValue(true)

      const { result } = renderHook(() => useVerificationMethodModel({ navigation: mockNavigation }))

      act(() => {
        result.current.handlePressLiveCall()
      })

      expect(result.current.liveCallLoading).toBe(true)

      await act(async () => {
        resolveDestinations!(mockDestinations)
        resolveServiceHours!(mockServiceHours)
        await Promise.all([destinationsPromise, serviceHoursPromise])
      })

      expect(result.current.liveCallLoading).toBe(false)
    })

    it('should handle errors and navigate to CallBusyOrClosed with unavailable message', async () => {
      const mockError = new Error('Network error')
      mockVideoCallApi.getVideoDestinations.mockRejectedValue(mockError)

      const { result } = renderHook(() => useVerificationMethodModel({ navigation: mockNavigation }))

      await act(async () => {
        await result.current.handlePressLiveCall()
      })

      expect(mockLogger.error).toHaveBeenCalledWith('Error checking service availability:', mockError)
      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.CallBusyOrClosed, {
        busy: false,
        formattedHours: [{ title: 'Unable to retrieve service hours at this time.' }],
      })
      expect(result.current.liveCallLoading).toBe(false)
    })

    it('should handle empty destinations array', async () => {
      const formattedHours = [{ title: 'Monday to Friday', hours: '7:30am - 5pm Pacific Time' }]

      mockVideoCallApi.getVideoDestinations.mockResolvedValue([])
      mockVideoCallApi.getServiceHours.mockResolvedValue(mockServiceHours)
      jest.mocked(formatServiceAndUnavailableHours).mockReturnValue(formattedHours)

      const { result } = renderHook(() => useVerificationMethodModel({ navigation: mockNavigation }))

      await act(async () => {
        await result.current.handlePressLiveCall()
      })

      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.CallBusyOrClosed, {
        busy: true,
        formattedHours,
      })
    })
  })
})
