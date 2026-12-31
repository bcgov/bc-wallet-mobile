import { AccountSetupType, BCState } from '@/store'

/** How far the user has got into verification on this device. */
export interface VerificationProgress {
  /** The answer to the post-onboarding verify prompt: `undefined` until answered, `true` once skipped or verified. */
  verificationSkipped?: boolean
  /** Whether the user has entered verification and not finished it, so a launch resumes it. */
  verificationStarted: boolean
  /** How the user chose to set up this device, if they have chosen. */
  accountSetupType?: AccountSetupType
}

/**
 * Reads the verification progress where no hook can run: a store snapshot, including one predicted before a
 * write commits. Components read it through `useVerificationProgress`.
 *
 * @param state - The store, or a snapshot of it.
 * @returns The saved progress; verification never started reads as `false`.
 */
export const selectVerificationProgress = (state: BCState): VerificationProgress => {
  const { verificationSkipped, verificationStarted, accountSetupType } = state.bcsc
  return {
    verificationSkipped,
    verificationStarted: Boolean(verificationStarted),
    accountSetupType,
  }
}
