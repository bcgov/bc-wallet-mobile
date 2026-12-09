import ProgressBar from '@/components/ProgressBar'
import { testIdWithKey } from '@bifold/core'
import { useNavigation } from '@mocks/custom/@react-navigation/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, fireEvent, render } from '@testing-library/react-native'
import UploadingScreen from './UploadingScreen'
import useEvidenceUploadModel from './useEvidenceUploadModel'

jest.mock('./useEvidenceUploadModel')
jest.mock('@/components/ProgressBar', () => ({
  __esModule: true,
  default: jest.fn(() => null),
}))
jest.mock('@/bcsc-theme/components/BCAnimatedLoadingIcon', () => ({
  BCAnimatedLoadingIcon: () => null,
}))

const defaultModelReturn = {
  handleSend: jest.fn(),
  handleCancel: jest.fn(),
  uploadMessage: 'BCSC.SendVideo.UploadProgress.PreparingVideo',
  progressPercent: 0,
  isReady: true,
  isUploading: false,
  canRetry: false,
}

describe('UploadingScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers()
    jest.mocked(useEvidenceUploadModel).mockReturnValue({ ...defaultModelReturn })
  })

  afterEach(() => jest.useRealTimers())

  it('keeps the heading fixed, updates the status and stepper, and starts the upload only once', () => {
    const navigation = useNavigation()
    const view = render(<UploadingScreen navigation={navigation as never} />, { wrapper: BasicAppContext })

    expect(view.getByText('BCSC.SendVideo.UploadProgress.UploadingInformation')).toBeTruthy()
    expect(view.getByText('BCSC.SendVideo.UploadProgress.PreparingVideo')).toBeTruthy()
    expect(defaultModelReturn.handleSend).toHaveBeenCalledTimes(1)

    jest.mocked(useEvidenceUploadModel).mockReturnValue({
      ...defaultModelReturn,
      uploadMessage: 'Uploading your files',
      progressPercent: 50,
      isUploading: true,
    })
    view.rerender(<UploadingScreen navigation={navigation as never} />)

    expect(view.getByText('BCSC.SendVideo.UploadProgress.UploadingInformation')).toBeTruthy()
    expect(view.getByRole('progressbar', { name: 'Uploading your files' })).toBeTruthy()
    expect(jest.mocked(ProgressBar)).toHaveBeenLastCalledWith(
      expect.objectContaining({ progressPercent: 50 }),
      undefined
    )
    expect(defaultModelReturn.handleSend).toHaveBeenCalledTimes(1)
  })

  it('reveals Cancel after 10 seconds despite stage updates and calls the existing handler', async () => {
    const navigation = useNavigation()
    const view = render(<UploadingScreen navigation={navigation as never} />, { wrapper: BasicAppContext })
    const cancelId = testIdWithKey('CancelUpload')
    const reservedButton = view.getByTestId(cancelId, { includeHiddenElements: true })

    expect(reservedButton).toBeDisabled()
    expect(view.queryByRole('button', { name: 'Global.Cancel' })).toBeNull()
    await act(async () => fireEvent.press(reservedButton))
    expect(defaultModelReturn.handleCancel).not.toHaveBeenCalled()

    act(() => jest.advanceTimersByTime(5000))
    jest.mocked(useEvidenceUploadModel).mockReturnValue({
      ...defaultModelReturn,
      uploadMessage: 'Uploading your files',
      progressPercent: 50,
      isUploading: true,
    })
    view.rerender(<UploadingScreen navigation={navigation as never} />)

    act(() => jest.advanceTimersByTime(4999))
    expect(view.queryByRole('button', { name: 'Global.Cancel' })).toBeNull()

    act(() => jest.advanceTimersByTime(1))
    const cancelButton = view.getByRole('button', { name: 'Global.Cancel' })
    expect(cancelButton).toBe(reservedButton)
    expect(cancelButton).toBeEnabled()
    expect(view.getByText('BCSC.SendVideo.UploadProgress.UploadingInformation')).toBeTruthy()
    expect(view.getByRole('progressbar', { name: 'Uploading your files' })).toBeTruthy()

    await act(async () => fireEvent.press(cancelButton))
    expect(defaultModelReturn.handleCancel).toHaveBeenCalledTimes(1)
    expect(defaultModelReturn.handleSend).toHaveBeenCalledTimes(1)
  })

  it('keeps Cancel disabled once pressed, including after cancellation resolves', async () => {
    let finishCancellation!: () => void
    const handleCancel = jest.fn(() => new Promise<void>((resolve) => (finishCancellation = resolve)))
    jest.mocked(useEvidenceUploadModel).mockReturnValue({ ...defaultModelReturn, handleCancel })
    const view = render(<UploadingScreen navigation={useNavigation() as never} />, { wrapper: BasicAppContext })

    act(() => jest.advanceTimersByTime(10000))
    const cancelButton = view.getByRole('button', { name: 'Global.Cancel' })
    expect(cancelButton).toBeEnabled()

    act(() => {
      fireEvent.press(cancelButton)
      fireEvent.press(cancelButton)
    })
    expect(cancelButton).toBeDisabled()
    expect(handleCancel).toHaveBeenCalledTimes(1)

    await act(async () => finishCancellation())
    expect(cancelButton).toBeDisabled()
    await act(async () => fireEvent.press(cancelButton))
    expect(handleCancel).toHaveBeenCalledTimes(1)
  })

  describe('Try again', () => {
    const retryId = testIdWithKey('RetryUpload')

    it('is hidden while the upload cannot be retried', () => {
      const view = render(<UploadingScreen navigation={useNavigation() as never} />, { wrapper: BasicAppContext })

      expect(view.queryByTestId(retryId, { includeHiddenElements: true })).toBeNull()
    })

    it('shows above an enabled Cancel at once, without the Cancel delay, and starts the upload again', async () => {
      jest.mocked(useEvidenceUploadModel).mockReturnValue({ ...defaultModelReturn, canRetry: true })
      const view = render(<UploadingScreen navigation={useNavigation() as never} />, { wrapper: BasicAppContext })

      const retryButton = view.getByRole('button', { name: 'BCSC.SendVideo.UploadProgress.TryAgain' })
      expect(retryButton).toBe(view.getByTestId(retryId))
      expect(retryButton).toBeEnabled()
      expect(view.getByRole('button', { name: 'Global.Cancel' })).toBeEnabled()

      await act(async () => fireEvent.press(retryButton))
      // Once on mount, once for Try again
      expect(defaultModelReturn.handleSend).toHaveBeenCalledTimes(2)
    })

    it('runs once per press while the retry is in flight, then can be pressed again', async () => {
      let finishRetry!: () => void
      const handleSend = jest.fn(() => new Promise<void>((resolve) => (finishRetry = resolve)))
      jest.mocked(useEvidenceUploadModel).mockReturnValue({ ...defaultModelReturn, handleSend, canRetry: true })
      const view = render(<UploadingScreen navigation={useNavigation() as never} />, { wrapper: BasicAppContext })
      const retryButton = view.getByTestId(retryId)

      act(() => {
        fireEvent.press(retryButton)
        fireEvent.press(retryButton)
      })
      expect(handleSend).toHaveBeenCalledTimes(2)

      await act(async () => finishRetry())
      act(() => {
        fireEvent.press(retryButton)
      })
      expect(handleSend).toHaveBeenCalledTimes(3)
    })

    it('keeps Cancel usable while a retry runs', async () => {
      const handleSend = jest.fn(() => new Promise<void>(() => {}))
      jest.mocked(useEvidenceUploadModel).mockReturnValue({ ...defaultModelReturn, handleSend, canRetry: true })
      const view = render(<UploadingScreen navigation={useNavigation() as never} />, { wrapper: BasicAppContext })

      // The retry never settles, so the press isn't awaited
      act(() => {
        fireEvent.press(view.getByTestId(retryId))
      })
      const cancelButton = view.getByRole('button', { name: 'Global.Cancel' })
      expect(cancelButton).toBeEnabled()

      await act(async () => fireEvent.press(cancelButton))
      expect(defaultModelReturn.handleCancel).toHaveBeenCalledTimes(1)
    })

    it('disables Try again once cancelled', async () => {
      jest.mocked(useEvidenceUploadModel).mockReturnValue({ ...defaultModelReturn, canRetry: true })
      const view = render(<UploadingScreen navigation={useNavigation() as never} />, { wrapper: BasicAppContext })

      await act(async () => fireEvent.press(view.getByRole('button', { name: 'Global.Cancel' })))

      expect(view.getByTestId(retryId)).toBeDisabled()
      await act(async () => fireEvent.press(view.getByTestId(retryId)))
      // Only the mount's upload; Try again did nothing
      expect(defaultModelReturn.handleSend).toHaveBeenCalledTimes(1)
    })

    it('hides again once the model stops offering it', () => {
      jest.mocked(useEvidenceUploadModel).mockReturnValue({ ...defaultModelReturn, canRetry: true })
      const view = render(<UploadingScreen navigation={useNavigation() as never} />, { wrapper: BasicAppContext })
      expect(view.getByTestId(retryId)).toBeTruthy()

      jest.mocked(useEvidenceUploadModel).mockReturnValue({ ...defaultModelReturn, canRetry: false, isUploading: true })
      view.rerender(<UploadingScreen navigation={useNavigation() as never} />)

      expect(view.queryByTestId(retryId, { includeHiddenElements: true })).toBeNull()
    })
  })
})
