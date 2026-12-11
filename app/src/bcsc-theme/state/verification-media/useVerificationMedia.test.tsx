import { useVerificationMedia } from '@/bcsc-theme/state/verification-media/useVerificationMedia'
import { BCSCSecureState, BCSCState, initialState } from '@/store'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'

const photoMetadata = {
  label: 'photo',
  content_type: 'image/jpeg',
  content_length: 1024,
  date: 1700000000,
  sha256: 'photo-sha',
  file_path: '/photos/selfie.jpg',
}
const prompts = [{ id: 1, prompt: 'Say your name' }]
const submittedAt = new Date('2026-12-10T18:30:00Z')

const savedMedia: Partial<BCSCState> = {
  photoPath: '/photos/selfie.jpg',
  photoMetadata,
  videoPath: '/videos/selfie.mp4',
  videoDuration: 12,
  videoThumbnailPath: '/thumb.jpg',
  prompts,
}

const renderWithMedia = (bcsc: Partial<BCSCState> = {}, bcscSecure: Partial<BCSCSecureState> = {}) =>
  renderHook(() => useVerificationMedia(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <BasicAppContext
        initialStateOverride={{
          bcsc: { ...initialState.bcsc, ...bcsc },
          bcscSecure: { ...initialState.bcscSecure, ...bcscSecure },
        }}
      >
        {children}
      </BasicAppContext>
    ),
  })

describe('useVerificationMedia', () => {
  it('returns the saved media', () => {
    const { result } = renderWithMedia(savedMedia, { verificationVideoSubmittedAt: submittedAt })

    expect(result.current.photoPath).toBe('/photos/selfie.jpg')
    expect(result.current.photoMetadata).toEqual(photoMetadata)
    expect(result.current.videoPath).toBe('/videos/selfie.mp4')
    expect(result.current.videoDuration).toBe(12)
    expect(result.current.videoThumbnailPath).toBe('/thumb.jpg')
    expect(result.current.prompts).toEqual(prompts)
    expect(result.current.verificationVideoSubmittedAt).toEqual(submittedAt)
  })

  it('returns the photo once it is saved', () => {
    const { result } = renderWithMedia()

    act(() => {
      result.current.savePhoto({ photoPath: '/photos/new.jpg', photoMetadata })
    })

    expect(result.current.photoPath).toBe('/photos/new.jpg')
    expect(result.current.photoMetadata).toEqual(photoMetadata)
  })

  it('returns the video and its thumbnail once they are saved', () => {
    const { result } = renderWithMedia()

    act(() => {
      result.current.saveVideo({ videoPath: '/videos/new.mp4', videoDuration: 8 })
      result.current.saveVideoThumbnail('/new-thumb.jpg')
    })

    expect(result.current.videoPath).toBe('/videos/new.mp4')
    expect(result.current.videoDuration).toBe(8)
    expect(result.current.videoThumbnailPath).toBe('/new-thumb.jpg')
  })

  it('drops the video but keeps its thumbnail when the video is saved as undefined', () => {
    const { result } = renderWithMedia(savedMedia)

    act(() => {
      result.current.saveVideo({ videoPath: undefined, videoDuration: undefined })
    })

    expect(result.current.videoPath).toBeUndefined()
    expect(result.current.videoDuration).toBeUndefined()
    expect(result.current.videoThumbnailPath).toBe('/thumb.jpg')
  })

  it('drops the video and its thumbnail but keeps the photo and prompts on clearVideo', () => {
    const { result } = renderWithMedia(savedMedia)

    act(() => {
      result.current.clearVideo()
    })

    expect(result.current.videoPath).toBeUndefined()
    expect(result.current.videoDuration).toBeUndefined()
    expect(result.current.videoThumbnailPath).toBeFalsy()
    expect(result.current.photoPath).toBe('/photos/selfie.jpg')
    expect(result.current.prompts).toEqual(prompts)
  })

  it('returns the new prompts and submission time once they are saved', () => {
    const { result } = renderWithMedia()

    act(() => {
      result.current.updateVideoPrompts(prompts)
      result.current.updateVerificationVideoSubmittedAt(submittedAt)
    })

    expect(result.current.prompts).toEqual(prompts)
    expect(result.current.verificationVideoSubmittedAt).toEqual(submittedAt)
  })

  it('drops the photo and video but keeps the prompts and submission time on clearPhotoAndVideo', () => {
    const { result } = renderWithMedia(savedMedia, { verificationVideoSubmittedAt: submittedAt })

    act(() => {
      result.current.clearPhotoAndVideo()
    })

    expect(result.current.photoPath).toBeUndefined()
    expect(result.current.photoMetadata).toBeUndefined()
    expect(result.current.videoPath).toBeUndefined()
    expect(result.current.videoDuration).toBeUndefined()
    expect(result.current.videoThumbnailPath).toBeUndefined()
    expect(result.current.prompts).toEqual(prompts)
    expect(result.current.verificationVideoSubmittedAt).toEqual(submittedAt)
  })

  it('drops all the media on resetVerificationMedia', () => {
    const { result } = renderWithMedia(savedMedia, { verificationVideoSubmittedAt: submittedAt })

    act(() => {
      result.current.resetVerificationMedia()
    })

    expect(result.current.photoPath).toBeUndefined()
    expect(result.current.photoMetadata).toBeUndefined()
    expect(result.current.videoPath).toBeUndefined()
    expect(result.current.videoDuration).toBeUndefined()
    expect(result.current.videoThumbnailPath).toBeUndefined()
    // The reducer stores a cleared prompt set as an empty list
    expect(result.current.prompts).toEqual([])
    expect(result.current.verificationVideoSubmittedAt).toBeUndefined()
  })
})
