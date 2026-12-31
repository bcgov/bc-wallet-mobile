import { VerificationPrompt } from '@/bcsc-theme/api/hooks/useEvidenceApi'
import { BCState } from '@/store'

/** What the evidence API needs to know about the selfie photo, plus where it is saved on the device. */
export interface VerificationPhotoMetadata {
  label: string
  content_type: string
  content_length: number
  date: number
  sha256: string
  filename?: string
  /** The permanent on-disk path of the photo. */
  file_path: string
}

/** The selfie the user took for the agent to compare against during verification (Send Video or a live call). */
export interface VerificationPhoto {
  photoPath?: string
  photoMetadata?: VerificationPhotoMetadata
}

/** The selfie video the user recorded for a Send Video verification. */
export interface VerificationVideo {
  videoPath?: string
  /** In whole seconds. */
  videoDuration?: number
  videoThumbnailPath?: string
}

/**
 * Reads the selfie photo where no hook can run. Components read it through `useVerificationMedia`.
 *
 * @param state - The store, or a snapshot of it.
 * @returns The saved photo; each field is undefined when none is saved.
 */
export const selectVerificationPhoto = (state: BCState): VerificationPhoto => {
  const { photoPath, photoMetadata } = state.bcsc
  return { photoPath, photoMetadata }
}

/**
 * Reads the selfie video where no hook can run. Components read it through `useVerificationMedia`.
 *
 * @param state - The store, or a snapshot of it.
 * @returns The saved video; each field is undefined when none is saved.
 */
export const selectVerificationVideo = (state: BCState): VerificationVideo => {
  const { videoPath, videoDuration, videoThumbnailPath } = state.bcsc
  return { videoPath, videoDuration, videoThumbnailPath }
}

/**
 * Reads the video prompts where no hook can run. Components read them through `useVerificationMedia`.
 *
 * @param state - The store, or a snapshot of it.
 * @returns The prompts for the current verification request, or undefined when none are saved.
 */
export const selectVideoPrompts = (state: BCState): VerificationPrompt[] | undefined => state.bcsc.prompts

/**
 * Reads when the video was sent for review. Components read it through `useVerificationMedia`.
 *
 * @param state - The store, or a snapshot of it.
 * @returns When the video was submitted, or undefined until it is.
 */
export const selectVerificationVideoSubmittedAt = (state: BCState): Date | undefined =>
  state.bcscSecure.verificationVideoSubmittedAt
