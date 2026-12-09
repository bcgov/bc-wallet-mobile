import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { useVerificationRequest } from '@/bcsc-theme/state/verification-request/useVerificationRequest'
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
  const navigation = useNavigation<StackNavigationProp<BCSCVerifyStackParams>>()
  const { isVerificationInProgress } = useVerificationState()
  const { updateAccountFlags, continueVerificationProcess } = useSecureActions()
  const { updateVerificationRequest, clearVerificationRequestStatus } = useVerificationRequest()
  const cleanUpVerificationData = useCallback(async () => {
    await updateVerificationRequest(undefined, null)
    dispatch({ type: BCDispatchAction.RESET_SEND_VIDEO })
    dispatch({ type: BCDispatchAction.UPDATE_VIDEO_PROMPTS, payload: [undefined] })
    clearVerificationRequestStatus()
    dispatch({ type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_VIDEO_SUBMITTED_AT, payload: [undefined] })
    // TODO (bm): should be awaited
    void updateAccountFlags({ userSubmittedVerificationVideo: false })
  }, [dispatch, updateAccountFlags, updateVerificationRequest, clearVerificationRequestStatus])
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
