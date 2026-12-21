import { saveAccountFlagsFields } from '@/bcsc-theme/services/account-flags'
import { saveAuthorizationRequestFields } from '@/bcsc-theme/services/authorization-request'
import { BCDispatchAction, BCState } from '@/store'
import { TOKENS, useServices, useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { selectAccountFlags } from './selectors'

/**
 * The account flags (the user's email and whether it is verified, and whether they skipped the email step or
 * sent their verification video), and the only way to save them.
 *
 * A save changes what this hook returns at once, then waits for native storage and rejects if that write
 * fails: the next unlock reads the flags from there, so the caller has to hear about it.
 *
 * @returns The saved flags; `updateEmail` to save the email and whether it is verified (an undefined
 *   address keeps the saved one); and `updateUserSkippedEmailVerification` and
 *   `updateUserSubmittedVerificationVideo` to save those flags.
 */
export const useAccountFlags = () => {
  const [store, dispatch] = useStore<BCState>()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { emailAddress, isEmailVerified, userSkippedEmailVerification, userSubmittedVerificationVideo } =
    selectAccountFlags(store)

  const updateEmail = useCallback(
    async (email: { emailAddress?: string; isEmailVerified: boolean }) => {
      if (email.emailAddress !== undefined) {
        dispatch({ type: BCDispatchAction.UPDATE_SECURE_EMAIL_ADDRESS, payload: [email.emailAddress] })
      }
      dispatch({ type: BCDispatchAction.UPDATE_SECURE_IS_EMAIL_VERIFIED, payload: [email.isEmailVerified] })

      // Unlock treats a saved verifiedEmail as verified, so an address still awaiting its code must not get there
      if (email.emailAddress && email.isEmailVerified) {
        await saveAuthorizationRequestFields({ verifiedEmail: email.emailAddress }, logger)
      }

      await saveAccountFlagsFields(
        email.emailAddress === undefined
          ? { isEmailVerified: email.isEmailVerified }
          : { emailAddress: email.emailAddress, isEmailVerified: email.isEmailVerified },
        logger
      )
    },
    [dispatch, logger]
  )

  const updateUserSkippedEmailVerification = useCallback(
    async (skipped: boolean) => {
      dispatch({ type: BCDispatchAction.UPDATE_SECURE_USER_SKIPPED_EMAIL_VERIFICATION, payload: [skipped] })
      await saveAccountFlagsFields({ userSkippedEmailVerification: skipped }, logger)
    },
    [dispatch, logger]
  )

  const updateUserSubmittedVerificationVideo = useCallback(
    async (submitted: boolean) => {
      dispatch({ type: BCDispatchAction.UPDATE_SECURE_USER_SUBMITTED_VERIFICATION_VIDEO, payload: [submitted] })
      await saveAccountFlagsFields({ userSubmittedVerificationVideo: submitted }, logger)
    },
    [dispatch, logger]
  )

  return useMemo(
    () => ({
      emailAddress,
      isEmailVerified,
      userSkippedEmailVerification,
      userSubmittedVerificationVideo,
      updateEmail,
      updateUserSkippedEmailVerification,
      updateUserSubmittedVerificationVideo,
    }),
    [
      emailAddress,
      isEmailVerified,
      userSkippedEmailVerification,
      userSubmittedVerificationVideo,
      updateEmail,
      updateUserSkippedEmailVerification,
      updateUserSubmittedVerificationVideo,
    ]
  )
}
