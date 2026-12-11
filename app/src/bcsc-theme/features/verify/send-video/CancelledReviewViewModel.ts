import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { useAccountFlags } from '@/bcsc-theme/state/account-flags/useAccountFlags'
import { useVerificationMedia } from '@/bcsc-theme/state/verification-media/useVerificationMedia'
import { useVerificationState } from '@/bcsc-theme/state/verification/useVerificationState'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { BCDispatchAction, BCState } from '@/store'
import { useStore } from '@bifold/core'
import { CommonActions, useNavigation } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import { useCallback } from 'react'

/** ViewModel for CancelledReview: clears verification artifacts and re-enters the verify flow. */
const useCancelledReviewViewModel = () => {
  const [, dispatch] = useStore<BCState>()
  const { resetVerificationMedia } = useVerificationMedia()
  const navigation = useNavigation<StackNavigationProp<BCSCVerifyStackParams>>()
  const { isVerificationInProgress } = useVerificationState()
  const { updateVerificationRequest, continueVerificationProcess } = useSecureActions()
  const { updateUserSubmittedVerificationVideo } = useAccountFlags()
  const cleanUpVerificationData = useCallback(async () => {
    await updateVerificationRequest(undefined, null)
    resetVerificationMedia()
    dispatch({ type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_STATUS, payload: [undefined] })
    dispatch({ type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_STATUS_MESSAGE, payload: [undefined] })
    // TODO (bm): should be awaited
    void updateUserSubmittedVerificationVideo(false)
  }, [dispatch, resetVerificationMedia, updateUserSubmittedVerificationVideo, updateVerificationRequest])
  // Not named for a screen: VerifyStack picks the landing step via getResumeStepRoute
  // (AccountSetup after a full reset, which clears the saved setup choice).
  const resumeVerification = () => continueVerificationProcess()

  /**
   * Keeps the user's ID, address and email — only the selfie photo and video are redone. Both routes
   * land on Verification Method Selection, which opens the fresh verification request and purges the
   * cached capture files before entering the photo steps.
   */
  const retryWithNewVideo = useCallback(() => {
    if (isVerificationInProgress) {
      navigation.dispatch(
        CommonActions.reset({ index: 0, routes: [{ name: BCSCScreens.VerificationMethodSelection }] })
      )
      return
    }

    continueVerificationProcess()
  }, [continueVerificationProcess, isVerificationInProgress, navigation])

  return {
    cleanUpVerificationData,
    resumeVerification,
    retryWithNewVideo,
  }
}

export default useCancelledReviewViewModel
