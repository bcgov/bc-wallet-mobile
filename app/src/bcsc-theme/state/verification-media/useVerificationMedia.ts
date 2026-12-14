import { VerificationPrompt } from '@/bcsc-theme/api/hooks/useEvidenceApi'
import { BCDispatchAction, BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import {
  selectVerificationPhoto,
  selectVerificationVideo,
  selectVerificationVideoSubmittedAt,
  selectVideoPrompts,
  VerificationPhotoMetadata,
} from './selectors'

/**
 * The selfie photo, video, prompts and video submission time for a verification, and the only way to save or
 * reset them.
 *
 * Every write changes what this hook returns at once. Deleting the media files stays with the caller.
 *
 * @returns The saved media; `savePhoto`, `saveVideo`, `saveVideoThumbnail`, `updateVideoPrompts` and
 *   `updateVerificationVideoSubmittedAt` to save each part; `clearVideo` to drop the video and its thumbnail;
 *   `clearPhotoAndVideo` to drop the captured photo and video; and `resetVerificationMedia` to also drop the
 *   prompts and submission time.
 */
export const useVerificationMedia = () => {
  const [store, dispatch] = useStore<BCState>()

  const { photoPath, photoMetadata } = selectVerificationPhoto(store)
  const { videoPath, videoDuration, videoThumbnailPath } = selectVerificationVideo(store)
  const prompts = selectVideoPrompts(store)
  const verificationVideoSubmittedAt = selectVerificationVideoSubmittedAt(store)

  const savePhoto = useCallback(
    (photo: { photoPath: string; photoMetadata: VerificationPhotoMetadata }) => {
      dispatch({ type: BCDispatchAction.SAVE_PHOTO, payload: [photo] })
    },
    [dispatch]
  )

  const saveVideo = useCallback(
    (video: { videoPath?: string; videoDuration?: number }) => {
      dispatch({ type: BCDispatchAction.SAVE_VIDEO, payload: [video] })
    },
    [dispatch]
  )

  const saveVideoThumbnail = useCallback(
    (thumbnailPath: string) => {
      dispatch({ type: BCDispatchAction.SAVE_VIDEO_THUMBNAIL, payload: [thumbnailPath] })
    },
    [dispatch]
  )

  const clearVideo = useCallback(() => {
    dispatch({ type: BCDispatchAction.SAVE_VIDEO, payload: [{ videoPath: undefined, videoDuration: undefined }] })
    dispatch({ type: BCDispatchAction.SAVE_VIDEO_THUMBNAIL, payload: [''] })
  }, [dispatch])

  const updateVideoPrompts = useCallback(
    (videoPrompts?: VerificationPrompt[]) => {
      dispatch({ type: BCDispatchAction.UPDATE_VIDEO_PROMPTS, payload: [videoPrompts] })
    },
    [dispatch]
  )

  const updateVerificationVideoSubmittedAt = useCallback(
    (submittedAt?: Date) => {
      dispatch({ type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_VIDEO_SUBMITTED_AT, payload: [submittedAt] })
    },
    [dispatch]
  )

  const clearPhotoAndVideo = useCallback(() => {
    dispatch({ type: BCDispatchAction.RESET_SEND_VIDEO })
  }, [dispatch])

  const resetVerificationMedia = useCallback(() => {
    dispatch({ type: BCDispatchAction.RESET_SEND_VIDEO })
    dispatch({ type: BCDispatchAction.UPDATE_VIDEO_PROMPTS, payload: [undefined] })
    dispatch({ type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_VIDEO_SUBMITTED_AT, payload: [undefined] })
  }, [dispatch])

  return useMemo(
    () => ({
      photoPath,
      photoMetadata,
      videoPath,
      videoDuration,
      videoThumbnailPath,
      prompts,
      verificationVideoSubmittedAt,
      savePhoto,
      saveVideo,
      saveVideoThumbnail,
      clearVideo,
      updateVideoPrompts,
      updateVerificationVideoSubmittedAt,
      clearPhotoAndVideo,
      resetVerificationMedia,
    }),
    [
      photoPath,
      photoMetadata,
      videoPath,
      videoDuration,
      videoThumbnailPath,
      prompts,
      verificationVideoSubmittedAt,
      savePhoto,
      saveVideo,
      saveVideoThumbnail,
      clearVideo,
      updateVideoPrompts,
      updateVerificationVideoSubmittedAt,
      clearPhotoAndVideo,
      resetVerificationMedia,
    ]
  )
}
