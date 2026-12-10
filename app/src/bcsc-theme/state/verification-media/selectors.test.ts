import { BCState, initialState } from '@/store'
import {
  selectVerificationPhoto,
  selectVerificationVideo,
  selectVerificationVideoSubmittedAt,
  selectVideoPrompts,
} from './selectors'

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

const stateWith = (bcsc: Partial<BCState['bcsc']>, bcscSecure: Partial<BCState['bcscSecure']> = {}): BCState => ({
  ...initialState,
  bcsc: { ...initialState.bcsc, ...bcsc },
  bcscSecure: { ...initialState.bcscSecure, ...bcscSecure },
})

describe('selectVerificationPhoto', () => {
  it('reads the saved photo and its metadata', () => {
    const state = stateWith({ photoPath: '/photos/selfie.jpg', photoMetadata })

    expect(selectVerificationPhoto(state)).toEqual({ photoPath: '/photos/selfie.jpg', photoMetadata })
  })

  it('returns each field as undefined when no photo is saved', () => {
    expect(selectVerificationPhoto(initialState)).toEqual({ photoPath: undefined, photoMetadata: undefined })
  })
})

describe('selectVerificationVideo', () => {
  it('reads the saved video, its duration and thumbnail', () => {
    const state = stateWith({ videoPath: '/videos/selfie.mp4', videoDuration: 12, videoThumbnailPath: '/thumb.jpg' })

    expect(selectVerificationVideo(state)).toEqual({
      videoPath: '/videos/selfie.mp4',
      videoDuration: 12,
      videoThumbnailPath: '/thumb.jpg',
    })
  })

  it('returns each field as undefined when no video is saved', () => {
    expect(selectVerificationVideo(initialState)).toEqual({
      videoPath: undefined,
      videoDuration: undefined,
      videoThumbnailPath: undefined,
    })
  })
})

describe('selectVideoPrompts', () => {
  it('reads the saved prompts', () => {
    expect(selectVideoPrompts(stateWith({ prompts }))).toEqual(prompts)
  })

  it('returns undefined when no prompts are saved', () => {
    expect(selectVideoPrompts(initialState)).toBeUndefined()
  })
})

describe('selectVerificationVideoSubmittedAt', () => {
  it('reads when the video was submitted', () => {
    expect(selectVerificationVideoSubmittedAt(stateWith({}, { verificationVideoSubmittedAt: submittedAt }))).toEqual(
      submittedAt
    )
  })

  it('returns undefined before the video is submitted', () => {
    expect(selectVerificationVideoSubmittedAt(initialState)).toBeUndefined()
  })
})
