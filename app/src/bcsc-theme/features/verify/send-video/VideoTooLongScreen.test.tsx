import useApi from '@/bcsc-theme/api/hooks/useApi'
import useVideoPrompts from '@/bcsc-theme/hooks/useVideoPrompts'
import { AppError } from '@/errors/appError'
import { ErrorRegistry } from '@/errors/errorRegistry'
import usePreventGestureBack from '@/hooks/usePreventGestureBack'
import { initialState } from '@/store'
import { useNavigation } from '@mocks/custom/@react-navigation/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { mockEvidenceError } from '@mocks/helpers/evidence-error'
import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import React from 'react'
import VideoTooLongScreen from './VideoTooLongScreen'

jest.mock('@/bcsc-theme/api/hooks/useApi')
jest.mock('@/bcsc-theme/hooks/useVideoPrompts')
jest.mock('@/hooks/usePreventGestureBack')

const mockVideoPromptsMissingAlert = jest.fn()
jest.mock('@/hooks/useAlerts', () => ({
  useAlerts: () => ({ videoPromptsMissingAlert: mockVideoPromptsMissingAlert }),
}))

const openRequestState = {
  bcscSecure: { ...initialState.bcscSecure, verificationRequestId: 'request-id' },
}

const promptsError = AppError.fromErrorDefinition(ErrorRegistry.VIDEO_PROMPTS_MISSING, { track: false })

describe('VideoTooLong', () => {
  let mockNavigation: any
  const mockRefreshPrompts = jest.fn()

  const renderScreen = (state?: typeof openRequestState) =>
    render(
      <BasicAppContext initialStateOverride={state}>
        <VideoTooLongScreen navigation={mockNavigation as never} route={{ params: { videoLengthSeconds: 60 } }} />
      </BasicAppContext>
    )

  beforeEach(() => {
    mockNavigation = useNavigation()
    jest.clearAllMocks()
    jest.useFakeTimers()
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
    // Retake goes straight back to TakeVideo, which re-arms recording on focus — this is the last point
    // at which the next attempt's challenge set can be issued.
    const tree = renderScreen()

    fireEvent.press(tree.getByText('BCSC.SendVideo.VideoTooLong.ButtonText'))

    await waitFor(() => expect(mockNavigation.goBack).toHaveBeenCalledTimes(1))
    expect(mockRefreshPrompts).toHaveBeenCalledTimes(1)
  })

  it('holds the user here and alerts when a fresh set cannot be issued', async () => {
    mockRefreshPrompts.mockResolvedValue({ ready: false, error: promptsError })

    const tree = renderScreen()

    fireEvent.press(tree.getByText('BCSC.SendVideo.VideoTooLong.ButtonText'))

    await waitFor(() => expect(mockVideoPromptsMissingAlert).toHaveBeenCalledTimes(1))
    expect(mockVideoPromptsMissingAlert).toHaveBeenCalledWith(promptsError)
    expect(mockNavigation.goBack).not.toHaveBeenCalled()
  })

  it('does nothing when verification was restarted while the fresh set was loading', async () => {
    mockRefreshPrompts.mockResolvedValue({ ready: false, discarded: true })

    const tree = renderScreen()

    fireEvent.press(tree.getByText('BCSC.SendVideo.VideoTooLong.ButtonText'))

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

    fireEvent.press(tree.getByText('BCSC.SendVideo.VideoTooLong.ButtonText'))

    await waitFor(() => expect(evidence.getVerificationRequestPrompts).toHaveBeenCalledWith('request-id'))
    await act(async () => {})
    expect(tree.getByText('BCSC.SendVideo.VideoTooLong.ButtonText')).toBeEnabled()
    expect(mockVideoPromptsMissingAlert).not.toHaveBeenCalled()
    expect(mockNavigation.goBack).not.toHaveBeenCalled()
  })

  it('closes the back path around Retake', () => {
    // Back would pop to TakeVideo and re-record against the set this over-long attempt already answered.
    // Retake and Cancel are the deliberate exits; the hook covers Android's hardware back, and
    // gestureEnabled: false in VerifyStack covers the iOS swipe.
    renderScreen()

    expect(usePreventGestureBack).toHaveBeenCalled()
  })
})
