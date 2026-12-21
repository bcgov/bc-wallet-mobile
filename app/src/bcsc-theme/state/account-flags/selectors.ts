import { BCState } from '@/store'

/** What the user has done in the email and video steps of verification. */
export interface AccountFlags {
  /** The email the user gave or IAS has on file, or `BCSC_EMAIL_NOT_PROVIDED` once they skip it. */
  emailAddress?: string
  /** Whether `emailAddress` is confirmed. A skipped email also counts as verified. */
  isEmailVerified: boolean
  userSkippedEmailVerification: boolean
  /** Set once the video and evidence are sent for review; cleared when the review is cancelled or reset. */
  userSubmittedVerificationVideo: boolean
}

/**
 * Reads the account flags where no hook can run: a store snapshot, including one predicted before a write
 * commits. Components read them through `useAccountFlags`.
 *
 * @param state - The store, or a snapshot of it.
 * @returns The saved flags; a flag never saved is `false`.
 */
export const selectAccountFlags = (state: BCState): AccountFlags => {
  const { emailAddress, isEmailVerified, userSkippedEmailVerification, userSubmittedVerificationVideo } =
    state.bcscSecure
  return {
    emailAddress,
    isEmailVerified: Boolean(isEmailVerified),
    userSkippedEmailVerification: Boolean(userSkippedEmailVerification),
    userSubmittedVerificationVideo: Boolean(userSubmittedVerificationVideo),
  }
}
