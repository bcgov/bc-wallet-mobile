import useApi from '@/bcsc-theme/api/hooks/useApi'
import useVideoPrompts from '@/bcsc-theme/hooks/useVideoPrompts'
import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { SELFIE_VIDEO_EXPIRY_CHECK_INTERVAL_MS, SELFIE_VIDEO_EXPIRY_MS } from '@/constants'
import { AppError } from '@/errors/appError'
import { ErrorRegistry } from '@/errors/errorRegistry'
import { initialState } from '@/store'
import * as readFile from '@/utils/read-file'
import { bifoldLoggerInstance, Button } from '@bifold/core'
import { useNavigation } from '@mocks/custom/@react-navigation/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { mockEvidenceError } from '@mocks/helpers/evidence-error'
import * as ReactNavigationNative from '@react-navigation/native'
import { useNavigation as useContextNavigation, useFocusEffect } from '@react-navigation/native'
import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import React from 'react'
import { Image } from 'react-native'
import { Video } from 'react-native-video'
import VideoReviewScreen from './VideoReviewScreen'

jest.mock('@/bcsc-theme/api/hooks/useApi')
jest.mock('@/bcsc-theme/hooks/useVideoPrompts')

const mockVideoPromptsMissingAlert = jest.fn()
const mockFailedToReadFromLocalStorageAlert = jest.fn()
jest.mock('@/hooks/useAlerts', () => ({
  useAlerts: () => ({
    videoPromptsMissingAlert: mockVideoPromptsMissingAlert,
    failedToReadFromLocalStorageAlert: mockFailedToReadFromLocalStorageAlert,
  }),
}))

const openRequestState = {
  bcscSecure: { ...initialState.bcscSecure, verificationRequestId: 'request-id' },
}

const promptsError = AppError.fromErrorDefinition(ErrorRegistry.VIDEO_PROMPTS_MISSING, { track: false })

describe('VideoReview', () => {
  let mockNavigation: any
  const mockRefreshPrompts = jest.fn()
  // usePreventGestureBack subscribes through useNavigation() (context), not the screen's prop.
  const mockAddListener = jest.fn()
  const route = { params: { videoPath: 'file://test.mp4', videoThumbnailPath: 'file://thumbnail.jpg' } }

  const renderScreen = (state?: typeof openRequestState) =>
    render(
      <BasicAppContext initialStateOverride={state}>
        <VideoReviewScreen navigation={mockNavigation as never} route={route as never} />
      </BasicAppContext>
    )

  beforeEach(() => {
    mockNavigation = useNavigation()
    jest.clearAllMocks()
    jest.useFakeTimers()
    ;(useContextNavigation() as any).addListener = mockAddListener
    mockRefreshPrompts.mockResolvedValue({ ready: true })
    jest.mocked(useVideoPrompts).mockReturnValue({
      refreshPrompts: mockRefreshPrompts,
      ensureVerificationRequest: jest.fn(),
      isRefreshingPrompts: false,
    })
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('renders correctly', () => {
    const tree = renderScreen()

    expect(tree).toMatchSnapshot()
  })

  it('issues a fresh prompt set before returning to the camera', async () => {
    // The reported bug: retake replayed the cached set, so every attempt answered the same challenge.
    // TakeVideo re-arms recording the moment it refocuses, so the set must be issued before goBack.
    const tree = renderScreen()

    fireEvent.press(tree.getByText('BCSC.SendVideo.VideoReview.RetakeVideo'))

    await waitFor(() => expect(mockNavigation.goBack).toHaveBeenCalledTimes(1))
    expect(mockRefreshPrompts).toHaveBeenCalledTimes(1)
  })

  it('holds the user on the review screen and alerts when a fresh set cannot be issued', async () => {
    // Going back with the cached set would re-record against a challenge the server already issued.
    mockRefreshPrompts.mockResolvedValue({ ready: false, error: promptsError })

    const tree = renderScreen()

    fireEvent.press(tree.getByText('BCSC.SendVideo.VideoReview.RetakeVideo'))

    await waitFor(() => expect(mockVideoPromptsMissingAlert).toHaveBeenCalledTimes(1))
    expect(mockVideoPromptsMissingAlert).toHaveBeenCalledWith(promptsError)
    expect(mockNavigation.goBack).not.toHaveBeenCalled()
  })

  it('does nothing when verification was restarted while the fresh set was loading', async () => {
    mockRefreshPrompts.mockResolvedValue({ ready: false, discarded: true })

    const tree = renderScreen()

    fireEvent.press(tree.getByText('BCSC.SendVideo.VideoReview.RetakeVideo'))

    await waitFor(() => expect(mockRefreshPrompts).toHaveBeenCalledTimes(1))
    await act(async () => {})
    expect(mockVideoPromptsMissingAlert).not.toHaveBeenCalled()
    expect(mockNavigation.goBack).not.toHaveBeenCalled()
  })

  it('stays put without an alert when a retake finds the verification session expired', async () => {
    const { appError } = mockEvidenceError(401, { method: 'get', path: '/v1/verifications/request-id/prompts' })
    const evidence = { getVerificationRequestPrompts: jest.fn().mockRejectedValue(appError) }
    jest.mocked(useApi).mockReturnValue({ evidence } as any)
    jest.mocked(useVideoPrompts).mockImplementation(jest.requireActual('@/bcsc-theme/hooks/useVideoPrompts').default)

    const tree = renderScreen(openRequestState)

    fireEvent.press(tree.getByText('BCSC.SendVideo.VideoReview.RetakeVideo'))

    await waitFor(() => expect(evidence.getVerificationRequestPrompts).toHaveBeenCalledWith('request-id'))
    await act(async () => {})
    expect(tree.getByText('BCSC.SendVideo.VideoReview.RetakeVideo')).toBeEnabled()
    expect(mockVideoPromptsMissingAlert).not.toHaveBeenCalled()
    expect(mockNavigation.goBack).not.toHaveBeenCalled()
  })

  it('keeps Use Video disabled and ignores presses until the video has loaded', async () => {
    // Pressing early sent the user to the upload screen before the store held the video (#4926).
    jest.spyOn(readFile, 'default').mockResolvedValue(Buffer.from('video'))
    const tree = renderScreen()
    const [useVideo] = tree
      .UNSAFE_getAllByType(Button)
      .filter((button) => button.props.title === 'BCSC.SendVideo.VideoReview.UseVideo')

    expect(tree.getByText('BCSC.SendVideo.VideoReview.UseVideo')).toBeDisabled()

    act(() => {
      useVideo.props.onPress()
    })

    expect(mockNavigation.dispatch).not.toHaveBeenCalled()

    await act(async () => {
      await tree.UNSAFE_getByType(Video).props.onLoad({ duration: 5 })
    })

    expect(tree.getByText('BCSC.SendVideo.VideoReview.UseVideo')).toBeEnabled()
  })

  it('hands the video over once, however many times Use Video is pressed', async () => {
    // The reset carries key-less routes, so a second dispatch would mount a second UploadingScreen and submit
    // the same verification request twice; IAS rejects the duplicate with a 500 (#4928). Bifold's Button only
    // swallows presses while the handler runs, so the second press lands after that window has closed. The
    // handler is called twice inside one act: fireEvent would render the disabled state between the presses,
    // and the pre-render window is the one the ref guards.
    jest.spyOn(readFile, 'default').mockResolvedValue(Buffer.from('video'))
    const tree = renderScreen()

    await act(async () => {
      await tree.UNSAFE_getByType(Video).props.onLoad({ duration: 5 })
    })

    const [useVideo] = tree
      .UNSAFE_getAllByType(Button)
      .filter((button) => button.props.title === 'BCSC.SendVideo.VideoReview.UseVideo')

    act(() => {
      useVideo.props.onPress()
      useVideo.props.onPress()
    })

    expect(mockNavigation.dispatch).toHaveBeenCalledTimes(1)
    expect(tree.getByText('BCSC.SendVideo.VideoReview.UseVideo')).toBeDisabled()
    // A retake now would rotate the sha under the upload that just started
    expect(tree.getByText('BCSC.SendVideo.VideoReview.RetakeVideo')).toBeDisabled()
  })

  it('blocks both actions while a refresh is in flight', async () => {
    // A landed refresh rotates the sha this recording is bound to, so accepting it mid-refresh would
    // finalize against a sha the server has already replaced.
    jest.mocked(useVideoPrompts).mockReturnValue({
      refreshPrompts: mockRefreshPrompts,
      ensureVerificationRequest: jest.fn(),
      isRefreshingPrompts: true,
    })

    const tree = renderScreen()

    expect(tree.getByText('BCSC.SendVideo.VideoReview.UseVideo')).toBeDisabled()
    expect(tree.getByText('BCSC.SendVideo.VideoReview.RetakeVideo')).toBeDisabled()
  })

  describe('expiry', () => {
    // IAS rejects a finalize whose video capture date is over five minutes old (#4998). The screen
    // retires the recording 30s short of that so the user is told before an upload fails.
    const advance = (ms: number) =>
      act(() => {
        jest.advanceTimersByTime(ms)
      })

    it('holds the recording for the whole window', () => {
      renderScreen()

      advance(SELFIE_VIDEO_EXPIRY_MS - 1000)

      expect(mockNavigation.replace).not.toHaveBeenCalled()
    })

    it('retires the recording and shows the expired screen once the window passes', () => {
      const tree = renderScreen()

      advance(SELFIE_VIDEO_EXPIRY_MS)

      expect(mockNavigation.replace).toHaveBeenCalledTimes(1)
      expect(mockNavigation.replace).toHaveBeenCalledWith(BCSCScreens.VideoExpired)
      // Replace, not push: the expired recording is gone, so there is nothing here to come back to.
      expect(mockNavigation.navigate).not.toHaveBeenCalled()

      // Later ticks must not dispatch a second replace onto a screen that has already moved on
      advance(SELFIE_VIDEO_EXPIRY_MS)
      expect(mockNavigation.replace).toHaveBeenCalledTimes(1)
      tree.unmount()
    })

    it('refuses a Use Video press that lands before the next tick', async () => {
      // JS timers are frozen while the app is backgrounded, so the first tick after it wakes can be
      // beaten by a tap. Without this guard that tap uploads a video the server will reject.
      jest.spyOn(readFile, 'default').mockResolvedValue(Buffer.from('video'))
      const tree = renderScreen()

      await act(async () => {
        await tree.UNSAFE_getByType(Video).props.onLoad({ duration: 5 })
      })

      jest.setSystemTime(Date.now() + SELFIE_VIDEO_EXPIRY_MS)
      const [useVideo] = tree
        .UNSAFE_getAllByType(Button)
        .filter((button) => button.props.title === 'BCSC.SendVideo.VideoReview.UseVideo')

      act(() => {
        useVideo.props.onPress()
      })

      expect(mockNavigation.dispatch).not.toHaveBeenCalled()
      expect(mockNavigation.replace).toHaveBeenCalledWith(BCSCScreens.VideoExpired)
    })
  })

  describe('back interception', () => {
    // Popping to TakeVideo would re-arm recording against the set this video already answered. Redirecting
    // to VideoInstructions instead lets its focus effect issue a fresh set before the next recording.
    beforeEach(() => {
      // Mocked as a no-op globally, so the listener is never registered until it actually runs the effect.
      jest.mocked(useFocusEffect).mockImplementation((cb: any) => {
        cb()
      })
    })

    afterEach(() => {
      jest.mocked(useFocusEffect).mockReset()
    })

    const captureBeforeRemove = () => {
      renderScreen()

      return mockAddListener.mock.calls.find(([event]: [string]) => event === 'beforeRemove')?.[1]
    }

    // Android's hardware back reaches the container ref, which stamps neither source nor target.
    const hardwareBackEvent = () => ({ data: { action: { type: 'GO_BACK' } }, preventDefault: jest.fn() })

    it('redirects the Android hardware back button to the instructions screen', () => {
      const handler = captureBeforeRemove()
      const event = hardwareBackEvent()

      handler(event)

      expect(event.preventDefault).toHaveBeenCalled()
      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.VideoInstructions)
    })

    it('lets this screen’s own dispatches through untouched', () => {
      // Retake, Use Video and the header back button all dispatch through this route's navigation
      // object, which stamps a source. Redirecting them would send Retake to the instructions screen
      // instead of the camera. The source is the only thing separating them from a hardware back, so the
      // action type is held identical here — varying it would let this pass on a type check alone.
      const handler = captureBeforeRemove()
      const event = { data: { action: { type: 'GO_BACK', source: 'video-review-key' } }, preventDefault: jest.fn() }

      handler(event)

      expect(event.preventDefault).not.toHaveBeenCalled()
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
    })

    it('holds the user here while a retake refresh is in flight', () => {
      // The buttons are disabled for this window but the hardware back is not. Leaving now would strand
      // onPressRetake's goBack() on an unmounted screen: it carries a source but no target, so the router
      // pops whatever replaced this route instead, dumping the user two screens back.
      jest.mocked(useVideoPrompts).mockReturnValue({
        refreshPrompts: mockRefreshPrompts,
        ensureVerificationRequest: jest.fn(),
        isRefreshingPrompts: true,
      })

      const handler = captureBeforeRemove()
      const event = hardwareBackEvent()

      handler(event)

      expect(event.preventDefault).toHaveBeenCalled()
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
    })
  })

  it('swaps the video for its thumbnail once the screen loses focus', () => {
    // Otherwise the recording's audio plays over the next screen, and on Android its view lingers after it.
    const isFocusedSpy = jest.spyOn(ReactNavigationNative, 'useIsFocused').mockReturnValue(false)

    const tree = renderScreen()

    expect(tree.UNSAFE_queryByProps({ repeat: true })).toBeNull()
    expect(tree.UNSAFE_getByType(Image).props.source).toEqual({ uri: 'file://file://thumbnail.jpg' })
    isFocusedSpy.mockRestore()
  })

  describe('without the recording', () => {
    let errorSpy: jest.SpyInstance
    let isFocusedSpy: jest.SpyInstance | undefined
    const makeTree = (params: Partial<typeof route.params>) => (
      <BasicAppContext>
        <VideoReviewScreen navigation={mockNavigation as never} route={{ params } as never} />
      </BasicAppContext>
    )

    beforeEach(() => {
      errorSpy = jest.spyOn(bifoldLoggerInstance, 'error').mockImplementation(() => undefined)
    })

    afterEach(() => {
      errorSpy.mockRestore()
      isFocusedSpy?.mockRestore()
      isFocusedSpy = undefined
    })

    it.each([
      ['video', { videoThumbnailPath: 'file://thumbnail.jpg' }, { has_video_path: false, has_thumbnail_path: true }],
      ['thumbnail', { videoPath: 'file://test.mp4' }, { has_video_path: true, has_thumbnail_path: false }],
    ])(
      'goes back to the instructions and shows no review when the %s path is missing, instead of throwing',
      (_name, params, logged) => {
        const tree = render(makeTree(params))

        expect(mockNavigation.navigate).toHaveBeenCalledTimes(1)
        expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.VideoInstructions)
        expect(tree.UNSAFE_queryByType(Video)).toBeNull()
        expect(tree.queryByText('BCSC.SendVideo.VideoReview.UseVideo')).toBeNull()
        expect(errorSpy).toHaveBeenCalledTimes(1)
        expect(errorSpy).toHaveBeenCalledWith(expect.any(String), logged)
      }
    )

    it('logs which path is missing, never the path it was given', () => {
      render(makeTree({ videoThumbnailPath: 'file://thumbnail.jpg' }))

      expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('thumbnail.jpg')
    })

    it('logs once, however often the screen renders', () => {
      const tree = render(makeTree({}))

      tree.rerender(makeTree({}))

      expect(errorSpy).toHaveBeenCalledTimes(1)
    })

    it('waits until it is the screen in view before going back', () => {
      isFocusedSpy = jest.spyOn(ReactNavigationNative, 'useIsFocused').mockReturnValue(false)
      const tree = render(makeTree({}))

      expect(mockNavigation.navigate).not.toHaveBeenCalled()

      isFocusedSpy.mockReturnValue(true)
      tree.rerender(makeTree({}))

      expect(mockNavigation.navigate).toHaveBeenCalledTimes(1)
    })

    it('starts neither the expiry countdown nor the back handling for a recording that is not there', () => {
      render(makeTree({}))

      act(() => {
        jest.advanceTimersByTime(SELFIE_VIDEO_EXPIRY_MS + SELFIE_VIDEO_EXPIRY_CHECK_INTERVAL_MS)
      })

      expect(mockNavigation.replace).not.toHaveBeenCalled()
      expect(useFocusEffect).not.toHaveBeenCalled()
    })
  })
})
