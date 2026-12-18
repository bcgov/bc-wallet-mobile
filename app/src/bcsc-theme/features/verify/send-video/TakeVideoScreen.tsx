import CameraInterruptedOverlay from '@/bcsc-theme/components/CameraInterruptedOverlay'
import { CameraIssue, CameraIssueType } from '@/bcsc-theme/components/CameraIssue'
import { PermissionDisabled } from '@/bcsc-theme/components/PermissionDisabled'
import { getCameraMetadata, isMicrophoneInUseError } from '@/bcsc-theme/components/utils/camera'
import {
  OUTPUT_ORIENTATION_SOURCE,
  PREVIEW_IMPLEMENTATION_MODE,
  useSelfiePhotoOutput,
  useSelfieVideoOutput,
} from '@/bcsc-theme/components/utils/camera-output'
import { useBCSCActivity } from '@/bcsc-theme/contexts/BCSCActivityContext'
import { LoadingScreen } from '@/bcsc-theme/contexts/BCSCLoadingContext'
import {
  useCameraInterruption,
  useCameraNotReadyTimeout,
  useRecoverableCameraError,
} from '@/bcsc-theme/hooks/useCameraRecovery'
import { useStepBackWithoutInput } from '@/bcsc-theme/hooks/useStepBackWithoutInput'
import { useVisionCamera } from '@/bcsc-theme/hooks/useVisionCamera'
import { useVerificationMedia } from '@/bcsc-theme/state/verification-media/useVerificationMedia'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { isBackgroundedAppState } from '@/bcsc-theme/utils/app-state'
import { removeFileSafely, toMp4VideoPath } from '@/bcsc-theme/utils/file-info'
import { toAppError } from '@/bcsc-theme/utils/native-error-map'
import {
  hitSlop,
  MAX_SELFIE_VIDEO_DURATION_SECONDS,
  MIN_PROMPT_DURATION_SECONDS,
  MIN_SELFIE_VIDEO_DURATION_SECONDS,
} from '@/constants'
import { useErrorAlert } from '@/contexts/ErrorAlertContext'
import { ensureAppError } from '@/errors/errorHandler'
import { ErrorRegistry } from '@/errors/errorRegistry'
import { AppEventCode } from '@/events/appEventCode'
import { useAutoRequestPermission } from '@/hooks/useAutoRequestPermission'
import { TestIds } from '@/test-ids/registry'
import {
  Button,
  ButtonType,
  ScreenWrapper,
  testIdWithKey,
  ThemedText,
  TOKENS,
  useServices,
  useTheme,
} from '@bifold/core'
import { useFocusEffect, useIsFocused } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Animated, StyleSheet, TouchableOpacity, View } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import Icon from 'react-native-vector-icons/MaterialCommunityIcons'
import {
  Camera,
  CameraOutput,
  MirrorMode,
  PhotoFile,
  useCameraPermission,
  useMicrophonePermission,
} from 'react-native-vision-camera'

type TakeVideoScreenProps = {
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.TakeVideo>
}

const TakeVideoContent = ({ navigation }: TakeVideoScreenProps) => {
  const photoOutput = useSelfiePhotoOutput()
  const videoOutput = useSelfieVideoOutput()
  const { cameraRef, device, takePhoto, cancelRecordingVideo, startRecordingVideo, stopRecordingVideo } =
    useVisionCamera({
      position: 'front',
      videoOutput,
      photoOutput,
    })
  // Mirrored preview, un-mirrored saved photo/video so text held up reads correctly for ID Check (#4020).
  // Per-output mirrorMode comes from our react-native-vision-camera patch.
  const mirrorMode = useCallback(
    (output: CameraOutput): MirrorMode => (output === photoOutput || output === videoOutput ? 'off' : 'auto'),
    [photoOutput, videoOutput]
  )
  const { t } = useTranslation()
  const { ColorPalette, Spacing, TextTheme, maxFontSizeMultiplier } = useTheme()
  const { prompts: videoPrompts } = useVerificationMedia()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { hasPermission: hasCameraPermission, requestPermission: requestCameraPermission } = useCameraPermission()
  const { hasPermission: hasMicrophonePermission, requestPermission: requestMicrophonePermission } =
    useMicrophonePermission()
  const { appStateStatus } = useBCSCActivity()
  const [isActive, setIsActive] = useState(false)
  const isFocused = useIsFocused()
  const [cameraStarted, setCameraStarted] = useState(false)
  const { isInterrupted, interruptionReason, onInterruptionStarted, onInterruptionEnded, clearInterruption } =
    useCameraInterruption('TakeVideoScreen')
  const shouldAwaitRecovery = useRecoverableCameraError()
  const [prompt, setPrompt] = useState('3')
  const [recordingInProgress, setRecordingInProgress] = useState(false)
  const [elapsedTime, setElapsedTime] = useState(0)
  const [promptTimestamp, setPromptTimestamp] = useState(0)
  const [exceedsMaxDuration, setExceedsMaxDuration] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const exceedsMaxDurationRef = useRef(false)
  // Set when the user cancels or leaves, so a recording still finishing (MP4 conversion) doesn't navigate afterwards.
  const abandonedRef = useRef(false)
  const elapsedTimeRef = useRef(0)
  // Set when the user presses Done, so any other end of the recording is known to be early
  const stopRequestedRef = useRef(false)
  // Set from the countdown until the recording ends, while leaving the app throws the attempt away
  const recordingAttemptActiveRef = useRef(false)
  // Set during the countdown, when nothing is recording yet and a moment of inactivity is survivable
  const countingDownRef = useRef(false)
  // The live app state, for the check at the end of the countdown
  const appStateStatusRef = useRef(appStateStatus)
  // Set when leaving the app threw the attempt away; the screen goes back once the app is active again
  const exitWhenActiveRef = useRef(false)
  const snapshotPathRef = useRef<string | undefined>(undefined)
  const promptOpacity = useRef(new Animated.Value(1)).current
  const prompts = useMemo(() => videoPrompts?.map(({ prompt }) => prompt) || [], [videoPrompts])
  const safeAreaInsets = useSafeAreaInsets()
  const { emitErrorModal, emitAlert } = useErrorAlert()
  const isLastPrompt = useMemo(() => {
    if (prompt === '') {
      return true // Recording finished, treat as last prompt
    }
    const currentIndex = prompts.indexOf(prompt)
    return currentIndex >= prompts.length - 1
  }, [prompts, prompt])
  const nextPromptLabel = isLastPrompt
    ? t('BCSC.SendVideo.TakeVideo.Done')
    : t('BCSC.SendVideo.TakeVideo.ShowNextPrompt')

  const cameraMetadata = useMemo(() => getCameraMetadata(device), [device])

  const styles = useMemo(
    () =>
      StyleSheet.create({
        pageContainer: {
          flex: 1,
          backgroundColor: ColorPalette.grayscale.black,
        },
        // The prompt and the controls sit above and below the preview rather than on it, so the
        // prompt text at large OS font sizes shrinks the preview instead of covering it (#4401)
        cameraContainer: {
          flex: 1,
          overflow: 'hidden',
        },
        camera: {
          flex: 1,
        },
        promptContainer: {
          backgroundColor: ColorPalette.notification.popupOverlay,
          paddingVertical: Spacing.lg,
          paddingHorizontal: Spacing.md,
          alignItems: 'center',
          justifyContent: 'center',
        },
        controlsContainer: {
          backgroundColor: ColorPalette.notification.popupOverlay,
          paddingBottom: Spacing.md,
          paddingHorizontal: Spacing.lg,
          flexDirection: 'column',
        },
        cancelContainer: {
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          paddingTop: Spacing.md,
          paddingBottom: Spacing.lg,
        },
        cancelButton: {
          flexDirection: 'row',
          alignItems: 'center',
          flexShrink: 1,
        },
        cancelText: {
          color: 'white',
          fontSize: TextTheme.headingFour.fontSize,
          flexShrink: 1,
        },
        recordingLengthContainer: {
          flexDirection: 'row',
          gap: Spacing.sm,
          justifyContent: 'flex-end',
          alignItems: 'center',
          flex: 1,
        },
        buttonContainer: {
          marginBottom: safeAreaInsets.bottom,
        },
      }),
    [
      ColorPalette.grayscale.black,
      ColorPalette.notification.popupOverlay,
      Spacing.lg,
      Spacing.md,
      Spacing.sm,
      TextTheme.headingFour.fontSize,
      safeAreaInsets.bottom,
    ]
  )

  const getCameraError = useCallback(
    (error: unknown) => {
      const appError = ensureAppError(error, AppEventCode.CAMERA_ERROR)

      // Add camera device and format info to the error context for better debugging
      appError.addContext(cameraMetadata)

      logger.error('[TakeVideoScreen] camera runtime error', appError.toJSON())

      return appError
    },
    [cameraMetadata, logger]
  )

  const formatTime = (seconds: number): string => {
    const minutes = Math.floor(seconds / 60)
    const remainingSeconds = seconds % 60
    return `${minutes.toString().padStart(2, '0')}:${remainingSeconds.toString().padStart(2, '0')}`
  }

  const startTimer = useCallback(() => {
    const startTime = Date.now()
    setElapsedTime(0)
    setExceedsMaxDuration(false)
    elapsedTimeRef.current = 0
    exceedsMaxDurationRef.current = false

    timerRef.current = setInterval(() => {
      const currentTime = Date.now()
      const elapsed = Math.floor((currentTime - startTime) / 1000)

      // Check if we've exceeded the max duration, but only trigger once
      if (elapsed > MAX_SELFIE_VIDEO_DURATION_SECONDS && !exceedsMaxDurationRef.current) {
        exceedsMaxDurationRef.current = true
        setExceedsMaxDuration(true) // Trigger re-render for UI
      }

      elapsedTimeRef.current = elapsed
      setElapsedTime(elapsed)
    }, 1000)
  }, [])

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  // Throws the current attempt away: the recording (if any) and its thumbnail
  const abandonRecording = useCallback(async () => {
    abandonedRef.current = true
    recordingAttemptActiveRef.current = false
    stopTimer()

    try {
      await cancelRecordingVideo()
    } catch (error) {
      // The recording may already have ended on its own (e.g. the camera session stopped)
      logger.warn('[TakeVideoScreen] Failed to cancel the recording', { message: (error as Error).message })
    }

    await removeFileSafely(snapshotPathRef.current, logger)
    snapshotPathRef.current = undefined
  }, [cancelRecordingVideo, logger, stopTimer])

  const handleCancel = async () => {
    await abandonRecording()
    navigation.goBack()
  }

  const startRecording = useCallback(async () => {
    abandonedRef.current = false
    stopRequestedRef.current = false
    exitWhenActiveRef.current = false
    recordingAttemptActiveRef.current = true
    countingDownRef.current = true
    setElapsedTime(0)
    setPromptTimestamp(0)
    setRecordingInProgress(false)
    for (let i = 2; i >= 0; i--) {
      await new Promise((resolve) =>
        setTimeout(() => {
          setPrompt(`${i}`)
          resolve(true)
        }, 1000)
      )
    }
    countingDownRef.current = false

    if (abandonedRef.current) {
      return
    }

    // Still away as the countdown ends: thrown away like leaving during a recording, back once active
    if (isBackgroundedAppState(appStateStatusRef.current)) {
      logger.info('[TakeVideoScreen] App not in the foreground as the countdown ended, discarding the attempt', {
        appStateStatus: appStateStatusRef.current,
      })
      exitWhenActiveRef.current = true
      await abandonRecording()
      return
    }

    if (!cameraRef.current) {
      logger.error('Camera reference is null, cannot start recording')
      return
    }

    let snapshot: PhotoFile
    try {
      snapshot = await takePhoto()
    } catch (error) {
      // Without this catch a failure here (e.g. device out of disk space) is an unhandled
      // rejection that leaves the screen stuck on the countdown with no controls.
      if (abandonedRef.current) {
        return
      }

      logger.error(`Error capturing video thumbnail snapshot: ${error}`)

      Alert.alert(t('BCSC.SendVideo.TakeVideo.RecordingError'), t('BCSC.SendVideo.TakeVideo.RecordingErrorDescription'))

      // Back to the previous screen so the user can retry once the issue is resolved
      navigation.goBack()
      return
    }

    snapshotPathRef.current = snapshot.filePath
    if (abandonedRef.current) {
      await removeFileSafely(snapshot.filePath, logger)
      return
    }

    try {
      await startRecordingVideo({
        onRecordingError: (error) => {
          stopTimer()
          recordingAttemptActiveRef.current = false

          if (abandonedRef.current) {
            logger.info('[TakeVideoScreen] Recording error after the attempt was abandoned', { message: error.message })
            return
          }

          logger.error(`Recording error: ${error.message}`, error)

          emitErrorModal(
            t('BCSC.SendVideo.TakeVideo.RecordingError'),
            t('BCSC.SendVideo.TakeVideo.RecordingErrorDescription'),
            getCameraError(error)
          )
        },
        onRecordingFinished: async (video) => {
          logger.info(`Recording finished, duration: ${video.duration}`)
          stopTimer()
          recordingAttemptActiveRef.current = false
          setPrompt('')

          // The recorder's own measurement; the timer (which also counts from the start of recording) is
          // only a fallback, so a recorder that can't report a duration doesn't block every submission
          const recordedSeconds = video.duration > 0 ? video.duration : elapsedTimeRef.current
          if (video.duration <= 0) {
            logger.warn('[TakeVideoScreen] Recorder reported no duration, using the timer', {
              timerSeconds: elapsedTimeRef.current,
            })
          }

          if (!stopRequestedRef.current || recordedSeconds < MIN_SELFIE_VIDEO_DURATION_SECONDS) {
            // The recording ended before the user pressed Done, or is too short to hold every prompt:
            // never send it for review
            logger.warn('[TakeVideoScreen] Recording ended early, discarding it', {
              reason: video.reason,
              recordedSeconds,
              stopRequested: stopRequestedRef.current,
            })
            setRecordingInProgress(false)
            await removeFileSafely(video.filePath, logger)
            await removeFileSafely(snapshot.filePath, logger)
            if (abandonedRef.current) {
              return
            }

            Alert.alert(
              t('BCSC.SendVideo.TakeVideo.RecordingInterrupted'),
              t('BCSC.SendVideo.TakeVideo.RecordingInterruptedDescription')
            )
            navigation.goBack()
            return
          }

          if (exceedsMaxDurationRef.current) {
            navigation.navigate(BCSCScreens.VideoTooLong, { videoLengthSeconds: elapsedTimeRef.current })
            return
          }

          let videoPath: string
          try {
            videoPath = await toMp4VideoPath(video.filePath)
          } catch (error) {
            logger.error('Failed to convert the selfie video to MP4', error as Error)
            if (abandonedRef.current) {
              return
            }
            emitErrorModal(
              t('BCSC.SendVideo.TakeVideo.RecordingError'),
              t('BCSC.SendVideo.TakeVideo.RecordingErrorDescription'),
              getCameraError(error)
            )
            return
          }

          if (abandonedRef.current) {
            logger.info('Recording abandoned during MP4 conversion, discarding it')
            await removeFileSafely(videoPath, logger)
            return
          }

          navigation.navigate(BCSCScreens.VideoReview, {
            videoPath,
            videoThumbnailPath: snapshot.filePath,
          })
        },
      })

      // The app may have left the foreground while the recorder was starting, before there was one to cancel
      if (abandonedRef.current) {
        await cancelRecordingVideo().catch(() => undefined)
        return
      }

      // Recording has begun (or already ended, if a callback fired first). Only now show the first prompt
      // and start counting, so the thumbnail capture and recorder startup don't count as recorded time.
      if (recordingAttemptActiveRef.current) {
        setRecordingInProgress(true)
        setPrompt(prompts[0])
        startTimer()
      }
    } catch (error) {
      // The recorder failed to start, so neither callback will fire: clean up here or the timer
      // keeps counting on a screen that isn't recording.
      stopTimer()
      setRecordingInProgress(false)
      await removeFileSafely(snapshot.filePath, logger)
      if (abandonedRef.current) {
        return
      }

      emitErrorModal(
        t('BCSC.SendVideo.TakeVideo.RecordingError'),
        t('BCSC.SendVideo.TakeVideo.RecordingErrorDescription'),
        getCameraError(error)
      )
      navigation.goBack()
    }
  }, [
    prompts,
    cancelRecordingVideo,
    abandonRecording,
    startTimer,
    cameraRef,
    startRecordingVideo,
    logger,
    takePhoto,
    stopTimer,
    t,
    navigation,
    emitErrorModal,
    getCameraError,
  ])

  const onPressNextPrompt = async () => {
    const currentIndex = prompts.indexOf(prompt)
    if (currentIndex === prompts.length - 1) {
      stopRequestedRef.current = true
      return await stopRecordingVideo()
    }

    setPromptTimestamp(elapsedTime)
    setPrompt(prompts[currentIndex + 1])
  }

  const onInitialized = () => {
    logger.info('[TakeVideoScreen] Camera initialized', cameraMetadata)
    setIsActive(true)
  }

  // Like ias-ios and ias-android, leaving the app during the countdown or a recording throws the attempt
  // away and returns to the instructions, which load a fresh prompt set. The return waits until the app is
  // active again so that load doesn't run while the app is being suspended.
  // iOS also reports 'inactive' for a system prompt dismissing (the microphone one is asked here), Control
  // Center, and on iOS 26+ a spare resign/activate pair after either, so during the countdown it only
  // counts if it outlasts the countdown (see startRecording).
  useEffect(() => {
    appStateStatusRef.current = appStateStatus

    if (isBackgroundedAppState(appStateStatus)) {
      if (!recordingAttemptActiveRef.current || abandonedRef.current) {
        return
      }

      if (countingDownRef.current && appStateStatus === 'inactive') {
        return
      }

      logger.info('[TakeVideoScreen] App left the foreground during a recording attempt, discarding it', {
        appStateStatus,
      })
      exitWhenActiveRef.current = true
      void abandonRecording()
      return
    }

    if (exitWhenActiveRef.current) {
      exitWhenActiveRef.current = false
      navigation.goBack()
    }
  }, [abandonRecording, appStateStatus, logger, navigation])

  const onError = async (error: unknown) => {
    if (isBackgroundedAppState(appStateStatus)) {
      // Ignore camera errors while backgrounded or transitioning (app switcher, notification
      // shade, incoming call on iOS) — they are expected and not actionable.
      logger.info('[TakeVideoScreen] Camera error ignored due to backgrounded app state', { appStateStatus })
      return
    }

    if (shouldAwaitRecovery(error)) {
      logger.warn('[TakeVideoScreen] recoverable runtime error, waiting for the camera session to restart', {
        message: (error as Error).message,
      })
      return
    }

    if (isMicrophoneInUseError(error)) {
      logger.warn('[TakeVideoScreen] microphone in use error, likely due to another app using the microphone')
      emitAlert(
        t('BCSC.SendVideo.TakeVideo.MicrophoneInUseError'),
        t('BCSC.SendVideo.TakeVideo.MicrophoneInUseErrorMessage')
      )

      await abandonRecording()
      navigation.goBack()
      return
    }

    emitErrorModal(
      t('BCSC.SendVideo.TakeVideo.CameraError'),
      t('BCSC.SendVideo.TakeVideo.CameraErrorMessage'),
      getCameraError(error)
    )
  }

  useEffect(() => {
    promptOpacity.setValue(0)
    Animated.timing(promptOpacity, {
      toValue: 1,
      duration: 1000,
      useNativeDriver: true,
    }).start()
  }, [prompt, promptOpacity])

  useCameraNotReadyTimeout({
    shouldBeRunning:
      Boolean(device) &&
      hasCameraPermission &&
      hasMicrophonePermission &&
      isFocused &&
      !isBackgroundedAppState(appStateStatus),
    isStarted: cameraStarted,
    interruptionReason,
    onTimeout: onError,
  })

  const { isLoading: isCameraLoading, requestFailed: cameraRequestFailed } = useAutoRequestPermission(
    hasCameraPermission,
    requestCameraPermission
  )
  // Only request microphone permission after camera permission is resolved (to avoid dialog conflicts)
  // and never over a failed camera request
  const { isLoading: isMicrophoneLoading } = useAutoRequestPermission(
    hasMicrophonePermission,
    requestMicrophonePermission,
    !isCameraLoading && !cameraRequestFailed
  )

  // The screen is headerless, so the camera issues turn the header on for a way back
  useEffect(() => {
    navigation.setOptions({
      headerShown: !device || cameraRequestFailed,
    })
  }, [device, cameraRequestFailed, navigation])

  useFocusEffect(
    useCallback(() => {
      if (isActive && hasCameraPermission && hasMicrophonePermission) {
        void startRecording()
      }
    }, [startRecording, isActive, hasCameraPermission, hasMicrophonePermission])
  )

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      abandonedRef.current = true
      if (timerRef.current) {
        clearInterval(timerRef.current)
      }
    }
  }, [])

  // Before the loading check: a failed camera request leaves the microphone hook disabled and loading
  if (cameraRequestFailed) {
    return (
      <SafeAreaView style={styles.pageContainer}>
        <CameraIssue type={CameraIssueType.PermissionFailed} />
      </SafeAreaView>
    )
  }

  if (isCameraLoading || isMicrophoneLoading) {
    return <LoadingScreen />
  }

  if (!hasCameraPermission || !hasMicrophonePermission) {
    let permissionType: 'camera' | 'microphone' | 'cameraAndMicrophone'
    if (hasCameraPermission) {
      permissionType = 'microphone'
    } else if (hasMicrophonePermission) {
      permissionType = 'camera'
    } else {
      permissionType = 'cameraAndMicrophone'
    }
    return <PermissionDisabled permissionType={permissionType} headerPadding />
  }

  if (!device) {
    return (
      <SafeAreaView style={styles.pageContainer}>
        <CameraIssue type={CameraIssueType.NoDevice} device="front" />
      </SafeAreaView>
    )
  }

  return (
    <ScreenWrapper padded={false} scrollable={false} edges={['top']}>
      <View style={styles.pageContainer}>
        <View style={styles.promptContainer}>
          {recordingInProgress ? (
            <Animated.Text
              maxFontSizeMultiplier={maxFontSizeMultiplier}
              style={[
                TextTheme.headingTwo,
                { textAlign: 'center', opacity: promptOpacity, color: ColorPalette.grayscale.white },
              ]}
            >
              {prompt}
            </Animated.Text>
          ) : (
            <>
              <ThemedText variant={'headingTwo'} style={{ textAlign: 'center', color: ColorPalette.grayscale.white }}>
                {t('BCSC.SendVideo.TakeVideo.RecordingWillStartIn')}
              </ThemedText>
              <Animated.Text
                maxFontSizeMultiplier={maxFontSizeMultiplier}
                style={[
                  TextTheme.headingTwo,
                  { textAlign: 'center', opacity: promptOpacity, color: ColorPalette.grayscale.white },
                ]}
              >
                {prompt}
              </Animated.Text>
            </>
          )}
        </View>

        <View style={styles.cameraContainer}>
          <Camera
            ref={cameraRef}
            style={styles.camera}
            device={device}
            implementationMode={PREVIEW_IMPLEMENTATION_MODE}
            orientationSource={OUTPUT_ORIENTATION_SOURCE}
            mirrorMode={mirrorMode}
            outputs={[photoOutput, videoOutput]}
            // Also deactivate while the app is backgrounded/inactive, same as CodeScanningCamera and
            // MaskedCamera — this only changes what gets passed to the native camera prop; `isActive`
            // the state variable (and the useFocusEffect below that gates startRecording() on it) is
            // untouched, so this can't re-trigger a recording. A recording attempt in progress is thrown
            // away at the same moment (see the app state effect above).
            isActive={isActive && !isBackgroundedAppState(appStateStatus)}
            onError={onError}
            onConfigured={onInitialized}
            onStarted={() => {
              setCameraStarted(true)
              clearInterruption()
            }}
            onStopped={() => setCameraStarted(false)}
            onInterruptionStarted={onInterruptionStarted}
            onInterruptionEnded={onInterruptionEnded}
          />
          {isInterrupted && <CameraInterruptedOverlay />}
        </View>

        {/* The controls are laid out from the start and revealed once recording begins, so the
            preview keeps its size when the countdown ends */}
        <View
          style={[styles.controlsContainer, !recordingInProgress && { opacity: 0 }]}
          pointerEvents={recordingInProgress ? 'auto' : 'none'}
          accessibilityElementsHidden={!recordingInProgress}
          importantForAccessibility={recordingInProgress ? 'auto' : 'no-hide-descendants'}
        >
          <View style={styles.cancelContainer}>
            <TouchableOpacity
              onPress={handleCancel}
              hitSlop={hitSlop}
              testID={testIdWithKey(TestIds.verify.takeVideo.cancel)}
              accessibilityLabel={t('Global.Cancel')}
              accessibilityRole="button"
              style={styles.cancelButton}
            >
              <Icon name={'chevron-left'} size={TextTheme.headingFour.fontSize} color={'white'} />
              <ThemedText style={styles.cancelText}>{t('Global.Cancel')}</ThemedText>
            </TouchableOpacity>
            <View style={styles.recordingLengthContainer}>
              <ThemedText
                style={{
                  color: exceedsMaxDuration ? ColorPalette.semantic.error : ColorPalette.grayscale.white,
                  fontSize: TextTheme.headingFour.fontSize,
                }}
              >
                {formatTime(elapsedTime)}
              </ThemedText>
              <ThemedText style={{ color: ColorPalette.semantic.error, fontSize: TextTheme.headingFour.fontSize }}>
                {'\u2B24'}
              </ThemedText>
            </View>
          </View>
          <View style={styles.buttonContainer}>
            <Button
              buttonType={ButtonType.Primary}
              title={nextPromptLabel}
              onPress={onPressNextPrompt}
              testID={testIdWithKey(TestIds.verify.takeVideo.nextPrompt)}
              accessibilityLabel={nextPromptLabel}
              disabled={
                elapsedTime - promptTimestamp < MIN_PROMPT_DURATION_SECONDS ||
                (isLastPrompt && elapsedTime < MIN_SELFIE_VIDEO_DURATION_SECONDS)
              }
            />
          </View>
        </View>
      </View>
    </ScreenWrapper>
  )
}

/**
 * Opens the camera once there are prompts to record against. The instructions screen issues a set
 * before it lets the user in, so the other branch is a backstop. It lives out here because the
 * camera's hooks cannot be skipped from one render to the next.
 */
const TakeVideoScreen = ({ navigation }: TakeVideoScreenProps) => {
  const { prompts } = useVerificationMedia()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const hasPrompts = Boolean(prompts?.length)

  useStepBackWithoutInput(!hasPrompts, {
    // A coded error, so the problem keeps its own code in analytics and in the logs
    report: () =>
      logger.error(
        '[TakeVideoScreen] No prompts to record against, stepping back to the instructions',
        toAppError(new Error('[TakeVideoScreen] No prompts found in store'), ErrorRegistry.VIDEO_PROMPTS_MISSING)
      ),
    stepBack: () => navigation.goBack(),
  })

  if (!hasPrompts) {
    return null
  }

  return <TakeVideoContent navigation={navigation} />
}

export default TakeVideoScreen
