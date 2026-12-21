import { ControlContainer } from '@/bcsc-theme/components/ControlContainer'
import { useStepBackWithoutInput } from '@/bcsc-theme/hooks/useStepBackWithoutInput'
import useVideoPrompts from '@/bcsc-theme/hooks/useVideoPrompts'
import { useVerificationMedia } from '@/bcsc-theme/state/verification-media/useVerificationMedia'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { MediaCache } from '@/bcsc-theme/utils/media-cache'
import { SELFIE_VIDEO_EXPIRY_CHECK_INTERVAL_MS, SELFIE_VIDEO_EXPIRY_MS } from '@/constants'
import { useAlerts } from '@/hooks/useAlerts'
import usePreventGestureBack from '@/hooks/usePreventGestureBack'
import { TestIds } from '@/test-ids/registry'
import { withAlert } from '@/utils/alert'
import readFileInChunks from '@/utils/read-file'
import {
  Button,
  ButtonType,
  ScreenWrapper,
  testIdWithKey,
  ThemedText,
  TOKENS,
  useAnimatedComponents,
  useServices,
  useTheme,
} from '@bifold/core'
import { CommonActions, useIsFocused } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Image, StyleSheet, TouchableOpacity, useWindowDimensions } from 'react-native'
import Icon from 'react-native-vector-icons/MaterialCommunityIcons'
import type { OnLoadData } from 'react-native-video'
import { Video, ViewType } from 'react-native-video'

export const VerificationVideoCache = new MediaCache()

const pauseButtonSize = 40

type VideoReviewScreenProps = {
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.VideoReview>
  route: {
    params: {
      videoPath: string
      videoThumbnailPath: string
    }
  }
}

const VideoReviewContent = ({ navigation, route }: VideoReviewScreenProps) => {
  const { ColorPalette, Spacing } = useTheme()
  const { saveVideo, saveVideoThumbnail, clearVideo } = useVerificationMedia()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { width, height } = useWindowDimensions()
  const [paused, setPaused] = useState(false)
  const [videoLoaded, setVideoLoaded] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  // Mirrors `isSubmitting` for the window before the disabled state has rendered, when a second tap can still land.
  const isSubmittingRef = useRef(false)
  const isFocused = useIsFocused()
  // The moment this recording became reviewable
  const capturedAtRef = useRef(Date.now())
  const hasExpiredRef = useRef(false)
  const { videoPath, videoThumbnailPath } = route.params
  const { t } = useTranslation()
  const { failedToReadFromLocalStorageAlert, videoPromptsMissingAlert } = useAlerts(navigation)
  const { refreshPrompts, isRefreshingPrompts } = useVideoPrompts()
  const { ButtonLoading } = useAnimatedComponents()

  const styles = StyleSheet.create({
    pageContainer: {
      paddingTop: Spacing.lg,
    },
    videoContainer: {
      alignItems: 'center',
    },
    heading: {
      textAlign: 'center',
      marginBottom: Spacing.lg,
      width: '100%',
      color: ColorPalette.grayscale.black,
    },
    video: {
      width: width - 2 * Spacing.md,
      aspectRatio: 3 / 4,
      maxHeight: height * 0.4,
    },
    pauseButton: {
      backgroundColor: ColorPalette.brand.primary,
      width: pauseButtonSize,
      height: pauseButtonSize,
      borderRadius: pauseButtonSize / 2,
      marginTop: Spacing.lg,
      justifyContent: 'center',
      alignItems: 'center',
    },
  })

  const onExpired = useCallback(() => {
    if (hasExpiredRef.current) {
      return
    }
    hasExpiredRef.current = true

    logger.info('[VideoReview] Recording expired before it was submitted, discarding it')
    VerificationVideoCache.clearCache()
    clearVideo()
    navigation.replace(BCSCScreens.VideoExpired)
  }, [clearVideo, logger, navigation])

  useEffect(() => {
    const interval = setInterval(() => {
      if (Date.now() - capturedAtRef.current >= SELFIE_VIDEO_EXPIRY_MS) {
        onExpired()
      }
    }, SELFIE_VIDEO_EXPIRY_CHECK_INTERVAL_MS)

    return () => clearInterval(interval)
  }, [onExpired])

  /**
   * Hands the recording to UploadingScreen, once. The reset carries key-less routes, so dispatching it twice
   * mounts a second UploadingScreen that submits the same verification request again — IAS rejects the duplicate
   * with a 500 after the first already went through (#4928). Bifold's Button only swallows presses while the
   * handler is running, and this one returns synchronously, so the guard lives here. The screen is reset away
   * on success, so the flag never needs clearing.
   */
  const onPressUse = () => {
    if (Date.now() - capturedAtRef.current >= SELFIE_VIDEO_EXPIRY_MS) {
      onExpired()
      return
    }

    if (!videoLoaded) {
      logger.error('[VideoReview] Attempted to use video before it was loaded')
      return
    }

    if (isSubmittingRef.current) {
      return
    }
    isSubmittingRef.current = true
    setIsSubmitting(true)

    saveVideoThumbnail(videoThumbnailPath)
    navigation.dispatch(
      CommonActions.reset({
        index: 1,
        routes: [{ name: BCSCScreens.VerificationMethodSelection }, { name: BCSCScreens.EvidenceUploading }],
      })
    )
  }

  const onTogglePause = () => {
    setPaused((prev) => !prev)
  }

  /**
   * Retake drops the recording and goes straight back to the camera, so this is the only chance to issue
   * the challenge set for the next attempt — TakeVideoScreen re-arms recording the moment it refocuses.
   * Safe to rotate here because the video being discarded is the only one bound to the current sha.
   */
  const onPressRetake = async () => {
    const prompts = await refreshPrompts()
    if (prompts.discarded) {
      return
    }

    if (!prompts.ready) {
      // Recording against the current set would replay a challenge the server already issued, so hold the
      // user here rather than sending them back to the camera with stale prompts.
      videoPromptsMissingAlert(prompts.error)
      return
    }

    VerificationVideoCache.clearCache()
    clearVideo()
    navigation.goBack()
  }

  /**
   * Sends Android's hardware back to VideoInstructions rather than letting it pop to TakeVideo, which
   * re-arms recording on focus against the set this video already answered — the replay `onPressRetake`
   * refreshes to avoid, reachable without ever pressing Retake. VideoInstructions sits below TakeVideo, so
   * navigating there pops the camera off the stack, and its own focus effect issues the next set and shows
   * it to the user before recording can start. That keeps the fetch out of here: refreshing on the way out
   * would mean holding the screen through a network call with no way to signal it.
   *
   * The iOS swipe is disabled in VerifyStack rather than redirected: it reveals the camera underneath as
   * you drag, so landing elsewhere would contradict the gesture.
   */
  usePreventGestureBack(
    useCallback(() => {
      if (isRefreshingPrompts) {
        // `onPressRetake` is mid-refresh and will goBack() once it lands. Leaving now would fire that
        // goBack() from an unmounted screen: it carries a source but no target, so the router falls back
        // to popping whatever is on top rather than this route, dumping the user two screens back. The
        // buttons below are disabled for the same window.
        return
      }

      navigation.navigate(BCSCScreens.VideoInstructions)
    }, [isRefreshingPrompts, navigation])
  )

  /**
   * Optimistically caches the video and extracts its metadata in the background,
   * allowing the user to upload videos with minimal waiting time.
   *
   * Note: If the user navigates quickly through the flow, the UploadingScreen will just wait
   * for the video disk read to complete before proceeding.
   *
   * @param data - The data object containing video load information.
   * @returns A promise that resolves when the video metadata is processed and cached.
   */
  const onVideoLoad = async (data: OnLoadData) => {
    setVideoLoaded(false)
    try {
      VerificationVideoCache.clearCache()
      saveVideo({ videoPath: undefined, videoDuration: undefined })

      const readFileInChunksWithAlert = withAlert(readFileInChunks, failedToReadFromLocalStorageAlert)
      const videoFilePromise = readFileInChunksWithAlert(videoPath, logger)

      // Set cache to a promise to be resolved by whoever needs it first
      VerificationVideoCache.setCache(videoFilePromise)
    } catch (error) {
      logger.error('Error caching video file:', error as Error)
    } finally {
      saveVideo({ videoPath, videoDuration: Math.floor(data.duration) })
      setVideoLoaded(true)
    }
  }

  const controls = (
    <ControlContainer>
      {/* A refresh in flight is about to rotate the sha this recording is bound to, so accepting the video
          mid-refresh would finalize it against a sha the server has already replaced. Once the video is handed
          over, a retake would rotate the sha under the upload in the same way, so both hold until the reset lands. */}
      <Button
        buttonType={ButtonType.Primary}
        onPress={onPressUse}
        testID={testIdWithKey(TestIds.verify.videoReview.useVideo)}
        title={t('BCSC.SendVideo.VideoReview.UseVideo')}
        accessibilityLabel={t('BCSC.SendVideo.VideoReview.UseVideo')}
        disabled={!videoLoaded || isRefreshingPrompts || isSubmitting}
      >
        {!videoLoaded || isRefreshingPrompts ? <ButtonLoading /> : null}
      </Button>
      <Button
        buttonType={ButtonType.Secondary}
        onPress={onPressRetake}
        testID={testIdWithKey(TestIds.verify.videoReview.retakeVideo)}
        title={t('BCSC.SendVideo.VideoReview.RetakeVideo')}
        accessibilityLabel={t('BCSC.SendVideo.VideoReview.RetakeVideo')}
        disabled={isRefreshingPrompts || isSubmitting}
      />
    </ControlContainer>
  )

  return (
    <ScreenWrapper
      edges={['bottom', 'left', 'right']}
      style={styles.pageContainer}
      controls={controls}
      padded={false}
      scrollViewContainerStyle={styles.videoContainer}
    >
      <ThemedText variant={'headingFour'} style={styles.heading}>
        {t('BCSC.SendVideo.VideoReview.Heading')}
      </ThemedText>
      {/* The screen keeps rendering through the exit transition, and on Android the player's view outlives it
          and its audio plays on. Swapping in the still thumbnail as soon as the screen blurs avoids both. */}
      {isFocused ? (
        <Video
          source={{ uri: videoPath }}
          paused={paused}
          audioOutput={'speaker'}
          repeat
          resizeMode={'cover'}
          style={styles.video}
          onLoad={(data) => onVideoLoad(data)}
          onError={(error) => logger.error('[VideoReview] Video review error:', error)}
          disableAudioSessionManagement
          viewType={ViewType.TEXTURE}
        />
      ) : (
        <Image source={{ uri: `file://${videoThumbnailPath}` }} style={styles.video} resizeMode={'cover'} />
      )}
      <TouchableOpacity
        style={styles.pauseButton}
        onPress={onTogglePause}
        accessibilityLabel={t('BCSC.SendVideo.VideoReview.TogglePlayPause')}
        accessibilityRole="button"
        testID={testIdWithKey(TestIds.verify.videoReview.togglePlayPause)}
      >
        <Icon name={paused ? 'play' : 'pause'} size={pauseButtonSize} color={ColorPalette.brand.primaryBackground} />
      </TouchableOpacity>
    </ScreenWrapper>
  )
}

/**
 * Shows the review once there is a recording to review. The camera is the only way in and always
 * passes both paths, so the other branch is a backstop. It lives out here because the review's hooks
 * (the expiry countdown, the back handling) must not run for a recording that is not there.
 */
const VideoReviewScreen = ({ navigation, route }: VideoReviewScreenProps) => {
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { videoPath, videoThumbnailPath } = route.params
  const hasRecording = Boolean(videoPath && videoThumbnailPath)

  useStepBackWithoutInput(!hasRecording, {
    // Says which path is missing, never the paths themselves
    report: () =>
      logger.error('[VideoReview] Opened without a recording, going back to the instructions', {
        has_video_path: Boolean(videoPath),
        has_thumbnail_path: Boolean(videoThumbnailPath),
      }),
    // Where this screen's own back goes: the camera in between starts recording again as it comes into view
    stepBack: () => navigation.navigate(BCSCScreens.VideoInstructions),
  })

  if (!hasRecording) {
    return null
  }

  return <VideoReviewContent navigation={navigation} route={route} />
}

export default VideoReviewScreen
