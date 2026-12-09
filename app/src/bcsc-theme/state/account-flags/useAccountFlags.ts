import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { BCState } from '@/store'
import { useStore } from '@bifold/core'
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
  const [store] = useStore<BCState>()
  const { updateEmail: saveEmail, updateAccountFlags } = useSecureActions()
  const { emailAddress, isEmailVerified, userSkippedEmailVerification, userSubmittedVerificationVideo } =
    selectAccountFlags(store)

  const updateEmail = useCallback(
    (email: { emailAddress?: string; isEmailVerified: boolean }) => saveEmail(email),
    [saveEmail]
  )

  const updateUserSkippedEmailVerification = useCallback(
    (skipped: boolean) => updateAccountFlags({ userSkippedEmailVerification: skipped }),
    [updateAccountFlags]
  )

  const updateUserSubmittedVerificationVideo = useCallback(
    (submitted: boolean) => updateAccountFlags({ userSubmittedVerificationVideo: submitted }),
    [updateAccountFlags]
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
